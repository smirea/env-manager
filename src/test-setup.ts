import { mock } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SecretPayload } from './store';

// Git hooks export GIT_DIR/GIT_INDEX_FILE; inherited by the git calls in tests, they redirect
// `git init`/`git config` on temp repos into the repo running the hook.
for (const name of Object.keys(process.env)) {
	if (name.startsWith('GIT_')) delete process.env[name];
}

// Preloaded, so no test can reach AWS or R2: every secret lives in these maps.
export const secrets = new Map<string, SecretPayload>();
export const r2Secrets = new Map<string, SecretPayload>();
export const puts: SecretPayload[] = [];

function memoryAdapter(store: Map<string, SecretPayload>) {
	return () => ({
		getSecret: async (name: string) => structuredClone(store.get(name) ?? null),
		putSecret: async (name: string, payload: SecretPayload) => {
			puts.push(payload);
			store.set(name, structuredClone(payload));
		},
		deleteSecret: async (name: string) => store.delete(name),
		listSecrets: async (prefix: string) => [...store.keys()].filter(name => name.startsWith(prefix)),
	});
}

mock.module('./aws', () => ({ checkAwsCredentials: async () => {}, createAwsAdapter: memoryAdapter(secrets) }));
mock.module('./r2', () => ({ checkR2Credentials: async () => {}, createR2Adapter: memoryAdapter(r2Secrets) }));

export async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
	const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'env-manager-test-')));
	try {
		return await fn(dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
