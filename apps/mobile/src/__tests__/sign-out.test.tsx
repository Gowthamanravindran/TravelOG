import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { ProfileSettings } from '@/components/profile/settings';
import { clearReminders, syncReminders } from '@/lib/reminders';
import { makeDb, withData } from '@/testing/test-utils';

const mockCancelAll = jest.fn(async () => {});
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  cancelAllScheduledNotificationsAsync: () => mockCancelAll(),
  getPermissionsAsync: async () => ({ granted: true }),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
const mockSignOutOfGoogle = jest.fn(async () => {});
jest.mock('@/auth/google', () => ({ signOutOfGoogle: () => mockSignOutOfGoogle() }));
const mockSignOut = jest.fn(async (_o: unknown) => ({ error: null }));
jest.mock('@/auth/supabase', () => ({
  authClient: () => ({ auth: { signOut: (o: unknown) => mockSignOut(o) } }),
}));

type AlertButton = { text: string; onPress?: () => void };
let alertButtons: AlertButton[] = [];
let alertTitle = '';
let alertBody = '';

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation((title, body, buttons) => {
    alertTitle = title ?? '';
    alertBody = body ?? '';
    alertButtons = (buttons ?? []) as AlertButton[];
  });
});

async function openAccount() {
  await render(withData(makeDb(), <ProfileSettings />));
  await fireEvent.press(screen.getByRole('button', { name: /^Account/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
}

it('Sign out asks first; Cancel keeps you signed in', async () => {
  await openAccount();
  expect(alertTitle).toBe('Sign out?');
  expect(alertBody).toBe('Your trips stay on this phone and come back when you sign in again.');
  expect(alertButtons.map((b) => b.text)).toEqual(['Cancel', 'Sign out']);
  await act(async () => alertButtons[0]!.onPress?.());
  expect(mockSignOut).not.toHaveBeenCalled();
  expect(mockCancelAll).not.toHaveBeenCalled();
});

it('Sign out cancels reminders, signs out of Google and ends the session on this phone only', async () => {
  await openAccount();
  await act(async () => alertButtons[1]!.onPress?.());
  expect(mockCancelAll).toHaveBeenCalled();
  expect(mockSignOutOfGoogle).toHaveBeenCalled();
  expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' });
});

it('after clearReminders, the same reminders are scheduled again for the next account', async () => {
  const db = makeDb();
  await syncReminders(db);
  await syncReminders(db);
  expect(mockCancelAll).toHaveBeenCalledTimes(1);
  await clearReminders();
  await syncReminders(db);
  expect(mockCancelAll).toHaveBeenCalledTimes(3);
});
