import assert from 'node:assert/strict';
import { test } from 'node:test';

import { KEYCHAIN, keychainEnv, setupHelp } from './keychain.mjs';

// Plan 102: `pnpm media:upload` reads the R2 upload token from the Mac's Keychain for one run
// of the photo script, so it never has to be pasted into a terminal or kept in a file.

const stored = {
  'triposaur-r2-account': 'acct',
  'triposaur-r2-key-id': 'key',
  'triposaur-r2-secret': 'shh',
};

test('reads each value from its Keychain entry', () => {
  const { env, missing } = keychainEnv({ PATH: '/bin' }, (service) => stored[service] ?? null);
  assert.deepEqual(missing, []);
  assert.equal(env.R2_ACCOUNT_ID, 'acct');
  assert.equal(env.R2_ACCESS_KEY_ID, 'key');
  assert.equal(env.R2_SECRET_ACCESS_KEY, 'shh');
  assert.equal(env.PATH, '/bin');
});

test('a value already set in the terminal wins', () => {
  const { env } = keychainEnv({ R2_ACCOUNT_ID: 'from-shell' }, (s) => stored[s] ?? null);
  assert.equal(env.R2_ACCOUNT_ID, 'from-shell');
});

test('names the Keychain entries that are missing', () => {
  const { missing } = keychainEnv({}, (s) => (s === 'triposaur-r2-secret' ? null : stored[s]));
  assert.deepEqual(missing, ['triposaur-r2-secret']);
});

test('the help says how to save each missing entry, and shows no value', () => {
  const help = setupHelp(['triposaur-r2-account', 'triposaur-r2-secret']);
  assert.match(help, /security add-generic-password -U -a "\$USER" -s triposaur-r2-account -w/);
  assert.match(help, /security add-generic-password -U -a "\$USER" -s triposaur-r2-secret -w/);
  assert.doesNotMatch(help, /triposaur-r2-key-id/);
  for (const value of Object.values(stored)) assert.ok(!help.includes(value));
});

test('one entry per credential the photo script needs', () => {
  assert.deepEqual(Object.keys(KEYCHAIN), [
    'R2_ACCOUNT_ID',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
  ]);
});
