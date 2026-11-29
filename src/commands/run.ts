import { callerEnv } from '../env-loader';
import { EnvManagerError } from '../errors';
import { validateEnvironmentName } from '../metadata';
import { readLocalValues } from '../outputs';
import { parseEnvValues, type EnvValues } from '../parser';
import { loadProject, type CommandContext } from '../project';
import { requireEnvironment, requireProject } from '../store';

export interface RunOptions {
	environment?: string;
	only?: string[];
	prefix?: string;
}

// The names are everything .env declares, annotated or not, plus anything else the values hold, which is
// what loading .env and then the values file would give. A name the command is not given is passed
// empty instead of left out. The checkout's .env.local usually holds another environment's value for
// it, which env-manager has inherited from Bun and which a Bun command would load again, and an empty
// variable is the one thing that stops both.
export function commandEnvironment(
	base: NodeJS.ProcessEnv,
	defaults: EnvValues,
	values: EnvValues,
	options: { only?: string[]; prefix?: string; origin: string },
): Record<string, string> {
	const names = [...new Set([...Object.keys(defaults), ...Object.keys(values)])];
	const effective = (name: string) => values[name] || defaults[name] || '';
	const only = options.only
		?.flatMap(part => part.split(','))
		.map(name => name.trim())
		.filter(Boolean);
	const problems: string[] = [];
	for (const name of only ?? []) {
		if (!names.includes(name)) problems.push(`${name} is not declared in .env`);
		else if (!effective(name)) problems.push(`${name} has no value in ${options.origin}`);
	}
	if (problems.length)
		throw new EnvManagerError(`Cannot run the command:\n${problems.map(problem => `  ${problem}`).join('\n')}`);

	const env: Record<string, string> = {};
	for (const [name, value] of Object.entries(base)) {
		if (value !== undefined) env[name] = value;
	}
	for (const name of names) {
		const value = !only || only.includes(name) ? effective(name) : '';
		if (!options.prefix) env[name] = value;
		else if (value) env[`${options.prefix}${name}`] = value;
	}
	return env;
}

async function resolveValues(ctx: CommandContext, environment: string | undefined) {
	if (environment) {
		validateEnvironmentName(environment);
		const secret = await requireProject(ctx.project);
		return {
			defaults: parseEnvValues(secret.schema),
			values: parseEnvValues(requireEnvironment(secret, ctx.project, environment).values),
			origin: `${ctx.project}/${environment}`,
		};
	}
	const project = await loadProject(ctx);
	return {
		defaults: parseEnvValues(project.content),
		values: await readLocalValues(project),
		origin: project.values.path,
	};
}

export async function runCommand(ctx: CommandContext, command: string[], options: RunOptions = {}): Promise<void> {
	if (!command.length) throw new EnvManagerError('Usage: env-manager run [--env <environment>] -- <command>');
	const { defaults, values, origin } = await resolveValues(ctx, options.environment);
	const env = commandEnvironment(callerEnv(), defaults, values, { only: options.only, prefix: options.prefix, origin });
	let child;
	try {
		child = Bun.spawn(command, { env, stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' });
	} catch {
		throw new EnvManagerError(`Command not found: ${command[0]}`);
	}
	// A supervisor that stops env-manager means to stop the command, which would otherwise be orphaned.
	for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => child.kill(signal));
	process.exitCode = await child.exited;
}

// The same values `run` would pass, for a script that picks its environment while it runs.
export async function valuesCommand(
	ctx: CommandContext,
	options: { environment?: string; only?: string[] } = {},
): Promise<void> {
	const { defaults, values, origin } = await resolveValues(ctx, options.environment);
	const env = commandEnvironment({}, defaults, values, { only: options.only, origin });
	console.log(JSON.stringify(Object.fromEntries(Object.entries(env).filter(([, value]) => value !== '')), null, 2));
}
