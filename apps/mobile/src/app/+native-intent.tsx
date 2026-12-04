/**
 * Links the phone hands to the app before Expo Router reads them. Google sign-in in a browser
 * sheet (Expo Go, iPhone) returns to `…/auth?code=…`; on Android the router also receives that
 * link, and there is no such page, so it opens the app at its start instead (Plan 105). The code
 * itself is read by the sign-in call, not by a page.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const route = path
    .replace(/^[a-z][\w+.-]*:\/\/[^/]*\/--/i, '') // exp://host:port/--/auth
    .replace(/^[a-z][\w+.-]*:\/\//i, '/') // triposaur://auth
    .replace(/^\/+/, '/')
    .split(/[?#]/)[0];
  return route === '/auth' || route === '/auth/' ? '/' : path;
}
