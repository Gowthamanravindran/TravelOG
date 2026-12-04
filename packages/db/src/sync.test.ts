import { SYNC_SCHEMA_VERSION } from '@triposaur/core';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { deleteRow, getRow } from './db';
import {
  addPhotos,
  createTrip,
  getLocalProfile,
  listMembers,
  saveLocalProfile,
  setAccountId,
  setBudget,
  updateTrip,
} from './index';
import {
  budgets,
  outbox,
  photos,
  pollOptions as pollOptionsTable,
  tripMembers,
  trips,
} from './schema';
import {
  pendingChanges,
  syncCursor,
  syncOnce,
  type PullAnswer,
  type PushAnswer,
  type PushChange,
  type SyncServer,
} from './sync';
import { testDb } from './test-db';

type Row = Record<string, unknown>;

/** A small server held in memory, with the real functions' rules (Plan 106). */
class FakeServer implements SyncServer {
  rows = new Map<string, Map<string, Row & { server_seq: number }>>();
  seq = 0;
  profile: Row | null = null;
  offline = false;
  cutOffAfterApply = false;
  reject = new Set<string>();
  minVersion = 1;
  pushes: PushChange[][] = [];

  table(name: string) {
    if (!this.rows.has(name)) this.rows.set(name, new Map());
    return this.rows.get(name)!;
  }

  put(table: string, row: Row) {
    const t = this.table(table);
    const id = row.id as string;
    t.set(id, { ...(t.get(id) ?? {}), ...row, server_seq: ++this.seq });
  }

  async push(version: number, changes: PushChange[]): Promise<PushAnswer> {
    if (version < this.minVersion) throw new Error('sync_version_too_old');
    if (this.offline) throw new TypeError('Network request failed');
    this.pushes.push(changes);
    const answer: PushAnswer = { applied: [], merged: [], rejected: [] };
    for (const c of changes) {
      if (c.table === 'profiles') {
        this.profile = { ...c.row };
        answer.applied.push(c.id);
        continue;
      }
      const id = c.row.id as string;
      if (this.reject.has(id)) {
        answer.rejected.push({
          id: c.id,
          reason: 'no',
          code: '42501',
          row: this.table(c.table).get(id) ?? null,
        });
        continue;
      }
      // A child pushed before its parent: the server can't check access yet.
      const parent = c.row.poll_id as string | undefined;
      if (c.table === 'poll_options' && parent && !this.table('polls').has(parent)) {
        answer.rejected.push({ id: c.id, reason: 'row-level security', code: '42501', row: null });
        continue;
      }
      if (c.table === 'budgets') {
        const same = [...this.table('budgets').values()].find(
          (b) => b.trip_id === c.row.trip_id && b.category === c.row.category && b.id !== id,
        );
        if (same) {
          this.put('budgets', { ...c.row, id: same.id, created_at: same.created_at });
          answer.merged.push({
            id: c.id,
            into: same.id as string,
            row: this.table('budgets').get(same.id as string)!,
          });
          continue;
        }
      }
      this.put(c.table, c.row);
      answer.applied.push(c.id);
    }
    if (this.cutOffAfterApply) {
      this.cutOffAfterApply = false;
      throw new TypeError('Network request failed');
    }
    return answer;
  }

  async pull(version: number, cursor: number, pageSize: number): Promise<PullAnswer> {
    if (version < this.minVersion) throw new Error('sync_version_too_old');
    if (this.offline) throw new TypeError('Network request failed');
    const all = [...this.rows.entries()]
      .flatMap(([table, rows]) => [...rows.values()].map((r) => ({ table, r })))
      .filter((x) => x.r.server_seq > cursor)
      .sort((a, b) => a.r.server_seq - b.r.server_seq);
    const page = all.slice(0, pageSize);
    const rows: Record<string, Row[]> = {};
    for (const { table, r } of page) (rows[table] ??= []).push(r);
    return {
      rows,
      profile: this.profile,
      next_cursor: page.length ? page[page.length - 1]!.r.server_seq : cursor,
      has_more: all.length > pageSize,
    };
  }
}

const IN_TRIP = { title: 'Japan', timeZone: 'Asia/Tokyo' };
let db: ReturnType<typeof testDb>;
let server: FakeServer;

beforeEach(() => {
  db = testDb();
  setAccountId(db, 'u1');
  server = new FakeServer();
});

describe('sync engine (Plan 106)', () => {
  it('offline edits stay queued and go out later', async () => {
    createTrip(db, IN_TRIP, { displayName: 'Me' });
    server.offline = true;
    const first = await syncOnce(db, server);
    expect(first.offline).toBe(true);
    expect(pendingChanges(db)).toBe(2);
    expect(
      db
        .select()
        .from(outbox)
        .all()
        .every((o) => o.attempts === 1),
    ).toBe(true);
    server.offline = false;
    const second = await syncOnce(db, server);
    expect(second.offline).toBe(false);
    expect(pendingChanges(db)).toBe(0);
    expect(server.table('trips').size).toBe(1);
  });

  it('only a network failure counts as offline; anything else is a failure', async () => {
    createTrip(db, IN_TRIP, { displayName: 'Me' });
    server.offline = true;
    const offline = await syncOnce(db, server);
    expect([offline.offline, offline.failed]).toEqual([true, false]);
    server.offline = false;
    server.push = async () => {
      throw new Error('relation "public.trips" does not exist');
    };
    const broken = await syncOnce(db, server);
    expect([broken.offline, broken.failed]).toEqual([false, true]);
    expect(broken.error).toBe('relation "public.trips" does not exist');
    expect(pendingChanges(db)).toBe(2);
  });

  it('a failure on this phone before sending is a failure, not offline', async () => {
    createTrip(db, IN_TRIP, { displayName: 'Me' });
    server.pull = async () => {
      throw new TypeError("Cannot read properties of undefined (reading 'rows')");
    };
    const result = await syncOnce(db, server);
    expect([result.offline, result.failed]).toEqual([false, true]);
  });

  it('an offline run says what went wrong', async () => {
    createTrip(db, IN_TRIP, { displayName: 'Me' });
    server.offline = true;
    expect((await syncOnce(db, server)).error).toBe('Network request failed');
    server.offline = false;
    expect((await syncOnce(db, server)).error).toBeUndefined();
  });

  it('a push cut off after the server applied it is retried harmlessly and the queue empties', async () => {
    createTrip(db, IN_TRIP, { displayName: 'Me' });
    server.cutOffAfterApply = true;
    expect((await syncOnce(db, server)).offline).toBe(true);
    expect(pendingChanges(db)).toBe(2);
    await syncOnce(db, server);
    expect(pendingChanges(db)).toBe(0);
    expect(server.table('trips').size).toBe(1);
    expect(server.table('trip_members').size).toBe(1);
  });

  it('sends the row as it is now, so a delete carries the whole row', async () => {
    const trip = createTrip(db, IN_TRIP, { displayName: 'Me' });
    updateTrip(db, trip.id, { title: 'Japan, winter' });
    await syncOnce(db, server);
    const sent = server.pushes.flat().filter((c) => c.table === 'trips');
    expect(
      sent.every((c) => c.row.title === 'Japan, winter' && c.row.time_zone === 'Asia/Tokyo'),
    ).toBe(true);
  });

  it('a rejected change is put back to the server row, or removed when the server has none', async () => {
    const trip = createTrip(db, IN_TRIP, { displayName: 'Me' });
    await syncOnce(db, server);
    updateTrip(db, trip.id, { title: 'Renamed' });
    server.reject.add(trip.id);
    const result = await syncOnce(db, server);
    expect(result.rejected).toEqual([{ table: 'trips', rowId: trip.id }]);
    expect(getRow(db, 'trips', trip.id)?.title).toBe('Japan');
    expect(pendingChanges(db)).toBe(0);

    const other = createTrip(db, { title: 'Goa', timeZone: 'Asia/Kolkata' }, { displayName: 'Me' });
    server.reject.add(other.id);
    // Nothing on the server and refused for access: retried twice in case it was early, then gone.
    for (let i = 0; i < 3; i++) await syncOnce(db, server);
    expect(db.select().from(trips).where(eq(trips.id, other.id)).get()).toBeUndefined();
  });

  it('a merged budget replaces the local one', async () => {
    const trip = createTrip(db, IN_TRIP, { displayName: 'Me' });
    await syncOnce(db, server);
    server.put('budgets', {
      id: 'b-other-phone',
      created_at: 'x',
      updated_at: 'x',
      deleted_at: null,
      trip_id: trip.id,
      category: 'food',
      amount_minor: 100,
    });
    setBudget(db, trip.id, 'food', 500);
    await syncOnce(db, server);
    const rows = db.select().from(budgets).all();
    expect(rows.map((b) => [b.id, b.amountMinor])).toEqual([['b-other-phone', 500]]);
  });

  it("a pulled row doesn't re-enter the queue", async () => {
    server.put('trips', {
      id: 't-server',
      created_at: 'x',
      updated_at: 'x',
      deleted_at: null,
      title: 'Kyoto',
      emoji: '⛩️',
      time_zone: 'Asia/Tokyo',
      currency: 'JPY',
    });
    await syncOnce(db, server);
    expect(getRow(db, 'trips', 't-server')?.title).toBe('Kyoto');
    expect(pendingChanges(db)).toBe(0);
  });

  it("a pulled row doesn't overwrite a queued local change", async () => {
    const trip = createTrip(db, IN_TRIP, { displayName: 'Me' });
    await syncOnce(db, server);
    server.put('trips', { ...server.table('trips').get(trip.id)!, title: 'From the other phone' });
    updateTrip(db, trip.id, { title: 'Mine, offline' });
    server.offline = true;
    await syncOnce(db, server);
    server.offline = false;
    // Pull runs after push; the local change goes out first and wins.
    await syncOnce(db, server);
    expect(getRow(db, 'trips', trip.id)?.title).toBe('Mine, offline');
    expect(server.table('trips').get(trip.id)?.title).toBe('Mine, offline');
  });

  it('a pulled row with the same budget category but another id replaces the local one, and the page applies', async () => {
    const trip = createTrip(db, IN_TRIP, { displayName: 'Me' });
    setBudget(db, trip.id, 'food', 500);
    await syncOnce(db, server);
    db.delete(outbox).run();
    const localId = db.select().from(budgets).get()!.id;
    // The server has another phone's row for the same category under another id.
    server.table('budgets').delete(localId);
    server.put('budgets', {
      id: 'b-server',
      created_at: 'x',
      updated_at: 'x',
      deleted_at: null,
      trip_id: trip.id,
      category: 'food',
      amount_minor: 900,
    });
    server.put('trips', { ...server.table('trips').get(trip.id)!, title: 'Same page' });
    await syncOnce(db, server);
    expect(
      db
        .select()
        .from(budgets)
        .all()
        .map((b) => [b.id, b.amountMinor]),
    ).toEqual([['b-server', 900]]);
    expect(getRow(db, 'trips', trip.id)?.title).toBe('Same page');
  });

  it('paging saves the cursor after each page', async () => {
    for (let i = 0; i < 5; i++)
      server.put('trips', {
        id: `t${i}`,
        created_at: 'x',
        updated_at: 'x',
        title: `T${i}`,
        emoji: '🧳',
        time_zone: 'UTC',
        currency: 'INR',
      });
    expect(syncCursor(db)).toBeNull();
    const result = await syncOnce(db, server, { page: 2 });
    expect(result.pulled).toBe(5);
    expect(syncCursor(db)).toBe(5);
    expect(db.select().from(trips).all()).toHaveLength(5);
  });

  it('is_me follows the account', async () => {
    server.put('trip_members', {
      id: 'm1',
      created_at: 'x',
      updated_at: 'x',
      trip_id: 't',
      user_id: 'u1',
      display_name: 'Me',
      role: 'owner',
    });
    server.put('trip_members', {
      id: 'm2',
      created_at: 'x',
      updated_at: 'x',
      trip_id: 't',
      user_id: 'u2',
      display_name: 'Riya',
      role: 'editor',
    });
    await syncOnce(db, server);
    const rows = db.select().from(tripMembers).all();
    expect(rows.find((m) => m.id === 'm1')?.isMe).toBe(true);
    expect(rows.find((m) => m.id === 'm2')?.isMe).toBe(false);
  });

  it('device-only columns are never sent, and a pull keeps them', async () => {
    const trip = createTrip(db, IN_TRIP, { displayName: 'Me' });
    const [photo] = addPhotos(db, trip.id, [
      { localUri: 'file:///p/1.jpg', width: 10, height: 10 },
    ]);
    await syncOnce(db, server);
    const sent = server.pushes.flat();
    expect(
      sent.some((c) => 'local_uri' in c.row || 'is_me' in c.row || 'server_seq' in c.row),
    ).toBe(false);
    server.put('photos', { ...server.table('photos').get(photo!.id)!, caption: 'Castle' });
    await syncOnce(db, server);
    const local = db.select().from(photos).where(eq(photos.id, photo!.id)).get()!;
    expect([local.caption, local.localUri]).toEqual(['Castle', 'file:///p/1.jpg']);
    expect(listMembers(db, trip.id)[0]!.isMe).toBe(true);
  });

  it('the profile goes up, and a pulled profile that was set up fills this phone', async () => {
    saveLocalProfile(db, { displayName: 'Gowtham', homeCurrency: 'INR', upiId: 'g@upi' });
    await syncOnce(db, server);
    expect(server.profile).toMatchObject({
      display_name: 'Gowtham',
      home_currency: 'INR',
      upi_id: 'g@upi',
    });
    expect(server.profile?.set_up_at).toBeTruthy();

    const other = testDb();
    setAccountId(other, 'u1');
    expect(getLocalProfile(other)).toBeNull();
    await syncOnce(other, server);
    expect(getLocalProfile(other)).toEqual({
      displayName: 'Gowtham',
      homeCurrency: 'INR',
      upiId: 'g@upi',
    });
    expect(pendingChanges(other)).toBe(0);
  });

  it('an old schema version stops sync and reports tooOld', async () => {
    createTrip(db, IN_TRIP, { displayName: 'Me' });
    server.minVersion = SYNC_SCHEMA_VERSION + 1;
    const result = await syncOnce(db, server);
    expect(result.tooOld).toBe(true);
    expect(pendingChanges(db)).toBe(2);
  });

  it("trips made before this change get their 'me' row claimed for the account, and keep it", async () => {
    const trip = createTrip(db, IN_TRIP, { displayName: 'Me' });
    // As Plan 105 wrote it: no account on the owner's own member row.
    db.update(tripMembers).set({ userId: null }).run();
    db.delete(outbox).run();
    await syncOnce(db, server);
    expect(listMembers(db, trip.id).find((m) => m.isMe)?.userId).toBe('u1');
    expect([...server.table('trip_members').values()][0]?.user_id).toBe('u1');
  });

  it("a deleted 'me' row without an account doesn't stop sync", async () => {
    const trip = createTrip(db, IN_TRIP, { displayName: 'Me' });
    db.update(tripMembers).set({ userId: null }).run();
    const me = listMembers(db, trip.id).find((m) => m.isMe)!;
    deleteRow(db, 'trip_members', me.id);
    const result = await syncOnce(db, server);
    expect(result.offline).toBe(false);
    expect(pendingChanges(db)).toBe(0);
    expect(server.table('trips').size).toBe(1);
  });

  it('a new row refused because its parent is not there yet is kept and retried, and dropped after three tries', async () => {
    const trip = createTrip(db, IN_TRIP, { displayName: 'Me' });
    await syncOnce(db, server);
    db.insert(pollOptionsTable)
      .values({ id: 'o1', createdAt: 'x', updatedAt: 'x', pollId: 'p-missing', label: 'Yes' })
      .run();
    db.insert(outbox)
      .values({
        id: 'q1',
        tableName: 'poll_options',
        rowId: 'o1',
        op: 'upsert',
        payload: '{}',
        clientTs: '2026-01-01',
      })
      .run();
    void trip;
    for (let i = 0; i < 2; i++) {
      const r = await syncOnce(db, server);
      expect(r.rejected).toEqual([]);
      expect(db.select().from(pollOptionsTable).all()).toHaveLength(1);
    }
    const last = await syncOnce(db, server);
    expect(last.rejected).toEqual([{ table: 'poll_options', rowId: 'o1' }]);
    expect(db.select().from(pollOptionsTable).all()).toHaveLength(0);
  });

  it('a delete reaches the server as the whole row, marked deleted', async () => {
    const trip = createTrip(db, IN_TRIP, { displayName: 'Me' });
    await syncOnce(db, server);
    deleteRow(db, 'trips', trip.id);
    await syncOnce(db, server);
    const row = server.table('trips').get(trip.id)!;
    expect(row.deleted_at).toBeTruthy();
    expect(row.title).toBe('Japan');
    expect(pendingChanges(db)).toBe(0);
  });
});
