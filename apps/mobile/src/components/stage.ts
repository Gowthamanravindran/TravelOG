import type { CountryTap, Place } from '@triposaur/globe';
import { createContext, useContext, useEffect, type RefObject } from 'react';

import type { GlobeHandle } from '@/components/globe';

// What the tabs share with the globe stage, kept apart from the stage itself so the tabs'
// drawers can use it without importing the stage that draws them (Plan 102).

/** The tabs that draw on the shared globe. */
export type StageTab = 'trips' | 'explore' | 'profile';

/**
 * What a tab asks the globe to show while it is the one in front (Plan 72). Plain data plus
 * what its taps do. Only the focused tab's scene ever reaches the globe, so one tab's marks
 * cannot show on another.
 */
export interface GlobeScene {
  /** ISO alpha-3 codes, filled: picked for a trip, or visited. */
  visitedCountries?: string[];
  candidates?: Place[];
  stops?: Place[];
  /** The country (ISO alpha-3) the tab is showing a page for; the globe turns to it and keeps it. */
  focus?: string;
  /** 'focus': the page outlines and zooms to a tapped country. 'report': the app decides. */
  tapMode: 'focus' | 'report';
  countryTapEnabled?: boolean;
  onCountryPress?: (country: CountryTap) => void;
  onCandidatePress?: (place: Place) => void;
  onPlacePress?: (place: Place) => void;
  spin: boolean;
  /** Points of the stage, from the bottom, that the tab's drawer covers. */
  covered: number;
}

export interface Stage {
  globe: RefObject<GlobeHandle | null>;
  /** The stage's height: the screen above the tab bar. */
  height: number;
  /** A drawer height that covers the globe completely (up to the status bar). */
  full: number;
  setScene: (tab: StageTab, scene: GlobeScene | null) => void;
}

export const StageContext = createContext<Stage | null>(null);

export function useStage(): Stage {
  const stage = useContext(StageContext);
  if (!stage) throw new Error('useStage needs the globe stage');
  return stage;
}

/** Hands the stage this tab's scene on every render, and takes it back when the tab leaves. */
export function useStageScene(tab: StageTab, scene: GlobeScene): void {
  const { setScene } = useStage();
  useEffect(() => {
    setScene(tab, scene);
  });
  useEffect(() => () => setScene(tab, null), [tab, setScene]);
}

/**
 * Whether a path is one of the tabs. Anything else is a screen pushed over them (a trip,
 * Licences): the stage hides, and the tab underneath keeps its page as it was.
 */
export function isTabPath(pathname: string): boolean {
  return ['', '/', '/feed', '/explore', '/profile', '/saved'].includes(pathname);
}

/** Which tab, if any, a path draws on the globe for. */
export function stageTabFor(pathname: string): StageTab | null {
  if (pathname === '/' || pathname === '') return 'trips';
  if (pathname === '/explore') return 'explore';
  if (pathname === '/profile') return 'profile';
  return null;
}
