import {
  addAttachment,
  attachments,
  createTrip,
  setSetting,
  type FileIO,
  type FilesServer,
  type PullAnswer,
  type SyncServer,
} from '@triposaur/db';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { eq } from 'drizzle-orm';

import { DocumentsView } from '@/components/documents-view';
import { SyncProvider } from '@/data/sync';
import { pickRefusalMessage, splitPicked } from '@/lib/files';
import { makeDb, withData } from '@/testing/test-utils';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
}));
jest.mock('expo-notifications', () => ({ setNotificationHandler: jest.fn() }));
const mockOpen = jest.fn(async (_a: unknown) => {});
jest.mock('@/lib/files', () => ({
  ...jest.requireActual('@/lib/files'),
  openAttachment: (a: unknown) => mockOpen(a),
  fileOnPhone: (uri: string) => uri.includes('/here/'),
}));

const MB = 1024 * 1024;
const synced = (db: ReturnType<typeof makeDb>) => (setSetting(db, 'sync.cursor', '0'), db);

const okSync: SyncServer = {
  push: async (_v, changes) => ({ applied: changes.map((c) => c.id), merged: [], rejected: [] }),
  pull: async (): Promise<PullAnswer> => ({
    rows: {},
    profile: null,
    next_cursor: 0,
    has_more: false,
  }),
};

function fakeFiles() {
  const server: FilesServer = {
    upload: jest.fn(async (id: string) => ({ url: `https://r2/put/${id}`, key: `k-${id}` })),
    confirm: jest.fn(async () => ({ ok: true })),
    download: jest.fn(async (id: string) => ({ url: `https://r2/get/${id}` })),
    remove: jest.fn(async () => {}),
  };
  const io: FileIO = {
    exists: (uri) => uri.includes('/here/'),
    size: () => 1000,
    put: jest.fn(async () => {}),
    get: jest.fn(async (_u: string, id: string, name: string) => `file:///here/${id}-${name}`),
  };
  return { server, io };
}

describe('picking (Plan 108)', () => {
  it('leaves out files over 5 MB and anything but PDFs and images, saying why', () => {
    const { files, refused } = splitPicked([
      { name: 'ok.pdf', mimeType: 'application/pdf', sizeBytes: 300_000, localUri: 'a' },
      { name: 'big.pdf', mimeType: 'application/pdf', sizeBytes: 6 * MB, localUri: 'b' },
      { name: 'x.zip', mimeType: 'application/zip', sizeBytes: 10, localUri: 'c' },
    ]);
    expect(files.map((f) => f.name)).toEqual(['ok.pdf']);
    expect(pickRefusalMessage(refused)).toBe(
      'Not added: big.pdf, x.zip. Files up to 5 MB. PDFs and images only.',
    );
    expect(pickRefusalMessage(refused.slice(0, 1))).toBe('Not added: big.pdf. Files up to 5 MB.');
    // Each refusal names its own copy, so the right one is deleted even with the same name.
    expect(refused.map((r) => r.localUri)).toEqual(['b', 'c']);
  });
});

describe('documents and their files (Plan 108)', () => {
  function setup() {
    const db = synced(makeDb());
    const trip = createTrip(db, { title: 'Japan', timeZone: 'Asia/Tokyo' }, { displayName: 'Me' });
    const add = (name: string, patch: Partial<typeof attachments.$inferInsert>) => {
      const a = addAttachment(db, {
        tripId: trip.id,
        bookingId: null,
        name,
        mimeType: 'application/pdf',
        sizeBytes: 1000,
        localUri: `file:///here/${name}`,
      });
      if (Object.keys(patch).length) {
        db.update(attachments).set(patch).where(eq(attachments.id, a.id)).run();
      }
      return a;
    };
    return { db, trip, add };
  }

  it('each document says where its file is', async () => {
    const { db, trip, add } = setup();
    add('waiting.pdf', {});
    add('refused.pdf', { uploadState: 'refused', uploadNote: 'over 5 MB' });
    add('elsewhere-backed.pdf', { localUri: null, remoteKey: 'k1' });
    add('elsewhere.pdf', { localUri: null });
    add('full.pdf', { uploadNote: 'this trip has 50 documents' });
    await render(withData(db, <DocumentsView tripId={trip.id} timeZone="Asia/Tokyo" />, 'plan'));
    expect(screen.getByText('Waiting to upload')).toBeTruthy();
    expect(screen.getByText("Couldn't back up: over 5 MB")).toBeTruthy();
    expect(screen.getByText('Tap to download')).toBeTruthy();
    expect(screen.getByText('On your other phone')).toBeTruthy();
    expect(screen.getByText("Couldn't back up: this trip has 50 documents")).toBeTruthy();
  });

  it('tapping Tap to download downloads, then opens', async () => {
    const { db, trip, add } = setup();
    const a = add('visa.pdf', { localUri: null, remoteKey: 'k1' });
    const files = fakeFiles();
    await render(
      withData(
        db,
        <SyncProvider server={okSync} files={files} wifi={async () => false}>
          <DocumentsView tripId={trip.id} timeZone="Asia/Tokyo" />
        </SyncProvider>,
        'plan',
      ),
    );
    await fireEvent.press(await screen.findByRole('button', { name: 'Download visa.pdf' }));
    await act(async () => {});
    expect(files.server.download).toHaveBeenCalledWith(a.id);
    expect(mockOpen).toHaveBeenCalledWith(
      expect.objectContaining({ localUri: `file:///here/${a.id}-visa.pdf` }),
    );
  });

  it('after a sync, waiting documents upload', async () => {
    const { db, add } = setup();
    const a = add('ticket.pdf', {});
    const files = fakeFiles();
    await render(
      withData(
        db,
        <SyncProvider server={okSync} files={files} wifi={async () => true}>
          <></>
        </SyncProvider>,
      ),
    );
    await act(async () => {});
    await act(async () => {});
    expect(files.server.upload).toHaveBeenCalledWith(a.id, 1000, 'application/pdf');
    expect(db.select().from(attachments).where(eq(attachments.id, a.id)).get()?.remoteKey).toBe(
      `k-${a.id}`,
    );
  });
});
