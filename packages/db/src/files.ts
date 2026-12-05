import { addDays } from '@triposaur/core';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';

import { updateRow, type Db } from './db';
import { attachments, outbox, trips } from './schema';

/**
 * Ticket and document files (Plan 108). A document added on this phone uploads once its row is
 * on the server; a document added elsewhere downloads ahead of an upcoming trip on Wi-Fi, or
 * when it's opened. Photos aren't uploaded.
 */

export type FileRefusal = 'too_big' | 'wrong_type' | 'bad_size' | 'trip_full' | 'account_full';

/** The `files` function, through Supabase on the phone and a fake in tests. */
export interface FilesServer {
  upload(
    attachmentId: string,
    size: number,
    type: string,
  ): Promise<
    { url: string; key: string } | { key: string; stored: true } | { refused: FileRefusal }
  >;
  confirm(attachmentId: string, key: string): Promise<{ ok: boolean; reason?: string }>;
  download(attachmentId: string): Promise<{ url: string }>;
  remove(attachmentId: string): Promise<void>;
}

/** Files on this phone: expo-file-system on the phone, a map in tests. */
export interface FileIO {
  exists(uri: string): boolean;
  size(uri: string): number;
  put(url: string, uri: string, type: string): Promise<void>;
  /** Downloads into the account's folder and returns the file's new address. */
  get(url: string, attachmentId: string, name: string): Promise<string>;
}

export interface FilesResult {
  uploaded: number;
  downloaded: number;
  refused: number;
  offline: boolean;
  error?: string;
}

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'];
/** Documents download ahead of trips starting within this many days. */
const AHEAD_DAYS = 14;

/** Refusals that can change (room frees up): retried, unlike a file that's too big. */
const PASSING: FileRefusal[] = ['trip_full', 'account_full'];

const NOTES: Record<FileRefusal, string> = {
  too_big: 'over 5 MB',
  wrong_type: 'not a PDF or image',
  bad_size: "couldn't read its size",
  trip_full: 'this trip has 50 documents',
  account_full: 'your account is full',
};

/** Refused when picking, before the file is added (the server checks again). */
export function pickLimitError(size: number, type: string): 'too_big' | 'wrong_type' | null {
  if (!TYPES.includes(type)) return 'wrong_type';
  if (size > MAX_BYTES) return 'too_big';
  return null;
}

type Attachment = typeof attachments.$inferSelect;

function queuedRows(db: Db): Set<string> {
  return new Set(
    db
      .select({ r: outbox.rowId })
      .from(outbox)
      .where(eq(outbox.tableName, 'attachments'))
      .all()
      .map((o) => o.r),
  );
}

/** Live documents with a file here and none on the server, whose row is already on the server. */
function toUpload(db: Db, io: FileIO): Attachment[] {
  const queued = queuedRows(db);
  return db
    .select()
    .from(attachments)
    .where(
      and(
        isNull(attachments.deletedAt),
        isNull(attachments.remoteKey),
        isNull(attachments.uploadState),
        isNotNull(attachments.localUri),
      ),
    )
    .all()
    .filter((a) => !queued.has(a.id) && io.exists(a.localUri!));
}

/** Documents on the server but not on this phone, of trips under way or starting soon. */
function toDownload(db: Db, io: FileIO, today: string): Attachment[] {
  const until = addDays(today, AHEAD_DAYS);
  const soon = new Set(
    db
      .select({ id: trips.id, start: trips.startDate, end: trips.endDate })
      .from(trips)
      .where(isNull(trips.deletedAt))
      .all()
      .filter((t) => t.start && t.start <= until && (t.end ?? t.start) >= today)
      .map((t) => t.id),
  );
  return db
    .select()
    .from(attachments)
    .where(and(isNull(attachments.deletedAt), isNotNull(attachments.remoteKey)))
    .all()
    .filter((a) => soon.has(a.tripId) && !(a.localUri && io.exists(a.localUri)));
}

/** Records where a downloaded file is; device-only, so nothing is queued. */
function setLocalUri(db: Db, id: string, uri: string): void {
  db.update(attachments).set({ localUri: uri }).where(eq(attachments.id, id)).run();
}

const isNetwork = (e: unknown) =>
  /network request failed|failed to fetch|fetch failed|network error|timed? ?out/i.test(
    String((e as { message?: string })?.message ?? e),
  );

/**
 * One pass: uploads what is waiting, then (on Wi-Fi) downloads what upcoming trips need. Stops at
 * the first network failure; never throws.
 */
export async function filesOnce(
  db: Db,
  server: FilesServer,
  io: FileIO,
  opts: { wifi: boolean; today: string },
): Promise<FilesResult> {
  const result: FilesResult = { uploaded: 0, downloaded: 0, refused: 0, offline: false };
  // One document going wrong never stops the others; only losing the network stops the pass
  // (final review).
  const fail = (e: unknown): boolean => {
    result.error = String((e as { message?: string })?.message ?? e).slice(0, 200);
    if (isNetwork(e)) result.offline = true;
    return result.offline;
  };

  for (const a of toUpload(db, io)) {
    try {
      const size = io.size(a.localUri!);
      const type = a.mimeType ?? 'application/octet-stream';
      const link = await server.upload(a.id, size, type);
      if ('refused' in link) {
        const passing = PASSING.includes(link.refused);
        db.update(attachments)
          .set({ uploadState: passing ? null : 'refused', uploadNote: NOTES[link.refused] })
          .where(eq(attachments.id, a.id))
          .run();
        result.refused++;
        continue;
      }
      if (!('stored' in link)) {
        await io.put(link.url, a.localUri!, type);
        const confirmed = await server.confirm(a.id, link.key);
        if (!confirmed.ok) continue; // Tried again next pass.
      }
      db.update(attachments).set({ uploadNote: null }).where(eq(attachments.id, a.id)).run();
      updateRow(db, 'attachments', a.id, { remoteKey: link.key });
      result.uploaded++;
    } catch (e) {
      if (fail(e)) return result;
    }
  }
  if (opts.wifi) {
    for (const a of toDownload(db, io, opts.today)) {
      try {
        const { url } = await server.download(a.id);
        setLocalUri(db, a.id, await io.get(url, a.id, a.name));
        result.downloaded++;
      } catch (e) {
        if (fail(e)) return result;
      }
    }
  }
  return result;
}

/** Opening a document that isn't on this phone: download it now, on any connection. */
export async function downloadNow(
  db: Db,
  server: FilesServer,
  io: FileIO,
  attachmentId: string,
): Promise<string> {
  const a = db.select().from(attachments).where(eq(attachments.id, attachmentId)).get();
  if (!a?.remoteKey) throw new Error('This document has no backed-up file yet');
  const { url } = await server.download(a.id);
  const uri = await io.get(url, a.id, a.name);
  setLocalUri(db, a.id, uri);
  return uri;
}
