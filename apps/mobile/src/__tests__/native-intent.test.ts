import { redirectSystemPath } from '@/app/+native-intent';

it('the sign-in return link opens the app at its start, not an unknown page (Plan 105)', () => {
  for (const path of [
    '/auth?code=abc',
    'exp://192.168.1.2:8081/--/auth?code=abc',
    'triposaur://auth?code=abc',
    'triposaur:///auth#error=access_denied',
  ]) {
    expect(redirectSystemPath({ path, initial: false })).toBe('/');
  }
});

it('other links pass through unchanged', () => {
  for (const path of [
    '/trip/abc',
    'triposaur://trip/abc',
    '/',
    'exp://192.168.1.2:8081/--/trip/x',
  ]) {
    expect(redirectSystemPath({ path, initial: true })).toBe(path);
  }
});
