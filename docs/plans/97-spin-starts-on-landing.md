# Plan 97 — The globe spins as soon as it has flown in

The owner said that after the globe loads, it takes a long time to start spinning, and asked for
a faster spin or a shorter wait.

## Before
- After the flight in (1.8 s, slowing to a stop), the spin was held off for 1.2 s more. That added
  up to about 3 s from the start of the flight, and well over a second of a still globe.
- The spin then started at full speed at once.
- The spin turned 6° a second, a full turn a minute.
- Found while measuring: a move ending and the hold-off timer could both start a spin step, a
  moment apart. The second step cut the first one short.

## Change (`globeHtml.ts`)
- After the flight in, the spin is held off only for the flight itself, so it takes over as the
  flight lands.
- With Reduce motion there is no flight, and the 1.2 s wait stays.
- After a move to a country's page, the wait also stays as before.
- The first spin step speeds up evenly from still over a second, since the flight ends still.
- The spin turns 8° a second, a full turn in 45 s.
- A spin step that has started cancels the hold-off timer, so it is not started twice.

## Checks
`scripts/globe/page-check.py` has a new check, `spins_after_arrive`: the spin must take over
within 0.3 s of the flight's length. It measured 3.05 s before the change and 1.85 s after,
against a 1.8 s flight.

Sampled turning speed across the hand-off: 0 at the end of the flight, rising to 8° a second over
about a second, then steady.
