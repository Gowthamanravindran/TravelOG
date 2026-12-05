// Plan 108 · decisions for ticket and document files, shared by the files function and its tests.

/** The limits in `app_config` (changeable without an app release). */
export interface FileLimits {
  perTrip: number;
  maxBytes: number;
  perAccount: number;
  types: string[];
}

export type UploadRefusal = 'too_big' | 'wrong_type' | 'bad_size' | 'trip_full' | 'account_full';

/** Whether one more file of this size and type fits, given what is already stored. */
export function checkUpload(
  file: { size: number; type: string },
  usage: { tripFiles: number; accountBytes: number },
  limits: FileLimits,
): { ok: true } | { ok: false; reason: UploadRefusal } {
  if (!limits.types.includes(file.type)) return { ok: false, reason: 'wrong_type' };
  // A whole number of bytes above zero (final review): anything else can't be signed honestly.
  if (!Number.isInteger(file.size) || file.size < 1) return { ok: false, reason: 'bad_size' };
  if (file.size > limits.maxBytes) return { ok: false, reason: 'too_big' };
  if (usage.tripFiles >= limits.perTrip) return { ok: false, reason: 'trip_full' };
  if (usage.accountBytes + file.size > limits.perAccount) {
    return { ok: false, reason: 'account_full' };
  }
  return { ok: true };
}

/** Where a file is kept in the bucket: unguessable, and never shown to people. */
export function objectKey(tripId: string, attachmentId: string, random: string): string {
  return `trips/${tripId}/${attachmentId}/${random}`;
}
