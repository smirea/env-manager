import { expect, test } from 'bun:test';
import { parseEnvValues } from '../parser';
import { commandEnvironment } from './run';

// LEGACY has no type annotation: .env still declares it, so a command still gets it.
const schema = parseEnvValues(
	'# env-manager: demo\n\nAPI_URL=http://localhost:3000 # {url}\nTOKEN= # {optional string}\nSENTRY_DSN= # {optional string}\nLEGACY=on\n',
);
// What Bun hands env-manager in a checkout whose .env.local holds dev.
const inherited = { PATH: '/bin', TOKEN: 'dev-token', SENTRY_DSN: 'https://dev.example' };

test("a command gets the chosen environment's values and every default .env declares, annotated or not, and a declared variable that environment leaves unset arrives empty, never with the checkout's value", () => {
	expect(commandEnvironment(inherited, schema, { TOKEN: 'prod-token' }, { origin: 'demo/prod' })).toEqual({
		PATH: '/bin',
		API_URL: 'http://localhost:3000',
		TOKEN: 'prod-token',
		SENTRY_DSN: '',
		LEGACY: 'on',
	});
});

test('--only passes just the named variables and refuses to run when one has no value', () => {
	expect(
		commandEnvironment(inherited, schema, { TOKEN: 'prod-token' }, { only: ['TOKEN'], origin: 'demo/prod' }),
	).toEqual({ PATH: '/bin', API_URL: '', TOKEN: 'prod-token', SENTRY_DSN: '', LEGACY: '' });
	expect(() =>
		commandEnvironment(inherited, schema, { TOKEN: 'prod-token' }, { only: ['TOKEN,SENTRY_DSN'], origin: 'demo/prod' }),
	).toThrow('SENTRY_DSN has no value in demo/prod');
});

test('--prefix adds the values under prefixed names and leaves the inherited environment alone', () => {
	expect(
		commandEnvironment(inherited, schema, { TOKEN: 'prod-token' }, { prefix: 'PROD_', origin: 'demo/prod' }),
	).toEqual({
		...inherited,
		PROD_API_URL: 'http://localhost:3000',
		PROD_TOKEN: 'prod-token',
		PROD_LEGACY: 'on',
	});
});
