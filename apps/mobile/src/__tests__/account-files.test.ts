const mockPaths = new Set<string>();
jest.mock('expo-file-system', () => {
  const join = (parts: string[]) => `file:///docs/${parts.join('/')}`;
  class Directory {
    uri: string;
    constructor(_base: unknown, ...parts: string[]) {
      this.uri = join(parts);
    }
    get exists() {
      return [...mockPaths].some((p) => p === this.uri || p.startsWith(`${this.uri}/`));
    }
    create() {
      mockPaths.add(this.uri);
    }
    delete() {
      for (const p of [...mockPaths])
        if (p === this.uri || p.startsWith(`${this.uri}/`)) mockPaths.delete(p);
    }
  }
  class File {
    uri: string;
    constructor(dirOrUri: { uri: string } | string, name?: string) {
      this.uri = typeof dirOrUri === 'string' ? dirOrUri : `${dirOrUri.uri}/${name}`;
    }
    async copy(target: File) {
      mockPaths.add(target.uri);
    }
  }
  return { File, Directory, Paths: { document: {} } };
});

const mockDatabases = new Set<string>();
const mockOpened: { name: string; sql: string[]; closed: boolean }[] = [];
jest.mock('expo-sqlite', () => ({
  openDatabaseSync: (name: string) => {
    mockDatabases.add(name);
    const handle = { name, sql: [] as string[], closed: false };
    mockOpened.push(handle);
    return {
      execSync: (sql: string) => handle.sql.push(sql),
      closeSync: () => {
        handle.closed = true;
      },
    };
  },
  deleteDatabaseSync: (name: string) => {
    if (!mockDatabases.delete(name)) throw new Error('no such database');
  },
}));

const mockSecrets = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 1,
  getItemAsync: async (k: string) => mockSecrets.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void mockSecrets.set(k, v),
  deleteItemAsync: async (k: string) => void mockSecrets.delete(k),
}));

jest.mock('drizzle-orm/expo-sqlite', () => ({ drizzle: () => ({}) }));
// The database is a stand-in here; remembering the account in it is tested in @triposaur/db.
jest.mock('@triposaur/db', () => ({
  ...jest.requireActual('@triposaur/db'),
  setAccountId: jest.fn(),
}));
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: async () => {} }));
jest.mock('@triposaur/db/drizzle/migrations', () => ({}));

let mockExpoGo = false;
jest.mock('@/lib/runtime', () => ({ isExpoGo: () => mockExpoGo }));

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: async () => ({
    canceled: false,
    assets: [{ uri: 'file:///picked/a.jpg', fileName: 'a.jpg', width: 10, height: 10 }],
  }),
}));

import { accountDir, accountFiles, removeLegacyData, setCurrentAccount } from '@/data/account';
import { openAppDatabase } from '@/data/open';
import { pickPhotos } from '@/lib/photos';

beforeEach(() => {
  mockPaths.clear();
  mockDatabases.clear();
  mockSecrets.clear();
  mockOpened.length = 0;
  mockExpoGo = false;
  setCurrentAccount(null);
});

it('files are named from the account id, encrypted outside Expo Go, with a key each', () => {
  expect(accountFiles('6a1f-22', false)).toEqual({
    db: 'trips-6a1f-22.db',
    key: 'trips-6a1f-22.key',
    encrypted: true,
    folder: ['accounts', '6a1f-22'],
  });
  expect(accountFiles('6a1f-22', true)).toMatchObject({
    db: 'trips-6a1f-22-expo-go.db',
    encrypted: false,
  });
  expect(accountFiles('../x/y', false).db).toBe('trips-xy.db');
});

it('two accounts get different files, keys and folders', async () => {
  const a = await openAppDatabase('a');
  a.close();
  const b = await openAppDatabase('b');
  expect([...mockDatabases].sort()).toEqual(['trips-a.db', 'trips-b.db']);
  expect(mockSecrets.get('trips-a.key')).toBeTruthy();
  expect(mockSecrets.get('trips-b.key')).toBeTruthy();
  expect(mockSecrets.get('trips-a.key')).not.toBe(mockSecrets.get('trips-b.key'));
  expect(accountDir('photos').uri).toBe('file:///docs/accounts/b/photos');
  b.close();
  expect(mockOpened.every((h) => h.closed)).toBe(true);
});

it('photos are saved under the current account folder', async () => {
  setCurrentAccount('a');
  const [photo] = await pickPhotos('Asia/Kolkata');
  expect(photo.localUri).toMatch(/^file:\/\/\/docs\/accounts\/a\/photos\//);
});

it('removeLegacyData deletes the old file, key and folders once and is safe to repeat', async () => {
  mockDatabases.add('travelog.db');
  mockDatabases.add('travelog-expo-go.db');
  mockSecrets.set('travelog.db.key', 'k');
  mockPaths.add('file:///docs/photos/1.jpg');
  mockPaths.add('file:///docs/attachments/t.pdf');
  mockPaths.add('file:///docs/exports/p/slide.jpg');
  mockPaths.add('file:///docs/accounts/a/photos/2.jpg');
  await removeLegacyData();
  await removeLegacyData();
  expect(mockDatabases.size).toBe(0);
  expect(mockSecrets.has('travelog.db.key')).toBe(false);
  expect([...mockPaths]).toEqual(['file:///docs/accounts/a/photos/2.jpg']);
});

it('accountDir throws when no account is set', () => {
  expect(() => accountDir('photos')).toThrow();
});
