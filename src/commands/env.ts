import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { EnvManagerError } from '../errors';
import { collectFilePayload } from '../file-sync';
import { writeManagedFile } from '../files';
import { DEFAULT_ENVIRONMENT, ensureHeader, validateEnvironmentName } from '../metadata';
import { parseEnvValues, serializeEnvValues, type EnvValues } from '../parser';
import { loadProject, type CommandContext } from '../project';
import {
	canonicalSchema,
	environmentNames,
	readProject,
	requireEnvironment,
	requireProject,
	writeProject,
} from '../store';
import { storageLabel } from '../storage';
import { assertValid } from '../validator';
import { readSelection, readValues, writeSelection } from '../values';
import { pullEnvironment } from './down';

// Outside local mode the switch pulls the environment like `down`, so the values file
// never holds one environment's values under another's label. A missing environment is
// seeded from the current values on the next `up`; the marker records that choice.
export async function envSetCommand(
	ctx: CommandContext,
	environment: string,
	options: { local?: boolean } = {},
): Promise<void> {
	validateEnvironmentName(environment);
	const project = await loadProject(ctx);
	const selection = await readSelection(project.root, project.values);
	const loadedFrom = selection.loadedFrom ?? selection.environment;

	if (options.local) {
		await writeSelection(project.root, project.values, environment, loadedFrom);
		console.log(`Set default environment to ${environment}`);
		if (loadedFrom !== environment) {
			console.warn(
				`Warning: local mode cannot load "${environment}"; the values file still holds "${loadedFrom}" values. Run "env-manager down --no-local" to load them.`,
			);
		}
		return;
	}

	const secret = await readProject(ctx.project);
	if (secret && Object.hasOwn(secret.environments, environment)) {
		await pullEnvironment(await loadProject(ctx, secret.schema), environment, secret.environments[environment]);
		console.log(`Set default environment to ${environment} and downloaded ${ctx.project}/${environment}`);
		return;
	}

	await writeSelection(project.root, project.values, environment, environment);
	console.log(`Set default environment to ${environment}`);
	console.warn(
		`Environment "${environment}" does not exist in ${storageLabel()} yet. The current values (from "${loadedFrom}") will seed it on the next "env-manager up".`,
	);
}

export async function envListCommand(ctx: CommandContext): Promise<void> {
	const secret = await requireProject(ctx.project);
	const environments = environmentNames(secret);
	if (environments.length === 0) {
		console.log(`No environments found for project "${ctx.project}".`);
		return;
	}
	const project = existsSync(join(ctx.cwd, '.env')) ? await loadProject(ctx) : null;
	const current = project ? (await readSelection(project.root, project.values)).environment : DEFAULT_ENVIRONMENT;
	console.log('Environments:');
	for (const environment of environments) {
		console.log(`  ${environment}${environment === current ? ' (default)' : ''}`);
	}
}

export async function envRmCommand(ctx: CommandContext, environment: string): Promise<void> {
	const secret = await requireProject(ctx.project);
	requireEnvironment(secret, ctx.project, environment);
	const { [environment]: _removed, ...environments } = secret.environments;
	await writeProject(ctx.project, { schema: secret.schema, environments });
	console.log(`Removed environment ${environment} from project "${ctx.project}"`);
}

export function parseAssignments(assignments: string[], declared: Map<string, { type: string }>): EnvValues {
	const values: EnvValues = {};
	const problems: string[] = [];
	for (const assignment of assignments) {
		const separator = assignment.indexOf('=');
		const name = separator > 0 ? assignment.slice(0, separator).trim() : '';
		if (!name) {
			problems.push(`"${assignment}" is not NAME=VALUE`);
			continue;
		}
		const entry = declared.get(name);
		if (!entry) problems.push(`${name} is not declared in .env`);
		else if (entry.type === 'file') problems.push(`${name} is a file; point the values file at it instead`);
		else if (Object.hasOwn(values, name)) problems.push(`${name} is set twice`);
		else values[name] = assignment.slice(separator + 1);
	}
	if (problems.length)
		throw new EnvManagerError(`Cannot apply --set:\n${problems.map(problem => `  ${problem}`).join('\n')}`);
	return values;
}

// Creating an environment never touches the values file or the selection, so a checkout keeps running on the
// environment it had while a new one, such as prod, is seeded from it.
export async function envCreateCommand(
	ctx: CommandContext,
	environment: string,
	options: { from?: string; set?: string[] } = {},
): Promise<void> {
	validateEnvironmentName(environment);
	const project = await loadProject(ctx);
	const existing = await readProject(project.name);
	if (existing && Object.hasOwn(existing.environments, environment))
		throw new EnvManagerError(
			`Environment "${environment}" already exists in ${project.name}. Run "env-manager env set ${environment}", edit the values file, then "env-manager up".`,
		);
	const content = ensureHeader(project.content, project.name);
	if (existing && canonicalSchema(content) !== existing.schema)
		throw new EnvManagerError(
			`.env differs from the schema stored for ${project.name}. Run "env-manager up" first, so "${environment}" is created against the schema .env declares.`,
		);
	const schema = project.config.schema;
	const overrides = parseAssignments(options.set ?? [], new Map(schema.map(entry => [entry.name, entry])));

	let values: EnvValues;
	let files: Record<string, string>;
	let origin: string;
	if (options.from) {
		validateEnvironmentName(options.from);
		if (!existing)
			throw new EnvManagerError(`${project.name} is not in ${storageLabel()} yet, so it has no "${options.from}".`);
		const source = requireEnvironment(existing, project.name, options.from);
		values = { ...parseEnvValues(source.values), ...overrides };
		files = source.files ?? {};
		origin = `${project.name}/${options.from}`;
	} else {
		const selection = await readSelection(project.root, project.values);
		values = { ...(await readValues(project.root, project.values)), ...overrides };
		files = await collectFilePayload(schema, values, project.root);
		origin = `the values file (${selection.loadedFrom ?? selection.environment})`;
	}
	assertValid(schema, values);

	await writeProject(project.name, {
		schema: existing?.schema ?? content,
		environments: {
			...existing?.environments,
			[environment]: {
				values: serializeEnvValues(values),
				syncDate: new Date().toISOString(),
				files: Object.keys(files).length > 0 ? files : undefined,
			},
		},
	});
	if (!existing) await writeManagedFile(project.envPath, content);
	const changed = Object.keys(overrides);
	console.log(
		`Created ${project.name}/${environment} in ${storageLabel()} from ${origin}${changed.length ? `, setting ${changed.join(', ')}` : ''}`,
	);
}
