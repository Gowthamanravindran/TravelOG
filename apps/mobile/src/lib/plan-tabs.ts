import type { TabSpec } from '@/ui/tab-bar';

/**
 * Plan mode's tabs, in order (Plan 104): Overview first, then the day plan, bookings, money and
 * memories. Polls stays a screen, reached from its card on Overview, but is off the bar, so the
 * bar never holds six tabs.
 */
export const PLAN_TABS: (TabSpec & { hidden?: boolean })[] = [
  { name: 'overview', label: 'Overview', icon: 'overview' },
  { name: 'index', label: 'Itinerary', icon: 'itinerary' },
  { name: 'bookings', label: 'Bookings', icon: 'bookings' },
  { name: 'budget', label: 'Budget', icon: 'budget' },
  { name: 'memories', label: 'Memories', icon: 'memories' },
  { name: 'polls', label: 'Polls', icon: 'polls', hidden: true },
];
