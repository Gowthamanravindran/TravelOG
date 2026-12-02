import type { Place } from '@triposaur/core';
import { addBooking, createTripWithStops, listStops, updateStop, type Db } from '@triposaur/db';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { PlanChecks } from '@/components/plan-checks';
import { useWhere, whereFor } from '@/lib/where';
import { makeDb, withData } from '@/testing/test-utils';

// "Needs a look" (Plan 104): a hotel booked in another city from the plan, with a one-tap
// "Plan … instead" and Undo; a named stay there instead is two places to sleep, never changed.

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), navigate: jest.fn() }),
}));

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

function japanTrip(): { db: Db; tripId: string } {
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
    [{ placeId: 'gn:osa', startDate: '2026-12-10', endDate: '2026-12-14' }],
    [city('gn:osa', 'Osaka'), city('gn:kyo', 'Kyoto')],
  );
  // 14:00 on the 11th to 11:00 on the 13th in Japan: the nights of 11 and 12 Dec.
  addBooking(db, {
    tripId: trip.id,
    type: 'stay',
    title: 'Kyoto Inn',
    startsAt: '2026-12-11T05:00:00Z',
    endsAt: '2026-12-13T02:00:00Z',
    placeId: 'gn:kyo',
  });
  return { db, tripId: trip.id };
}

const stops = (db: Db, tripId: string) =>
  listStops(db, tripId).map((s) => [s.placeId, s.startDate, s.endDate]);

async function show(db: Db, tripId: string) {
  await render(
    withData(
      db,
      <PlanChecks tripId={tripId} where={whereFor(db, tripId)!} title="Needs a look" />,
      'plan',
    ),
  );
}

// Re-reads the plan after each change, as Overview does.
function Live({ tripId }: { tripId: string }) {
  const where = useWhere(tripId);
  return where ? <PlanChecks tripId={tripId} where={where} title="Needs a look" /> : null;
}

beforeEach(() => mockPush.mockClear());

it('asks about the hotel in Kyoto on nights planned in Osaka', async () => {
  const { db, tripId } = japanTrip();
  await show(db, tripId);
  expect(screen.getByText('Needs a look · 1 question')).toBeTruthy();
  expect(screen.getByText('Hotel in Kyoto on 11–12 Dec')).toBeTruthy();
  expect(screen.getByText('Those days are planned in Osaka.')).toBeTruthy();
});

it('Plan Kyoto instead changes those nights, and Undo puts them back', async () => {
  const { db, tripId } = japanTrip();
  const before = stops(db, tripId);
  await show(db, tripId);
  await fireEvent.press(screen.getByRole('button', { name: 'Plan Kyoto instead' }));
  expect(stops(db, tripId)).toEqual([
    ['gn:osa', '2026-12-10', '2026-12-11'],
    ['gn:kyo', '2026-12-11', '2026-12-13'],
    ['gn:osa', '2026-12-13', '2026-12-14'],
  ]);
  expect(screen.getByText('Planned Kyoto for 11–12 Dec')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
  expect(stops(db, tripId)).toEqual(before);
});

it('Undo says so when the plan changed since', async () => {
  const { db, tripId } = japanTrip();
  await show(db, tripId);
  await fireEvent.press(screen.getByRole('button', { name: 'Plan Kyoto instead' }));
  const kyoto = listStops(db, tripId).find((s) => s.placeId === 'gn:kyo')!;
  updateStop(db, kyoto.id, { label: 'Kyoto Inn' });
  await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.getByText('The plan changed since; undo is no longer possible.')).toBeTruthy();
});

it('See booking opens the hotel', async () => {
  const { db, tripId } = japanTrip();
  await show(db, tripId);
  await fireEvent.press(screen.getByRole('button', { name: 'See booking' }));
  expect(mockPush).toHaveBeenCalledWith(
    expect.stringMatching(new RegExp(`^/trip/${tripId}/booking\\?bookingId=`)),
  );
});

it('a named stay there is two places to sleep, with no change offered', async () => {
  const { db, tripId } = japanTrip();
  const osaka = listStops(db, tripId)[0]!;
  updateStop(db, osaka.id, { label: "Aunt's house" });
  await show(db, tripId);
  expect(screen.getByText('Two places to sleep on 11–12 Dec')).toBeTruthy();
  expect(screen.getByText("Aunt's house in Osaka and a hotel in Kyoto.")).toBeTruthy();
  expect(screen.queryByRole('button', { name: /instead/ })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Edit stay' }));
  expect(mockPush).toHaveBeenCalledWith(`/trip/${tripId}/stop?stopId=${osaka.id}`);
});

it('after Plan Kyoto instead, the question gives way to the Undo line, with no count', async () => {
  const { db, tripId } = japanTrip();
  await render(withData(db, <Live tripId={tripId} />, 'plan'));
  await fireEvent.press(screen.getByRole('button', { name: 'Plan Kyoto instead' }));
  expect(screen.queryByText('Hotel in Kyoto on 11–12 Dec')).toBeNull();
  expect(screen.getByText('Planned Kyoto for 11–12 Dec')).toBeTruthy();
  expect(screen.getByText('Needs a look')).toBeTruthy();
  expect(screen.queryByText(/0 questions/)).toBeNull();
});
