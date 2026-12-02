import type { Place } from '@triposaur/core';
import { createTripWithStops, listStops, updateStop, type Db } from '@triposaur/db';

import { applyStayFix, undoStayFix } from '@/lib/plan-fix';
import { makeDb } from '@/testing/test-utils';

// "Plan Kyoto instead" on the phone (Plan 104): the change is saved, and Undo puts the cities
// back exactly, unless the plan changed since.

const city = (id: string, name: string): Place => ({
  id,
  kind: 'city',
  name,
  countryCode: 'JP',
  countryName: 'Japan',
  region: null,
  continent: 'Asia',
  lat: 34.7,
  lng: 135.5,
  timeZone: 'Asia/Tokyo',
  currency: 'JPY',
  population: 0,
  boost: 0,
  aliases: [],
  source: 'geonames',
});

function setUp(): { db: Db; tripId: string } {
  const db = makeDb();
  const trip = createTripWithStops(
    db,
    {
      title: 'Japan Trip',
      startDate: '2026-12-10',
      endDate: '2026-12-14',
      timeZone: 'Asia/Tokyo',
      currency: 'JPY',
    },
    { displayName: 'Gowtham' },
    [
      { placeId: 'gn:osa', startDate: '2026-12-10', endDate: '2026-12-13' },
      { placeId: 'gn:tyo', startDate: '2026-12-13', endDate: '2026-12-14' },
    ],
    [city('gn:osa', 'Osaka'), city('gn:tyo', 'Tokyo'), city('gn:kyo', 'Kyoto')],
  );
  return { db, tripId: trip.id };
}

const shape = (db: Db, tripId: string) =>
  listStops(db, tripId).map((s) => [s.placeId, s.startDate, s.endDate, s.label, s.address]);

const kyotoNights = { startDate: '2026-12-11', endDate: '2026-12-13', bookedPlaceId: 'gn:kyo' };

it('planning Kyoto shortens Osaka and adds Kyoto for those nights', () => {
  const { db, tripId } = setUp();
  applyStayFix(db, tripId, kyotoNights);
  expect(shape(db, tripId)).toEqual([
    ['gn:osa', '2026-12-10', '2026-12-11', null, null],
    ['gn:kyo', '2026-12-11', '2026-12-13', null, null],
    ['gn:tyo', '2026-12-13', '2026-12-14', null, null],
  ]);
});

it('undo puts the cities back exactly', () => {
  const { db, tripId } = setUp();
  const before = shape(db, tripId);
  const record = applyStayFix(db, tripId, kyotoNights);
  expect(undoStayFix(db, record)).toBe(true);
  expect(shape(db, tripId)).toEqual(before);
});

it('undo puts back a city the fix removed', () => {
  const { db, tripId } = setUp();
  const before = shape(db, tripId);
  // All of Tokyo's one night.
  const record = applyStayFix(db, tripId, {
    startDate: '2026-12-13',
    endDate: '2026-12-14',
    bookedPlaceId: 'gn:kyo',
  });
  expect(shape(db, tripId).map((s) => s[0])).toEqual(['gn:osa', 'gn:kyo']);
  expect(undoStayFix(db, record)).toBe(true);
  expect(shape(db, tripId)).toEqual(before);
});

it('undo is refused after the plan changed', () => {
  const { db, tripId } = setUp();
  const record = applyStayFix(db, tripId, kyotoNights);
  const tokyo = listStops(db, tripId).find((s) => s.placeId === 'gn:tyo')!;
  updateStop(db, tokyo.id, { endDate: '2026-12-15' });
  const changed = shape(db, tripId);
  expect(undoStayFix(db, record)).toBe(false);
  expect(shape(db, tripId)).toEqual(changed);
});
