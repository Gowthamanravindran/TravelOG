import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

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

const AuthContext = createContext<AuthState>({ status: 'loading' });

/**
 * Who is signed in (Plan 105). A stored session counts as signed in even when its access token
 * has expired and there is no network: Supabase keeps it and refreshes later. Only a sign-out,
 * or the server rejecting the refresh token, ends it.
 */
export function AuthProvider({ client, children }: { client: AuthClient; children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      if (live) setState(stateFor(session));
    });
    client.auth
      .getSession()
      .then(({ data: d }) => {
        if (live) setState((now) => (now.status === 'loading' ? stateFor(d.session) : now));
      })
      .catch(() => {
        if (live) setState({ status: 'signedOut' });
      });
    return () => {
      live = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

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
