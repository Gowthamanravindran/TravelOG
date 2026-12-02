import { planCityFor } from '@triposaur/core';
import {
  addStop,
  deleteStop,
  listStops,
  tx,
  updateStop,
  type Db,
  type TripStop,
} from '@triposaur/db';

/**
 * "Plan Kyoto instead" on the phone (Plan 104): the trip's stops before and after the fix,
 * so it can be undone while nothing else has changed them.
 */
export interface FixRecord {
  tripId: string;
  before: TripStop[];
  after: TripStop[];
}

/** Makes the booked stay's city the one you set for its nights, all in one go. */
export function applyStayFix(
  db: Db,
  tripId: string,
  check: { startDate: string; endDate: string; bookedPlaceId: string },
): FixRecord {
  return tx(db, (db) => {
    const before = listStops(db, tripId);
    const changes = planCityFor(before, {
      startDate: check.startDate,
      endDate: check.endDate,
      placeId: check.bookedPlaceId,
    });
    for (const id of changes.remove) deleteStop(db, id);
    for (const u of changes.update)
      updateStop(db, u.id, { startDate: u.startDate, endDate: u.endDate });
    for (const a of changes.add) addStop(db, { tripId, ...a });
    return { tripId, before, after: listStops(db, tripId) };
  });
}

/**
 * Puts the stops back as they were before the fix. Refused (false, nothing written) when the
 * stops are no longer as the fix left them, so it never undoes a later change.
 */
export function undoStayFix(db: Db, record: FixRecord): boolean {
  return tx(db, (db) => {
    const now = listStops(db, record.tripId);
    if (!sameStops(now, record.after)) return false;
    const was = new Map(record.before.map((s) => [s.id, s]));
    for (const s of now) {
      const old = was.get(s.id);
      if (!old) deleteStop(db, s.id);
      else if (!sameStop(s, old)) updateStop(db, s.id, fields(old));
      was.delete(s.id);
    }
    // What the fix removed comes back, with the same details (and a new id).
    for (const s of was.values()) addStop(db, { tripId: record.tripId, ...fields(s) });
    return true;
  });
}

const fields = (s: TripStop) => ({
  kind: s.kind,
  placeId: s.placeId,
  toPlaceId: s.toPlaceId,
  startDate: s.startDate,
  endDate: s.endDate,
  label: s.label,
  address: s.address,
  notes: s.notes,
});

const sameStop = (a: TripStop, b: TripStop) =>
  JSON.stringify(fields(a)) === JSON.stringify(fields(b));

function sameStops(a: TripStop[], b: TripStop[]): boolean {
  if (a.length !== b.length) return false;
  const byId = new Map(b.map((s) => [s.id, s]));
  return a.every((s) => {
    const other = byId.get(s.id);
    return !!other && sameStop(s, other);
  });
}
