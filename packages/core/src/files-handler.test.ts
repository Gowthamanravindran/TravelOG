import { beforeEach, describe, expect, it } from 'vitest';

import {
  handle,
  type FileRecord,
  type FilesDeps,
} from '../../../supabase/functions/_shared/files-handler';

const LIMITS = {
  perTrip: 50,
  maxBytes: 5 * 1024 * 1024,
  perAccount: 1024 * 1024 * 1024,
  types: ['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'],
};

/** A small world: Alice owns trip t1 with ticket aaaaaaaa-0000-4000-8000-000000000001; Vera views it; Bob is a stranger. */
function world() {
  const users: Record<string, string> = { alice: 'u-alice', vera: 'u-vera', bob: 'u-bob' };
  const access: Record<string, Record<string, 'write' | 'read'>> = {
    alice: {
      'aaaaaaaa-0000-4000-8000-000000000001': 'write',
      'aaaaaaaa-0000-4000-8000-000000000002': 'write',
    },
    vera: {
      'aaaaaaaa-0000-4000-8000-000000000001': 'read',
      'aaaaaaaa-0000-4000-8000-000000000002': 'read',
    },
  };
  const attachments: Record<
    string,
    { id: string; trip_id: string; remote_key: string | null; deleted: boolean }
  > = {
    'aaaaaaaa-0000-4000-8000-000000000001': {
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      trip_id: 't1',
      remote_key: null,
      deleted: false,
    },
    'aaaaaaaa-0000-4000-8000-000000000002': {
      id: 'aaaaaaaa-0000-4000-8000-000000000002',
      trip_id: 't1',
      remote_key: null,
      deleted: false,
    },
  };
  const records: FileRecord[] = [];
  const objects = new Map<string, number>();
  const removed: string[] = [];
  let n = 0;
  let clock = new Date('2026-12-05T10:00:00Z');
  const deps: FilesDeps = {
    caller: async (token) => users[token] ?? null,
    access: async (token, id) => access[token]?.[id] ?? null,
    attachment: async (id) => attachments[id] ?? null,
    limits: async () => LIMITS,
    usage: async (tripId, userId) => ({
      tripFiles: records.filter((r) => r.trip_id === tripId && r.state !== 'deleted').length,
      accountBytes: records
        .filter((r) => r.uploader === userId && r.state !== 'deleted')
        .reduce((s, r) => s + r.size_bytes, 0),
    }),
    records: {
      insert: async (r) =>
        void records.push({ ...r, id: `r${++n}`, created_at: clock.toISOString() }),
      byKey: async (key) => records.find((r) => r.object_key === key) ?? null,
      setState: async (id, state) => {
        const r = records.find((x) => x.id === id)!;
        r.state = state;
      },
      sweepable: async (now, limit) =>
        records
          .filter(
            (r) =>
              r.state !== 'deleted' &&
              (attachments[r.attachment_id]?.deleted ||
                (r.state === 'pending' && now.getTime() - Date.parse(r.created_at) > 24 * 3600e3)),
          )
          .slice(0, limit),
      forAttachment: async (id) =>
        records.filter((r) => r.attachment_id === id && r.state !== 'deleted'),
    },
    r2: {
      sign: async (method, key, o) =>
        `https://r2/${method}/${key}?ct=${o?.contentType ?? ''}&cl=${o?.contentLength ?? ''}`,
      head: async (key) => objects.get(key) ?? null,
      remove: async (key) => {
        objects.delete(key);
        removed.push(key);
      },
    },
    now: () => clock,
    random: () => `rand${n}`,
  };
  const call = async (who: string | null, body: Record<string, unknown>) => {
    const res = await handle(
      new Request('https://fn/files', {
        method: 'POST',
        headers: who ? { Authorization: `Bearer ${who}` } : {},
        body: JSON.stringify(body),
      }),
      deps,
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  return {
    call,
    records,
    objects,
    removed,
    attachments,
    tick: (ms: number) => (clock = new Date(clock.getTime() + ms)),
  };
}

let w: ReturnType<typeof world>;
beforeEach(() => {
  w = world();
});

const upload = {
  action: 'upload',
  attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
  size: 1000,
  type: 'application/pdf',
};

describe('the files function (Plan 108)', () => {
  it('without a sign-in, nothing', async () => {
    expect((await w.call(null, upload)).status).toBe(401);
  });

  it('a stranger and a viewer get no upload link; a stranger no download link', async () => {
    expect((await w.call('bob', upload)).status).toBe(403);
    expect((await w.call('vera', upload)).status).toBe(403);
    expect(
      (
        await w.call('bob', {
          action: 'download',
          attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
        })
      ).status,
    ).toBe(403);
    expect(w.records).toHaveLength(0);
  });

  it('an owner gets a 5-minute link for that exact size and type, and a pending record', async () => {
    const res = await w.call('alice', upload);
    expect(res.status).toBe(200);
    expect(res.body.key).toMatch(/^trips\/t1\/aaaaaaaa\-0000\-4000\-8000\-000000000001\//);
    expect(res.body.url).toContain('PUT');
    expect(res.body.url).toContain('ct=application/pdf&cl=1000');
    expect(w.records[0]).toMatchObject({ state: 'pending', size_bytes: 1000, uploader: 'u-alice' });
  });

  it('each limit is refused with its reason', async () => {
    expect((await w.call('alice', { ...upload, size: 6 * 1024 * 1024 })).body).toEqual({
      refused: 'too_big',
    });
    expect((await w.call('alice', { ...upload, type: 'application/zip' })).body).toEqual({
      refused: 'wrong_type',
    });
    // 50 other documents already stored in the trip
    for (let i = 0; i < 50; i++) {
      w.records.push({
        id: `x${i}`,
        trip_id: 't1',
        attachment_id: `other-${i}`,
        uploader: 'u-alice',
        object_key: `trips/t1/other-${i}/k`,
        size_bytes: 10,
        mime_type: 'application/pdf',
        state: 'stored',
        created_at: '2026-12-01T00:00:00Z',
      });
    }
    expect((await w.call('alice', upload)).body).toEqual({ refused: 'trip_full' });
  });

  it('confirm stores a file of the declared size, and refuses (deleting it) one that differs', async () => {
    const good = await w.call('alice', upload);
    w.objects.set(good.body.key as string, 1000);
    expect(
      (
        await w.call('alice', {
          action: 'confirm',
          attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
          key: good.body.key,
        })
      ).body,
    ).toEqual({
      ok: true,
      key: good.body.key,
    });
    expect(w.records[0]!.state).toBe('stored');

    const bad = await w.call('alice', {
      ...upload,
      attachment_id: 'aaaaaaaa-0000-4000-8000-000000000002',
    });
    w.objects.set(bad.body.key as string, 9_999_999);
    expect(
      (
        await w.call('alice', {
          action: 'confirm',
          attachment_id: 'aaaaaaaa-0000-4000-8000-000000000002',
          key: bad.body.key,
        })
      ).body,
    ).toEqual({
      ok: false,
      reason: 'size_mismatch',
    });
    expect(w.objects.has(bad.body.key as string)).toBe(false);
    expect(w.records[1]!.state).toBe('deleted');
  });

  it("someone else can't confirm another person's upload", async () => {
    const res = await w.call('alice', upload);
    w.objects.set(res.body.key as string, 1000);
    expect(
      (
        await w.call('vera', {
          action: 'confirm',
          attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
          key: res.body.key,
        })
      ).status,
    ).toBe(403);
  });

  it('a download link only for a stored file that is the document’s own', async () => {
    const res = await w.call('alice', upload);
    expect(
      (
        await w.call('vera', {
          action: 'download',
          attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
        })
      ).status,
    ).toBe(404);
    w.objects.set(res.body.key as string, 1000);
    await w.call('alice', {
      action: 'confirm',
      attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
      key: res.body.key,
    });
    w.attachments['aaaaaaaa-0000-4000-8000-000000000001']!.remote_key = res.body.key as string;
    const dl = await w.call('vera', {
      action: 'download',
      attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
    });
    expect(dl.status).toBe(200);
    expect(dl.body.url).toContain('GET');
  });

  it("remove deletes a deleted document's file; the sweep removes deleted and stale uploads", async () => {
    const one = await w.call('alice', upload);
    w.objects.set(one.body.key as string, 1000);
    await w.call('alice', {
      action: 'confirm',
      attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
      key: one.body.key,
    });
    await w.call('alice', { ...upload, attachment_id: 'aaaaaaaa-0000-4000-8000-000000000002' }); // never finished
    w.attachments['aaaaaaaa-0000-4000-8000-000000000001']!.deleted = true;
    await w.call('alice', {
      action: 'remove',
      attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
    });
    expect(w.removed).toContain(one.body.key);
    w.tick(25 * 3600e3);
    await w.call('vera', {
      action: 'download',
      attachment_id: 'aaaaaaaa-0000-4000-8000-000000000002',
    }); // any call sweeps
    expect(w.records.every((r) => r.state === 'deleted')).toBe(true);
  });

  it('asking again for the same document replaces its unfinished upload, so failures never fill a trip', async () => {
    for (let i = 0; i < 60; i++) await w.call('alice', upload);
    expect(w.records.filter((r) => r.state === 'pending')).toHaveLength(1);
    expect(
      (await w.call('alice', { ...upload, attachment_id: 'aaaaaaaa-0000-4000-8000-000000000002' }))
        .status,
    ).toBe(200);
  });

  it('a document already stored gets its key back instead of a second copy', async () => {
    const res = await w.call('alice', upload);
    w.objects.set(res.body.key as string, 1000);
    await w.call('alice', {
      action: 'confirm',
      attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
      key: res.body.key,
    });
    // The app was closed before it saved the key: asking again returns it, nothing new is stored.
    const again = await w.call('alice', upload);
    expect(again.body).toEqual({ key: res.body.key, stored: true });
    expect(w.records).toHaveLength(1);
  });

  it('a size that is not a whole number of bytes above zero is refused', async () => {
    expect((await w.call('alice', { ...upload, size: 0 })).body).toEqual({ refused: 'bad_size' });
    expect((await w.call('alice', { ...upload, size: 1.5 })).body).toEqual({ refused: 'bad_size' });
  });

  it('an id that is not a uuid is a bad request', async () => {
    expect((await w.call('alice', { action: 'remove', attachment_id: 'x,id.neq.y' })).status).toBe(
      400,
    );
  });

  it("a download link only for a file of the document's own trip", async () => {
    const res = await w.call('alice', upload);
    w.objects.set(res.body.key as string, 1000);
    await w.call('alice', {
      action: 'confirm',
      attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
      key: res.body.key,
    });
    w.attachments['aaaaaaaa-0000-4000-8000-000000000001']!.remote_key = res.body.key as string;
    w.records[0]!.trip_id = 't-other';
    expect(
      (
        await w.call('vera', {
          action: 'download',
          attachment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
        })
      ).status,
    ).toBe(404);
  });
});
