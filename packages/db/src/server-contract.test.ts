import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';

import { syncedTables, type SyncedTableName } from './schema';
import { DEVICE_ONLY_COLUMNS } from './sync-columns';

const migrations = join(__dirname, '../../../supabase/migrations');
const sql = readdirSync(migrations)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(migrations, f), 'utf8'))
  .join('\n');

/** Column names declared in `create table public.<name> ( … );` (Plan 106). */
function serverColumns(table: string): string[] | null {
  const m = sql.match(new RegExp(`create table public\\.${table} \\(([\\s\\S]*?)\\n\\);`));
  if (!m) return null;
  return m[1]!
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^[a-z_]+ /.test(l) && !/^(constraint|primary|unique|check|foreign) /.test(l))
    .map((l) => l.split(' ')[0]!);
}

describe('server contract (Plan 106)', () => {
  it('every synced column exists on the server', () => {
    const missing: string[] = [];
    for (const [name, table] of Object.entries(syncedTables)) {
      const server = serverColumns(name);
      if (!server) {
        missing.push(`${name} (no table)`);
        continue;
      }
      for (const col of getTableConfig(table).columns) {
        if (
          DEVICE_ONLY_COLUMNS[name as SyncedTableName]?.includes(col.name) ||
          col.name === 'server_seq'
        )
          continue;
        if (!server.includes(col.name)) missing.push(`${name}.${col.name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('device-only columns are not on the server', () => {
    for (const [name, cols] of Object.entries(DEVICE_ONLY_COLUMNS)) {
      const server = serverColumns(name) ?? [];
      for (const col of cols) expect(server).not.toContain(col);
    }
  });
});
