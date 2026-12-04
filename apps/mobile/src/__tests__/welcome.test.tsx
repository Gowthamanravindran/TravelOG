import { render, screen } from '@testing-library/react-native';

import Welcome from '@/app/welcome';
import { AuthProvider, type AuthClient } from '@/auth/session';
import { makeDb, withData } from '@/testing/test-utils';

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: jest.fn(), back: jest.fn() }) }));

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
    <AuthProvider client={client({ full_name: 'Gowtham Ravindran' })}>
      {withData(makeDb(), <Welcome />)}
    </AuthProvider>,
  );
  expect(await screen.findByDisplayValue('Gowtham Ravindran')).toBeTruthy();
});

it('Welcome starts empty for a Google account without a name', async () => {
  await render(<AuthProvider client={client({})}>{withData(makeDb(), <Welcome />)}</AuthProvider>);
  const field = await screen.findByLabelText('Your name');
  expect(field.props.value).toBe('');
});
