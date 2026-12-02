import { addBooking, addMember, createTrip, type Db } from '@triposaur/db';
import { fireEvent, render, screen } from '@testing-library/react-native';

import PlanItinerary from '@/app/trip/[id]/plan/index';
import PlanOverview from '@/app/trip/[id]/plan/overview';
import { PLAN_TABS } from '@/lib/plan-tabs';
import { makeDb, withData } from '@/testing/test-utils';

// The trip's Overview (Plan 104): is everything for this trip done? The photo with the trip
// on it, "Ready for the trip" with a button on every unfinished line, "Needs a look", and
// polls on a group trip.

let mockParams: Record<string, string> = {};
const mockPush = jest.fn();
const mockNavigate = jest.fn();
const mockStatusBars: (string | undefined)[] = [];
jest.mock('expo-status-bar', () => ({
  StatusBar: ({ style }: { style?: string }) => {
    mockStatusBars.push(style);
    return null;
  },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    navigate: mockNavigate,
    back: jest.fn(),
    replace: jest.fn(),
    dismissTo: jest.fn(),
  }),
  useLocalSearchParams: () => mockParams,
  useGlobalSearchParams: () => mockParams,
  useFocusEffect: (fn: () => void) => require('react').useEffect(fn, [fn]),
}));

function trip(db: Db, dates = true) {
  const t = createTrip(
    db,
    {
      title: 'Japan Trip',
      destination: 'Osaka, Tokyo',
      timeZone: 'Asia/Tokyo',
      currency: 'JPY',
      ...(dates ? { startDate: '2027-03-10', endDate: '2027-03-14' } : {}),
    },
    { displayName: 'Gowtham' },
  );
  mockParams = { id: t.id };
  return t;
}

async function overview(db: Db) {
  await render(withData(db, <PlanOverview />, 'plan'));
}

beforeEach(() => {
  mockPush.mockClear();
  mockNavigate.mockClear();
});

it('opens with the trip over its photo, then Ready for the trip', async () => {
  const db = makeDb();
  trip(db);
  await overview(db);
  expect(screen.getByText('Japan Trip')).toBeTruthy();
  expect(screen.getByText(/Osaka, Tokyo/)).toBeTruthy();
  expect(screen.getByText('Ready for the trip')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Back to trips' })).toBeTruthy();
});

it('no stay yet: Add stay opens a stay booking for the nights without one', async () => {
  const db = makeDb();
  const t = trip(db);
  await overview(db);
  await fireEvent.press(screen.getByRole('button', { name: 'Add stay' }));
  expect(mockPush).toHaveBeenCalledWith(
    `/trip/${t.id}/booking?type=stay&start=2027-03-10&end=2027-03-14`,
  );
});

it('no way there: Add opens a flight booking on the first day', async () => {
  const db = makeDb();
  const t = trip(db);
  await overview(db);
  await fireEvent.press(screen.getByRole('button', { name: 'Add transport' }));
  expect(mockPush).toHaveBeenCalledWith(`/trip/${t.id}/booking?type=flight&start=2027-03-10`);
});

it('budget not set: Set opens Budget, and Plan opens the Itinerary', async () => {
  const db = makeDb();
  const t = trip(db);
  await overview(db);
  await fireEvent.press(screen.getByRole('button', { name: 'Set budget' }));
  expect(mockNavigate).toHaveBeenCalledWith(`/trip/${t.id}/plan/budget`);
  await fireEvent.press(screen.getByRole('button', { name: 'Plan the first stops' }));
  expect(mockNavigate).toHaveBeenCalledWith(`/trip/${t.id}/plan`);
});

it('your checklist is one line that opens it', async () => {
  const db = makeDb();
  const t = trip(db);
  await overview(db);
  expect(screen.getByText('Visa, tickets, packing: start your checklist')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: /Your checklist/ }));
  expect(mockPush).toHaveBeenCalledWith(`/trip/${t.id}/ready`);
});

it('a trip with no dates, bookings or stops: the ready card, and no Needs a look', async () => {
  const db = makeDb();
  trip(db, false);
  await overview(db);
  expect(screen.getByText('Ready for the trip')).toBeTruthy();
  expect(screen.queryByText(/Needs a look/)).toBeNull();
});

it('polls are on Overview only on a group trip', async () => {
  const db = makeDb();
  const t = trip(db);
  await overview(db);
  expect(screen.queryByText(/poll/i)).toBeNull();
  addMember(db, t.id, 'Riya');
  await overview(db);
  await fireEvent.press(screen.getByRole('button', { name: /Polls/ }));
  expect(mockNavigate).toHaveBeenCalledWith(`/trip/${t.id}/plan/polls`);
});

it('the Itinerary no longer carries the ready card or the plan questions', async () => {
  const db = makeDb();
  trip(db);
  // A gap with nothing booked would be a question on Overview.
  addBooking(db, {
    tripId: mockParams.id!,
    type: 'stay',
    title: 'Inn',
    startsAt: '2027-03-12T06:00:00Z',
    endsAt: '2027-03-13T02:00:00Z',
  });
  await overview(db);
  expect(screen.getByText(/Needs a look/)).toBeTruthy();
  await render(withData(db, <PlanItinerary />, 'plan'));
  expect(screen.queryByText('Get ready')).toBeNull();
  expect(screen.queryByText(/Check your plan/)).toBeNull();
});

it('the bar is Overview, Itinerary, Bookings, Budget, Memories; Polls is off it', () => {
  expect(PLAN_TABS.filter((t) => !t.hidden).map((t) => t.label)).toEqual([
    'Overview',
    'Itinerary',
    'Bookings',
    'Budget',
    'Memories',
  ]);
  expect(PLAN_TABS.find((t) => t.name === 'polls')?.hidden).toBe(true);
});

it('the clock and battery are light over the photo', async () => {
  const db = makeDb();
  trip(db);
  mockStatusBars.length = 0;
  await overview(db);
  expect(mockStatusBars.at(-1)).toBe('light');
});

it('a trip without dates but with a booking still opens, dated by the booking', async () => {
  const db = makeDb();
  const t = trip(db, false);
  addBooking(db, {
    tripId: t.id,
    type: 'stay',
    title: 'Inn',
    startsAt: '2027-03-10T06:00:00Z',
    endsAt: '2027-03-12T02:00:00Z',
  });
  await overview(db);
  expect(screen.getByText('Ready for the trip')).toBeTruthy();
});
