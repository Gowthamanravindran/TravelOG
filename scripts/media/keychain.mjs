// `pnpm media:upload` (Plan 102): runs `pnpm media:destinations` with the R2 upload token read
// from the Mac's Keychain, for that run only. Nothing is printed, written to a file or kept in
// the terminal. Save the three values once with the commands `setupHelp` prints.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Which Keychain entry (service name) holds each value the photo script needs. */
export const KEYCHAIN = {
  R2_ACCOUNT_ID: 'triposaur-r2-account',
  R2_ACCESS_KEY_ID: 'triposaur-r2-key-id',
  R2_SECRET_ACCESS_KEY: 'triposaur-r2-secret',
};

/**
 * The environment for the photo script: `env` with each value taken from the Keychain unless
 * it's already set there. `read(service)` gives an entry's value or null.
 */
export function keychainEnv(env, read) {
  const out = { ...env };
  const missing = [];
  for (const [name, service] of Object.entries(KEYCHAIN)) {
    if (out[name]) continue;
    const value = read(service);
    if (value) out[name] = value;
    else missing.push(service);
  }
  return { env: out, missing };
}

/** How to save the missing entries. Each command asks for the value, so it isn't on screen. */
export function setupHelp(missing) {
  return [
    'Save your R2 upload token for triposaur-public in the Keychain (docs/14 §3 step 6).',
    'Each command asks you to paste one value:',
    '',
    ...missing.map((service) => `  security add-generic-password -U -a "$USER" -s ${service} -w`),
    '',
    'Then run pnpm media:upload again.',
  ].join('\n');
}

/** An entry's value from the login Keychain, or null. */
function readKeychain(service) {
  const r = spawnSync('security', ['find-generic-password', '-s', service, '-w'], {
    encoding: 'utf8',
  });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

function main() {
  if (process.platform !== 'darwin') {
    console.error(
      'pnpm media:upload reads the Mac Keychain. Elsewhere, set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY and run pnpm media:destinations.',
    );
    process.exit(1);
  }
  const { env, missing } = keychainEnv(process.env, readKeychain);
  if (missing.length) {
    console.error(setupHelp(missing));
    process.exit(1);
  }
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'destinations.mjs');
  const run = spawnSync(process.execPath, [script, ...process.argv.slice(2)], {
    env,
    stdio: 'inherit',
  });
  process.exit(run.status ?? 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
