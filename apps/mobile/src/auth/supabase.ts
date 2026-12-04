import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';

import { SESSION_KEY } from './session';
import { secureSessionStorage } from './storage';

let client: SupabaseClient | null | undefined;

/**
 * The one Supabase client (Plan 105), from the app config's public values; null when this
 * build has no Supabase project set. Sessions live in SecureStore and refresh only while the
 * app is in the foreground (AuthProvider starts and stops it).
 */
export function authClient(): SupabaseClient | null {
  if (client !== undefined) return client;
  const extra = Constants.expoConfig?.extra as
    { supabaseUrl?: string | null; supabaseAnonKey?: string | null } | undefined;
  client =
    extra?.supabaseUrl && extra.supabaseAnonKey
      ? createClient(extra.supabaseUrl, extra.supabaseAnonKey, {
          auth: {
            storage: secureSessionStorage,
            storageKey: SESSION_KEY,
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: false,
            flowType: 'pkce',
          },
        })
      : null;
  return client;
}
