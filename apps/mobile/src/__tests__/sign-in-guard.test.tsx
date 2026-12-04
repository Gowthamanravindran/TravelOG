import { createTrip, getTrip, type Db } from '@triposaur/db';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { useEffect } from 'react';
import { Text } from 'react-native';

import { AccountGate } from '@/components/account-gate';
import { SignInScreen } from '@/components/sign-in';
import { AuthProvider, type AuthClient } from '@/auth/session';
import { SignInCancelled } from '@/auth/google';
import { useQuery } from '@/data/provider';
import { makeDb } from '@/testing/test-utils';

jest.mock('expo-notifications', () => ({ setNotificationHandler: jest.fn() }));
const mockClearReminders = jest.fn(async () => {});
jest.mock('@/lib/reminders', () => ({ clearReminders: () => mockClearReminders() }));

type Listener = (event: string, session: unknown) => void;
function fakeClient(session: unknown) {
  let listener: Listener = () => {};
  const client = {
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: (fn: Listener) => {
        listener = fn;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      startAutoRefresh: () => {},
      stopAutoRefresh: () => {},
    },
  };
  const readStored = async () =>
    session ? ({ status: 'signedIn', userId: 'u1', name: null } as const) : null;
  return {
    client: client as unknown as AuthClient,
    readStored,
    emit: (e: string, s: unknown) => listener(e, s),
  };
}
const signedIn = { user: { id: 'u1', user_metadata: { full_name: 'Gowtham R' } } };

const log: string[] = [];

function TripPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const trip = useQuery((db) => getTrip(db, id));
  useEffect(() => () => void log.push('trip gone'), []);
  return <Text>Trip {trip?.title ?? '?'}</Text>;
}

function routesFor(
  {
    client,
    readStored,
  }: {
    client: AuthClient;
    readStored: () => Promise<null | { status: 'signedIn'; userId: string; name: null }>;
  },
  db: Db,
  onSignIn?: () => Promise<void>,
) {
  const open = jest.fn(async () => ({ db, close: () => void log.push('closed') }));
  return {
    open,
    routes: {
      _layout: () => (
        <AuthProvider client={client} readStored={readStored}>
          <AccountGate open={open} signIn={onSignIn}>
            <Stack screenOptions={{ headerShown: false }} />
          </AccountGate>
        </AuthProvider>
      ),
      index: () => <Text>Trips</Text>,
      'trip/[id]': TripPage,
    },
  };
}

beforeEach(() => {
  log.length = 0;
  mockClearReminders.mockClear();
});

it('signed out, only the sign-in screen draws, even for a deep link to a trip', async () => {
  const db = makeDb();
  const trip = createTrip(db, { title: 'Japan', timeZone: 'Asia/Tokyo' }, { displayName: 'Me' });
  const f = fakeClient(null);
  const { routes, open } = routesFor(f, db);
  await renderRouter(routes, { initialUrl: `/trip/${trip.id}` });
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeTruthy();
  expect(screen.queryByText(/^Trip /)).toBeNull();
  expect(screen.queryByText('Trips')).toBeNull();
  expect(open).not.toHaveBeenCalled();
});

it('after signing in, that deep link opens', async () => {
  const db = makeDb();
  const trip = createTrip(db, { title: 'Japan', timeZone: 'Asia/Tokyo' }, { displayName: 'Me' });
  const f = fakeClient(null);
  const { routes, open } = routesFor(f, db);
  await renderRouter(routes, { initialUrl: `/trip/${trip.id}` });
  await screen.findByRole('button', { name: 'Continue with Google' });
  await act(async () => f.emit('SIGNED_IN', signedIn));
  expect(await screen.findByText('Trip Japan')).toBeTruthy();
  expect(open).toHaveBeenCalledWith('u1');
});

it('tapping Continue with Google twice runs one sign-in', async () => {
  let finish: () => void = () => {};
  const signIn = jest.fn(() => new Promise<void>((r) => (finish = r)));
  await renderRouter({ index: () => <SignInScreen onSignIn={signIn} /> });
  const button = await screen.findByRole('button', { name: 'Continue with Google' });
  await fireEvent.press(button);
  await fireEvent.press(button);
  await fireEvent.press(await screen.findByRole('button', { name: 'Signing in…' }));
  expect(signIn).toHaveBeenCalledTimes(1);
  await act(async () => finish());
});

it('offline, the offline line shows; cancelled, nothing shows', async () => {
  const signIn = jest
    .fn()
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockRejectedValueOnce(new SignInCancelled());
  await renderRouter({ index: () => <SignInScreen onSignIn={signIn} /> });
  await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Google' }));
  expect(await screen.findByText("You're offline. Connect to sign in.")).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Continue with Google' }));
  await waitFor(() => expect(screen.queryByText("You're offline. Connect to sign in.")).toBeNull());
  expect(screen.queryByText("Couldn't sign in. Try again.")).toBeNull();
});

it('signing out while a trip screen is open returns to sign-in without an error, and closes the database after the screens are gone', async () => {
  const db = makeDb();
  const trip = createTrip(db, { title: 'Japan', timeZone: 'Asia/Tokyo' }, { displayName: 'Me' });
  const f = fakeClient(signedIn);
  const { routes } = routesFor(f, db);
  await renderRouter(routes, { initialUrl: `/trip/${trip.id}` });
  expect(await screen.findByText('Trip Japan')).toBeTruthy();
  await act(async () => f.emit('SIGNED_OUT', null));
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeTruthy();
  expect(screen.queryByText('Trip Japan')).toBeNull();
  await waitFor(() => expect(log).toEqual(['trip gone', 'closed']));
});

it('when a session ends any way (not only Sign out), its reminders are cancelled', async () => {
  const db = makeDb();
  const f = fakeClient(signedIn);
  const { routes } = routesFor(f, db);
  await renderRouter(routes, { initialUrl: '/' });
  expect(await screen.findByText('Trips')).toBeTruthy();
  expect(mockClearReminders).not.toHaveBeenCalled();
  // The server rejected the refresh token: Supabase says SIGNED_OUT without the button.
  await act(async () => f.emit('SIGNED_OUT', null));
  await screen.findByRole('button', { name: 'Continue with Google' });
  await waitFor(() => expect(mockClearReminders).toHaveBeenCalled());
});

it('in development builds, the real reason shows under the message', async () => {
  const err = Object.assign(new Error('A non-recoverable sign in failure occurred'), {
    code: 'DEVELOPER_ERROR',
  });
  const signIn = jest.fn().mockRejectedValueOnce(err);
  await renderRouter({ index: () => <SignInScreen onSignIn={signIn} /> });
  await fireEvent.press(await screen.findByRole('button', { name: 'Continue with Google' }));
  expect(await screen.findByText("Couldn't sign in. Try again.")).toBeTruthy();
  expect(
    screen.getByText('DEVELOPER_ERROR: A non-recoverable sign in failure occurred'),
  ).toBeTruthy();
});
