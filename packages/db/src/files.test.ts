import { addDays } from '@triposaur/core';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { deleteRow } from './db';
import { downloadNow, filesOnce, pickLimitError, type FileIO, type FilesServer } from './files';
import { addAttachment, createTrip, setAccountId } from './index';
import { attachments, outbox } from './schema';
import { syncOnce, type SyncServer } from './sync';
import { testDb } from './test-db';

const MB = 1024 * 1024;

/** A server that applies every push and stores files by key (Plan 108). */
function fakeServer() {
  const stored = new Map<string, { attachmentId: string; size: number }>();
  const pending = new Map<string, { attachmentId: string; size: number }>();
  const log: string[] = [];
  let n = 0;
  const files: FilesServer & { offline: boolean } = {
    offline: false,
    async upload(attachmentId, size, type) {
      if (this.offline) throw new TypeError('Network request failed');
      log.push(`upload ${attachmentId}`);
      if (size > 5 * MB) return { refused: 'too_big' };
      if (!type.startsWith('image/') && type !== 'application/pdf')
        return { refused: 'wrong_type' };
      const key = `trips/t/${attachmentId}/${++n}`;
      pending.set(key, { attachmentId, size });
      return { url: `https://r2/put/${key}`, key };
    },
    async confirm(attachmentId, key) {
      const p = pending.get(key);
      if (!p || p.attachmentId !== attachmentId) return { ok: false, reason: 'missing' };
      stored.set(key, p);
      return { ok: true };
    },
    async download(attachmentId) {
      log.push(`download ${attachmentId}`);
      return { url: `https://r2/get/${attachmentId}` };
    },
    async remove(attachmentId) {
      log.push(`remove ${attachmentId}`);
    },
  };
  const sync: SyncServer = {
    push: async (_v, changes) => ({ applied: changes.map((c) => c.id), merged: [], rejected: [] }),
    pull: async (_v, cursor) => ({ rows: {}, profile: null, next_cursor: cursor, has_more: false }),
  };
  return { files, sync, stored, log };
}

/** Files on "this phone": a map of uri → size. */
function fakeIO() {
  const onPhone = new Map<string, number>();
  const puts: string[] = [];
  const io: FileIO = {
    exists: (uri) => onPhone.has(uri),
    size: (uri) => onPhone.get(uri) ?? 0,
    put: async (url) => void puts.push(url),
    get: async (_url, attachmentId, name) => {
      const uri = `file:///docs/accounts/u1/attachments/${attachmentId}-${name}`;
      onPhone.set(uri, 1);
      return uri;
    },
  };
  return { io, onPhone, puts };
}

let db: ReturnType<typeof testDb>;
let s: ReturnType<typeof fakeServer>;
let f: ReturnType<typeof fakeIO>;
const TODAY = '2026-12-05';

function trip(startDate: string | null = '2026-12-15') {
  return createTrip(
    db,
    {
      title: 'Japan',
      timeZone: 'Asia/Tokyo',
      startDate,
      endDate: startDate ? addDays(startDate, 5) : null,
    },
    { displayName: 'Me' },
  );
}

function ticket(tripId: string, name = 'ticket.pdf', size = 300_000, type = 'application/pdf') {
  const uri = `file:///docs/accounts/u1/attachments/${name}`;
  f.onPhone.set(uri, size);
  return addAttachment(db, {
    tripId,
    bookingId: null,
    name,
    mimeType: type,
    sizeBytes: size,
    localUri: uri,
  });
}

const row = (id: string) => db.select().from(attachments).where(eq(attachments.id, id)).get()!;

beforeEach(() => {
  db = testDb();
  setAccountId(db, 'u1');
  s = fakeServer();
  f = fakeIO();
});

describe('ticket files on the phone (Plan 108)', () => {
  it('a new document uploads once its row is on the server, then remote_key syncs', async () => {
    const t = trip();
    const a = ticket(t.id);
    await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    expect(s.log).toEqual([]); // its row is still waiting to sync
    await syncOnce(db, s.sync);
    const result = await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    expect(result.uploaded).toBe(1);
    expect(f.puts).toHaveLength(1);
    expect(row(a.id).remoteKey).toMatch(/^trips\/t\//);
    const queued = db
      .select()
      .from(outbox)
      .all()
      .map((o) => JSON.parse(o.payload));
    expect(queued.some((p) => p.remoteKey === row(a.id).remoteKey)).toBe(true);
  });

  it('offline, it waits', async () => {
    const a = ticket(trip().id);
    await syncOnce(db, s.sync);
    s.files.offline = true;
    const r = await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    expect(r.offline).toBe(true);
    expect(row(a.id).remoteKey).toBeNull();
    expect(row(a.id).uploadState).toBeNull();
  });

  it('documents from before this change upload, and one over 5 MB is refused and stays', async () => {
    const t = trip();
    const small = ticket(t.id, 'small.pdf');
    const big = ticket(t.id, 'big.pdf', 6 * MB);
    await syncOnce(db, s.sync);
    const r = await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    expect(r).toMatchObject({ uploaded: 1, refused: 1 });
    expect(row(small.id).remoteKey).not.toBeNull();
    expect(row(big.id)).toMatchObject({
      remoteKey: null,
      uploadState: 'refused',
      uploadNote: 'over 5 MB',
    });
    // Not tried again on the next run
    s.log.length = 0;
    await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    expect(s.log).toEqual([]);
  });

  it('a deleted document is not uploaded (the server sweeps its file)', async () => {
    const a = ticket(trip().id);
    await syncOnce(db, s.sync);
    deleteRow(db, 'attachments', a.id);
    await syncOnce(db, s.sync);
    await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    expect(s.log).not.toContain(`upload ${a.id}`);
  });

  it('a document from another phone downloads on Wi-Fi for a trip within 14 days, not later or off Wi-Fi', async () => {
    const soon = trip('2026-12-15');
    const later = trip('2027-01-04');
    for (const [t, id] of [
      [soon, 'a-soon'],
      [later, 'a-later'],
    ] as const) {
      db.insert(attachments)
        .values({
          id,
          createdAt: 'x',
          updatedAt: 'x',
          tripId: t.id,
          name: `${id}.pdf`,
          remoteKey: `k-${id}`,
        })
        .run();
    }
    await filesOnce(db, s.files, f.io, { wifi: false, today: TODAY });
    expect(s.log).toEqual([]);
    const r = await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    expect(r.downloaded).toBe(1);
    expect(row('a-soon').localUri).toMatch(/a-soon/);
    expect(row('a-later').localUri).toBeNull();
    // A downloaded file isn't queued as a change: its location is this phone's only.
    expect(
      db
        .select()
        .from(outbox)
        .all()
        .filter((o) => o.rowId === 'a-soon'),
    ).toHaveLength(0);
  });

  it('opening a document without its file downloads it at once', async () => {
    const t = trip('2027-03-01');
    db.insert(attachments)
      .values({
        id: 'a-x',
        createdAt: 'x',
        updatedAt: 'x',
        tripId: t.id,
        name: 'visa.pdf',
        remoteKey: 'k-x',
      })
      .run();
    const uri = await downloadNow(db, s.files, f.io, 'a-x');
    expect(uri).toMatch(/visa\.pdf$/);
    expect(row('a-x').localUri).toBe(uri);
  });

  it('the upload state and note never leave the phone', async () => {
    const t = trip();
    ticket(t.id, 'big.pdf', 6 * MB);
    await syncOnce(db, s.sync);
    await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    const sent: Record<string, unknown>[] = [];
    await syncOnce(db, {
      ...s.sync,
      push: async (_v, changes) => {
        sent.push(...changes.map((c) => c.row));
        return { applied: changes.map((c) => c.id), merged: [], rejected: [] };
      },
    });
    expect(sent.some((r) => 'upload_state' in r || 'upload_note' in r)).toBe(false);
  });

  it('picking: 5 MB and PDFs or images only', () => {
    expect(pickLimitError(5 * MB, 'application/pdf')).toBeNull();
    expect(pickLimitError(5 * MB + 1, 'application/pdf')).toBe('too_big');
    expect(pickLimitError(10, 'application/zip')).toBe('wrong_type');
    expect(pickLimitError(10, 'image/heic')).toBeNull();
  });

  it('a full trip is not final: the document says so, and uploads once there is room', async () => {
    const a = ticket(trip().id);
    await syncOnce(db, s.sync);
    const upload = s.files.upload.bind(s.files);
    s.files.upload = async () => ({ refused: 'trip_full' as const });
    await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    expect(row(a.id)).toMatchObject({
      uploadState: null,
      uploadNote: 'this trip has 50 documents',
    });
    s.files.upload = upload;
    await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    expect(row(a.id)).toMatchObject({ uploadNote: null });
    expect(row(a.id).remoteKey).not.toBeNull();
  });

  it("one document the server won't take doesn't stop the others or the downloads", async () => {
    const t = trip();
    const bad = ticket(t.id, 'bad.pdf');
    const good = ticket(t.id, 'good.pdf');
    db.insert(attachments)
      .values({
        id: 'a-dl',
        createdAt: 'x',
        updatedAt: 'x',
        tripId: t.id,
        name: 'dl.pdf',
        remoteKey: 'k-dl',
      })
      .run();
    await syncOnce(db, s.sync);
    const upload = s.files.upload.bind(s.files);
    s.files.upload = async (id, size, type) => {
      if (id === bad.id) throw new Error('files: Not allowed');
      return upload(id, size, type);
    };
    const r = await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    expect(r).toMatchObject({ uploaded: 1, downloaded: 1, offline: false });
    expect(row(good.id).remoteKey).not.toBeNull();
    expect(r.error).toMatch(/Not allowed/);
  });

  it('a document the server already stored gets its key without uploading again', async () => {
    const a = ticket(trip().id);
    await syncOnce(db, s.sync);
    s.files.upload = async () => ({ key: 'k-already', stored: true as const });
    await filesOnce(db, s.files, f.io, { wifi: true, today: TODAY });
    expect(f.puts).toHaveLength(0);
    expect(row(a.id).remoteKey).toBe('k-already');
  });
});
