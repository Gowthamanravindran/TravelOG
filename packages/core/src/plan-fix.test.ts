import { describe, expect, it } from 'vitest';

import { planCityFor } from './plan-fix';
import type { WhereStop } from './whereabouts';

// "Plan Kyoto instead" (Plan 104): the cities you set for some nights become the booked
// hotel's city, and every other night stays as it was.

const city = (id: string, placeId: string, startDate: string, endDate: string): WhereStop => ({
  id,
  kind: 'stay',
  placeId,
  toPlaceId: null,
  startDate,
  endDate,
  label: null,
});
// The nights of 13 and 14 Jul, in Kyoto.
const fix = { startDate: '2026-07-13', endDate: '2026-07-15', placeId: 'kyo' };
const kyoto = {
  kind: 'stay' as const,
  placeId: 'kyo',
  startDate: '2026-07-13',
  endDate: '2026-07-15',
};

describe('planCityFor', () => {
  it('a stop wholly inside the nights is removed', () => {
    expect(planCityFor([city('a', 'osa', '2026-07-13', '2026-07-15')], fix)).toEqual({
      remove: ['a'],
      update: [],
      add: [kyoto],
    });
  });

  it('overlap at the start moves its start', () => {
    expect(planCityFor([city('a', 'osa', '2026-07-13', '2026-07-18')], fix)).toEqual({
      remove: [],
      update: [{ id: 'a', startDate: '2026-07-15', endDate: '2026-07-18' }],
      add: [kyoto],
    });
  });

  it('overlap at the end moves its end', () => {
    expect(planCityFor([city('a', 'osa', '2026-07-10', '2026-07-14')], fix)).toEqual({
      remove: [],
      update: [{ id: 'a', startDate: '2026-07-10', endDate: '2026-07-13' }],
      add: [kyoto],
    });
  });

  it('a stop around the nights is split in two', () => {
    expect(planCityFor([city('a', 'osa', '2026-07-12', '2026-07-16')], fix)).toEqual({
      remove: [],
      update: [{ id: 'a', startDate: '2026-07-12', endDate: '2026-07-13' }],
      add: [
        { kind: 'stay', placeId: 'osa', startDate: '2026-07-15', endDate: '2026-07-16' },
        kyoto,
      ],
    });
  });

  it('two stops across the nights are both cut', () => {
    const stops = [
      city('a', 'osa', '2026-07-11', '2026-07-14'),
      city('b', 'nar', '2026-07-14', '2026-07-17'),
    ];
    expect(planCityFor(stops, fix)).toEqual({
      remove: [],
      update: [
        { id: 'a', startDate: '2026-07-11', endDate: '2026-07-13' },
        { id: 'b', startDate: '2026-07-15', endDate: '2026-07-17' },
      ],
      add: [kyoto],
    });
  });

  it('a named stay is never touched', () => {
    const aunt = { ...city('a', 'osa', '2026-07-12', '2026-07-16'), label: "Aunt's house" };
    const flat = { ...city('b', 'osa', '2026-07-12', '2026-07-16'), address: '2-1 Namba' };
    expect(planCityFor([aunt, flat], fix)).toEqual({ remove: [], update: [], add: [kyoto] });
  });

  it('stops outside the nights, and journeys, are untouched', () => {
    const before = city('a', 'osa', '2026-07-10', '2026-07-13');
    const after = city('b', 'nar', '2026-07-15', '2026-07-17');
    const drive: WhereStop = {
      ...city('c', 'osa', '2026-07-13', '2026-07-14'),
      kind: 'travel',
      toPlaceId: 'kyo',
    };
    expect(planCityFor([before, after, drive], fix)).toEqual({
      remove: [],
      update: [],
      add: [kyoto],
    });
  });
});
