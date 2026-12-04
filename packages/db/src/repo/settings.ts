import { and, eq } from 'drizzle-orm';

import { newId, nowIso, tx, type Db } from '../db';
import { outbox, settings } from '../schema';

export function getSetting(db: Db, key: string): string | null {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null;
}

export function setSetting(db: Db, key: string, value: string): void {
  db.insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();
}

/**
 * The signed-in account this trips file belongs to (Plan 106), set when the file opens. Device-only;
 * "me" in a trip is the member carrying this account.
 */
export function setAccountId(db: Db, userId: string): void {
  setSetting(db, 'account.userId', userId);
}

export function accountId(db: Db): string | null {
  return getSetting(db, 'account.userId');
}

export interface LocalProfile {
  displayName: string;
  homeCurrency: string;
  upiId: string | null;
}

/** Device-only profile used until accounts exist (Plan 12). */
export function getLocalProfile(db: Db): LocalProfile | null {
  const displayName = getSetting(db, 'profile.displayName');
  if (!displayName) return null;
  return {
    displayName,
    homeCurrency: getSetting(db, 'profile.homeCurrency') ?? 'INR',
    upiId: getSetting(db, 'profile.upiId'),
  };
}

export function saveLocalProfile(db: Db, profile: LocalProfile): void {
  const name = profile.displayName.trim();
  if (!name) throw new RangeError('please enter your name');
  if (!/^[A-Z]{3}$/.test(profile.homeCurrency))
    throw new RangeError('currency must be a 3-letter code');
  tx(db, (db) => {
    setSetting(db, 'profile.displayName', name.slice(0, 60));
    setSetting(db, 'profile.homeCurrency', profile.homeCurrency);
    if (profile.upiId) setSetting(db, 'profile.upiId', profile.upiId.trim());
    // The profile syncs too (Plan 106): one queued change for this account's row.
    const rowId = accountId(db) ?? 'me';
    db.delete(outbox)
      .where(and(eq(outbox.tableName, 'profiles'), eq(outbox.rowId, rowId)))
      .run();
    db.insert(outbox)
      .values({
        id: newId(),
        tableName: 'profiles',
        rowId,
        op: 'upsert',
        payload: JSON.stringify({
          display_name: name.slice(0, 60),
          home_currency: profile.homeCurrency,
          upi_id: profile.upiId?.trim() || null,
          set_up_at: nowIso(),
        }),
        clientTs: nowIso(),
      })
      .run();
  });
}

/**
 * The profile pulled from the server (Plan 106). Once it was set up (Welcome done on some phone),
 * it fills this phone's profile, so a new phone skips Welcome.
 */
export function applyPulledProfile(db: Db, row: Record<string, unknown>): void {
  if (!row.set_up_at || typeof row.display_name !== 'string' || !row.display_name) return;
  setSetting(db, 'profile.displayName', row.display_name.slice(0, 60));
  if (typeof row.home_currency === 'string')
    setSetting(db, 'profile.homeCurrency', row.home_currency);
  if (typeof row.upi_id === 'string' && row.upi_id) setSetting(db, 'profile.upiId', row.upi_id);
}

/** Welcome was done for this account (here or on another phone). */
export function profileSetUp(db: Db): boolean {
  return getLocalProfile(db) !== null;
}
