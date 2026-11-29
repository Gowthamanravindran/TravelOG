import type { Place } from '@triposaur/core';
import {
  countryByCode,
  countryCodeOnGlobe,
  getFlag,
  searchCities,
  searchCitiesIn,
  type City,
} from '@triposaur/globe';
import { font, type } from '@triposaur/ui';
import { useState, type Dispatch } from 'react';
import { Text, View } from 'react-native';

import { usePlaceSearch } from '@/lib/places';
import type { DraftAction, DraftState } from '@/lib/trip-draft-state';
import { Body, Chip, ChipRow, Field } from '@/ui/kit';
import { ReorderList } from '@/ui/reorder-list';
import { useTheme } from '@/ui/theme';

import { IconButton, ResultRow, StopNumber } from './parts';
import { countryNameOf } from './step-countries';

/**
 * A city from the app's own search, as the flow holds cities. A GeoNames place gets its bare
 * id, so it is the same city as one tapped on the globe; anything else keeps its place id.
 */
function cityFromPlace(p: Place): City | null {
  if (p.kind !== 'city' || p.lat == null || p.lng == null || !p.countryCode) return null;
  return {
    id: p.id.startsWith('gn:') ? p.id.slice(3) : p.id,
    name: p.name,
    countryCode: p.countryCode,
    lat: p.lat,
    lng: p.lng,
  };
}

/**
 * Step 3, "Pick your stops": cities are tapped on the globe in the order they will be
 * visited. Search covers what the globe does not show: the bundled list at once, then the
 * app's own place search for smaller towns.
 */
export function StepCities({
  draft,
  dispatch,
  onPickCity,
  onShowCountry,
  onSearching,
}: {
  draft: DraftState;
  dispatch: Dispatch<DraftAction>;
  onPickCity: (city: City) => void;
  /** Move the globe to one of the picked countries (shown when there are several). */
  onShowCountry: (code: string) => void;
  onSearching: (searching: boolean) => void;
}) {
  const t = useTheme();
  const [query, setQuery] = useState('');
  const q = query.trim();
  // Only the trip's countries are searched: a city elsewhere would quietly add its country
  // to the trip (Plan 96). Countries are picked in the step before.
  const picked = draft.countries;
  const onTrip = (c: City) => !picked.length || picked.includes(countryCodeOnGlobe(c.countryCode));
  const bundled = !q
    ? []
    : picked.length
      ? picked.flatMap((code) => searchCitiesIn(code, q, picked.length > 1 ? 5 : 8))
      : searchCities(q, 8);
  // Our server is asked for the trip's countries too, so its few results are theirs (Plan 102).
  const server = usePlaceSearch(q, null, picked);
  const seen = new Set(bundled.map((c) => c.id));
  const more = q
    ? server.places
        .map(cityFromPlace)
        .filter((c): c is City => !!c && !seen.has(c.id) && onTrip(c))
        .slice(0, 4)
    : [];
  const results = [...bundled, ...more];
  const tripCountries = listOf(picked.map((code) => countryByCode(code)?.name ?? code));

  return (
    <View style={{ gap: 12 }}>
      <Field
        label="Search a city"
        value={query}
        onChangeText={setQuery}
        placeholder={tripCountries ? `A city in ${tripCountries}` : 'Kyoto, Busan…'}
        autoCorrect={false}
        returnKeyType="search"
        onFocus={() => onSearching(true)}
        onBlur={() => onSearching(false)}
      />
      {!q && draft.countries.length > 1 ? (
        <ChipRow>
          {draft.countries.map((code) => (
            <Chip
              key={code}
              label={countryByCode(code)?.name ?? code}
              onPress={() => onShowCountry(code)}
            />
          ))}
        </ChipRow>
      ) : null}
      {q ? (
        <View>
          {results.map((city) => {
            const added = draft.cities.some((c) => c.id === city.id);
            const where = countryNameOf(city);
            return (
              <ResultRow
                key={city.id}
                title={city.name}
                subtitle={[city.region, where].filter(Boolean).join(', ')}
                tag={added ? 'Added' : 'City'}
                flag={getFlag(countryCodeOnGlobe(city.countryCode))}
                accessibilityLabel={added ? `${city.name}, added` : `Add ${city.name}, ${where}`}
                onPress={() => {
                  setQuery('');
                  if (added) return;
                  dispatch({ type: 'addCity', city });
                  onPickCity(city);
                }}
              />
            );
          })}
          {!results.length ? (
            <Body muted>
              {server.searching
                ? 'Searching…'
                : tripCountries
                  ? `No city called “${q}” in ${tripCountries}.`
                  : `No city matches “${q}”.`}
            </Body>
          ) : null}
          {/* The credit the place data asks for, as the destination field shows it. */}
          {more.length && server.attribution ? (
            <Body small muted>
              {server.attribution}
            </Body>
          ) : null}
        </View>
      ) : draft.cities.length ? (
        // The visit order; drag a stop by its handle to change it (Plan 86).
        <ReorderList
          items={draft.cities.map((city) => ({ key: city.id, name: city.name, city }))}
          onMove={(from, to) => dispatch({ type: 'moveCity', from, to })}
          renderRow={({ city }, i) => (
            <>
              <StopNumber n={i + 1} />
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[type.body, { color: t.ink, ...font('text', 600) }]} numberOfLines={1}>
                  {city.name}
                </Text>
                <Text style={[type.caption, { color: t.ink2 }]} numberOfLines={1}>
                  {[city.region, countryNameOf(city)].filter(Boolean).join(', ')}
                </Text>
              </View>
            </>
          )}
          renderEnd={({ city }) => (
            <IconButton
              label={`Remove ${city.name}`}
              icon="close"
              onPress={() => dispatch({ type: 'toggleCity', city })}
            />
          )}
        />
      ) : (
        <Body muted>Tap the cities on the map. Can’t see one? Search for it.</Body>
      )}
    </View>
  );
}

/** "Italy", "Italy or France", "Italy, France or Spain". */
function listOf(names: string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;
}
