import { describe, expect, it } from 'vitest';

import {
  nightsWithoutStay,
  planChecks,
  routeStops,
  whereabouts,
  type WhereBooking,
  type WherePlace,
  type WhereStop,
  type WhereTrip,
} from './whereabouts';

const place = (id: string, name: string, timeZone = 'Asia/Kolkata'): WherePlace => ({
  id,
  name,
  kind: 'city',
  timeZone,
});
const places = new Map(
  [
    place('blr', 'Bengaluru'),
    place('goa', 'Panaji'),
    place('gok', 'Gokarna'),
    place('del', 'Delhi'),
    place('tyo', 'Tokyo', 'Asia/Tokyo'),
    place('osa', 'Osaka', 'Asia/Tokyo'),
    place('osa2', 'Ōsaka', 'Asia/Tokyo'),
    place('kyo', 'Kyoto', 'Asia/Tokyo'),
  ].map((p) => [p.id, p]),
);
const trip: WhereTrip = {
  startDate: '2026-07-12',
  endDate: '2026-07-17',
  timeZone: 'Asia/Kolkata',
  destinationPlaceId: 'goa',
};

let n = 0;
const booking = (b: Partial<WhereBooking> & Pick<WhereBooking, 'type'>): WhereBooking => ({
  id: `b${++n}`,
  title: '',
  startsAt: null,
  endsAt: null,
  fromPlaceId: null,
  toPlaceId: null,
  placeId: null,
  ...b,
});
// India is UTC+5:30: 06:45 IST is 01:15Z.
const ist = (date: string, time: string) =>
  new Date(Date.parse(`${date}T${time}:00Z`) - 330 * 60000).toISOString();

const flightIn = booking({
  type: 'flight',
  title: 'BLR → GOI',
  startsAt: ist('2026-07-12', '06:45'),
  endsAt: ist('2026-07-12', '08:00'),
  fromPlaceId: 'blr',
  toPlaceId: 'goa',
});
const hotel = booking({
  type: 'stay',
  title: 'Sea Breeze',
  startsAt: ist('2026-07-12', '14:00'),
  endsAt: ist('2026-07-15', '11:00'),
  placeId: 'goa',
});
const bus = booking({
  type: 'bus',
  startsAt: ist('2026-07-15', '10:00'),
  endsAt: ist('2026-07-15', '14:00'),
  fromPlaceId: 'goa',
  toPlaceId: 'gok',
});
const flightHome = booking({
  type: 'flight',
  startsAt: ist('2026-07-17', '18:00'),
  endsAt: ist('2026-07-17', '19:15'),
  fromPlaceId: 'goa',
  toPlaceId: 'blr',
});
const base = { trip, places, stops: [] as WhereStop[] };

describe('whereabouts (Plan 35)', () => {
  it('a stay covers its nights; after it, you are probably where you last arrived', () => {
    const w = whereabouts({ ...base, bookings: [flightIn, hotel, bus, flightHome] });
    expect(w.nights.map((x) => [x.date, x.kind, x.placeId])).toEqual([
      ['2026-07-12', 'stay', 'goa'],
      ['2026-07-13', 'stay', 'goa'],
      ['2026-07-14', 'stay', 'goa'],
      ['2026-07-15', 'probably', 'gok'],
      ['2026-07-16', 'probably', 'gok'],
    ]);
    // The last day ends where the flight home lands.
    expect(w.days.at(-1)).toMatchObject({ date: '2026-07-17', placeId: 'blr' });
    expect(w.days[0]!.journeys.map((j) => j.sourceId)).toEqual([flightIn.id]);
    expect(w.journeys[0]).toMatchObject({ departTime: '06:45', arriveTime: '08:00', minutes: 75 });
  });

  it('an overnight train is a night in transit, not a gap', () => {
    const train = booking({
      type: 'train',
      startsAt: ist('2026-07-15', '18:05'),
      endsAt: ist('2026-07-16', '06:30'),
      fromPlaceId: 'goa',
      toPlaceId: 'del',
    });
    const w = whereabouts({ ...base, bookings: [hotel, train] });
    expect(w.nights.find((x) => x.date === '2026-07-15')).toMatchObject({
      kind: 'transit',
      placeId: 'goa',
      toPlaceId: 'del',
    });
    expect(w.nights.find((x) => x.date === '2026-07-16')).toMatchObject({
      kind: 'probably',
      placeId: 'del',
    });
    expect(planChecks({ ...base, bookings: [hotel, train] }).map((c) => c.key)).toEqual([
      'noStay:2026-07-16',
    ]);
  });

  it('a day spent entirely on the way is in transit all day', () => {
    const long = booking({
      type: 'train',
      startsAt: ist('2026-07-12', '22:00'),
      endsAt: ist('2026-07-14', '05:00'),
      fromPlaceId: 'blr',
      toPlaceId: 'del',
    });
    const w = whereabouts({ ...base, bookings: [long] });
    expect(w.days.map((d) => [d.date, d.inTransitAllDay])).toEqual([
      ['2026-07-12', false],
      ['2026-07-13', true],
      ['2026-07-14', false],
      ['2026-07-15', false],
      ['2026-07-16', false],
      ['2026-07-17', false],
    ]);
    expect(w.journeys[0]!.minutes).toBe(31 * 60);
  });

  it('a road trip added by hand counts as travel on those nights', () => {
    const drive: WhereStop = {
      id: 's1',
      kind: 'travel',
      placeId: 'blr',
      toPlaceId: 'del',
      startDate: '2026-07-12',
      endDate: '2026-07-14',
      label: 'Road trip',
    };
    const w = whereabouts({ ...base, bookings: [], stops: [drive] });
    expect(w.nights.slice(0, 3).map((x) => [x.kind, x.toPlaceId])).toEqual([
      ['transit', 'del'],
      ['transit', 'del'],
      ['probably', null],
    ]);
    expect(w.nights[2]!.placeId).toBe('del');
    expect(w.days[1]!.inTransitAllDay).toBe(true);
  });

  it('a place you set wins over bookings and clears the gap', () => {
    const friends: WhereStop = {
      id: 's2',
      kind: 'stay',
      placeId: 'gok',
      toPlaceId: null,
      startDate: '2026-07-14',
      endDate: '2026-07-17',
      label: "Aunt's house",
    };
    const inputs = { ...base, bookings: [flightIn, hotel, bus], stops: [friends] };
    const w = whereabouts(inputs);
    expect(w.nights.map((x) => x.kind)).toEqual(['stay', 'stay', 'set', 'set', 'set']);
    expect(w.nights[2]).toMatchObject({ placeId: 'gok', sourceId: 's2' });
    // No gap left. The hotel in Panaji still has the night of the 14th, when Aunt's house in
    // Gokarna starts: two places to sleep that night (Plan 104).
    expect(planChecks(inputs).map((c) => [c.kind, 'startDate' in c ? c.startDate : null])).toEqual([
      ['twoPlacesToSleep', '2026-07-14'],
    ]);
  });

  it('shows arrival times in the arrival city', () => {
    const toTokyo = booking({
      type: 'flight',
      startsAt: '2026-07-12T18:30:00.000Z', // 00:00 IST on the 13th
      endsAt: '2026-07-12T23:30:00.000Z', // 08:30 in Tokyo on the 13th
      fromPlaceId: 'blr',
      toPlaceId: 'tyo',
    });
    const [j] = whereabouts({ ...base, bookings: [toTokyo] }).journeys;
    expect(j).toMatchObject({
      departDate: '2026-07-13',
      departTime: '00:00',
      arriveDate: '2026-07-13',
      arriveTime: '08:30',
    });
  });

  it('uses the bookings’ dates when the trip has none', () => {
    const w = whereabouts({
      ...base,
      trip: { ...trip, startDate: null, endDate: null },
      bookings: [flightIn, hotel],
    });
    expect(w.nights.map((x) => x.date)).toEqual(['2026-07-12', '2026-07-13', '2026-07-14']);
  });
});

describe('routeStops', () => {
  it('lines up places and the journeys between them', () => {
    const items = routeStops(
      whereabouts({ ...base, bookings: [flightIn, hotel, bus, flightHome] }),
    );
    expect(
      items.map((i) =>
        i.type === 'stay'
          ? `${i.placeId}${i.probable ? '?' : ''} ${i.startDate.slice(8)}–${i.endDate.slice(8)}`
          : `${i.journey.type} → ${i.journey.toPlaceId}`,
      ),
    ).toEqual(['flight → goa', 'goa 12–15', 'bus → gok', 'gok? 15–17', 'flight → blr']);
  });
});

describe('planChecks', () => {
  it('says nothing for a trip with no bookings or places', () => {
    expect(planChecks({ ...base, bookings: [] })).toEqual([]);
  });

  it('groups nights with no stay into one question', () => {
    const checks = planChecks({ ...base, bookings: [flightIn, hotel, bus, flightHome] });
    expect(checks).toEqual([
      {
        key: 'noStay:2026-07-15',
        kind: 'noStay',
        startDate: '2026-07-15',
        endDate: '2026-07-17',
        placeId: 'gok',
      },
    ]);
  });

  it('asks when you land in one city and sleep in another', () => {
    const farHotel = { ...hotel, id: 'far', placeId: 'gok' };
    const checks = planChecks({ ...base, bookings: [flightIn, farHotel] });
    expect(checks.find((c) => c.kind === 'arrivalMismatch')).toMatchObject({
      bookingId: flightIn.id,
      arrivePlaceId: 'goa',
      stayPlaceId: 'gok',
    });
  });

  it('flags two stays on the same night once', () => {
    const second = { ...hotel, id: 'dup' };
    const checks = planChecks({ ...base, bookings: [hotel, second] });
    expect(checks.filter((c) => c.kind === 'doubleStay')).toEqual([
      {
        key: `doubleStay:${[hotel.id, 'dup'].sort().join('+')}`,
        kind: 'doubleStay',
        date: '2026-07-12',
        sourceIds: [hotel.id, 'dup'].sort(),
      },
    ]);
  });
});

describe('nightsWithoutStay (Plan 88): the nights with nowhere sorted to sleep', () => {
  const long: WhereTrip = { ...trip, startDate: '2026-07-12', endDate: '2026-08-01' }; // 20 nights
  const cityStop = (
    id: string,
    placeId: string,
    startDate: string,
    endDate: string,
  ): WhereStop => ({
    id,
    kind: 'stay',
    placeId,
    toPlaceId: null,
    startDate,
    endDate,
    label: null,
  });
  // A trip made on the globe: a stop for each city covering every night, with no name.
  const globeStops = [
    cityStop('s1', 'goa', '2026-07-12', '2026-07-22'),
    cityStop('s2', 'gok', '2026-07-22', '2026-08-01'),
  ];
  const fourNights = booking({
    type: 'stay',
    startsAt: ist('2026-07-12', '14:00'),
    endsAt: ist('2026-07-16', '11:00'),
    placeId: 'goa',
  });

  it('one 4-night hotel on a 20-night trip leaves 16 nights, even with a city for every night', () => {
    const missing = nightsWithoutStay({
      ...base,
      trip: long,
      stops: globeStops,
      bookings: [fourNights],
    });
    expect(missing).toHaveLength(16);
    expect(missing[0]).toBe('2026-07-16');
    expect(missing.at(-1)).toBe('2026-07-31');
  });

  it('a stay you named or gave an address counts, a city alone does not', () => {
    const named = { ...cityStop('s3', 'gok', '2026-07-22', '2026-08-01'), label: 'Aunt’s house' };
    const missing = nightsWithoutStay({
      ...base,
      trip: long,
      stops: [globeStops[0]!, named],
      bookings: [fourNights],
    });
    expect(missing).toEqual([
      '2026-07-16',
      '2026-07-17',
      '2026-07-18',
      '2026-07-19',
      '2026-07-20',
      '2026-07-21',
    ]);
    const address = { ...named, label: null, address: 'Near the temple' } as WhereStop;
    expect(
      nightsWithoutStay({
        ...base,
        trip: long,
        stops: [globeStops[0]!, address],
        bookings: [fourNights],
      }),
    ).toHaveLength(6);
  });

  it('a night on an overnight journey is not missing', () => {
    const overnight = booking({
      type: 'train',
      startsAt: ist('2026-07-15', '21:00'),
      endsAt: ist('2026-07-16', '07:00'),
      fromPlaceId: 'goa',
      toPlaceId: 'del',
    });
    const short = { ...trip, startDate: '2026-07-12', endDate: '2026-07-16' };
    const hotel3 = booking({
      type: 'stay',
      startsAt: ist('2026-07-12', '14:00'),
      endsAt: ist('2026-07-15', '11:00'),
      placeId: 'goa',
    });
    expect(nightsWithoutStay({ ...base, trip: short, bookings: [hotel3, overnight] })).toEqual([]);
  });

  it('every night booked is none missing', () => {
    expect(nightsWithoutStay({ ...base, bookings: [flightIn, hotel, bus, flightHome] })).toEqual([
      '2026-07-15',
      '2026-07-16',
    ]);
  });
});

describe('a stay booked elsewhere (Plan 104)', () => {
  // A trip planned on the globe sets a city for every night; here Osaka, 12–16 Jul.
  const osaka: WhereStop = {
    id: 'osaka',
    kind: 'stay',
    placeId: 'osa',
    toPlaceId: null,
    startDate: '2026-07-12',
    endDate: '2026-07-16',
    label: null,
  };
  // 14:00 to 11:00 in Japan (UTC+9): the nights of 13 and 14 Jul.
  const kyotoHotel = booking({
    type: 'stay',
    title: 'Kyoto Inn',
    startsAt: '2026-07-13T05:00:00Z',
    endsAt: '2026-07-15T02:00:00Z',
    placeId: 'kyo',
  });
  const run = (bookings: WhereBooking[], stops: WhereStop[]) =>
    planChecks({ ...base, bookings, stops });

  it('a hotel in Kyoto on nights planned in Osaka is one question', () => {
    const checks = run([kyotoHotel], [osaka]).filter((c) => c.kind === 'stayElsewhere');
    expect(checks).toEqual([
      {
        key: `stayElsewhere:${kyotoHotel.id}:2026-07-13`,
        kind: 'stayElsewhere',
        bookingId: kyotoHotel.id,
        startDate: '2026-07-13',
        endDate: '2026-07-15',
        bookedPlaceId: 'kyo',
        plannedPlaceId: 'osa',
      },
    ]);
  });

  it('the same city under two names is no question', () => {
    const checks = run([{ ...kyotoHotel, placeId: 'osa2' }], [osaka]);
    expect(checks.filter((c) => c.kind === 'stayElsewhere')).toEqual([]);
  });

  it('a booking without a city is no question', () => {
    const checks = run([{ ...kyotoHotel, placeId: null }], [osaka]);
    expect(checks.filter((c) => c.kind === 'stayElsewhere')).toEqual([]);
  });

  it('a named stay you set is two places to sleep, not a plan to change', () => {
    const aunt = { ...osaka, id: 'aunt', label: "Aunt's house" };
    const checks = run([kyotoHotel], [aunt]);
    expect(checks.filter((c) => c.kind === 'stayElsewhere')).toEqual([]);
    expect(checks.filter((c) => c.kind === 'twoPlacesToSleep')).toEqual([
      {
        key: `twoPlacesToSleep:${kyotoHotel.id}:aunt`,
        kind: 'twoPlacesToSleep',
        bookingId: kyotoHotel.id,
        stopId: 'aunt',
        startDate: '2026-07-13',
        endDate: '2026-07-15',
        bookedPlaceId: 'kyo',
        stopPlaceId: 'osa',
        stopLabel: "Aunt's house",
      },
    ]);
  });

  it('an address alone names a stay too', () => {
    const flat = { ...osaka, id: 'flat', address: '2-1 Namba' };
    const checks = run([kyotoHotel], [flat]);
    expect(checks.find((c) => c.kind === 'twoPlacesToSleep')).toMatchObject({
      stopLabel: '2-1 Namba',
    });
  });

  it('the question comes after landing elsewhere and before two stays', () => {
    // Fly into Kyoto on the 13th while Osaka is set: landing elsewhere. Two Osaka hotels
    // on the 15th: two stays.
    const flight = booking({
      type: 'flight',
      startsAt: '2026-07-13T00:00:00Z',
      endsAt: '2026-07-13T02:00:00Z',
      fromPlaceId: 'tyo',
      toPlaceId: 'kyo',
    });
    const h1 = booking({
      type: 'stay',
      startsAt: '2026-07-15T05:00:00Z',
      endsAt: '2026-07-16T02:00:00Z',
      placeId: 'osa',
    });
    const h2 = { ...h1, id: 'h2' };
    const kinds = run([flight, kyotoHotel, h1, h2], [osaka]).map((c) => c.kind);
    const order = ['arrivalMismatch', 'stayElsewhere', 'doubleStay'];
    expect(kinds.filter((k) => order.includes(k))).toEqual(order);
  });
});
