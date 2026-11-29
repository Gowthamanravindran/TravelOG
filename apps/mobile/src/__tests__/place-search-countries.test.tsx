import { saveLocalProfile } from '@triposaur/db';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useReducer } from 'react';

import { StepCities } from '@/components/create-trip/step-cities';
import { searchServer } from '@/lib/places';
import { draftReducer, emptyDraft } from '@/lib/trip-draft-state';
import { makeDb, withData } from '@/testing/test-utils';

// Plan 102: the stops step asks our place search for the trip's countries only, so a small town
// there isn't crowded out by bigger places of the same name elsewhere.

jest.mock('expo-constants', () => ({
  expoConfig: {
    extra: { supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'public-anon-key' },
  },
}));
jest.mock('expo-notifications', () => ({ setNotificationHandler: jest.fn() }));

const empty = { ok: true, json: async () => ({ places: [], attribution: null }) } as Response;

afterEach(() => jest.restoreAllMocks());

it('sends the countries with the search', async () => {
  const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(empty);
  await searchServer('ham', undefined, ['IN', 'FR']);
  expect(fetchSpy.mock.calls[0]![0]).toBe(
    'https://example.supabase.co/functions/v1/place-search?q=ham&countries=IN%2CFR',
  );
});

it('without countries, asks as before', async () => {
  const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(empty);
  await searchServer('ham');
  expect(fetchSpy.mock.calls[0]![0]).toBe(
    'https://example.supabase.co/functions/v1/place-search?q=ham',
  );
});

function Harness() {
  const [draft, dispatch] = useReducer(draftReducer, {
    ...emptyDraft,
    step: 'cities',
    countries: ['IN', 'FR'],
  });
  return (
    <StepCities
      draft={draft}
      dispatch={dispatch}
      onPickCity={() => {}}
      onShowCountry={() => {}}
      onSearching={() => {}}
    />
  );
}

it('the stops step searches the trip’s countries', async () => {
  const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(empty);
  const db = makeDb();
  saveLocalProfile(db, { displayName: 'Gowtham', homeCurrency: 'INR', upiId: null });
  await render(withData(db, <Harness />));
  await fireEvent.changeText(screen.getByLabelText('Search a city'), 'ham');
  await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
  expect(String(fetchSpy.mock.calls[0]![0])).toContain('countries=IN%2CFR');
});
