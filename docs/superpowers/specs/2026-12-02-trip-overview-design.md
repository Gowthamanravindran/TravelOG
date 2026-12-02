# Trip Overview tab — design

**Date:** 2026-12-02 · **Status:** awaiting the owner's approval · **Next:** implementation plan

## Why

The owner wants one place, when a trip opens, that answers **"is everything for this trip done?"**: stays booked for every night, tickets booked, the checklist done, and nothing in the bookings that disagrees with the plan. Today the readiness card is a single line above the itinerary, the plan warnings sit inside the itinerary, and the trip photo is a small tile. The trip screen is all about the day plan, and there is nowhere to see at a glance what is left to sort.

His example of a disagreement: he plans **Osaka for days 2–3** but **books a hotel in Kyoto** for those nights. Today the app doesn't notice. A city planned on the globe silently wins over a booked hotel's city.

## Goals
- **A new Overview tab,** opened first for trips still being planned (`planning` and `upcoming`).
- **A large cover photo** at the top of Overview, with the trip's title, places and dates on it, and the status chips beneath.
- **"Ready for the trip" in the main body:** everything still to do, each unfinished line with **its own button** that goes straight to doing it. This is the owner's choice of "shortcuts".
- **"Needs a look":** where the bookings and the plan disagree. This includes the **new Osaka/Kyoto case**, with a **one-tap fix** that can be undone.
- **The Itinerary tab** stays the day plan, without the readiness card or the warnings.

## Non-goals
- Trips that have started (`live`) and finished ones keep their own screens; tapping a finished trip still opens Memories.
- No new readiness items, and no change to how the four automatic items are worked out (Plan 61, Plan 88).
- No database or sync change. Bookings already store their city (`bookings.place_id`), and planned days store theirs (`trip_stops.place_id`).
- No redesign of the Bookings, Budget, Memories or checklist screens.

## Anti-goals (would make it a failure even if it works)
- **Warning about a disagreement that isn't one.** For example "Osaka" against "Ōsaka", the same city under two place ids, or a day trip with no hotel.
- **A fix that silently loses the person's plan.** The one-tap fix must keep everything outside the clashing nights and be undoable.
- **Overview turning into another long list to scroll through.** It shows what is left to do; finished things stay short.
- **A bar with six tabs** on group trips.

## Approaches considered
1. **A new Overview tab with its own header.** *Chosen by the owner.* It matches the mock, keeps "what's left?" apart from "what's on day 2?", and reuses the readiness and plan-check logic. It is the most work, because the header becomes per-tab.
2. **Overview as the top of the Itinerary tab,** with a large photo and readiness scrolling away to the day plan. Less work, but the owner asked for a separate tab, and mixing the two is what makes today's screen busy.
3. **Overview as a screen before the tabs.** Ruled out: one extra tap to reach the plan, every time.

**The fix for a mismatch:**
- **(a)** "Plan Kyoto instead" changes those days in the plan in one tap. *Chosen.*
- **(b)** The button opens those days in the Itinerary for the person to change by hand.

(a) won because a one-tap fix is what makes the card worth having; "See booking" covers the case where the booking is the mistake.

## Decisions taken with the owner (see the mock in the conversation of 2026-12-02)

### Tabs (Plan mode)
- **The bar:** **Overview · Itinerary · Bookings · Budget · Memories.**
- **Polls** leaves the bar. On group trips (more than one member) it becomes a card on Overview, and the polls list stays reachable from that card. Alone, there is no polls card, as today.
- **Opening a trip:** a `planning` or `upcoming` trip opens on Overview, through `tripHref`. Other links into Plan mode that mean the day plan keep landing on Itinerary.

### Overview layout, top to bottom
1. **Cover:**
   - **The photo:** full width, about the top third of the screen. It is the trip's cover (`useTripCover`), with the same 3D-art fallback when there's no photo.
   - **Over it:** the back button and the trip menu, with the same actions as today's header, plus the title and the "places · dates" line on a dark band at the bottom of the photo, and the photo credit.
   - **Below it:** the status chips (when, people, currency).
   - **Other tabs** keep today's compact header unchanged.
2. **Ready for the trip:**
   - **A heading line:** one progress ring for everything ("3/7"), and the next thing to do ("Next: book a stay for 11–12 Dec").
   - **One line per automatic item** (Plan 61): getting there and back, a stay every night, budget set, first stops planned.
     - **Done lines** show their short detail ("Booked") and nothing else.
     - **Unfinished lines** show what's missing ("2 nights without a stay") and **one button**:
       - getting there and back: **Add** → new booking for a flight, with the trip's first or last day as appropriate;
       - a stay every night: **Add stay** → new stay booking, set to the first run of nights without a stay (the booking form already takes `type`, `start` and `end`);
       - budget set: **Set** → Budget tab;
       - first stops planned: **Plan** → Itinerary tab.
   - **Your checklist:** one line ("Visa, passport, packing · 1 of 3") that opens the checklist screen (`/trip/<id>/ready`). With no checklist items yet, it reads "Visa, tickets, packing: start your checklist".
3. **Needs a look:** shown only when there is something.
   - **The existing questions,** moved here from the Itinerary, with their actions and ✕ as now (Plans 35, 37): no stay for some nights, landing in one city while sleeping in another, two stays on one night.
   - **The new question (below):** "Hotel in Kyoto on 11–12 Dec, but those days are planned in Osaka", with **Plan Kyoto instead** and **See booking**.
4. **Polls:** group trips only. "2 polls waiting for your vote", or "Polls" with "Start a poll" when there are none. It opens the polls list.

### The new check: a booked stay in a different city from the plan
- **When it fires:** for each night, a booked stay (a booking of type `stay`) covers it, a city you set covers it too (a stay you added, including the cities a globe-made trip sets for every night), and the two are **different cities**.
- **What counts as a different city:**
  - both places are cities;
  - their names differ once normalised as place names are elsewhere, so "Osaka" and "Ōsaka" match;
  - an unknown place on either side means no warning.
- **Grouping:** consecutive nights with the same booking and the same planned city form one question. Its key is stable, so dismissing it keeps it dismissed, as with the other questions.
- **Where it lives:** with the other plan checks in `@triposaur/core` (`planChecks`), so it is tested there, and in the order: no stay, landing elsewhere, **stay elsewhere**, two stays.

### "Plan Kyoto instead"
- **What it does:** makes the planned city for those nights the booked hotel's city.
  - Any city you set that overlaps those nights is cut back to the nights outside them: shortened, split in two, or removed if nothing is left.
  - A city you set is added for exactly those nights.
  - Itinerary items keep their days.
- **What it touches:** only the nights in question. Every other night of the plan stays as it was.
- **Only bare planned cities are changed** *(my call, from the builder check)*.
  - A stay you set that has its own name or address ("Aunt's house") is somewhere to sleep, not just a planned city. That's how Plan 88 already treats it.
  - When such a stay and a hotel booked in another city cover the same night, the question reads "Two places to sleep on 11 Dec: Aunt's house in Osaka and a hotel in Kyoto". It offers **Edit stay** and **See booking**, without the one-tap fix, so a named stay is never cut back, split or renamed by it.
- **Undo:** after the fix, the question is replaced, in the same place, by a line: "Planned Kyoto for 11–12 Dec · **Undo**". Undo puts the cities you set back exactly as they were. The app has no general "undo" message to reuse, so this lives in the card.
  - **How long it stays** *(my call, from the builder check)*: until Overview loses focus, whether by switching tab or leaving the trip.
  - **If the plan changed in between,** for example the cities were edited elsewhere or a change arrived from another phone, Undo is not offered, so it never overwrites a later change. Tests cover the exact restore and the refusal.

### Itinerary tab
Unchanged, except the "Get ready" card and the plan questions are no longer shown above the days. The day strip and the city on each day already follow the planned cities, so they show Kyoto after the fix.

## Constraints (from the project)
- **Design:**
  - colours only from the theme, no hex colours or `fontWeight` in app chrome;
  - every text pair at least 4.5:1, which includes the title and chips over the photo, hence the dark band;
  - motion through `ui/motion.tsx` and Reduce motion respected;
  - React Native practices as in `CLAUDE.md`.
- **Expo Go:** works there; no new native packages.
- **Tests:** every behaviour above has a test (Jest for the app, Vitest for `@triposaur/core`). The new check and the fix get unit tests for:
  - the edge cases: whole stop, start, middle, end, and two stops;
  - the undo restoring exactly.
- **Plan log:** a new numbered plan in `docs/plans/` when built; earlier plans are not edited.

## Left to the builder
- Component names and file layout, how the per-tab header is done (for example, Overview hiding the shared header and drawing its own), and the exact sizes and spacing within the mock's proportions.
- Where the plan-check list is shared between Overview and the old Itinerary spot (it moves; nothing stays behind).
- Whether the polls list becomes a hidden tab route or a stacked screen, as long as the Overview card reaches it and it is not in the bar.
- Copy for edge cases not spelled out here, in the app's existing voice ("Where will you sleep?").
