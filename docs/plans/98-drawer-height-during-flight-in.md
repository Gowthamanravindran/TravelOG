# Plan 98 — The drawer settling does not hold the spin off

After Plan 97 the owner sent a recording: the globe was still slow to start turning. It landed,
then barely moved for 5–8 s before it spun at its normal speed.

## Cause
While the globe flies in, the drawer is still settling and sends its height to the globe.
`setInset` treated the flight in like any move the app asked for, such as a country's page. It
restarted the full 1.8 s flight and held the spin off for 8 s. The desktop check never sent a
height mid-flight, so it did not see this.

## Change (`globeHtml.ts`)
- The flight in is kept as `arrival`.
- A height sent during the flight in aims the flight again at the new height:
  - it uses the time the flight had left (at least 0.3 s) and does not start over;
  - it holds the spin off only until the flight lands.
- With Reduce motion the short 1.2 s wait stays.
- Moves to a country's page still hold the spin off for 8 s.

## Checks
In `scripts/globe/page-check.py`, `spins_after_arrive` now sends the drawer's height part-way
through the flight. The spin must still take over within 0.3 s of the flight's 1.8 s.
- Before the change: 8.0 s after the height was sent.
- After the change: 1.82 s from the start of the flight.
