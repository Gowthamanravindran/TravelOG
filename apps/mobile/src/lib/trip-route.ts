import { tripState, type TripForState } from '@triposaur/core';

/**
 * Where opening a trip lands (Plan 36): Trip mode while it's on, Memories once
 * it's over, else Plan mode. Screens go straight there, so no empty page slides
 * in first.
 */
export function tripHref(
  trip: TripForState & { id: string },
  now: Date = new Date(),
): `/trip/${string}` {
  const state = tripState(trip, now);
  if (state === 'live') return `/trip/${trip.id}/live`;
  if (state === 'completed' || state === 'archived') return `/trip/${trip.id}/plan/memories`;
  // Still to come: the Overview, is everything done? (Plan 104).
  return `/trip/${trip.id}/plan/overview`;
}
