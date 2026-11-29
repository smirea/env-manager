import { join } from 'node:path';
import { isSettingField, SETTING_FIELDS, settingKey, upsertSetting } from '../config';
import { EnvManagerError } from '../errors';
import { writeManagedFile } from '../files';
import { loadProject, parseProjectConfig, readEnvFile, type CommandContext } from '../project';
import {
	checkStorageCredentials,
	DEFAULT_STORAGE,
	isStorageKind,
	selectStorage,
	STORAGE_KINDS,
	storageLabel,
} from '../storage';
import { environmentNames, readProject, writeProject } from '../store';

// The old copy is left in place: deleting it cannot be undone, and it is the only backup while
// other checkouts still carry the old directive.
async function setStorage(ctx: CommandContext, content: string, value: string, local: boolean): Promise<void> {
	if (!isStorageKind(value)) throw new EnvManagerError(`storage must be ${STORAGE_KINDS.join(' or ')}.`);
	const from = parseProjectConfig(ctx, content).storage ?? DEFAULT_STORAGE;
	const updated = upsertSetting(content, 'storage', value);
	parseProjectConfig(ctx, updated);
	const envPath = join(ctx.cwd, '.env');
	if (local || from === value) {
		await writeManagedFile(envPath, updated);
		console.log(`Set storage to ${value}`);
		if (local && from !== value)
			console.warn(
				`Warning: local mode moved nothing. Run "env-manager set storage ${value} --no-local" to move the stored environments.`,
			);
		return;
	}
	await checkStorageCredentials(from);
	await checkStorageCredentials(value);
	selectStorage(from);
	const stored = await readProject(ctx.project);
	selectStorage(value);
	if (stored) {
		if (await readProject(ctx.project)) {
			throw new EnvManagerError(
				`Project "${ctx.project}" already exists in ${storageLabel(value)}. Delete that copy with "env-manager rm ${ctx.project} --storage ${value}" first.`,
			);
		}
		await writeProject(ctx.project, {
			schema: upsertSetting(stored.schema, 'storage', value),
			environments: stored.environments,
		});
	}
	await writeManagedFile(envPath, updated);
	if (!stored) {
		console.log(`Set storage to ${value}. Nothing was stored in ${storageLabel(from)} for "${ctx.project}".`);
		return;
	}
	console.log(
		`Moved ${ctx.project} (${environmentNames(stored).join(', ')}) from ${storageLabel(from)} to ${storageLabel(value)}.`,
	);
	console.log(
		`The copy in ${storageLabel(from)} was left in place. Delete it with "env-manager rm ${ctx.project} --storage ${from}".`,
	);
}

export async function setCommand(
	ctx: CommandContext,
	field: string,
	value: string,
	options: { local?: boolean } = {},
): Promise<void> {
	if (!isSettingField(field)) {
		throw new EnvManagerError(`Unknown field "${field}". Supported fields: ${SETTING_FIELDS.join(', ')}`);
	}
	const content = await readEnvFile(ctx);
	if (settingKey(field) === 'storage') return setStorage(ctx, content, value, options.local === true);
	const key = parseProjectConfig(ctx, content).modern ? settingKey(field) : field;
	const updated = upsertSetting(content, key, value);
	if (settingKey(field) === 'local') parseProjectConfig(ctx, updated);
	else await loadProject(ctx, updated);
	await writeManagedFile(join(ctx.cwd, '.env'), updated);
	console.log(`Set ${key} to ${value}`);
}
