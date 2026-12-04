import { SYNC_SCHEMA_VERSION } from '@triposaur/core';
import { and, asc, eq, getTableColumns, inArray, isNull, ne } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

import { tx, updateRow, type Db } from './db';
import { accountId, applyPulledProfile } from './repo/settings';
import { outbox, settings, syncedTables, type SyncedTableName } from './schema';
import { DEVICE_ONLY_COLUMNS } from './sync-columns';

/** One queued change as the server takes it: snake_case keys, device-only columns left out. */
export interface PushChange {
  id: string;
  table: string;
  op: 'upsert' | 'delete';
  row: Record<string, unknown>;
}

export interface PushAnswer {
  applied: string[];
  merged: { id: string; into: string; row: Record<string, unknown> }[];
  rejected: { id: string; reason: string; code?: string; row: Record<string, unknown> | null }[];
}

export interface PullAnswer {
  rows: Record<string, Record<string, unknown>[]>;
  profile: Record<string, unknown> | null;
  next_cursor: number;
  has_more: boolean;
}

/** The server's two sync functions (Plan 106): Supabase on the phone, a fake in tests. */
export interface SyncServer {
  push(schemaVersion: number, changes: PushChange[]): Promise<PushAnswer>;
  pull(schemaVersion: number, cursor: number, pageSize: number): Promise<PullAnswer>;
}

export interface SyncResult {
  pushed: number;
  pulled: number;
  rejected: { table: string; rowId: string }[];
  /** The server couldn't be reached (no connection): nothing is wrong, it will go later. */
  offline: boolean;
  /** Anything else went wrong (a bug, a server error): worth logging and reporting. */
  failed: boolean;
  tooOld: boolean;
  /** Why the run stopped, or what was refused. */
  error?: string;
}

/**
 * A failure to reach the server at all, as opposed to a bug or a server error (Plan 107): only
 * these count as offline.
 */
export function isNetworkError(e: unknown): boolean {
  const err = e as { name?: string; message?: string };
  if (err?.name === 'AuthRetryableFetchError') return true;
  return /network request failed|failed to fetch|fetch failed|network error|timed? ?out|ENOTFOUND|ECONNRE(SET|FUSED)|EAI_AGAIN/i.test(
    String(err?.message ?? e),
  );
}

const CURSOR_KEY = 'sync.cursor';
/**
 * A new row refused for access with nothing on the server may just be early (its parent not
 * there yet): it is retried this many times before it counts as refused (final review).
 */
const EARLY_TRIES = 3;

/**
 * Trips made before rows carried the account (Plan 105) have "me" without one: claim it for
 * this account (queued like any change), so other phones know which member is me.
 */
function claimMe(db: Db): void {
  const me = accountId(db);
  if (!me) return;
  const t = syncedTables.trip_members;
  const unclaimed = db
    .select({ id: t.id })
    .from(t)
    // Only live rows: a deleted one can't be edited, and needs no account.
    .where(and(eq(t.isMe, true), isNull(t.userId), isNull(t.deletedAt)))
    .all();
  for (const row of unclaimed) updateRow(db, 'trip_members', row.id, { userId: me });
}

/** Changes waiting to go to the server. */
export function pendingChanges(db: Db): number {
  return db.select({ id: outbox.id }).from(outbox).all().length;
}

/** Where the last pull got to; null on a phone that has never synced. */
export function syncCursor(db: Db): number | null {
  const value = settingValue(db, CURSOR_KEY);
  return value === null ? null : Number(value);
}

// --- Rows between the phone (camelCase, Drizzle) and the server (snake_case) ------------------

type Columns = Record<string, SQLiteColumn>;
const columnsOf = (name: SyncedTableName) => getTableColumns(syncedTables[name]) as Columns;

function isSynced(name: string): name is SyncedTableName {
  return name in syncedTables;
}

function deviceOnly(name: SyncedTableName, column: string): boolean {
  return column === 'server_seq' || (DEVICE_ONLY_COLUMNS[name]?.includes(column) ?? false);
}

/** The phone's row as the server takes it. */
export function toServerRow(
  name: SyncedTableName,
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, col] of Object.entries(columnsOf(name))) {
    if (deviceOnly(name, col.name) || !(key in row)) continue;
    out[col.name] = row[key];
  }
  return out;
}

/** A server row as the phone stores it (known columns only; device-only ones left alone). */
function fromServerRow(
  name: SyncedTableName,
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, col] of Object.entries(columnsOf(name))) {
    if (col.name === 'server_seq') {
      if (row.server_seq !== undefined) out[key] = Number(row.server_seq);
      continue;
    }
    if (deviceOnly(name, col.name) || !(col.name in row)) continue;
    out[key] = row[col.name];
  }
  return out;
}

/** Writes a server row on the phone without queueing it; device-only values stay as they were. */
function putLocal(db: Db, name: SyncedTableName, server: Record<string, unknown>): void {
  const t = syncedTables[name] as never as { id: SQLiteColumn };
  const values = fromServerRow(name, server);
  if (name === 'trip_members')
    values.isMe = values.userId != null && values.userId === accountId(db);
  const { id: _id, ...set } = values;
  db.insert(syncedTables[name] as never)
    .values(values as never)
    .onConflictDoUpdate({ target: t.id, set: set as never })
    .run();
}

function removeLocal(db: Db, name: SyncedTableName, id: string): void {
  const t = syncedTables[name] as never as { id: SQLiteColumn };
  db.delete(syncedTables[name] as never)
    .where(eq(t.id, id))
    .run();
}

/** The same thing made twice (Plan 106): one budget per category, one vote per member per option. */
function naturalTwin(db: Db, name: SyncedTableName, row: Record<string, unknown>): string | null {
  if (name === 'budgets') {
    const t = syncedTables.budgets;
    return (
      db
        .select({ id: t.id })
        .from(t)
        .where(
          and(
            eq(t.tripId, String(row.trip_id)),
            eq(t.category, row.category as never),
            ne(t.id, String(row.id)),
          ),
        )
        .get()?.id ?? null
    );
  }
  if (name === 'votes') {
    const t = syncedTables.votes;
    return (
      db
        .select({ id: t.id })
        .from(t)
        .where(
          and(
            eq(t.optionId, String(row.option_id)),
            eq(t.memberId, String(row.member_id)),
            ne(t.id, String(row.id)),
          ),
        )
        .get()?.id ?? null
    );
  }
  return null;
}

// --- Settings, written directly (never queued) ---------------------------------------------

function settingValue(db: Db, key: string): string | null {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null;
}

function setSettingValue(db: Db, key: string, value: string): void {
  db.insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();
}

// --- One sync run ---------------------------------------------------------------------------

function isTooOld(e: unknown): boolean {
  return /sync_version_too_old/.test(String((e as { message?: string })?.message ?? e));
}

/** What the phone sends for a queued change: the row as it is now (so a delete is whole). */
function changeFor(db: Db, o: typeof outbox.$inferSelect): PushChange {
  const payload = JSON.parse(o.payload) as Record<string, unknown>;
  if (!isSynced(o.tableName)) return { id: o.id, table: o.tableName, op: o.op, row: payload };
  const t = syncedTables[o.tableName] as never as { id: SQLiteColumn };
  const current = db
    .select()
    .from(syncedTables[o.tableName] as never)
    .where(eq(t.id, o.rowId))
    .get() as Record<string, unknown> | undefined;
  return {
    id: o.id,
    table: o.tableName,
    op: o.op,
    row: toServerRow(o.tableName, current ?? payload),
  };
}

/**
 * Sends everything queued (oldest first, in batches), then pulls every page of changes after the
 * saved cursor (Plan 106). Never throws: offline and too-old phones are reported in the result,
 * and queued changes stay queued until the server applied or refused them.
 */
export async function syncOnce(
  db: Db,
  server: SyncServer,
  opts: { batch?: number; page?: number } = {},
): Promise<SyncResult> {
  const batchSize = Math.min(opts.batch ?? 100, 100);
  const pageSize = Math.min(opts.page ?? 500, 500);
  const result: SyncResult = {
    pushed: 0,
    pulled: 0,
    rejected: [],
    offline: false,
    failed: false,
    tooOld: false,
  };

  try {
    tx(db, (db) => claimMe(db));
    // Push
    for (;;) {
      const queued = db
        .select()
        .from(outbox)
        .orderBy(asc(outbox.clientTs), asc(outbox.id))
        .limit(batchSize)
        .all();
      if (!queued.length) break;
      const changes = queued.map((o) => changeFor(db, o));
      let answer: PushAnswer;
      try {
        answer = await server.push(SYNC_SCHEMA_VERSION, changes);
      } catch (e) {
        if (isTooOld(e)) throw e;
        const message = String((e as { message?: string })?.message ?? e).slice(0, 200);
        tx(db, (db) => {
          for (const o of queued) {
            db.update(outbox)
              .set({ attempts: o.attempts + 1, lastError: message })
              .where(eq(outbox.id, o.id))
              .run();
          }
        });
        if (isNetworkError(e)) result.offline = true;
        else result.failed = true;
        result.error = message;
        return result;
      }
      const byId = new Map(queued.map((o) => [o.id, o]));
      // A new row refused for access with nothing on the server is likely early: keep it a while.
      const early = new Set(
        answer.rejected
          .filter(
            (r) =>
              r.code === '42501' && !r.row && (byId.get(r.id)?.attempts ?? 0) + 1 < EARLY_TRIES,
          )
          .map((r) => r.id),
      );
      const refused = answer.rejected.filter((r) => !early.has(r.id));
      tx(db, (db) => {
        for (const id of early) {
          db.update(outbox)
            .set({ attempts: (byId.get(id)?.attempts ?? 0) + 1, lastError: 'refused; retrying' })
            .where(eq(outbox.id, id))
            .run();
        }
        const done = [
          ...answer.applied,
          ...answer.merged.map((m) => m.id),
          ...refused.map((r) => r.id),
        ];
        if (done.length) db.delete(outbox).where(inArray(outbox.id, done)).run();
        for (const m of answer.merged) {
          const o = byId.get(m.id);
          if (!o || !isSynced(o.tableName)) continue;
          if (o.rowId !== m.into) removeLocal(db, o.tableName, o.rowId);
          putLocal(db, o.tableName, m.row);
        }
        for (const r of refused) {
          const o = byId.get(r.id);
          if (!o || !isSynced(o.tableName)) continue;
          // Later queued changes to the same row would fail the same way.
          db.delete(outbox)
            .where(and(eq(outbox.tableName, o.tableName), eq(outbox.rowId, o.rowId)))
            .run();
          if (r.row) putLocal(db, o.tableName, r.row);
          else removeLocal(db, o.tableName, o.rowId);
          result.rejected.push({ table: o.tableName, rowId: o.rowId });
          result.error ??= `refused ${o.tableName}: ${r.reason}`.slice(0, 200);
        }
      });
      result.pushed += answer.applied.length + answer.merged.length;
      const handled = answer.applied.length + answer.merged.length + refused.length;
      if (handled === 0 || early.size) break; // Don't loop on the same batch in one run.
    }

    // Pull
    let cursor = syncCursor(db) ?? 0;
    for (;;) {
      const page = await server.pull(SYNC_SCHEMA_VERSION, cursor, pageSize);
      tx(db, (db) => {
        const pending = new Set(
          db
            .select({ t: outbox.tableName, r: outbox.rowId })
            .from(outbox)
            .all()
            .map((o) => `${o.t}:${o.r}`),
        );
        for (const [name, rows] of Object.entries(page.rows)) {
          if (!isSynced(name)) continue;
          for (const row of rows) {
            const id = String(row.id);
            if (pending.has(`${name}:${id}`)) continue;
            const twin = naturalTwin(db, name, row);
            if (twin) {
              if (pending.has(`${name}:${twin}`)) continue; // Ours merges into it on the next push.
              removeLocal(db, name, twin);
            }
            putLocal(db, name, row);
            result.pulled++;
          }
        }
        if (page.profile && !pending.has('profiles:' + (accountId(db) ?? 'me'))) {
          applyPulledProfile(db, page.profile);
        }
        cursor = Math.max(cursor, Number(page.next_cursor) || 0);
        setSettingValue(db, CURSOR_KEY, String(cursor));
      });
      if (!page.has_more) break;
    }
  } catch (e) {
    result.error = String((e as { message?: string })?.message ?? e).slice(0, 200);
    if (isTooOld(e)) result.tooOld = true;
    else if (isNetworkError(e)) result.offline = true;
    else result.failed = true;
  }
  return result;
}
