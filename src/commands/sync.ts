import { join } from 'node:path';
import { callerEnv } from '../env-loader';
import { EnvManagerError } from '../errors';
import { validateEnvironmentName } from '../metadata';
import { parseEnvFile, parseEnvValues, schemaValue } from '../parser';
import type { CommandContext } from '../project';
import { requireEnvironment, requireProject } from '../store';

export interface SyncOptions {
	only?: string[];
	optional?: string[];
	dryRun?: boolean;
	check?: boolean;
}

export interface SyncGithubOptions extends SyncOptions {
	repo?: string;
}

export interface SyncCloudflareOptions extends SyncOptions {
	cwd?: string;
	workerEnv?: string;
}

interface Host {
	// Completes "Set 2 secrets on ...".
	where: string;
	// Without --only or --optional, a host that takes "everything with a value" says so here.
	syncsEverything: boolean;
	refuses(name: string): string | null;
	existing(): Set<string>;
	set(values: Map<string, string>): void;
}

function spawn(
	label: string,
	command: string[],
	options: { stdin?: string; cwd?: string; env?: Record<string, string>; missing: string },
): string {
	let result;
	try {
		result = Bun.spawnSync(command, {
			cwd: options.cwd,
			env: { ...callerEnv(), ...options.env },
			stdin: options.stdin === undefined ? 'ignore' : new TextEncoder().encode(options.stdin),
		});
	} catch {
		throw new EnvManagerError(options.missing);
	}
	if (result.exitCode !== 0) {
		throw new EnvManagerError(`${label} failed: ${result.stderr.toString().trim() || `exit ${result.exitCode}`}`);
	}
	return result.stdout.toString().trim();
}

function gh(args: string[], stdin?: string): string {
	return spawn(`gh ${args.slice(0, 2).join(' ')}`, ['gh', ...args], {
		stdin,
		missing: 'GitHub CLI not found. Install it (brew install gh) and run gh auth login.',
	});
}

function names(list: string[] | undefined): string[] | undefined {
	return list
		?.flatMap(part => part.split(','))
		.map(name => name.trim())
		.filter(Boolean);
}

function plural(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

async function readStored(ctx: CommandContext, environment: string) {
	validateEnvironmentName(environment);
	const secret = await requireProject(ctx.project);
	const payload = requireEnvironment(secret, ctx.project, environment);
	const { schema } = parseEnvFile(secret.schema);
	const values = parseEnvValues(payload.values);
	const stored = new Map<string, string>();
	for (const entry of schema) {
		const value = entry.type === 'file' ? payload.files?.[entry.name] : schemaValue(entry, values);
		if (value) stored.set(entry.name, value);
	}
	return { declared: schema.map(entry => entry.name), stored };
}

function sync(
	ctx: CommandContext,
	environment: string,
	host: Host,
	source: { declared: string[]; stored: Map<string, string> },
	options: SyncOptions,
): void {
	const { declared, stored } = source;
	const only = names(options.only);
	const optional = names(options.optional);
	const origin = `${ctx.project}/${environment}`;

	const problems: string[] = [];
	for (const name of new Set([...(only ?? []), ...(optional ?? [])])) {
		const refusal = host.refuses(name);
		if (!declared.includes(name)) problems.push(`${name} is not in the ${ctx.project} schema`);
		else if (refusal) problems.push(refusal);
		else if (only?.includes(name) && optional?.includes(name))
			problems.push(`${name} is named by both --only and --optional`);
		else if (only?.includes(name) && !stored.has(name)) problems.push(`${name} has no value in ${origin}`);
	}
	if (problems.length)
		throw new EnvManagerError(`Cannot sync to ${host.where}:\n${problems.map(problem => `  ${problem}`).join('\n')}`);

	let selected: string[];
	if (only || optional) {
		selected = [...(only ?? []), ...(optional ?? []).filter(name => stored.has(name))];
		const unset = (optional ?? []).filter(name => !stored.has(name));
		if (unset.length) console.log(`Skipped, no value in ${environment}: ${unset.join(', ')}`);
	} else if (host.syncsEverything) {
		selected = declared.filter(name => stored.has(name) && !host.refuses(name));
		const unset = declared.filter(name => !stored.has(name));
		const refused = [...stored.keys()].filter(name => host.refuses(name));
		if (unset.length) console.log(`Skipped, no value in ${environment}: ${unset.join(', ')}`);
		if (refused.length) console.log(`Skipped, refused by the host: ${refused.join(', ')}`);
	} else {
		throw new EnvManagerError(
			`Name the variables to sync with --only (each must have a value) or --optional (synced when set).`,
		);
	}
	if (!selected.length) throw new EnvManagerError(`${origin} holds no value to sync.`);

	if (options.check) {
		const existing = host.existing();
		const missing = selected.filter(name => !existing.has(name));
		if (!missing.length) {
			console.log(`All ${plural(selected.length, 'secret')} from ${origin} are set on ${host.where}.`);
			return;
		}
		console.error(`Missing on ${host.where}, set in ${origin}: ${missing.join(', ')}`);
		process.exitCode = 1;
		return;
	}
	if (options.dryRun) {
		console.log(
			`Would set ${plural(selected.length, 'secret')} on ${host.where} from ${origin}: ${selected.join(', ')}`,
		);
		return;
	}
	host.set(new Map(selected.map(name => [name, stored.get(name)!])));
	console.log(`Set ${plural(selected.length, 'secret')} on ${host.where} from ${origin}: ${selected.join(', ')}`);
}

export async function syncGithubCommand(
	ctx: CommandContext,
	environment: string,
	options: SyncGithubOptions = {},
): Promise<void> {
	validateEnvironmentName(environment);
	const repo = options.repo ?? gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);
	const host: Host = {
		where: `GitHub repository ${repo}`,
		syncsEverything: true,
		// A schema that holds one, such as a GITHUB_TOKEN the app reads, cannot sync it.
		refuses: name =>
			/^GITHUB_/i.test(name)
				? `${name} cannot be a GitHub secret: GitHub reserves names that start with GITHUB_`
				: null,
		existing: () =>
			new Set(
				(JSON.parse(gh(['secret', 'list', '--repo', repo, '--json', 'name'])) as { name: string }[]).map(
					secret => secret.name,
				),
			),
		set: values => {
			for (const [name, value] of values) gh(['secret', 'set', name, '--repo', repo], value);
		},
	};
	sync(ctx, environment, host, await readStored(ctx, environment), options);
}

const CLOUDFLARE_CREDENTIALS = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'];

// Wrangler resolves the Worker from the config in its working directory, the way gh resolves the
// repository. A project that stores its deploy credentials passes them along, so the push needs no
// separate login.
export async function syncCloudflareCommand(
	ctx: CommandContext,
	environment: string,
	options: SyncCloudflareOptions = {},
): Promise<void> {
	const source = await readStored(ctx, environment);
	const credentials = CLOUDFLARE_CREDENTIALS.every(name => source.stored.has(name))
		? Object.fromEntries(CLOUDFLARE_CREDENTIALS.map(name => [name, source.stored.get(name)!]))
		: undefined;
	const workerEnv = options.workerEnv ? ['--env', options.workerEnv] : [];
	const wrangler = (args: string[], stdin?: string) =>
		spawn(`wrangler ${args.slice(0, 2).join(' ')}`, ['bunx', 'wrangler', ...args, ...workerEnv], {
			stdin,
			cwd: join(ctx.cwd, options.cwd ?? '.'),
			env: credentials,
			missing: 'bunx not found, so wrangler cannot run.',
		});
	const host: Host = {
		where: `the ${options.workerEnv ? `${options.workerEnv} ` : ''}Worker`,
		syncsEverything: false,
		refuses: () => null,
		existing: () => {
			// Wrangler can print a banner before its JSON.
			const output = wrangler(['secret', 'list', '--format', 'json']);
			const start = output.indexOf('[');
			if (start === -1) return new Set();
			return new Set((JSON.parse(output.slice(start)) as { name: string }[]).map(secret => secret.name));
		},
		set: values => {
			wrangler(['secret', 'bulk'], JSON.stringify(Object.fromEntries(values)));
		},
	};
	sync(ctx, environment, host, source, options);
}
