# Plan 104 — Trip Overview tab: is everything for this trip done?

**Status:** ✅ Built.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A trip still being planned opens on a new Overview tab with a large cover photo, a "Ready for the trip" card where each unfinished line has a button to do it, and "Needs a look" questions. These include a new one for a booked stay in a different city from the plan, with a one-tap fix and undo.

**Architecture:**
- The new plan checks and the fix's stop changes are pure functions in `@triposaur/core`, next to `planChecks`.
- The app applies them through the stop repository, and keeps an undo record in the Overview's state.
- Overview is a new `plan/overview.tsx` tab, which hides the shared header and draws its own photo hero.
- Polls leaves the bar but stays a route, and Overview links to it.

**Tech Stack:** Expo Router tabs, React Native, `@triposaur/core` (Vitest), `@triposaur/db` (Vitest on better-sqlite3), the app (Jest with jest-expo and RNTL 14).

**Spec:** `docs/superpowers/specs/2026-12-02-trip-overview-design.md` (approved by the owner on 2026-12-02).

## Global Constraints
- Colours only from `useTheme()`. No hex colours or `fontWeight` in app chrome (the style guard enforces this). Fonts from `font(role, weight)`.
- Every text pair at least 4.5:1. Title, places and chips over the photo sit on a dark band. The theme has no such colour yet, so Task 5 adds a `scrim` token (with an `onScrim` text colour) to every theme in `packages/ui/src/themes.ts`, with the pair added to the theme contrast test.
- Motion through `apps/mobile/src/ui/motion.tsx`, respecting Reduce motion.
- No new native packages. No database or sync change.
- Plan log: this file. Earlier plans are not edited.
- Before finishing: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.
- Branch `claude/kind-allen-2woote` only. Never push to `master` or `main`.

## Review Focus
1. **Two places with one city name:** a planned city and a booked stay under two place ids with the same normalised name ("Osaka" and "Ōsaka") must give no question. Covered in Task 1.
2. **Unknown places:** a booked stay with no `placeId`, or a place that isn't a city, gives no question. Covered in Task 1.
3. **A fix that would leave a stop empty:** the stop is removed, never left with `endDate <= startDate`. Covered in Task 2.
4. **Undo after the plan changed elsewhere:** refused, and nothing is written. Covered in Task 3.
5. **A trip without dates, or with no bookings and no stops:** Overview shows the ready card with its "add" buttons and no "Needs a look", and doesn't crash. Covered in Task 5.

---

### Task 1: Two new plan checks in `@triposaur/core`

**Files:**
- Modify: `packages/core/src/whereabouts.ts` (`PlanCheck`, `planChecks`)
- Test: `packages/core/src/whereabouts.test.ts`

**Interfaces:**
- Produces (added to the `PlanCheck` union):
  - `{ key: string; kind: 'stayElsewhere'; bookingId: string; startDate: string; endDate: string; bookedPlaceId: string; plannedPlaceId: string }`
    - key: `stayElsewhere:<bookingId>:<startDate>`;
    - `endDate` is exclusive, the morning after the last night.
  - `{ key: string; kind: 'twoPlacesToSleep'; bookingId: string; stopId: string; startDate: string; endDate: string; bookedPlaceId: string; stopPlaceId: string; stopLabel: string }`
    - key: `twoPlacesToSleep:<bookingId>:<stopId>`.
- The order in `planChecks`' output: noStay, arrivalMismatch, stayElsewhere, twoPlacesToSleep, doubleStay.

**Rule:**
- A night counts for one of these checks when:
  - a stay booking (`set: false` span) covers it;
  - a stay you set (`set: true` span) covers it;
  - both places are known cities (`WherePlace.kind === 'city'`);
  - and `normalizePlace(name)` differs.
- If the stay you set has a non-blank `label` or `address`, the night counts for `twoPlacesToSleep`, with `stopLabel` the label, or else the address. Otherwise it counts for `stayElsewhere`.
- Consecutive nights with the same booking and the same planned place (or stop) form one check.

- [ ] **Step 1: Write the failing tests** in `whereabouts.test.ts` (`describe('a stay booked elsewhere (Plan 104)')`). The place map gains `place('osa','Osaka','Asia/Tokyo')`, `place('osa2','Ōsaka','Asia/Tokyo')` and `place('kyo','Kyoto','Asia/Tokyo')`. Tests:
  - `'a hotel in Kyoto on nights planned in Osaka is one question'`:
    - a set stop `osa` from 07-12 to 07-16;
    - a stay booking `kyo` checking in 07-13 and out 07-15;
    - expect exactly one `stayElsewhere` with `{ startDate: '2026-07-13', endDate: '2026-07-15', bookedPlaceId: 'kyo', plannedPlaceId: 'osa' }`.
  - `'the same city under two names is no question'`: the booking at `osa2`. Expect no `stayElsewhere`.
  - `'a booking without a city is no question'`: `placeId: null`. Expect none.
  - `'a named stay you set is two places to sleep, not a plan to change'`: the set stop has `label: "Aunt's house"`. Expect one `twoPlacesToSleep` with `stopLabel: "Aunt's house"`, and no `stayElsewhere`.
  - `'the question comes after landing elsewhere and before two stays'`: assert the `kind` order on a trip that has an `arrivalMismatch`, a `stayElsewhere` and a `doubleStay`.
- [ ] **Step 2:** `pnpm --filter @triposaur/core exec vitest run src/whereabouts.test.ts`. Expected: the new tests FAIL, because no checks of these kinds are produced.
- [ ] **Step 3: Implement** in `planChecks`, using `spans(inputs).stays` and `inputs.places`, and `normalizePlace` from `./places`.
- [ ] **Step 4:** run the same command. Expected: PASS, with all earlier whereabouts tests still passing.
- [ ] **Step 5: Commit:** "Plan checks: a stay booked in another city from the plan (Plan 104)".

### Task 2: The fix as stop changes, in `@triposaur/core`

**Files:**
- Create: `packages/core/src/plan-fix.ts` (export it from `packages/core/src/index.ts`)
- Test: `packages/core/src/plan-fix.test.ts`

**Interfaces:**
- Consumes: `WhereStop` (`whereabouts.ts`).
- Produces:
  - `export interface StopChanges { remove: string[]; update: { id: string; startDate: string; endDate: string }[]; add: { kind: 'stay'; placeId: string; startDate: string; endDate: string }[] }`
  - `export function planCityFor(stops: readonly WhereStop[], fix: { startDate: string; endDate: string; placeId: string }): StopChanges`

**Rule:**
- Only `kind: 'stay'` stops with a blank `label` and `address` are touched. Their nights run from `startDate` to `endDate`, with `endDate` exclusive (as in the `spans` code). An overlap is cut out:
  - a stop wholly inside → remove;
  - the overlap at its start → update its `startDate` to `fix.endDate`;
  - the overlap at its end → update its `endDate` to `fix.startDate`;
  - a stop covering both sides → update it to end at `fix.startDate`, and `add` a copy of its `placeId` from `fix.endDate` to its old end.
- Always `add` the fix's own stop for exactly the fix's nights.
- Never produce a stop whose end is on or before its start.

- [ ] **Step 1: Write the failing tests:**
  - `'a stop wholly inside the nights is removed'`;
  - `'overlap at the start moves its start'`;
  - `'overlap at the end moves its end'`;
  - `'a stop around the nights is split in two'` (expect one update and two adds: the tail copy and the fix);
  - `'two stops across the nights are both cut'`;
  - `'a named stay is never touched'`;
  - `'stops outside the nights are untouched'`.

  Each asserts the whole `StopChanges` with `toEqual`.
- [ ] **Step 2:** `pnpm --filter @triposaur/core exec vitest run src/plan-fix.test.ts`. Expected: FAIL (the module isn't found).
- [ ] **Step 3: Implement** `planCityFor`.
- [ ] **Step 4:** run the same command. Expected: PASS.
- [ ] **Step 5: Commit:** "Plan Kyoto instead, as stop changes (Plan 104)".

### Task 3: Apply and undo the fix on the phone

**Files:**
- Create: `apps/mobile/src/lib/plan-fix.ts`
- Test: `apps/mobile/src/__tests__/plan-fix.test.ts`

**Interfaces:**
- Consumes:
  - `planCityFor` and `StopChanges` (Task 2);
  - from `@triposaur/db`: `listStops`, `addStop`, `updateStop`, `deleteStop` and `TripStop`.
- Produces:
  - `export interface FixRecord { tripId: string; before: TripStop[]; after: TripStop[] }`. Both are the trip's full stop lists, as rows.
  - `export function applyStayFix(db: Db, tripId: string, check: { startDate: string; endDate: string; bookedPlaceId: string }): FixRecord`
  - `export function undoStayFix(db: Db, record: FixRecord): boolean`
    - It returns false, writing nothing, when the current stops differ from `record.after`, compared on id, kind, placeId, toPlaceId, dates, label, address and notes.
    - Otherwise it deletes stops that aren't in `before`, restores the fields of the ones that changed, and re-adds the removed ones with the same fields and new ids. It then returns true.

- [ ] **Step 1: Write the failing tests** on `makeDb()`, with a trip and stops made through the repository:
  - `'planning Kyoto shortens Osaka and adds Kyoto for those nights'`: assert `listStops` after the fix.
  - `'undo puts the cities back exactly'`: compare the stops' fields, ignoring ids and timestamps, to before.
  - `'undo is refused after the plan changed'`: `updateStop` after the fix, expect `false`, and expect the stops unchanged by the undo.
- [ ] **Step 2:** `pnpm --filter @triposaur/mobile exec jest src/__tests__/plan-fix.test.ts`. Expected: FAIL (the module isn't found).
- [ ] **Step 3: Implement,** with all writes of one fix, or one undo, inside `tx(db, …)` from `@triposaur/db` (all or nothing).
- [ ] **Step 4:** run the same command. Expected: PASS.
- [ ] **Step 5: Commit:** "Apply and undo Plan Kyoto instead (Plan 104)".

### Task 4: The two new questions in "Needs a look"

**Files:**
- Modify: `apps/mobile/src/components/plan-checks.tsx`
- Test: `apps/mobile/src/__tests__/overview-checks.test.tsx`

**Interfaces:**
- Consumes: the `PlanCheck` kinds (Task 1), and `applyStayFix` / `undoStayFix` (Task 3).
- Produces: `PlanChecks({ tripId, where, title? })`.
  - It keeps today's props, with an optional heading that defaults to today's "Check your plan".
  - It holds `const [fixed, setFixed] = useState<{ record: FixRecord; key: string; text: string } | null>(null)`, cleared on blur (`useFocusEffect` cleanup).

**Copy:**
- **stayElsewhere:**
  - title: `Hotel in ${booked} on ${nightsText(start, end)}`;
  - line: `Those days are planned in ${planned}.`;
  - buttons: **Plan ${booked} instead** (`applyStayFix`, then the undo line) and **See booking** (`/trip/<id>/booking?bookingId=<id>`);
  - dismissable.
- **twoPlacesToSleep:**
  - title: `Two places to sleep on ${nightsText(...)}`;
  - line: `${stopLabel} in ${stopPlace} and a hotel in ${booked}.`;
  - buttons: **Edit stay** (`/trip/<id>/stop?stopId=<id>`) and **See booking**;
  - dismissable.
- **The undo line,** in place of the fixed question: `Planned ${booked} for ${nightsText} · ` followed by an **Undo** button. If the undo is refused, the line changes to `The plan changed since; undo is no longer possible.`

- [ ] **Step 1: Write the failing tests:**
  - render `PlanChecks` with a `Where` built by `whereFor(makeDb…)` for a trip with an Osaka stop and a Kyoto stay booking;
  - assert the title `Hotel in Kyoto on …`;
  - press `Plan Kyoto instead`, then assert the undo line and that the stops changed;
  - press `Undo` and assert the stops are back;
  - a named-stay case shows `Two places to sleep` and no `Plan … instead`.
- [ ] **Step 2:** run that test file. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** run it. Expected: PASS, with `plan-checks-design.test.tsx` still passing.
- [ ] **Step 5: Commit:** "Needs a look: stay booked elsewhere, with Plan … instead and Undo (Plan 104)".

### Task 5: The Overview tab

**Files:**
- Create:
  - `apps/mobile/src/app/trip/[id]/plan/overview.tsx`
  - `apps/mobile/src/components/overview-hero.tsx`
  - `apps/mobile/src/components/ready-card.tsx`
  - `apps/mobile/src/components/polls-card.tsx`
- Modify:
  - `apps/mobile/src/app/trip/[id]/plan/_layout.tsx` (tabs)
  - `apps/mobile/src/lib/trip-route.ts` (`tripHref`)
  - `apps/mobile/src/app/trip/[id]/plan/index.tsx` (remove `GetReadyCard`)
  - `apps/mobile/src/components/itinerary-view.tsx` (remove `PlanChecks`)
  - `apps/mobile/src/components/trip-header.tsx` (export the buttons row as `TripHeaderButtons` for reuse; the header itself is unchanged)
  - `packages/db/src/repo/polls.ts` (`pollsWaiting`)
  - `packages/ui/src/themes.ts` and its contrast test (`scrim` and `onScrim`)
- Test:
  - `apps/mobile/src/__tests__/trip-overview.test.tsx`;
  - `apps/mobile/src/__tests__/trip-route.test.tsx` (update);
  - `packages/db/src/repo.test.ts` (`pollsWaiting`).

**Interfaces:**
- **Consumes:** `useTripReadiness` (`lib/readiness.ts`), `useWhere` (`lib/where.ts`), `useTripCover`, `PlanChecks` (Task 4), `nightsWithoutStay`.
- **Produces:**
  - `export function pollsWaiting(db: Db, tripId: string, memberId: string | null): { open: number; waiting: number }`. Open means `lockedAt` is null. Waiting means open polls with no vote from `memberId`.
  - `tripHref`: `planning` and `upcoming` trips go to `/trip/<id>/plan/overview`; everything else as now.
  - **Tabs:** `TABS` becomes overview, index (Itinerary), bookings, budget, memories, then polls with `href: null` on every trip. The overview screen sets `header: () => null`.
  - `ReadyCard({ tripId })`:
    - **Heading:** one `ProgressRing` (`summary.done` / `summary.total`), the title "Ready for the trip", and "Next: …" from `summary.next` (or "All done" when nothing is left).
    - **One row per `auto` item.** Done rows show `detail`. Unfinished rows show `detail` and one button:
      - transport: **Add** → `/trip/<id>/booking?type=flight&start=<trip.startDate, or trip.endDate when only the way back is missing>`;
      - stays: **Add stay** → `/trip/<id>/booking?type=stay&start=<first night without a stay>&end=<the morning after that run>`;
      - budget: **Set** → `router.navigate('/trip/<id>/plan/budget')`;
      - plan: **Plan** → `router.navigate('/trip/<id>/plan')`.
    - **A checklist row:** "Your checklist", plus "<titles of the first three items> · <done> of <n>", or "Visa, tickets, packing: start your checklist" when there are none. It opens `/trip/<id>/ready`.
  - `OverviewHero({ tripId })`:
    - the `RemoteImage` cover, full width with a height of about a third of the window, with the same art fallback as `TripHeader`;
    - `TripHeaderButtons` over it, inside the top inset;
    - the title (`type.display`) and the places · dates line on the dark band at the bottom;
    - the photo credit when there's a photo;
    - the status chips below.
  - `PollsCard({ tripId })`:
    - shown only when the trip has more than one member;
    - "<n> polls waiting for your vote", "<n> open polls", or "Polls · Start a poll";
    - pressing it navigates to `/trip/<id>/plan/polls`.
  - **The Overview screen,** in a `Screen` scroll view: `OverviewHero`, then `ReadyCard`, then `PlanChecks` titled "Needs a look" when `where` exists, then `PollsCard`.

- [ ] **Step 1: Write the failing tests:**
  - **In `trip-route.test.tsx`:** a planning trip and an upcoming trip go to `/plan/overview`; live and completed trips are unchanged.
  - **In `repo.test.ts`:** `pollsWaiting` counts open polls and those without my vote.
  - **In `trip-overview.test.tsx`,** rendering the Overview screen with `withData`:
    - `'shows the trip over its photo and the ready card'` (the title, then "Ready for the trip");
    - `'a missing stay has an Add stay button that opens a stay booking for those nights'` (assert the pushed route with `start` and `end`);
    - `'budget not set has Set, which opens Budget'`;
    - `'a trip with no dates, bookings or stops shows the ready card and no Needs a look'`;
    - `'Polls card only on a group trip'`.
  - **In the existing itinerary tests:** the Get ready card and the plan questions are no longer rendered on the Itinerary tab. Update any test that relied on them there to render Overview instead.
- [ ] **Step 2:** `pnpm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass.
- [ ] **Step 5: Commit:** "Trip Overview tab: photo, ready card with buttons, needs a look, polls (Plan 104)".

### Task 6: Verify on the bundle and close the plan

**Files:** Modify: this file (Status and a Verification section).

- [ ] **Step 1:** `cd apps/mobile && EXPO_OFFLINE=1 npx expo export --platform android --output-dir /tmp/exp-android`. Expected: "Android Bundled".
- [ ] **Step 2:** set Status to ✅ Built and add a Verification section listing the tests, any rulings made, and what the owner checks on the phone:
  - open the Japan trip: it lands on Overview with the castle photo;
  - book a Kyoto hotel for 11–12 Dec: Needs a look shows the question;
  - Plan Kyoto instead, then Undo.
- [ ] **Step 3: Commit,** push to `claude/kind-allen-2woote`, and tell the owner to `git pull`.

## Verification

- Tests: core `whereabouts` (stayElsewhere, twoPlacesToSleep, Osaka/Ōsaka, unknown places) and
  `plan-fix` (7); db `pollsWaiting`; ui contrast over white and black photos; mobile `plan-fix` (4),
  `overview-checks` (6), `trip-overview` (12), `trip-navigation` on the real router, and updated
  `trip-route`, `trip-tabs`, `where`, `checklists`. Full suite green: ui, core, globe, db, mobile 427,
  scripts 31. Android bundle builds.
- Rulings while building:
  - A city you set beats nothing: a stop with a label there now asks "two places to sleep" (the
    old "a place you set wins" test expects that question).
  - Undo lasts while Overview is in view (`useShown`), so it also ends when a booking opens over it.
  - Transport says what is missing (`there`, `back`, `both`), so Add opens the right day.
  - The photo band's scrim is the same dark in every theme; its text passes 4.5:1 over any photo.
  - The trip header was split so Overview can put its buttons over the photo.
  - "Get ready" left the Itinerary; its job is Overview's ready card.
  - Polls stays a real route, left off the bar: `href: null` redirects in Expo Router 58.
- Fixed after the final review: the heading no longer reads "· 0 questions" after a fix, and the
  clock and battery are light over the photo.
- On the phone: a Japan trip opens on Overview with the castle; book a Kyoto hotel for 11–12 Dec
  while those days are planned in Osaka; "Needs a look" asks; tap "Plan Kyoto instead", see the
  Itinerary change; come back and tap Undo.
