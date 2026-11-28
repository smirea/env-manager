import { relativeOutput, upsertSetting } from '../config';
import { configError } from '../errors';
import { writeManagedFile } from '../files';
import { validateEnvironmentName } from '../metadata';
import { assertTarget, checkOutputs, materialize, renderEnvironment, type OutputCheck } from '../outputs';
import { parseEnvValues } from '../parser';
import { READERS } from '../readers';
import { loadProject, type CommandContext } from '../project';
import { requireEnvironment, requireProject } from '../store';
import { readSelection } from '../values';

export async function generateCommand(
	ctx: CommandContext,
	outputPath?: string,
	options: { force?: boolean; target?: string; check?: boolean } = {},
): Promise<void> {
	let project = await loadProject(ctx);
	const { config, envPath } = project;
	const original = project.content;
	let content = original;
	if (!config.targets.length) {
		if (options.target) configError(envPath, 1, '--target requires target declarations.');
		if (outputPath) relativeOutput(outputPath, envPath, 1);
		if (outputPath && config.generate && outputPath !== config.generate && !options.force)
			configError(
				envPath,
				1,
				`.env has ts path "${config.generate}" but "${outputPath}" was given. Pass --force to overwrite.`,
			);
		if (!config.schema.length) configError(envPath, 1, 'No schema found in .env. Add schema comments like: # {string}');
		const { format } = project.values;
		const reader = outputPath ?? config.generate ?? (config.modern ? null : READERS[format].defaultPath);
		if (reader) content = upsertSetting(content, config.modern || format !== 'ts' ? 'generate' : 'ts', reader);
	} else if (outputPath) {
		if (!options.target) configError(envPath, 1, 'Use --target <name> with a positional reader path in a monorepo.');
		const target = config.targets.find(t => t.name === options.target);
		if (!target) configError(envPath, 1, `Unknown target "${options.target}".`);
		const path = relativeOutput(outputPath, envPath, target.line);
		if (target.generate && path !== target.generate && !options.force)
			configError(envPath, target.line, 'Pass --force to overwrite the target generation path.');
		const lines = content.split('\n');
		lines[target.line - 1] = `${lines[target.line - 1].replace(/\s+generate=\S+/, '')} generate=${path}`;
		content = lines.join('\n');
	}
	if (content !== project.content) project = await loadProject(ctx, content);
	if (options.check) {
		return reportCheck(await checkOutputs(project, { target: options.target }), content !== original);
	}
	const { environment, loadedFrom } = await readSelection(project.root, project.values);
	if (loadedFrom && loadedFrom !== environment) {
		console.warn(
			`Warning: generating "${environment}" outputs from values loaded for "${loadedFrom}". Run "env-manager down" to load ${environment}.`,
		);
	}
	await materialize(project, { target: options.target });
	await writeManagedFile(envPath, content);
}

const SHOWN_CHANGES = 8;

function reportCheck(checks: OutputCheck[], envChanged: boolean): void {
	const outdated = checks.filter(c => c.status !== 'current');
	if (!outdated.length && !envChanged) {
		console.log(`All ${checks.length} generated files are up to date.`);
		return;
	}
	const lines = [
		`${outdated.length + (envChanged ? 1 : 0)} of ${checks.length + (envChanged ? 1 : 0)} files are out of date:`,
	];
	if (envChanged) lines.push('  stale    .env', '             + records the reader path');
	for (const check of outdated) {
		lines.push(`  ${check.status.padEnd(8)} ${check.key} (${check.kind})`);
		const changes = check.status === 'stale' && !check.changes.length ? ['content differs'] : check.changes;
		for (const change of changes.slice(0, SHOWN_CHANGES)) lines.push(`             ${change}`);
		if (changes.length > SHOWN_CHANGES) lines.push(`             … ${changes.length - SHOWN_CHANGES} more`);
	}
	lines.push('Run env-manager generate to update them.');
	console.error(lines.join('\n'));
	process.exitCode = 1;
}

export async function generateFromEnvironment(
	ctx: CommandContext,
	environment: string,
	options: { target?: string } = {},
): Promise<void> {
	validateEnvironmentName(environment);
	const project = await loadProject(ctx);
	if (!project.config.targets.length)
		configError(
			project.envPath,
			1,
			'--env needs target declarations: in a single-project setup the values file is the source. Use env-manager env set <env>.',
		);
	assertTarget(project, options.target);
	const secret = await requireProject(ctx.project);
	const payload = requireEnvironment(secret, ctx.project, environment);
	await renderEnvironment(project, environment, parseEnvValues(payload.values), options);
}
