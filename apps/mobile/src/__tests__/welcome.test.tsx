import { render, screen } from '@testing-library/react-native';

import Welcome from '@/app/welcome';
import { Text } from 'react-native';

import { AuthProvider, useAuth, type AuthClient } from '@/auth/session';
import { makeDb, withData } from '@/testing/test-utils';

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: jest.fn(), back: jest.fn() }) }));

const signedInAs = (name: string | null) => async () =>
  ({ status: 'signedIn', userId: 'u1', name }) as const;

function Status() {
  return <Text>{useAuth().status}</Text>;
}

function client(meta: Record<string, string>): AuthClient {
  return {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: 'u1', user_metadata: meta } } },
        error: null,
      }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      startAutoRefresh: () => {},
      stopAutoRefresh: () => {},
    },
  } as unknown as AuthClient;
}

it('Welcome starts with the Google name for a new account', async () => {
  await render(
    <AuthProvider client={client({})} readStored={signedInAs('Gowtham Ravindran')}>
      {withData(makeDb(), <Welcome />)}
    </AuthProvider>,
  );
  expect(await screen.findByDisplayValue('Gowtham Ravindran')).toBeTruthy();
});

it('Welcome starts empty for a Google account without a name', async () => {
  await render(
    <AuthProvider client={client({})} readStored={signedInAs(null)}>
      <Status />
      {withData(makeDb(), <Welcome />)}
    </AuthProvider>,
  );
  await screen.findByText('signedIn');
  const field = screen.getByLabelText('Your name');
  expect(field.props.value).toBe('');
});
