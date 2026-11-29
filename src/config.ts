import { isAbsolute, join, normalize } from 'node:path';
import { configError } from './errors';
import { FORMATS, isOutputFormat, OUTPUT_FORMATS, type OutputFormat } from './formats';
import {
	formatDirective,
	formatHeader,
	isDirectiveLine,
	parseDirective,
	parseHeader,
	upsertDirective,
} from './metadata';
import {
	ENV_NAME_PATTERN,
	formatSchemaComment,
	parseEnvFile,
	parseEnvLine,
	parseSchemaComment,
	type EnvVarSchema,
	type ParsedEnvFile,
} from './parser';
import { READERS } from './readers';
import { isStorageKind, STORAGE_KINDS, type StorageKind } from './storage';
import { validateValue } from './validator';

export type Target = {
	name: string;
	format: OutputFormat;
	path: string;
	generate?: string;
	line: number;
};
export const SYNC_HOSTS = ['github', 'cloudflare'] as const;
export type SyncHost = (typeof SYNC_HOSTS)[number];
// `only` names must hold a value when synced; `optional` ones, written with a trailing "?", are skipped when unset.
export type SyncSelection = { only: string[]; optional: string[] };

const SYNC_NAME = new RegExp(`^(${ENV_NAME_PATTERN.source})(\\?)?$`, 'i');

function parseSyncSelection(value: string): SyncSelection | null {
	const selection: SyncSelection = { only: [], optional: [] };
	for (const part of value.split(',')) {
		const match = part.trim().match(SYNC_NAME);
		if (!match) return null;
		(match[2] ? selection.optional : selection.only).push(match[1]);
	}
	return selection;
}

function formatSyncSelection(selection: SyncSelection): string {
	return [...selection.only, ...selection.optional.map(name => `${name}?`)].join(',');
}

// Lenient on purpose: sync reads the stored schema, which a stricter parse of old projects could reject.
export function readSyncSelection(content: string, host: SyncHost): SyncSelection | null {
	for (const line of content.split('\n')) {
		const directive = parseDirective(line);
		if (directive?.field === `sync.${host}`) return parseSyncSelection(directive.value);
	}
	return null;
}

export type RootConfig = ParsedEnvFile & {
	local?: boolean;
	storage?: StorageKind;
	sync: Partial<Record<SyncHost, SyncSelection>>;
	format?: OutputFormat;
	path?: string;
	generate?: string;
	targets: Target[];
	scopes: Map<string, string[]>;
	modern: boolean;
	metadata: Map<number, string>;
};

const SETTINGS = {
	local: 'local',
	storage: 'storage',
	format: 'format',
	path: 'path',
	generate: 'generate',
	'values.format': 'format',
	'values.path': 'path',
	ts: 'generate',
} as const;
type SettingField = keyof typeof SETTINGS;
type SettingKey = (typeof SETTINGS)[SettingField];

export const SETTING_FIELDS = Object.keys(SETTINGS) as SettingField[];

export function isSettingField(field: string): field is SettingField {
	return Object.hasOwn(SETTINGS, field);
}

export function settingKey(field: SettingField): SettingKey {
	return SETTINGS[field];
}

export function relativeOutput(value: string, file: string, line: number): string {
	if (
		!value ||
		isAbsolute(value) ||
		value.includes('\\') ||
		/[\r\n]/.test(value) ||
		value.includes('\0') ||
		value.split('/').includes('..')
	) {
		configError(file, line, `Path "${value}" must be relative and stay inside its directory.`);
	}
	const path = normalize(value);
	if (path === '.') configError(file, line, 'Output path must name a file.');
	return path;
}

export function parseRootConfig(content: string, file = '.env', strict = false): RootConfig {
	const lines = content.split('\n');
	const settings = new Map<SettingKey, { field: SettingField; value: string; line: number }>();
	const targets: Target[] = [];
	const metadata = new Map<number, string>();
	const selections: { names: string[]; line: number }[] = [];
	const names = new Map<string, number>();
	const sync = new Map<SyncHost, { selection: SyncSelection; line: number }>();
	let projectSeen = false;

	for (const [index, raw] of lines.entries()) {
		const line = index + 1;
		const text = raw.trim();
		if (!isDirectiveLine(text)) continue;
		const header = parseHeader(text);
		if (header) {
			if (projectSeen) configError(file, line, 'Duplicate project header.');
			projectSeen = true;
			metadata.set(line, formatHeader('#', header.project, null));
			continue;
		}
		const directive = parseDirective(text);
		if (!directive?.field || directive.prefix !== '#') configError(file, line, 'Malformed env-manager directive.');
		const { field, value } = directive;
		if (field === 'target') {
			const [name, ...fields] = value.split(/\s+/);
			if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(name))
				configError(file, line, `Invalid target directory "${name}".`);
			if (name === 'none')
				configError(file, line, 'A target cannot be named none, which targets: none uses to select no target.');
			if (targets.some(t => t.name === name)) configError(file, line, `Duplicate target "${name}".`);
			const options = new Map<string, string>();
			for (const part of fields) {
				const pair = part.match(/^(format|path|generate)=(.+)$/);
				if (!pair) configError(file, line, `Unknown or malformed target field "${part}". Use format, path, generate.`);
				if (options.has(pair[1])) configError(file, line, `Duplicate target field "${pair[1]}".`);
				options.set(pair[1], pair[2]);
			}
			const format = options.get('format');
			if (!isOutputFormat(format))
				configError(file, line, `Target "${name}" needs ${OUTPUT_FORMATS.map(f => `format=${f}`).join(' or ')}.`);
			const path = relativeOutput(options.get('path') ?? FORMATS[format].defaultPath, file, line);
			const readerPath = options.get('generate') ?? READERS[format].defaultPath;
			const generate =
				readerPath === null || readerPath === 'none' ? undefined : relativeOutput(readerPath, file, line);
			targets.push({ name, format, path, generate, line });
			metadata.set(
				line,
				formatDirective(
					'#',
					'target',
					`${name} format=${format}${options.has('path') ? ` path=${path}` : ''}${options.has('generate') ? ` generate=${generate}` : ''}`,
				),
			);
		} else if (field === 'targets') {
			const selection = value.trim() === 'none' ? [] : value.split(',').map(n => n.trim());
			if (selection.some(n => !n))
				configError(file, line, 'Empty target selection. Use targets: *, target names, or none.');
			if (selection.includes('none')) configError(file, line, 'none must be the entire selection.');
			if (new Set(selection).size !== selection.length) configError(file, line, 'Repeated target in selection.');
			if (selection.includes('*') && selection.length !== 1) configError(file, line, '* must be the entire selection.');
			selections.push({ names: selection, line });
			metadata.set(line, formatDirective('#', 'targets', selection.length ? selection.join(',') : 'none'));
		} else if (field === 'env') {
			configError(
				file,
				line,
				'The env directive belongs in .env.local, not the tracked .env. Run any other env-manager command to move it.',
			);
		} else if (field.startsWith('sync.')) {
			const host = field.slice('sync.'.length) as SyncHost;
			if (!SYNC_HOSTS.includes(host))
				configError(file, line, `Unknown sync host "${host}". Use ${SYNC_HOSTS.map(h => `sync.${h}`).join(' or ')}.`);
			if (sync.has(host)) configError(file, line, `Duplicate "${field}" selection.`);
			const selection = parseSyncSelection(value);
			if (!selection)
				configError(file, line, `${field} takes variable names separated by commas; end an optional one with "?".`);
			const listed = [...selection.only, ...selection.optional];
			if (new Set(listed).size !== listed.length) configError(file, line, `Repeated variable in ${field}.`);
			sync.set(host, { selection, line });
			metadata.set(line, formatDirective('#', field, formatSyncSelection(selection)));
		} else {
			if (!isSettingField(field)) configError(file, line, `Unknown env-manager field "${field}".`);
			const key = SETTINGS[field];
			if (settings.has(key)) configError(file, line, `Duplicate or conflicting "${key}" setting.`);
			if (key === 'local' && value !== 'true' && value !== 'false')
				configError(file, line, 'local must be true or false.');
			if (key === 'storage' && !isStorageKind(value))
				configError(file, line, `storage must be ${STORAGE_KINDS.join(' or ')}.`);
			if (key === 'format' && !isOutputFormat(value))
				configError(file, line, `format must be ${OUTPUT_FORMATS.join(' or ')}.`);
			if (key === 'path' || (key === 'generate' && value !== 'none')) relativeOutput(value, file, line);
			settings.set(key, { field, value, line });
			metadata.set(line, formatDirective('#', field, value));
		}
	}
	const multi = targets.length > 0;
	const modern =
		multi || [...settings.values()].some(s => s.field === 'format' || s.field === 'path' || s.field === 'generate');
	if (multi && (['format', 'path', 'generate'] as const).some(k => settings.has(k)))
		configError(file, 1, 'Target declarations cannot be mixed with single-project output settings.');
	if (!multi && selections.length)
		configError(file, selections[0].line, 'Declare targets before using target selections.');
	const format = settings.get('format')?.value;
	const selected = new Set<string>();
	for (const selection of selections) {
		if (selection.names[0] === '*') selection.names = targets.map(t => t.name);
		for (const name of selection.names) {
			if (!targets.some(t => t.name === name))
				configError(file, selection.line, `Unknown target "${name}". Declare it with target: ${name} format=ts.`);
			selected.add(name);
		}
	}
	for (const target of targets) {
		if (!selected.has(target.name))
			configError(
				file,
				target.line,
				`Target "${target.name}" is never selected. Add a targets: ${target.name} section (it may be empty).`,
			);
	}
	const scopes = new Map<string, string[]>();
	let scope: string[] | undefined;
	for (const [index, raw] of lines.entries()) {
		const line = index + 1;
		const selection = selections.find(s => s.line === line);
		if (selection) scope = selection.names;
		const text = raw.trimStart();
		const variable = parseEnvLine(text);
		if (variable) {
			if (names.has(variable.name))
				configError(file, line, `Duplicate variable "${variable.name}". Define it once and select shared targets.`);
			names.set(variable.name, line);
			if (multi && !scope) configError(file, line, `Select targets before defining ${variable.name}.`);
			if (scope) scopes.set(variable.name, scope);
		} else if (text.trim() && !text.startsWith('#')) {
			configError(file, line, 'Expected an environment variable assignment or comment.');
		}
		const comment = variable?.inlineComment ?? (text.startsWith('#') ? text : null);
		if (comment && /^#\s*\{/.test(comment)) {
			try {
				if (!parseSchemaComment(comment)) configError(file, line, 'Malformed schema annotation.');
			} catch (error) {
				configError(file, line, error instanceof Error ? error.message : String(error));
			}
		}
	}
	const parsed = parseEnvFile(content);
	for (const [host, { selection, line }] of sync) {
		for (const name of [...selection.only, ...selection.optional]) {
			if (!names.has(name)) configError(file, line, `sync.${host} names ${name}, which .env does not declare.`);
		}
	}
	if (strict || modern) {
		for (const [name, line] of names) {
			if (!parsed.schema.some(s => s.name === name)) {
				configError(file, line, `Variable ${name} needs a type annotation, for example # {string}.`);
			}
		}
	}
	for (const entry of parsed.schema) {
		const min = entry.validators.find(v => v.kind === 'min');
		const max = entry.validators.find(v => v.kind === 'max');
		if (min && max && min.value > max.value)
			configError(file, entry.lineNumber, `min() exceeds max() for ${entry.name}.`);
		const error = entry.defaultValue ? validateValue(entry, entry.defaultValue) : null;
		if (error) configError(file, entry.lineNumber, `Invalid default for ${entry.name}: ${error}`);
	}
	const setting = (key: SettingKey) => settings.get(key)?.value;
	return {
		...parsed,
		local: settings.has('local') ? setting('local') === 'true' : undefined,
		storage: setting('storage') as StorageKind | undefined,
		sync: Object.fromEntries([...sync].map(([host, { selection }]) => [host, selection])),
		format: format as OutputFormat | undefined,
		path: setting('path'),
		generate: setting('generate'),
		targets,
		scopes,
		modern,
		metadata,
	};
}

export function targetPaths(
	root: string,
	target: Target,
): { directory: string; values: string; reader: string | null } {
	const directory = join(root, target.name);
	return {
		directory,
		values: join(directory, target.path),
		reader: target.generate ? join(directory, target.generate) : null,
	};
}

export function schemaForTarget(config: RootConfig, name: string): EnvVarSchema[] {
	return config.schema.filter(s => config.scopes.get(s.name)?.includes(name));
}

export function upsertSetting(content: string, field: SettingField, value: string): string {
	const aliases = SETTING_FIELDS.filter(alias => SETTINGS[alias] === SETTINGS[field]);
	return upsertDirective(content, aliases, formatDirective('#', field, value));
}

export function formatRootConfig(content: string, file: string): string {
	const config = parseRootConfig(content, file);
	return (
		content
			.split('\n')
			.map((raw, index) => {
				if (config.metadata.has(index + 1)) return config.metadata.get(index + 1)!;
				const text = raw.trimStart();
				const variable = parseEnvLine(text);
				if (variable) {
					const comment = variable.inlineComment;
					const schema = comment ? parseSchemaComment(comment) : null;
					return `${variable.name}=${variable.rawValue}${comment ? ` ${schema ? formatSchemaComment(schema) : comment.trimEnd()}` : ''}`;
				}
				const schema = parseSchemaComment(text);
				return schema ? formatSchemaComment(schema) : raw;
			})
			.join('\n')
			.trimEnd() + '\n'
	);
}
