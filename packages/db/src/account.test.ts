import { describe, expect, it } from 'vitest';

import { outbox } from './schema';
import { accountId, createTrip, listMembers, setAccountId } from './index';
import { testDb } from './test-db';

describe('the account on this phone (Plan 106)', () => {
  it('is unset until the account opens its file', () => {
    expect(accountId(testDb())).toBeNull();
  });

  it("a new trip's own member row carries the account, and so does its queued change", () => {
    const db = testDb();
    setAccountId(db, 'u1');
    const trip = createTrip(db, { title: 'Japan', timeZone: 'Asia/Tokyo' }, { displayName: 'Me' });
    const me = listMembers(db, trip.id).find((m) => m.isMe)!;
    expect(me.userId).toBe('u1');
    const queued = db
      .select()
      .from(outbox)
      .all()
      .filter((o) => o.tableName === 'trip_members')
      .map((o) => JSON.parse(o.payload));
    expect(queued[0].userId).toBe('u1');
  });
});
