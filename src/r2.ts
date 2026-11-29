import { userConfigFile } from './env-loader';
import { EnvManagerError } from './errors';

const SETTINGS = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'] as const;

function client(): Bun.S3Client {
	const missing = SETTINGS.filter(name => !process.env[name]);
	if (missing.length) {
		throw new EnvManagerError(
			`Cloudflare R2 storage is not configured. Set ${missing.join(', ')} in ${userConfigFile()} or in the environment.`,
		);
	}
	return new Bun.S3Client({
		accessKeyId: process.env.R2_ACCESS_KEY_ID,
		secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
		bucket: process.env.R2_BUCKET,
		endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
		region: 'auto',
	});
}

function formatError(error: unknown): string {
	if (error && typeof error === 'object') {
		const { code, message } = error as { code?: string; message?: string };
		return `${code ?? 'UnknownError'}: ${message ?? String(error)}`;
	}
	return String(error);
}

function isMissing(error: unknown): boolean {
	return !!error && typeof error === 'object' && (error as { code?: string }).code === 'NoSuchKey';
}

const key = (name: string) => `${name}.json`;

class R2Adapter {
	private readonly bucket = client();

	async getSecret(name: string): Promise<unknown> {
		let text: string;
		try {
			text = await this.bucket.file(key(name)).text();
		} catch (error) {
			if (isMissing(error)) return null;
			throw new EnvManagerError(`Failed to get secret: ${formatError(error)}`);
		}
		try {
			return JSON.parse(text) as unknown;
		} catch {
			throw new EnvManagerError(`Secret ${name} is not valid JSON.`);
		}
	}

	async putSecret(name: string, payload: unknown): Promise<void> {
		try {
			await this.bucket.write(key(name), JSON.stringify(payload), { type: 'application/json' });
		} catch (error) {
			throw new EnvManagerError(`Failed to save secret: ${formatError(error)}`);
		}
	}

	// Deleting a missing object succeeds in S3, so existence is what tells the caller whether anything was removed.
	async deleteSecret(name: string): Promise<boolean> {
		try {
			if (!(await this.bucket.exists(key(name)))) return false;
			await this.bucket.delete(key(name));
			return true;
		} catch (error) {
			throw new EnvManagerError(`Failed to delete secret: ${formatError(error)}`);
		}
	}

	async listSecrets(prefix: string): Promise<string[]> {
		const names: string[] = [];
		let continuationToken: string | undefined;
		try {
			do {
				const page = await this.bucket.list({ prefix, continuationToken });
				for (const object of page.contents ?? []) {
					if (object.key.endsWith('.json')) names.push(object.key.slice(0, -'.json'.length));
				}
				continuationToken = page.isTruncated ? page.nextContinuationToken : undefined;
			} while (continuationToken);
		} catch (error) {
			throw new EnvManagerError(`Failed to list secrets: ${formatError(error)}`);
		}
		return names;
	}
}

export function createR2Adapter() {
	return new R2Adapter();
}

export async function checkR2Credentials(): Promise<void> {
	const bucket = client();
	try {
		await bucket.list({ maxKeys: 1 });
	} catch (error) {
		throw new EnvManagerError(
			`Cloudflare R2 rejected the credentials for bucket ${process.env.R2_BUCKET}. Check the R2_* settings in ${userConfigFile()}. ${formatError(error)}`,
		);
	}
}
