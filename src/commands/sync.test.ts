import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { secrets } from '../test-setup';
import { syncCloudflareCommand, syncGithubCommand } from './sync';

const SCHEMA = [
	'# env-manager: demo',
	'',
	'API_URL=http://127.0.0.1:3000 # {url}',
	'API_TOKEN= # {string}',
	'SENTRY_DSN= # {optional string}',
	'GITHUB_TOKEN= # {optional string}',
	'SIGNING_KEY= # {optional file}',
	'CLOUDFLARE_API_TOKEN= # {optional string}',
	'CLOUDFLARE_ACCOUNT_ID= # {optional string}',
	'',
].join('\n');

// Records every `gh secret set` as name, repo and the value it received on stdin.
const FAKE_GH = `#!/bin/sh
if [ "$1 $2" = "repo view" ]; then echo acme/from-gh; exit 0; fi
if [ "$1 $2" = "secret set" ]; then
  printf '%s\\t%s\\t' "$3" "$5" >> "$GH_LOG"
  cat >> "$GH_LOG"
  printf '\\n' >> "$GH_LOG"
  exit 0
fi
echo "unexpected gh $*" >&2
exit 1
`;

describe('sync github', () => {
	const ctx = { project: 'demo', cwd: '/' };
	const original = { path: process.env.PATH, log: process.env.GH_LOG };
	let dir: string;
	let printed: string[];
	let log: ReturnType<typeof spyOn>;

	const calls = async () =>
		(await readFile(path.join(dir, 'gh.log'), 'utf8').catch(() => ''))
			.split('\n')
			.filter(Boolean)
			.map(line => line.split('\t'));

	beforeEach(async () => {
		dir = await mkdtemp(path.join(os.tmpdir(), 'env-manager-sync-'));
		await writeFile(path.join(dir, 'gh'), FAKE_GH);
		await chmod(path.join(dir, 'gh'), 0o755);
		process.env.PATH = `${dir}:${original.path}`;
		process.env.GH_LOG = path.join(dir, 'gh.log');
		printed = [];
		log = spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
			printed.push(args.join(' '));
		});
		secrets.set('env-manager/demo', {
			schema: SCHEMA,
			environments: {
				prod: {
					values:
						"API_URL='https://demo.example'\nAPI_TOKEN='tok_live'\nGITHUB_TOKEN='ghp_app'\nSIGNING_KEY='certs/key.pem'\n",
					syncDate: '2026-01-01T00:00:00.000Z',
					files: { SIGNING_KEY: '-----BEGIN KEY-----\nabc\n-----END KEY-----' },
				},
			},
		});
	});

	afterEach(async () => {
		log.mockRestore();
		process.env.PATH = original.path;
		if (original.log === undefined) delete process.env.GH_LOG;
		else process.env.GH_LOG = original.log;
		secrets.delete('env-manager/demo');
		await rm(dir, { recursive: true, force: true });
	});

	test('sync github sets every variable that has a value, sends a file variable as its contents on stdin, skips unset and GITHUB_* names, and never prints a value', async () => {
		await syncGithubCommand(ctx, 'prod');
		expect(await calls()).toEqual([
			['API_URL', 'acme/from-gh', 'https://demo.example'],
			['API_TOKEN', 'acme/from-gh', 'tok_live'],
			['SIGNING_KEY', 'acme/from-gh', '-----BEGIN KEY-----'],
			['abc'],
			['-----END KEY-----'],
		]);
		const output = printed.join('\n');
		for (const value of ['demo.example', 'tok_live', 'ghp_app', 'BEGIN KEY']) expect(output).not.toContain(value);
	});

	test('--only narrows the sync to the named variables and --repo names the repository', async () => {
		await syncGithubCommand(ctx, 'prod', { only: ['API_TOKEN, API_URL'], repo: 'acme/other' });
		expect(await calls()).toEqual([
			['API_TOKEN', 'acme/other', 'tok_live'],
			['API_URL', 'acme/other', 'https://demo.example'],
		]);
	});

	test('--only sets nothing when any name is unknown, unset, or reserved by GitHub', async () => {
		for (const bad of ['NOPE', 'SENTRY_DSN', 'GITHUB_TOKEN']) {
			await expect(syncGithubCommand(ctx, 'prod', { only: ['API_TOKEN', bad] })).rejects.toThrow(bad);
		}
		expect(await calls()).toEqual([]);
	});

	test('--dry-run sets nothing', async () => {
		await syncGithubCommand(ctx, 'prod', { dryRun: true });
		expect(await calls()).toEqual([]);
	});
});

// Records each wrangler call as its arguments, the Cloudflare token it was handed, and its stdin.
const FAKE_BUNX = `#!/bin/sh
printf '%s\\t%s\\t' "$*" "$CLOUDFLARE_API_TOKEN" >> "$GH_LOG"
if [ "$2 $3" = "secret list" ]; then
  printf '\\n' >> "$GH_LOG"
  echo 'wrangler banner'
  echo '[{"name":"API_TOKEN","type":"secret_text"}]'
  exit 0
fi
cat >> "$GH_LOG"
printf '\\n' >> "$GH_LOG"
`;

describe('sync cloudflare', () => {
	const ctx = { project: 'demo', cwd: '/' };
	const original = { path: process.env.PATH, log: process.env.GH_LOG, exitCode: process.exitCode };
	let dir: string;
	let log: ReturnType<typeof spyOn>;
	let error: ReturnType<typeof spyOn>;

	const calls = async () =>
		(await readFile(path.join(dir, 'wrangler.log'), 'utf8').catch(() => ''))
			.split('\n')
			.filter(Boolean)
			.map(line => line.split('\t'));

	beforeEach(async () => {
		dir = await mkdtemp(path.join(os.tmpdir(), 'env-manager-sync-'));
		await writeFile(path.join(dir, 'bunx'), FAKE_BUNX);
		await chmod(path.join(dir, 'bunx'), 0o755);
		process.env.PATH = `${dir}:${original.path}`;
		process.env.GH_LOG = path.join(dir, 'wrangler.log');
		log = spyOn(console, 'log').mockImplementation(() => {});
		error = spyOn(console, 'error').mockImplementation(() => {});
		secrets.set('env-manager/demo', {
			schema: SCHEMA,
			environments: {
				prod: {
					values:
						"API_URL='https://demo.example'\nAPI_TOKEN='tok_live'\nCLOUDFLARE_API_TOKEN='cf_deploy'\nCLOUDFLARE_ACCOUNT_ID='acct'\n",
					syncDate: '2026-01-01T00:00:00.000Z',
				},
			},
		});
	});

	afterEach(async () => {
		log.mockRestore();
		error.mockRestore();
		process.env.PATH = original.path;
		if (original.log === undefined) delete process.env.GH_LOG;
		else process.env.GH_LOG = original.log;
		process.exitCode = original.exitCode;
		secrets.delete('env-manager/demo');
		await rm(dir, { recursive: true, force: true });
	});

	test("sync cloudflare hands wrangler exactly the selected secrets on stdin, with the environment's own deploy credentials, and skips an --optional variable that is unset", async () => {
		await syncCloudflareCommand(ctx, 'prod', {
			only: ['API_TOKEN'],
			optional: ['SENTRY_DSN,API_URL'],
			workerEnv: 'production',
		});
		expect(await calls()).toEqual([
			[
				'wrangler secret bulk --env production',
				'cf_deploy',
				JSON.stringify({ API_TOKEN: 'tok_live', API_URL: 'https://demo.example' }),
			],
		]);
	});

	test('without flags, sync pushes the selection the stored schema declares, where "?" marks a variable that may be unset', async () => {
		const stored = secrets.get('env-manager/demo')!;
		stored.schema = SCHEMA.replace('\n\n', '\n# env-manager sync.cloudflare: API_TOKEN,SENTRY_DSN?,API_URL?\n\n');
		await syncCloudflareCommand(ctx, 'prod');
		expect((await calls()).map(call => call[2])).toEqual([
			JSON.stringify({ API_TOKEN: 'tok_live', API_URL: 'https://demo.example' }),
		]);
	});

	test('sync refuses to push while .env declares a different selection than the stored schema', async () => {
		await writeFile(path.join(dir, '.env'), SCHEMA.replace('\n\n', '\n# env-manager sync.cloudflare: API_TOKEN\n\n'));
		await expect(syncCloudflareCommand({ project: 'demo', cwd: dir }, 'prod', { only: ['API_TOKEN'] })).rejects.toThrow(
			'env-manager up',
		);
		expect(await calls()).toEqual([]);
	});

	test('a Worker has no default selection: without --only or --optional nothing is pushed', async () => {
		await expect(syncCloudflareCommand(ctx, 'prod')).rejects.toThrow('--only');
		expect(await calls()).toEqual([]);
	});

	test('--only pushes nothing when a named variable has no value', async () => {
		await expect(syncCloudflareCommand(ctx, 'prod', { only: ['API_TOKEN', 'SENTRY_DSN'] })).rejects.toThrow(
			'SENTRY_DSN',
		);
		expect(await calls()).toEqual([]);
	});

	test('--check sets nothing and fails when the Worker lacks a selected secret', async () => {
		await syncCloudflareCommand(ctx, 'prod', { only: ['API_TOKEN'], check: true });
		expect(process.exitCode ?? 0).toBe(0);
		await syncCloudflareCommand(ctx, 'prod', { only: ['API_TOKEN', 'API_URL'], check: true });
		expect(process.exitCode).toBe(1);
		expect((await calls()).map(call => call[0])).toEqual([
			'wrangler secret list --format json',
			'wrangler secret list --format json',
		]);
	});
});
