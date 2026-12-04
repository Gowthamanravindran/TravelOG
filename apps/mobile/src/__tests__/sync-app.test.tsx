import {
  addAttachment,
  addPhotos,
  attachments,
  createTrip,
  getLocalProfile,
  photos,
  setSetting,
  type PullAnswer,
  type PushAnswer,
  type SyncServer,
} from '@triposaur/db';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { DocumentsView } from '@/components/documents-view';
import { MemoriesView } from '@/components/memories-view';
import { SyncNote } from '@/components/sync-note';
import { SyncProvider, useSyncStatus } from '@/data/sync';
import { useMutate, useQuery } from '@/data/provider';
import { makeDb, withData } from '@/testing/test-utils';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useGlobalSearchParams: () => ({}),
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('expo-notifications', () => ({ setNotificationHandler: jest.fn() }));

const empty: PullAnswer = { rows: {}, profile: null, next_cursor: 0, has_more: false };

function fakeServer(over: Partial<SyncServer> = {}) {
  const server = {
    push: jest.fn(async (_v: number, changes: { id: string }[]): Promise<PushAnswer> => ({
      applied: changes.map((c) => c.id),
      merged: [],
      rejected: [],
    })),
    pull: jest.fn(async (): Promise<PullAnswer> => empty),
    ...over,
  };
  return server;
}
const offline = () => {
  throw new TypeError('Network request failed');
};

function Trips() {
  const titles = useQuery((db) =>
    db.query.trips
      .findMany()
      .sync()
      .map((t) => t.title),
  );
  const name = useQuery((db) => getLocalProfile(db)?.displayName ?? 'no profile');
  return (
    <>
      <SyncNote />
      <Text>{name}</Text>
      {titles.map((t) => (
        <Text key={t}>{t}</Text>
      ))}
    </>
  );
}

function synced(db: ReturnType<typeof makeDb>) {
  setSetting(db, 'sync.cursor', '0');
  return db;
}

it('a new phone shows Getting your trips… and then the pulled trip and profile, never Welcome first', async () => {
  const db = makeDb();
  let release: () => void = () => {};
  const server = fakeServer({
    pull: jest.fn(
      () =>
        new Promise<PullAnswer>((resolve) => {
          release = () =>
            resolve({
              rows: {
                trips: [
                  {
                    id: 't1',
                    created_at: 'x',
                    updated_at: 'x',
                    title: 'Kyoto',
                    emoji: '⛩️',
                    time_zone: 'Asia/Tokyo',
                    currency: 'JPY',
                    server_seq: 3,
                  },
                ],
              },
              profile: {
                display_name: 'Gowtham',
                home_currency: 'INR',
                upi_id: null,
                set_up_at: '2026-12-04T10:00:00Z',
              },
              next_cursor: 3,
              has_more: false,
            });
        }),
    ),
  });
  await render(
    withData(
      db,
      <SyncProvider server={server}>
        <Trips />
      </SyncProvider>,
    ),
  );
  expect(await screen.findByText('Getting your trips…')).toBeTruthy();
  expect(screen.queryByText('no profile')).toBeNull();
  await act(async () => release());
  expect(await screen.findByText('Kyoto')).toBeTruthy();
  expect(screen.getByText('Gowtham')).toBeTruthy();
});

it("a new phone offline shows the app, saying trips will appear once you're online", async () => {
  const db = makeDb();
  await render(
    withData(
      db,
      <SyncProvider server={fakeServer({ pull: jest.fn(offline) })}>
        <Trips />
      </SyncProvider>,
    ),
  );
  expect(await screen.findByText("Your trips will appear once you're online.")).toBeTruthy();
});

it("offline, the note says Will sync when you're online · 2 changes", async () => {
  const db = synced(makeDb());
  createTrip(db, { title: 'Goa', timeZone: 'Asia/Kolkata' }, { displayName: 'Me' });
  await render(
    withData(
      db,
      <SyncProvider server={fakeServer({ push: jest.fn(offline) })}>
        <Trips />
      </SyncProvider>,
    ),
  );
  expect(await screen.findByText("Will sync when you're online · 2 changes")).toBeTruthy();
});

function AddTrip() {
  const mutate = useMutate();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        mutate((db) =>
          createTrip(db, { title: 'Pune', timeZone: 'Asia/Kolkata' }, { displayName: 'Me' }),
        )
      }
    >
      <Text>Add</Text>
    </Pressable>
  );
}

it('a local change syncs about 2 seconds later', async () => {
  jest.useFakeTimers();
  try {
    const db = synced(makeDb());
    const server = fakeServer();
    await render(
      withData(
        db,
        <SyncProvider server={server}>
          <AddTrip />
        </SyncProvider>,
      ),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10);
    });
    expect(server.push).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Add' }));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1500);
    });
    expect(server.push).not.toHaveBeenCalled();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(600);
    });
    expect(server.push).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

function RefreshButton() {
  const { refresh } = useSyncStatus();
  return (
    <Pressable accessibilityRole="button" onPress={() => void refresh()}>
      <Text>Refresh</Text>
    </Pressable>
  );
}

it('Sync now (and pull-to-refresh) runs a sync', async () => {
  const db = synced(makeDb());
  const server = fakeServer();
  await render(
    withData(
      db,
      <SyncProvider server={server}>
        <RefreshButton />
      </SyncProvider>,
    ),
  );
  await act(async () => {});
  const before = (server.pull as jest.Mock).mock.calls.length;
  await fireEvent.press(screen.getByRole('button', { name: 'Refresh' }));
  await act(async () => {});
  expect((server.pull as jest.Mock).mock.calls.length).toBe(before + 1);
});

it('a rejected change shows the message', async () => {
  const db = synced(makeDb());
  createTrip(db, { title: 'Goa', timeZone: 'Asia/Kolkata' }, { displayName: 'Me' });
  const server = fakeServer({
    push: jest.fn(async (_v: number, changes: { id: string }[]) => ({
      applied: changes.slice(1).map((c) => c.id),
      merged: [],
      rejected: [{ id: changes[0]!.id, reason: 'no', row: null }],
    })),
  });
  await render(
    withData(
      db,
      <SyncProvider server={server}>
        <Trips />
      </SyncProvider>,
    ),
  );
  expect(
    await screen.findByText("Couldn't save a change to a trip. It's back to how it was."),
  ).toBeTruthy();
});

it('an old version shows Update Triposaur to keep syncing', async () => {
  const db = synced(makeDb());
  const server = fakeServer({
    pull: jest.fn(async () => {
      throw new Error('sync_version_too_old');
    }),
  });
  await render(
    withData(
      db,
      <SyncProvider server={server}>
        <Trips />
      </SyncProvider>,
    ),
  );
  expect(await screen.findByText('Update Triposaur to keep syncing')).toBeTruthy();
});

it('a photo and a ticket made on another phone say On your other phone', async () => {
  const db = synced(makeDb());
  const trip = createTrip(
    db,
    { title: 'Japan', timeZone: 'Asia/Tokyo', startDate: '2026-12-10', endDate: '2026-12-14' },
    { displayName: 'Me' },
  );
  addPhotos(db, trip.id, [{ localUri: 'file:///x.jpg', width: 10, height: 10 }]);
  addAttachment(db, {
    tripId: trip.id,
    name: 'ticket.pdf',
    localUri: 'file:///t.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 10,
  } as never);
  db.update(photos).set({ localUri: null }).run();
  db.update(attachments).set({ localUri: null }).run();
  await render(withData(db, <MemoriesView tripId={trip.id} />, 'plan'));
  expect(screen.getAllByText('On your other phone').length).toBeGreaterThan(0);
  await render(withData(db, <DocumentsView tripId={trip.id} timeZone="Asia/Tokyo" />, 'plan'));
  expect(screen.getAllByText('On your other phone').length).toBeGreaterThan(0);
});

it("a broken sync says so (not 'offline') and logs an error, in every build", async () => {
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const db = synced(makeDb());
    createTrip(db, { title: 'Goa', timeZone: 'Asia/Kolkata' }, { displayName: 'Me' });
    const server = fakeServer({
      push: jest.fn(async () => {
        throw new Error('trip_members 0f12 not found');
      }),
    });
    await render(
      withData(
        db,
        <SyncProvider server={server}>
          <Trips />
        </SyncProvider>,
      ),
    );
    expect(
      await screen.findByText("Sync isn't working right now · 2 changes waiting"),
    ).toBeTruthy();
    expect(screen.queryByText(/Will sync when you're online/)).toBeNull();
    expect(errors).toHaveBeenCalledWith('Sync failed:', 'trip_members 0f12 not found');
  } finally {
    errors.mockRestore();
  }
});
