// Plan 108 · the files function's logic: who may upload or download a ticket or document, within
// which limits, and the 5-minute R2 links. Deno-free, so Vitest tests it; files/index.ts wires
// the real database and R2.

import { checkUpload, objectKey, type FileLimits } from './files-core.ts';

export interface FileRecord {
  id: string;
  trip_id: string;
  attachment_id: string;
  uploader: string;
  object_key: string;
  size_bytes: number;
  mime_type: string;
  state: 'pending' | 'stored' | 'deleted';
  created_at: string;
}

export interface FilesDeps {
  /** The signed-in account behind a token, or null. */
  caller(token: string): Promise<string | null>;
  /** `file_access` run as the caller: 'write', 'read' or null. */
  access(token: string, attachmentId: string): Promise<'write' | 'read' | null>;
  /** The attachment as the server has it (any state), or null. */
  attachment(
    id: string,
  ): Promise<{ id: string; trip_id: string; remote_key: string | null; deleted: boolean } | null>;
  limits(): Promise<FileLimits>;
  /** Files counted against the limits: pending and stored. */
  usage(tripId: string, userId: string): Promise<{ tripFiles: number; accountBytes: number }>;
  records: {
    insert(r: Omit<FileRecord, 'id' | 'created_at'>): Promise<void>;
    byKey(key: string): Promise<FileRecord | null>;
    setState(id: string, state: FileRecord['state']): Promise<void>;
    /** Records whose document or trip is deleted, or pending for over a day. */
    sweepable(now: Date, limit: number): Promise<FileRecord[]>;
    forAttachment(attachmentId: string): Promise<FileRecord[]>;
  };
  r2: {
    sign(
      method: 'GET' | 'PUT',
      key: string,
      o?: { contentType?: string; contentLength?: number },
    ): Promise<string>;
    /** The stored object's size, or null when there is none. */
    head(key: string): Promise<number | null>;
    remove(key: string): Promise<void>;
  };
  now(): Date;
  random(): string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** Deletes a few objects nobody needs any more; never fails the request it rides on. */
async function sweep(deps: FilesDeps): Promise<void> {
  try {
    for (const r of await deps.records.sweepable(deps.now(), 20)) {
      await deps.r2.remove(r.object_key);
      await deps.records.setState(r.id, 'deleted');
    }
  } catch {
    // Next call tries again.
  }
}

export async function handle(req: Request, deps: FilesDeps): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const user = token ? await deps.caller(token) : null;
  if (!user) return json(401, { error: 'Sign in first' });

  let body: { action?: string; attachment_id?: string; size?: number; type?: string; key?: string };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Bad request' });
  }
  const id = String(body.attachment_id ?? '');
  // Ids are UUIDs; anything else never reaches the database (final review).
  if (!UUID.test(id)) return json(400, { error: 'attachment_id must be a UUID' });

  await sweep(deps);

  switch (body.action) {
    case 'upload': {
      if ((await deps.access(token, id)) !== 'write') return json(403, { error: 'Not allowed' });
      const att = await deps.attachment(id);
      if (!att || att.deleted) return json(404, { error: 'No such document' });
      // Already stored (the app may have closed before saving the key): give the key back,
      // never a second copy (final review).
      const existing = await deps.records.forAttachment(id);
      const stored = existing.find((r) => r.state === 'stored');
      if (stored) return json(200, { key: stored.object_key, stored: true });
      // An unfinished earlier try of this person's is replaced, so failed uploads never pile up
      // against the trip's or the account's limits.
      for (const r of existing) {
        if (r.state === 'pending' && r.uploader === user) {
          await deps.r2.remove(r.object_key).catch(() => {});
          await deps.records.setState(r.id, 'deleted');
        }
      }
      const size = Number(body.size);
      const type = String(body.type ?? '');
      const check = checkUpload(
        { size, type },
        await deps.usage(att.trip_id, user),
        await deps.limits(),
      );
      if (!check.ok) return json(409, { refused: check.reason });
      const key = objectKey(att.trip_id, id, deps.random());
      await deps.records.insert({
        trip_id: att.trip_id,
        attachment_id: id,
        uploader: user,
        object_key: key,
        size_bytes: size,
        mime_type: type,
        state: 'pending',
      });
      const url = await deps.r2.sign('PUT', key, { contentType: type, contentLength: size });
      return json(200, { url, key });
    }

    case 'confirm': {
      if ((await deps.access(token, id)) !== 'write') return json(403, { error: 'Not allowed' });
      const record = await deps.records.byKey(String(body.key ?? ''));
      if (
        !record ||
        record.attachment_id !== id ||
        record.uploader !== user ||
        record.state === 'deleted'
      ) {
        return json(403, { error: 'Not your upload' });
      }
      const size = await deps.r2.head(record.object_key);
      if (size !== record.size_bytes) {
        if (size !== null) await deps.r2.remove(record.object_key);
        await deps.records.setState(record.id, 'deleted');
        return json(200, { ok: false, reason: size === null ? 'missing' : 'size_mismatch' });
      }
      await deps.records.setState(record.id, 'stored');
      return json(200, { ok: true, key: record.object_key });
    }

    case 'download': {
      const can = await deps.access(token, id);
      if (!can) return json(403, { error: 'Not allowed' });
      const att = await deps.attachment(id);
      const record = att?.remote_key ? await deps.records.byKey(att.remote_key) : null;
      if (
        !att ||
        !record ||
        record.attachment_id !== id ||
        record.trip_id !== att.trip_id ||
        record.state !== 'stored'
      ) {
        return json(404, { error: 'No file for this document yet' });
      }
      return json(200, { url: await deps.r2.sign('GET', record.object_key) });
    }

    case 'remove': {
      // Only a document that is already deleted loses its file; harmless for anyone to ask.
      const att = await deps.attachment(id);
      if (!att?.deleted) return json(200, { ok: true, removed: 0 });
      const records = await deps.records.forAttachment(id);
      for (const r of records) {
        await deps.r2.remove(r.object_key);
        await deps.records.setState(r.id, 'deleted');
      }
      return json(200, { ok: true, removed: records.length });
    }

    default:
      return json(400, { error: 'Unknown action' });
  }
}
