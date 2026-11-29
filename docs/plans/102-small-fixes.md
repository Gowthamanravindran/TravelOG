# Plan 102 — Four small fixes: dev-log warnings, drawer at start-up, one-command photo upload, countries in the place search

**Status:** ✅ Built. The place-search change takes effect once the database and function are deployed.

The owner asked for these while setting up Cloudflare and photos; none of them depends on that.

## 1. No warnings in the development log
- **Import cycles:** Metro warned about `Require cycle: globe-stage.tsx -> trips-panel.tsx / explore/panel.tsx / profile/panel.tsx -> globe-stage.tsx`.
  - What the panels need from the stage now lives in `components/stage.ts`: the scene and stage types, `StageContext`, `useStage`, `useStageScene`, `isTabPath` and `stageTabFor`.
  - `globe-stage.tsx` draws the stage and the panels, and imports from `stage.ts`.
- **`isFocused` while drawing:** React Navigation warned that `navigation.isFocused() was called while rendering the screen '__root'`.
  - `useShown` (`data/provider.tsx`) now counts a screen as shown on its first draw, which reads its data then anyway.
  - It asks for focus once the screen has drawn, and keeps following the focus and blur events.
- **Tests:**
  - `no-require-cycles.test.ts` maps the run-time imports of the app and the globe package and fails on any cycle. Type-only imports don't count, as they are dropped from the built app. It found the three cycles before the change.
  - `use-shown.test.tsx` checks that focus isn't asked while the screen draws, and that a screen out of view is still known as such.

## 2. The drawer stays put at start-up
The drawers on the globe rested at a share of the stage, which ends above the tab bar. At start-up the bar is measured late: first not at all, then its real height. Each step moved the drawer's top edge, as seen in the owner's recording.
- **The rule** (`drawerHeight` in `components/stage.ts`): a drawer's top edge is placed against the whole screen (the stage plus the bar) with the bar's expected height (`tabBarGuess`: its padding, icons and labels, plus the gesture-bar gap). Only the drawer's own height takes up any difference.
- **With the bar as tall as expected,** the drawer is exactly the share of the stage it was before, so nothing looks different once settled.
- **The stage** keeps the screen's total height and works out its own height from it at once when the bar changes, instead of a layout later.
- **The panels** use it: Trips, Explore and Profile.
- **Test:** `drawer-height.test.ts`. The top edge is the same whatever the bar measures, and matches the old size with the expected bar.

## 3. `pnpm media:upload`
`scripts/media/keychain.mjs` runs `pnpm media:destinations` with the R2 upload token read from the Mac's Keychain, for that run only.
- **Keychain entries:** `triposaur-r2-account`, `triposaur-r2-key-id` and `triposaur-r2-secret`. A value already set in the terminal wins.
- **When an entry is missing,** it prints the `security add-generic-password -U -a "$USER" -s … -w` commands to save it. Each asks for the value, so it never shows on screen or stays in the shell history.
- **Elsewhere than a Mac,** it says to set the values in the terminal and run `pnpm media:destinations`.
- **Tests:** `scripts/media/keychain.test.mjs`. It checks that each value is read, that terminal values win, that missing entries are named, and that the help never shows a value. It runs in `pnpm test`.
- **Docs:** `docs/14` §3 step 6 and `data/destinations/README.md`.

## 4. The stops search asks the server for the trip's countries
Plan 96 kept the stops search to the trip's countries on the phone, but the server was asked worldwide and its few results were filtered afterwards, so a small town could be crowded out. Now:
- **Database:** migration `20261130120000_search_places_countries.sql`. `search_places(q, lim, countries text[] default null)` keeps to those countries; null or an empty list searches everywhere. The old two-argument version is dropped, and calls with only `q` and `lim` reach the new one.
- **Function** (`place-search`): a `countries=IN,FR` parameter goes to the database search and to the outside lookup as `filter=countrycode:in,fr`.
  - `parseCountries` keeps two-letter codes, upper-cased, at most ten, so nothing else reaches the query;
  - `countryFilter` builds the lookup's filter.
- **App:** `searchServer` and `usePlaceSearch` take the countries, and the stops step passes the trip's. The answer is matched to the query and countries together.
- **Tests:**
  - `supabase/tests/02_places_countries.test.sql` covers one country, none matching, several, none given, and an empty list.
    - CI runs it with pgTAP.
    - Here it ran on a local Postgres 16 with the migrations and a small stand-in for pgTAP's functions, because Supabase's images can't be downloaded in this environment. `01_places.test.sql` passed the same way.
  - The function's helpers: `packages/core/src/places-osm.test.ts`.
  - The app: `place-search-countries.test.tsx`.
- **Deploying:** `db-deploy.yml` pushes the migration and deploys the function on a push to `main`, or when run by hand once the Supabase secrets are set (`docs/14` §4). Until then the app's own filter works as before. An older function with the new database also works, because its calls carry only `q` and `lim`.
