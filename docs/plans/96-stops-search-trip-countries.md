# Plan 96 — The stops search keeps to the trip's countries

The owner asked: when picking stops for a new trip, the search still finds cities anywhere in
the world; it would be better to show only cities in the countries picked.

## Before
The stops step searched the whole bundled city list and the app's own place search. A city in a
country that was not picked could be added, and quietly added its country to the trip.

## Change (`create-trip/step-cities.tsx`)
- The bundled list is searched only within the picked countries (`searchCitiesIn`):
  - up to 8 results for one country;
  - up to 5 per country for several.
- Results from the app's own place search (smaller towns) are kept only if they are in a picked
  country.
- The field's hint names the countries, for example "A city in Italy or France".
- When nothing matches, the message says where it looked: "No city called “paris” in Italy."
- To add a stop in another country, the person goes back a step and picks that country. That is
  where countries are chosen.
- With no countries picked, which the flow does not allow, the search covers everywhere as before.

## Known limit
The place-search server is still asked without a country, and its few results are filtered on the
phone. A small town can then be crowded out by same-named places elsewhere. Passing the countries
to the server is a later change, because the function would need to be deployed.

## Tests
`create-trip-search.test.tsx` checks that:
- a city in a picked country is found;
- cities in other countries are left out, from both the bundled list and the server results, with
  the message;
- with several countries picked, each one is searched.

The first-trip test in `create-trip.test.tsx` now picks South Korea before adding Seoul.
