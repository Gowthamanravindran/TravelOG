# Plan 95 — The night sky covers the whole globe while it starts

Reported with a screen recording: on start-up the globe seemed to get stuck and load a second time.

## What the recording shows
It loads only once. Frame by frame:
1. The star sky shows while the globe starts.
2. The drawer slides lower for a moment as the screen settles (tab bar measured, text loaded).
3. The globe, already drawn behind the sky, shows through a strip just above the drawer and
   slides down with it.
4. The strip closes when the drawer settles back, and the globe is gone again.
5. Then the sky fades and the globe arrives.

The sky stopped at the height the drawer was last said to cover (`bottom: bottomInset`). When the
drawer moved lower than that, the gap between the sky and the drawer was open to the globe.

## Change
- `GlobeMap`: a `loading` function is drawn over the whole globe, down under the drawer, and is
  told how much is covered: `loading(ready, covered)`. A plain `loading` node is unchanged.
- `StarWarp`: the sky (and its fade) fills the whole area. The stars, the glow and the words are
  drawn in the part above `covered`, so they still come from the middle of what shows.

The drawer still settles in a few small steps on start-up. Now the sky moves with it and covers
the globe until it fades.

## Checks
`globe-start-cover.test.tsx`:
- the sky reaches the bottom of the globe;
- the stars stop at the covered height.

Both tests failed before the change.
