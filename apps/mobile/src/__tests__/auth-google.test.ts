import { Platform } from 'react-native';

import {
  SignInCancelled,
  signInErrorMessage,
  signInWithGoogle,
  signOutOfGoogle,
} from '@/auth/google';

const mockAuth = {
  signInWithIdToken: jest.fn(async () => ({ data: {}, error: null })),
  signInWithOAuth: jest.fn(async () => ({
    data: { url: 'https://example.supabase.co/auth/v1/authorize?x=1' },
    error: null,
  })),
  exchangeCodeForSession: jest.fn(async () => ({ data: {}, error: null })),
};
jest.mock('@/auth/supabase', () => ({ authClient: () => ({ auth: mockAuth }) }));

let mockExpoGo = false;
jest.mock('@/lib/runtime', () => ({ isExpoGo: () => mockExpoGo }));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { googleWebClientId: 'web-id.apps.googleusercontent.com' } } },
}));
jest.mock('expo-linking', () => ({ createURL: (p: string) => `exp://192.168.1.2:8081/--/${p}` }));

const mockOpenAuth = jest.fn();
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: (...a: unknown[]) => mockOpenAuth(...a),
  maybeCompleteAuthSession: jest.fn(),
}));

const mockGoogle = {
  configure: jest.fn(),
  hasPlayServices: jest.fn(async () => true),
  signIn: jest.fn(async () => ({ type: 'success', data: { idToken: 'id-token-1' } })),
  signOut: jest.fn(async () => null),
};
jest.mock('@react-native-google-signin/google-signin', () => {
  return { GoogleSignin: mockGoogle, statusCodes: { SIGN_IN_CANCELLED: '12501' } };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockExpoGo = false;
  Platform.OS = 'android';
});

it('in a build on Android, the Google ID token goes to signInWithIdToken', async () => {
  await signInWithGoogle();
  expect(mockGoogle.configure).toHaveBeenCalledWith(
    expect.objectContaining({ webClientId: 'web-id.apps.googleusercontent.com' }),
  );
  expect(mockAuth.signInWithIdToken).toHaveBeenCalledWith({
    provider: 'google',
    token: 'id-token-1',
  });
  expect(mockAuth.signInWithOAuth).not.toHaveBeenCalled();
});

it('in Expo Go, the browser sheet opens and the returned code is exchanged; no native Google call', async () => {
  mockExpoGo = true;
  mockOpenAuth.mockResolvedValue({
    type: 'success',
    url: 'exp://192.168.1.2:8081/--/auth?code=abc123',
  });
  await signInWithGoogle();
  await signOutOfGoogle();
  expect(mockAuth.signInWithOAuth).toHaveBeenCalledWith({
    provider: 'google',
    options: { redirectTo: 'exp://192.168.1.2:8081/--/auth', skipBrowserRedirect: true },
  });
  expect(mockOpenAuth).toHaveBeenCalledWith(
    'https://example.supabase.co/auth/v1/authorize?x=1',
    'exp://192.168.1.2:8081/--/auth',
  );
  expect(mockAuth.exchangeCodeForSession).toHaveBeenCalledWith('abc123');
  expect(mockGoogle.signIn).not.toHaveBeenCalled();
  expect(mockGoogle.signOut).not.toHaveBeenCalled();
});

it('on iPhone, the browser sheet is used too', async () => {
  Platform.OS = 'ios';
  mockOpenAuth.mockResolvedValue({ type: 'success', url: 'triposaur://auth?code=c9' });
  await signInWithGoogle();
  expect(mockAuth.exchangeCodeForSession).toHaveBeenCalledWith('c9');
  expect(mockGoogle.signIn).not.toHaveBeenCalled();
});

it('closing the browser sheet throws SignInCancelled', async () => {
  mockExpoGo = true;
  mockOpenAuth.mockResolvedValue({ type: 'cancel' });
  await expect(signInWithGoogle()).rejects.toBeInstanceOf(SignInCancelled);
});

it('cancelling the Google sheet in a build throws SignInCancelled', async () => {
  mockGoogle.signIn.mockResolvedValueOnce({ type: 'cancelled', data: null } as never);
  await expect(signInWithGoogle()).rejects.toBeInstanceOf(SignInCancelled);
  expect(mockAuth.signInWithIdToken).not.toHaveBeenCalled();
});

it('signInErrorMessage: cancelled → null, network → the offline line, other → the generic line', () => {
  expect(signInErrorMessage(new SignInCancelled())).toBeNull();
  expect(signInErrorMessage(new TypeError('Network request failed'))).toBe(
    "You're offline. Connect to sign in.",
  );
  const retryable = Object.assign(new Error('fetch failed'), { name: 'AuthRetryableFetchError' });
  expect(signInErrorMessage(retryable)).toBe("You're offline. Connect to sign in.");
  expect(signInErrorMessage(new Error('boom'))).toBe("Couldn't sign in. Try again.");
});
