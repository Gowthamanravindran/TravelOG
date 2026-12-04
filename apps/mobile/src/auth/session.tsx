import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { secureSessionStorage } from './storage';

/** The part of the Supabase client the app's sign-in state needs. */
export type AuthClient = Pick<SupabaseClient, 'auth'>;

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; userId: string; name: string | null };

function stateFor(session: Session | null): AuthState {
  if (!session) return { status: 'signedOut' };
  const meta = (session.user.user_metadata ?? {}) as { full_name?: string; name?: string };
  return { status: 'signedIn', userId: session.user.id, name: meta.full_name ?? meta.name ?? null };
}

/** Where the client keeps the session (passed to createClient as storageKey). */
export const SESSION_KEY = 'triposaur.session';

/**
 * Who the session saved on this phone belongs to, without asking the server. Supabase reports
 * "no session" while it can't refresh an expired one offline, but keeps it saved; the saved
 * one is what decides that someone is signed in (Plan 105).
 */
export async function readStoredSession(): Promise<AuthState | null> {
  try {
    const raw = await secureSessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<Session> & { currentSession?: Session };
    const session = (saved.currentSession ?? saved) as Session;
    if (!session?.user?.id || !session.refresh_token) return null;
    return stateFor(session);
  } catch {
    return null;
  }
}

const AuthContext = createContext<AuthState>({ status: 'loading' });

/**
 * Who is signed in (Plan 105). A session saved on the phone counts as signed in even when its
 * access token has expired and there is no network: the app opens at once and Supabase
 * refreshes later. Only a sign-out, or the server rejecting the refresh token (Supabase then
 * deletes the saved session and says SIGNED_OUT), ends it.
 */
export function AuthProvider({
  client,
  readStored = readStoredSession,
  children,
}: {
  client: AuthClient;
  readStored?: () => Promise<AuthState | null>;
  children: ReactNode;
}) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    readStored().then((saved) => {
      if (live)
        setState((now) => (now.status === 'loading' ? (saved ?? { status: 'signedOut' }) : now));
    });
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (!live) return;
      if (session) setState(stateFor(session));
      else if (event === 'SIGNED_OUT') setState({ status: 'signedOut' });
      // "No session" for any other reason (offline refresh): trust what is saved.
      else readStored().then((saved) => live && setState(saved ?? { status: 'signedOut' }));
    });
    return () => {
      live = false;
      data.subscription.unsubscribe();
    };
  }, [client, readStored]);
  useEffect(() => {
    // Refresh tokens only in the foreground (docs/10 §3).
    if (AppState.currentState === 'active') client.auth.startAutoRefresh();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') client.auth.startAutoRefresh();
      else client.auth.stopAutoRefresh();
    });
    return () => sub.remove();
  }, [client]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
