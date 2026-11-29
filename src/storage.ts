import { checkAwsCredentials, createAwsAdapter } from './aws';
import { EnvManagerError } from './errors';
import { checkR2Credentials, createR2Adapter } from './r2';

export interface StorageAdapter {
	getSecret(name: string): Promise<unknown>;
	putSecret(name: string, payload: unknown): Promise<void>;
	deleteSecret(name: string): Promise<boolean>;
	listSecrets(prefix: string): Promise<string[]>;
}

const STORAGES = {
	aws: { label: 'AWS Secrets Manager', create: createAwsAdapter, check: checkAwsCredentials },
	r2: { label: 'Cloudflare R2', create: createR2Adapter, check: checkR2Credentials },
} satisfies Record<string, { label: string; create: () => StorageAdapter; check: () => Promise<void> }>;

export type StorageKind = keyof typeof STORAGES;
export const STORAGE_KINDS = Object.keys(STORAGES) as StorageKind[];
// A .env without a storage directive predates the directive, so it always means AWS.
export const DEFAULT_STORAGE: StorageKind = 'aws';

export function isStorageKind(value: string | undefined): value is StorageKind {
	return value !== undefined && Object.hasOwn(STORAGES, value);
}

// A .env decides where its own project lives, so a command that works on that project refuses a
// different --storage. A command that only names a project may look elsewhere, which is how the copy
// a move leaves behind stays reachable. `declared` is null when no .env here belongs to the project.
export function resolveStorage(input: {
	command: string;
	named: boolean;
	flag: StorageKind | undefined;
	declared: StorageKind | null;
}): StorageKind {
	const { command, named, flag, declared } = input;
	if (declared === null || flag === undefined || flag === declared || named) return flag ?? declared ?? DEFAULT_STORAGE;
	throw new EnvManagerError(
		`${command}: --storage ${flag} conflicts with .env, which stores this project in ${declared}. Run "env-manager set storage ${flag}" to move it.`,
	);
}

let selected: StorageKind = DEFAULT_STORAGE;
const adapters = new Map<StorageKind, StorageAdapter>();

export function selectStorage(kind: StorageKind): void {
	selected = kind;
}

export function selectedStorage(): StorageKind {
	return selected;
}

export function storageLabel(kind: StorageKind = selected): string {
	return STORAGES[kind].label;
}

export function storage(): StorageAdapter {
	let adapter = adapters.get(selected);
	if (!adapter) {
		adapter = STORAGES[selected].create();
		adapters.set(selected, adapter);
	}
	return adapter;
}

export function checkStorageCredentials(kind: StorageKind = selected): Promise<void> {
	return STORAGES[kind].check();
}
