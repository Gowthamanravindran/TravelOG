import { act, render, screen } from '@testing-library/react-native';
import { AppState, Text } from 'react-native';

import { createClient } from '@supabase/supabase-js';

import { AuthProvider, SESSION_KEY, useAuth, type AuthClient } from '@/auth/session';
import { secureSessionStorage } from '@/auth/storage';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void mockStore.set(k, v),
  deleteItemAsync: async (k: string) => void mockStore.delete(k),
}));

type Listener = (event: string, session: unknown) => void;

function fakeClient(session: unknown) {
  let listener: Listener = () => {};
  const client = {
    auth: {
      getSession: jest.fn(async () => ({ data: { session }, error: null })),
      onAuthStateChange: jest.fn((fn: Listener) => {
        listener = fn;
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      }),
      startAutoRefresh: jest.fn(),
      stopAutoRefresh: jest.fn(),
    },
  };
  return {
    client: client as unknown as AuthClient,
    raw: client,
    emit: (e: string, s: unknown) => listener(e, s),
  };
}

function Show() {
  const auth = useAuth();
  return (
    <Text>
      {auth.status === 'signedIn' ? `in:${auth.userId}:${auth.name ?? '-'}` : auth.status}
    </Text>
  );
}

const session = (expiresAt: number, meta: Record<string, string> = { full_name: 'Gowtham R' }) => ({
  access_token: 'a',
  refresh_token: 'r',
  expires_at: expiresAt,
  user: { id: 'u1', user_metadata: meta },
});

beforeEach(() => mockStore.clear());

it('storage round-trips a 5,000-character value in chunks of at most 1800, and removeItem clears every chunk', async () => {
  const value = 'x'.repeat(5000);
  await secureSessionStorage.setItem('sb-session', value);
  const chunks = [...mockStore.entries()].filter(([k]) => /^auth\.sb-session\.\d+$/.test(k));
  expect(chunks.length).toBe(3);
  expect(chunks.every(([, v]) => v.length <= 1800)).toBe(true);
  expect(await secureSessionStorage.getItem('sb-session')).toBe(value);
  await secureSessionStorage.removeItem('sb-session');
  expect(mockStore.size).toBe(0);
  expect(await secureSessionStorage.getItem('sb-session')).toBeNull();
});

it('starts loading, then signedOut when there is no stored session', async () => {
  const { client } = fakeClient(null);
  await render(
    <AuthProvider client={client}>
      <Show />
    </AuthProvider>,
  );
  expect(await screen.findByText('signedOut')).toBeTruthy();
});

it('signedIn with the user id and Google name from a stored session', async () => {
  await secureSessionStorage.setItem(
    SESSION_KEY,
    JSON.stringify(session(Date.now() / 1000 + 3600)),
  );
  const { client } = fakeClient(null);
  await render(
    <AuthProvider client={client}>
      <Show />
    </AuthProvider>,
  );
  expect(await screen.findByText('in:u1:Gowtham R')).toBeTruthy();
});

it('a SIGNED_OUT event returns to signedOut', async () => {
  await secureSessionStorage.setItem(
    SESSION_KEY,
    JSON.stringify(session(Date.now() / 1000 + 3600)),
  );
  const f = fakeClient(null);
  await render(
    <AuthProvider client={f.client}>
      <Show />
    </AuthProvider>,
  );
  await screen.findByText('in:u1:Gowtham R');
  await act(async () => f.emit('SIGNED_OUT', null));
  expect(screen.getByText('signedOut')).toBeTruthy();
});

it('auto-refresh runs only while the app is active', async () => {
  let onChange: (s: string) => void = () => {};
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, fn) => {
    onChange = fn as (s: string) => void;
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  const f = fakeClient(null);
  await render(
    <AuthProvider client={f.client}>
      <Show />
    </AuthProvider>,
  );
  await screen.findByText('signedOut');
  await act(async () => onChange('background'));
  expect(f.raw.auth.stopAutoRefresh).toHaveBeenCalled();
  await act(async () => onChange('active'));
  expect(f.raw.auth.startAutoRefresh).toHaveBeenCalled();
});

it('with the real client: offline with an expired stored session, the app stays signed in (Review Focus 1)', async () => {
  jest.useFakeTimers();
  try {
    const expired = {
      access_token: 'a',
      refresh_token: 'r',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) - 3600,
      user: { id: 'u9', aud: 'authenticated', user_metadata: { full_name: 'Asha' } },
    };
    await secureSessionStorage.setItem(SESSION_KEY, JSON.stringify(expired));
    const client = createClient('https://example.supabase.co', 'sb_publishable_x', {
      auth: {
        storage: secureSessionStorage,
        storageKey: SESSION_KEY,
        autoRefreshToken: false,
        persistSession: true,
        detectSessionInUrl: false,
      },
      global: {
        fetch: async () => {
          throw new TypeError('Network request failed');
        },
      },
    });
    await render(
      <AuthProvider client={client}>
        <Show />
      </AuthProvider>,
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10);
    });
    expect(screen.getByText('in:u9:Asha')).toBeTruthy();
    // Supabase gives up refreshing after ~25 s and reports no session; the stored one stays.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByText('in:u9:Asha')).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});
