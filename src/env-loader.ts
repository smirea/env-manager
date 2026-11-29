import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnvValues } from './parser';
import { EnvManagerError } from './errors';

export function resolveOwnPackageRoot(moduleUrl: string): string {
	const modulePath = realpathSync(fileURLToPath(moduleUrl));
	let current = dirname(modulePath);
	while (!existsSync(join(current, 'package.json'))) {
		const parent = dirname(current);
		if (parent === current) {
			throw new EnvManagerError(`Could not find package root for env-manager from ${modulePath}`);
		}
		current = parent;
	}
	return current;
}

export function userConfigFile(): string {
	return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'env-manager', '.env');
}

let caller: NodeJS.ProcessEnv | null = null;

// loadOwnEnv puts env-manager's storage credentials into process.env. A command env-manager starts
// for the user gets the environment env-manager itself was started with, not those credentials.
export function callerEnv(): NodeJS.ProcessEnv {
	return caller ?? process.env;
}

export function captureCallerEnv(): void {
	caller = { ...process.env };
}

// env-manager's own .env is a schema with empty placeholders; loading those would
// clobber credentials the shell already provides, so only non-empty values apply.
// A global install from npm has no .env.local beside its source, so credentials for it
// live in the user's config file, which is read last.
export function loadOwnEnv(packageRoot: string, configFile = userConfigFile()): void {
	for (const path of [join(packageRoot, '.env'), join(packageRoot, '.env.local'), configFile]) {
		if (!existsSync(path)) continue;
		for (const [key, value] of Object.entries(parseEnvValues(readFileSync(path, 'utf8')))) {
			if (value !== '') process.env[key] = value;
		}
	}
}
