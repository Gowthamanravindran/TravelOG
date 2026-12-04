import { Directory, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { deleteDatabaseSync } from 'expo-sqlite';

/**
 * Each account on a phone has its own trips file, key and folder (Plan 105), so accounts never
 * see each other's trips, photos or tickets.
 */
export interface AccountFiles {
  db: string;
  key: string;
  encrypted: boolean;
  folder: string[];
}

const safeId = (userId: string) => userId.replace(/[^A-Za-z0-9-]/g, '');

export function accountFiles(userId: string, expoGo: boolean): AccountFiles {
  const id = safeId(userId);
  return {
    // Expo Go can't encrypt, so it gets its own test file (Plan 19).
    db: expoGo ? `trips-${id}-expo-go.db` : `trips-${id}.db`,
    key: `trips-${id}.key`,
    encrypted: !expoGo,
    folder: ['accounts', id],
  };
}

let current: string | null = null;

export function setCurrentAccount(userId: string | null): void {
  current = userId === null ? null : safeId(userId);
}

/** A folder inside the signed-in account's own folder (photos, attachments, exports). */
export function accountDir(...parts: string[]): Directory {
  if (!current) throw new Error('No account is open');
  return new Directory(Paths.document, ['accounts', current, ...parts].join('/'));
}

/**
 * The data from before sign-in existed (one shared file and folders) is removed: the owner
 * chose to start fresh (Plan 105). Safe to repeat; does nothing once it's gone.
 */
export async function removeLegacyData(): Promise<void> {
  for (const name of ['travelog.db', 'travelog-expo-go.db']) {
    try {
      deleteDatabaseSync(name);
    } catch {
      // Not there.
    }
  }
  await SecureStore.deleteItemAsync('travelog.db.key');
  for (const name of ['photos', 'attachments', 'exports']) {
    const dir = new Directory(Paths.document, name);
    if (dir.exists) dir.delete();
  }
}
