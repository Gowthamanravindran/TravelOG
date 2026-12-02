import { addDays } from './dates';
import type { WhereStop } from './whereabouts';

/** Changes to a trip's stops: which to remove, which to re-date, and which to add. */
export interface StopChanges {
  remove: string[];
  update: { id: string; startDate: string; endDate: string }[];
  add: { kind: 'stay'; placeId: string; startDate: string; endDate: string }[];
}

/**
 * "Plan Kyoto instead" (Plan 104): the changes that make `placeId` the city you set for the
 * nights from `startDate` up to (not including) `endDate`. A city you set that overlaps those
 * nights is cut back to the nights outside them: re-dated, split in two, or removed when
 * nothing is left. A stay you named or gave an address is somewhere to sleep, not just a plan,
 * so it is never touched; nor are journeys. Every other night stays as it was.
 */
export function planCityFor(
  stops: readonly WhereStop[],
  fix: { startDate: string; endDate: string; placeId: string },
): StopChanges {
  const out: StopChanges = { remove: [], update: [], add: [] };
  for (const s of stops) {
    if (s.kind !== 'stay' || s.label?.trim() || s.address?.trim()) continue;
    // Its nights, from startDate up to endDate (a one-night stop may share both dates).
    const end = s.endDate > s.startDate ? s.endDate : addDays(s.startDate, 1);
    if (end <= fix.startDate || s.startDate >= fix.endDate) continue;
    const before = s.startDate < fix.startDate;
    const after = end > fix.endDate;
    if (before && after) {
      out.update.push({ id: s.id, startDate: s.startDate, endDate: fix.startDate });
      if (s.placeId)
        out.add.push({ kind: 'stay', placeId: s.placeId, startDate: fix.endDate, endDate: end });
    } else if (before) {
      out.update.push({ id: s.id, startDate: s.startDate, endDate: fix.startDate });
    } else if (after) {
      out.update.push({ id: s.id, startDate: fix.endDate, endDate: end });
    } else {
      out.remove.push(s.id);
    }
  }
  out.add.push({
    kind: 'stay',
    placeId: fix.placeId,
    startDate: fix.startDate,
    endDate: fix.endDate,
  });
  return out;
}
