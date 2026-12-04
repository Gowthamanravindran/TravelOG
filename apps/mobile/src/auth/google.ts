import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { isExpoGo } from '@/lib/runtime';

import { authClient } from './supabase';

/** The person closed Google's sheet: not an error to show. */
export class SignInCancelled extends Error {
  constructor() {
    super('Sign-in was cancelled');
    this.name = 'SignInCancelled';
  }
}

type GoogleModule = typeof import('@react-native-google-signin/google-signin');

/**
 * The native Google sheet runs in Android builds only (Plan 105). Expo Go has no such module,
 * and iPhone has no Google client yet, so both use Google in a browser sheet. The module is
 * required only here, so Expo Go never loads it.
 */
function nativeSheet(): boolean {
  return Platform.OS === 'android' && !isExpoGo();
}

function nativeGoogle(): GoogleModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@react-native-google-signin/google-signin') as GoogleModule;
}

function client() {
  const c = authClient();
  if (!c) throw new Error("Sign-in isn't set up in this build.");
  return c;
}

function webClientId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { googleWebClientId?: string | null } | undefined;
  return extra?.googleWebClientId ?? undefined;
}

async function signInNative(): Promise<void> {
  const { GoogleSignin, statusCodes } = nativeGoogle();
  GoogleSignin.configure({ webClientId: webClientId() });
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  let response;
  try {
    response = await GoogleSignin.signIn();
  } catch (e) {
    if ((e as { code?: string }).code === statusCodes.SIGN_IN_CANCELLED)
      throw new SignInCancelled();
    throw e;
  }
  if (response.type !== 'success') throw new SignInCancelled();
  const token = response.data.idToken;
  if (!token) throw new Error('Google returned no ID token');
  const { error } = await client().auth.signInWithIdToken({ provider: 'google', token });
  if (error) throw error;
}

async function signInInBrowser(): Promise<void> {
  const redirectTo = Linking.createURL('auth');
  const auth = client().auth;
  const { data, error } = await auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) throw error;
  if (!data.url) throw new Error('No sign-in page');
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') throw new SignInCancelled();
  const query = result.url.split('?')[1]?.split('#')[0] ?? '';
  const code = new URLSearchParams(query).get('code');
  if (!code) throw new Error('No sign-in code came back');
  const exchanged = await auth.exchangeCodeForSession(code);
  if (exchanged.error) throw exchanged.error;
}

/** Signs in with Google; the session then reaches `useAuth()` through Supabase. */
export async function signInWithGoogle(): Promise<void> {
  if (nativeSheet()) await signInNative();
  else await signInInBrowser();
}

/** Also forgets the Google account, so the next sign-in asks which one. Never throws. */
export async function signOutOfGoogle(): Promise<void> {
  if (!nativeSheet()) return;
  try {
    await nativeGoogle().GoogleSignin.signOut();
  } catch {
    // Signing out of Supabase still ends the session.
  }
}

/** What to tell the person; null when there is nothing to say (they cancelled). */
export function signInErrorMessage(e: unknown): string | null {
  if (e instanceof SignInCancelled) return null;
  const err = e as { name?: string; message?: string };
  if (
    err?.name === 'AuthRetryableFetchError' ||
    (e instanceof TypeError && /Network request failed/i.test(err.message ?? ''))
  ) {
    return "You're offline. Connect to sign in.";
  }
  return "Couldn't sign in. Try again.";
}

/**
 * The underlying reason, for development builds only (`__DEV__`): the error's code and message,
 * e.g. Google's DEVELOPER_ERROR (signing key or client mismatch) or Supabase's own message.
 */
export function signInErrorDetail(e: unknown): string | null {
  if (e instanceof SignInCancelled || !e) return null;
  const err = e as { code?: string | number; message?: string };
  const message = err.message ?? String(e);
  return err.code !== undefined ? `${err.code}: ${message}` : message;
}
