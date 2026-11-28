import type { Place } from '@triposaur/core';
import { saveLocalProfile } from '@triposaur/db';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useReducer } from 'react';

import { StepCities } from '@/components/create-trip/step-cities';
import { draftReducer, emptyDraft } from '@/lib/trip-draft-state';
import { makeDb, withData } from '@/testing/test-utils';

const hampi: Place = {
  id: 'osm:n245612345',
  kind: 'city',
  name: 'Hampi',
  countryCode: 'IN',
  countryName: 'India',
  region: 'Karnataka',
  continent: 'Asia',
  lat: 15.335,
  lng: 76.46,
  timeZone: 'Asia/Kolkata',
  currency: 'INR',
  population: 2800,
  boost: 0,
  aliases: [],
  source: 'osm',
};
jest.mock('@/lib/places', () => ({
  usePlaceSearch: (query: string) =>
    query
      ? { places: [hampi], searching: false, attribution: '© OpenStreetMap contributors' }
      : { places: [], searching: false, attribution: null },
}));
jest.mock('expo-notifications', () => ({ setNotificationHandler: jest.fn() }));

function Harness({ countries = ['IN'] }: { countries?: string[] }) {
  const [draft, dispatch] = useReducer(draftReducer, { ...emptyDraft, step: 'cities', countries });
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

describe('finding a small town that is not in the bundled list (Plan 67)', () => {
  it('shows it from the app’s own search, with the data’s credit, and adds it as a stop', async () => {
    const db = makeDb();
    saveLocalProfile(db, { displayName: 'Gowtham', homeCurrency: 'INR', upiId: null });
    await render(withData(db, <Harness />));
    await fireEvent.changeText(screen.getByLabelText('Search a city'), 'hampi');
    expect(screen.getByText('© OpenStreetMap contributors')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Add Hampi, India' }));
    expect(screen.getByRole('button', { name: 'Remove Hampi' })).toBeTruthy();
  });
});

describe('the search keeps to the trip’s countries (Plan 96)', () => {
  async function search(text: string, countries: string[]) {
    const db = makeDb();
    saveLocalProfile(db, { displayName: 'Gowtham', homeCurrency: 'INR', upiId: null });
    await render(withData(db, <Harness countries={countries} />));
    await fireEvent.changeText(screen.getByLabelText('Search a city'), text);
  }

  it('finds a city in a picked country', async () => {
    await search('rome', ['IT']);
    expect(screen.getByRole('button', { name: 'Add Rome, Italy' })).toBeTruthy();
  });

  it('leaves out cities in countries not picked, from both lists', async () => {
    await search('paris', ['IT']);
    expect(screen.queryByRole('button', { name: /Add Paris/ })).toBeNull();
    // The app's own search found Hampi, in India, which is not on this trip.
    expect(screen.queryByRole('button', { name: /Add Hampi/ })).toBeNull();
    expect(screen.getByText('No city called “paris” in Italy.')).toBeTruthy();
  });

  it('with several countries, finds cities in each', async () => {
    await search('paris', ['IT', 'FR']);
    expect(screen.getByRole('button', { name: 'Add Paris, France' })).toBeTruthy();
  });
});
