import { schema, setAccountId, type Db } from '@triposaur/db';
import migrations from '@triposaur/db/drizzle/migrations';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseSync } from 'expo-sqlite';

import { isExpoGo } from '@/lib/runtime';

import { accountFiles, removeLegacyData, setCurrentAccount } from './account';

// UUID v7 ids need crypto.getRandomValues, which React Native doesn't always provide.
const g = globalThis as { crypto?: { getRandomValues?: unknown } };
if (!g.crypto?.getRandomValues) {
  g.crypto = { ...(g.crypto ?? {}), getRandomValues: Crypto.getRandomValues };
}

/** Each account's database key lives in the Keychain / Android Keystore, made on first use. */
async function databaseKey(name: string): Promise<string> {
  const existing = await SecureStore.getItemAsync(name);
  if (existing) return existing;
  const bytes = Crypto.getRandomBytes(32);
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  await SecureStore.setItemAsync(name, key, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  });
  return key;
}

/**
 * Opens the signed-in account's encrypted database (or, in Expo Go, an unencrypted test
 * database) and applies pending migrations. The data from before sign-in is removed first
 * (Plan 105). `close` ends it when the account signs out.
 */
export async function openAppDatabase(userId: string): Promise<{ db: Db; close: () => void }> {
  await removeLegacyData();
  const file = accountFiles(userId, isExpoGo());
  const sqlite = openDatabaseSync(file.db);
  if (file.encrypted) {
    const key = await databaseKey(file.key);
    sqlite.execSync(`PRAGMA key = "x'${key}'";`);
  }
  sqlite.execSync('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  const db = drizzle(sqlite, { schema });
  await migrate(db, migrations);
  setCurrentAccount(userId);
  // The trips file knows its account, so new trips carry it on "me" (Plan 106).
  setAccountId(db as unknown as Db, userId);
  return {
    db: db as unknown as Db,
    close: () => {
      setCurrentAccount(null);
      sqlite.closeSync();
    },
  };
}
