import * as SecureStore from 'expo-secure-store';

/**
 * Where Supabase keeps the session (Plan 105): the Keychain / Android Keystore through
 * SecureStore, so it is encrypted at rest. SecureStore warns above 2048 bytes and a session
 * is larger, so each value is split into chunks: `auth.<key>.<n>` plus `auth.<key>.count`.
 */
const CHUNK = 1800;
const OPTIONS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

const countKey = (key: string) => `auth.${key}.count`;
const chunkKey = (key: string, n: number) => `auth.${key}.${n}`;
// SecureStore keys allow only letters, digits, '.', '-' and '_'.
const safe = (key: string) => key.replace(/[^\w.-]/g, '_');

async function storedCount(key: string): Promise<number> {
  const n = Number(await SecureStore.getItemAsync(countKey(key)));
  return Number.isInteger(n) && n > 0 ? n : 0;
}

async function remove(key: string): Promise<void> {
  const n = await storedCount(key);
  for (let i = 0; i < n; i++) await SecureStore.deleteItemAsync(chunkKey(key, i));
  await SecureStore.deleteItemAsync(countKey(key));
}

export const secureSessionStorage = {
  async getItem(rawKey: string): Promise<string | null> {
    const key = safe(rawKey);
    const n = await storedCount(key);
    if (!n) return null;
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      const part = await SecureStore.getItemAsync(chunkKey(key, i));
      if (part === null) return null;
      parts.push(part);
    }
    return parts.join('');
  },
  async setItem(rawKey: string, value: string): Promise<void> {
    const key = safe(rawKey);
    await remove(key);
    const n = Math.max(1, Math.ceil(value.length / CHUNK));
    for (let i = 0; i < n; i++) {
      await SecureStore.setItemAsync(
        chunkKey(key, i),
        value.slice(i * CHUNK, (i + 1) * CHUNK),
        OPTIONS,
      );
    }
    await SecureStore.setItemAsync(countKey(key), String(n), OPTIONS);
  },
  async removeItem(rawKey: string): Promise<void> {
    await remove(safe(rawKey));
  },
};
