import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

// Plan 100: the app is Triposaur (triposaur.app, app.triposaur.mobile). The old working name
// stays only in the plan history (docs/plans, docs/superpowers) and in the few places below.

const ROOT = path.resolve(__dirname, '../../../..');

/** Kept on purpose, each with its reason. */
const ALLOWED = [
  // Names of the database and its key on the phone: renaming them would lose saved trips.
  "'travelog.db.key'",
  "'travelog.db'",
  "'travelog-expo-go.db'",
  '`travelog.db`',
  // The Expo project, until the owner renames it on expo.dev and sends the new project id.
  "EAS_OWNER = 'travelogapp'",
  "slug: 'travelog'",
  'expo.dev/accounts/travelogapp/projects/travelog',
];

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.expo',
  'dist',
  '.superpowers',
  'ios',
  'android',
]);
const SKIP_PATHS = [
  'docs/plans',
  'docs/superpowers',
  'pnpm-lock.yaml',
  'apps/mobile/src/__tests__/app-name.test.ts',
];
const TEXT =
  /\.(ts|tsx|js|mjs|cjs|json|md|html|css|yaml|yml|toml|py|kt|xml|gradle|podspec|txt|csv)$/;

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = path.relative(ROOT, full);
    if (SKIP_PATHS.some((p) => rel === p || rel.startsWith(`${p}/`))) continue;
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(name) || rel.startsWith('apps/mobile/modules/social-share/'))
        files(full, out);
    } else if (TEXT.test(name)) out.push(full);
  }
  return out;
}

it('the old name is gone, but for the places kept on purpose', () => {
  const left: string[] = [];
  for (const file of files(ROOT)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      let rest = line;
      for (const ok of ALLOWED) rest = rest.split(ok).join('');
      if (/travelog/i.test(rest))
        left.push(`${path.relative(ROOT, file)}:${i + 1}: ${line.trim()}`);
    });
  }
  expect(left).toEqual([]);
});

it('a path named after the old name is gone too', () => {
  const named = files(ROOT)
    .map((f) => path.relative(ROOT, f))
    .filter((rel) => /travelog/i.test(rel));
  expect(named).toEqual([]);
});
