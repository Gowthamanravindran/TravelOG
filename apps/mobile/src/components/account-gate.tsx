import type { Db, SyncServer } from '@triposaur/db';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState, type ReactNode } from 'react';

import { signInWithGoogle } from '@/auth/google';
import { useAuth } from '@/auth/session';
import { ErrorScreen } from '@/components/error-screen';
import { openAppDatabase } from '@/data/open';
import { DataProvider } from '@/data/provider';
import { SyncProvider } from '@/data/sync';
import { clearReminders } from '@/lib/reminders';

import { SignInScreen } from './sign-in';

type Open = (userId: string) => Promise<{ db: Db; close: () => void }>;

/**
 * Sign-in first (Plan 105): signed out, only the sign-in screen draws, so no route (and no deep
 * link) can show; signed in, that account's own trips file opens and the app draws inside it.
 * The app's navigator mounts only then, from the current link, so a link opened while signed
 * out opens after signing in.
 */
export function AccountGate({
  open = openAppDatabase,
  signIn = signInWithGoogle,
  server,
  children,
}: {
  open?: Open;
  signIn?: () => Promise<void>;
  /** The sync server; Supabase unless a test gives one. */
  server?: SyncServer;
  children: ReactNode;
}) {
  const auth = useAuth();
  // Nothing while the stored session is read: the splash stays, the sign-in screen never flashes.
  if (auth.status === 'loading') return null;
  if (auth.status === 'signedOut') {
    return (
      <>
        <HideSplash />
        <SignInScreen onSignIn={signIn} />
      </>
    );
  }
  return (
    <AccountData key={auth.userId} userId={auth.userId} open={open} server={server}>
      {children}
    </AccountData>
  );
}

function AccountData({
  userId,
  open,
  server,
  children,
}: {
  userId: string;
  open: Open;
  server?: SyncServer;
  children: ReactNode;
}) {
  const [db, setDb] = useState<Db | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let close: (() => void) | null = null;
    let live = true;
    open(userId)
      .then((opened) => {
        if (live) {
          close = opened.close;
          setDb(opened.db);
        } else opened.close();
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      live = false;
      // React tears this component down before the screens inside it, so the database closes
      // a tick later, once none of them can read it.
      const closing = close;
      setTimeout(() => {
        // However the session ended (Sign out, a rejected refresh, another account), this
        // account's reminders must not remind whoever is next (Plan 105).
        clearReminders().catch(() => {});
        try {
          closing?.();
        } catch {
          // Already closed.
        }
      }, 0);
    };
  }, [userId, open, attempt]);

  if (error) {
    return (
      <>
        <HideSplash />
        <ErrorScreen
          error={new Error(`Triposaur couldn't open its storage on this phone. ${error}`)}
          retry={async () => {
            setError(null);
            setAttempt((n) => n + 1);
          }}
        />
      </>
    );
  }
  if (!db) return null;
  return (
    <DataProvider db={db}>
      <HideSplash />
      {/* The account's trips stay in step with the server (Plan 106). */}
      <SyncProvider server={server}>{children}</SyncProvider>
    </DataProvider>
  );
}

/** Takes the splash screen down once something real is drawn. */
function HideSplash() {
  useEffect(() => {
    Promise.resolve(SplashScreen.hideAsync()).catch(() => {});
  }, []);
  return null;
}
