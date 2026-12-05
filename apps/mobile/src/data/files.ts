import type { FileIO, FilesServer } from '@triposaur/db';
import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import { File } from 'expo-file-system';

import { authClient } from '@/auth/supabase';
import { accountDir } from '@/data/account';
import { storageError } from '@/lib/storage-error';

/** The `files` function (Plan 108), called with the signed-in session. */
export function filesServer(): FilesServer {
  const call = async <T>(body: Record<string, unknown>): Promise<T> => {
    const client = authClient();
    const extra = Constants.expoConfig?.extra as
      { supabaseUrl?: string | null; supabaseAnonKey?: string | null } | undefined;
    if (!client || !extra?.supabaseUrl) throw new Error("Sign-in isn't set up in this build.");
    const { data } = await client.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Sign in again to back up files.');
    const res = await fetch(`${extra.supabaseUrl}/functions/v1/files`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: extra.supabaseAnonKey ?? '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: string };
    // A refusal for a limit comes back as 409 with { refused }.
    if (!res.ok && res.status !== 409) {
      throw new Error(`files: ${json.error ?? res.status}`);
    }
    return json;
  };
  return {
    upload: (attachmentId, size, type) =>
      call({ action: 'upload', attachment_id: attachmentId, size, type }),
    confirm: (attachmentId, key) => call({ action: 'confirm', attachment_id: attachmentId, key }),
    download: (attachmentId) => call({ action: 'download', attachment_id: attachmentId }),
    remove: async (attachmentId) => {
      await call({ action: 'remove', attachment_id: attachmentId });
    },
  };
}

/** Files on this phone, in the signed-in account's own folder (Plan 105). */
export function fileIO(): FileIO {
  return {
    exists: (uri) => {
      try {
        return new File(uri).exists;
      } catch {
        return false;
      }
    },
    size: (uri) => new File(uri).size ?? 0,
    async put(url, uri, type) {
      const bytes = await new File(uri).bytes();
      const res = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': type, 'Content-Length': String(bytes.byteLength) },
        body: bytes,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(storageError('upload', res.status, body));
      }
    },
    async get(url, attachmentId, name) {
      const dir = accountDir('attachments');
      dir.create({ intermediates: true, idempotent: true });
      const target = new File(dir, `${attachmentId}-${name.replace(/[^\w.\-]+/g, '_')}`);
      if (target.exists) target.delete();
      const file = await File.downloadFileAsync(url, target);
      return file.uri;
    },
  };
}

/**
 * Whether the phone is on Wi-Fi, for downloading ahead of trips (Plan 108). expo-network is in
 * Expo Go and new development builds; an older build without it never downloads ahead (opening
 * a document still downloads it). It checks for the native part first: loading expo-network
 * without it reports a red error on every sync, even though the error is caught.
 */
export async function onWifi(): Promise<boolean> {
  if (!requireOptionalNativeModule('ExpoNetwork')) return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Network = require('expo-network') as typeof import('expo-network');
    const state = await Network.getNetworkStateAsync();
    return state.type === Network.NetworkStateType.WIFI;
  } catch {
    return false;
  }
}
