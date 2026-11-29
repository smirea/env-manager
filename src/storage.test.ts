import { afterEach, describe, expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setCommand } from './commands/set';
import { resolveStorage, selectStorage } from './storage';
import { r2Secrets, secrets, withTempDir } from './test-setup';

const ENVIRONMENTS = {
	dev: { values: "TOKEN='dev'", syncDate: '2026-01-01T00:00:00Z' },
	prod: { values: "TOKEN='prod'", syncDate: '2026-01-02T00:00:00Z', files: { CERT: 'pem' } },
};

const resolve = (named: boolean, flag: 'aws' | 'r2' | undefined, declared: 'aws' | 'r2' | null) =>
	resolveStorage({ command: 'up', named, flag, declared });

describe('storage', () => {
	afterEach(() => {
		selectStorage('aws');
		secrets.delete('env-manager/mover');
		r2Secrets.delete('env-manager/mover');
	});

	test('a .env decides its own storage, and --storage only reaches a project that has no .env here or is merely named', () => {
		expect(resolve(false, undefined, null)).toBe('aws');
		expect(resolve(false, 'r2', null)).toBe('r2');
		expect(resolve(false, undefined, 'r2')).toBe('r2');
		expect(resolve(false, 'r2', 'r2')).toBe('r2');
		expect(() => resolve(false, 'aws', 'r2')).toThrow('conflicts with .env');
		expect(resolve(true, 'aws', 'r2')).toBe('aws');
	});

	test('set storage copies every stored environment to the new storage, records it in both schemas, and leaves the old copy', async () => {
		await withTempDir(async dir => {
			const schema = '# env-manager: mover\n\nTOKEN= # {string}\nCERT= # {optional file}\n';
			await writeFile(path.join(dir, 'package.json'), '{}\n');
			await writeFile(path.join(dir, '.env'), schema);
			secrets.set('env-manager/mover', { schema, environments: structuredClone(ENVIRONMENTS) });

			await setCommand({ project: 'mover', cwd: dir }, 'storage', 'r2');

			const moved = r2Secrets.get('env-manager/mover')!;
			expect(moved.environments).toEqual(ENVIRONMENTS);
			expect(moved.schema).toContain('# env-manager storage: r2');
			expect(await readFile(path.join(dir, '.env'), 'utf8')).toContain('# env-manager storage: r2');
			expect(secrets.get('env-manager/mover')?.environments).toEqual(ENVIRONMENTS);
		});
	});

	test('set storage refuses to overwrite a project the new storage already holds', async () => {
		await withTempDir(async dir => {
			const schema = '# env-manager: mover\n\nTOKEN= # {string}\n';
			await writeFile(path.join(dir, 'package.json'), '{}\n');
			await writeFile(path.join(dir, '.env'), schema);
			secrets.set('env-manager/mover', { schema, environments: structuredClone(ENVIRONMENTS) });
			const kept = { schema, environments: { dev: { values: "TOKEN='other'", syncDate: '2026-02-01T00:00:00Z' } } };
			r2Secrets.set('env-manager/mover', structuredClone(kept));

			await expect(setCommand({ project: 'mover', cwd: dir }, 'storage', 'r2')).rejects.toThrow('already exists');
			expect(r2Secrets.get('env-manager/mover')).toEqual(kept);
			expect(await readFile(path.join(dir, '.env'), 'utf8')).toBe(schema);
		});
	});
});
