import { drawerHeight, tabBarGuess } from '@/components/stage';

// The drawers on the globe rest at a share of the screen. That share used to be of the stage
// above the tab bar, so the drawer's top edge moved each time the bar's height was measured
// at start-up (first nothing, then the real bar). It is now placed against the whole screen,
// with the bar taken out of the drawer's own height (Plan 102).

const SCREEN = 900;
const INSET = 24;
const topEdge = (part: number, bar: number) =>
  SCREEN - bar - drawerHeight(part, { height: SCREEN - bar, bottom: bar, insetBottom: INSET });

it('the top edge stays put while the tab bar is measured', () => {
  for (const part of [0.45, 0.62, 0.88]) {
    const tops = [0, 60, tabBarGuess(INSET), 110].map((bar) => topEdge(part, bar));
    expect(new Set(tops).size).toBe(1);
  }
});

it('with the bar as tall as expected, it rests as before: a share of the stage', () => {
  const bar = tabBarGuess(INSET);
  expect(drawerHeight(0.45, { height: SCREEN - bar, bottom: bar, insetBottom: INSET })).toBe(
    Math.round(0.45 * (SCREEN - bar)),
  );
});

it('the bar estimate follows the tab bar: its parts plus the gesture-bar gap', () => {
  expect(tabBarGuess(34)).toBe(76 + 34);
  expect(tabBarGuess(0)).toBe(76 + 12);
});

it('never below nothing', () => {
  expect(drawerHeight(0.05, { height: 100, bottom: 400, insetBottom: 0 })).toBe(0);
});
