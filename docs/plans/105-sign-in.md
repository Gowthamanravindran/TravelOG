# Plan 105 — Sign-in first: Google, one trips file per account

**Status:** ✅ Built.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nobody uses Triposaur without signing in with Google. Each account on a phone opens its
own encrypted trips file and its own photo and attachment folders, so accounts never see each
other's trips. Signing out keeps them for next time.

**Architecture:**
- A small auth layer in `apps/mobile/src/auth/`: the Supabase client with a session store kept in
  SecureStore, an `AuthProvider` with `useAuth()`, and `signInWithGoogle()` (native in builds, a
  browser sheet in Expo Go and on iPhone).
- `src/data/account.ts` names the account's files and folders and removes the pre-sign-in data
  once. `openAppDatabase(userId)` opens that account's file.
- The root layout reads the session first: no session draws the sign-in screen only; a session
  opens the account's database and draws the app as today.

**Tech Stack:** Expo SDK 58, Expo Router, `@supabase/supabase-js`,
`@react-native-google-signin/google-signin` (new native package), `expo-web-browser`,
`expo-secure-store`, `expo-sqlite` (SQLCipher), Jest with jest-expo and RNTL 14.

**Spec:** `docs/superpowers/specs/2026-12-04-sign-in-design.md` (approved by the owner on 2026-12-04).

## Global Constraints
- Google only. No email code, Apple or phone sign-in; no sync, invites or account deletion.
- No server change: no migration, no Edge Function. Supabase Auth only.
- The app keeps reading `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` (it holds the
  publishable key) and adds `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, all through `app.config.ts` `extra`.
- No secret in the app or the repo. The Google client secret lives only in Supabase.
- Native packages with `EXPO_OFFLINE=1 npx expo install` inside `apps/mobile`; each listed in
  `apps/mobile/native-packages.json`. Expo Go must never import the Google native module.
- Colours only from `useTheme()`; no hex or `fontWeight` in app chrome; fonts from `font()`.
  The sign-in screen draws outside `DataProvider`, so it uses `useAppearance()`'s defaults.
- Copy (exact): button `Continue with Google`; busy label `Signing in…`; offline
  `You're offline. Connect to sign in.`; other errors `Couldn't sign in. Try again.`; a cancelled
  sign-in shows nothing. Sign-out confirm: title `Sign out?`, body
  `Your trips stay on this phone and come back when you sign in again.`, buttons `Cancel` and
  `Sign out`.
- Plan log: this file. Earlier plans are not edited.
- Before finishing: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.
- Branch `claude/kind-allen-2woote` only. Never push to `master` or `main`.

## Review Focus
1. **Offline with an expired access token:** a stored session whose access token has expired, with
   no network, stays signed in and opens the app. Task 1 test.
2. **Signing out while a trip screen is open:** no screen reads the closed database; the app goes
   straight to sign-in without a red screen. Task 4 test.
3. **A Google account without a name:** Welcome opens with an empty name, no crash. Task 5 test.
4. **Sign-in tapped twice quickly:** one sign-in runs; the second tap does nothing. Task 4 test.
5. **Another account's files:** after signing in as B, A's photos folder and database file are not
   opened or listed, and A's reminders are cancelled. Tasks 3 and 5 tests.

---

### Task 1: Session store, Supabase client and `useAuth()`

**Files:**
- Create: `apps/mobile/src/auth/storage.ts`, `apps/mobile/src/auth/supabase.ts`,
  `apps/mobile/src/auth/session.tsx`
- Test: `apps/mobile/src/__tests__/auth-session.test.tsx`
- Modify: `apps/mobile/package.json` (add `@supabase/supabase-js` with
  `EXPO_OFFLINE=1 npx expo install @supabase/supabase-js`; pure JS, not in native-packages.json)

**Interfaces:**
- Produces:
  - `secureSessionStorage: { getItem(key): Promise<string|null>; setItem(key, value): Promise<void>; removeItem(key): Promise<void> }` — values are split into chunks of at most 1800 characters stored as `auth.<key>.<n>` plus `auth.<key>.count` (SecureStore warns above 2048 bytes).
  - `authClient(): SupabaseClient | null` — one client from `extra.supabaseUrl` / `extra.supabaseAnonKey`, `auth: { storage: secureSessionStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false, flowType: 'pkce' }`; null when not configured.
  - `type AuthState = { status: 'loading' } | { status: 'signedOut' } | { status: 'signedIn'; userId: string; name: string | null }`
  - `AuthProvider({ client, children })` and `useAuth(): AuthState`. Reads `client.auth.getSession()` once, then follows `onAuthStateChange`. `name` is `user_metadata.full_name ?? user_metadata.name ?? null`. While mounted, `AppState` `active` calls `client.auth.startAutoRefresh()`, anything else `stopAutoRefresh()`.

- [ ] **Step 1: Write the failing tests** in `auth-session.test.tsx` (SecureStore mocked with an in-memory map; a fake client object with `getSession`, `onAuthStateChange`, `startAutoRefresh`, `stopAutoRefresh`):
  - `storage round-trips a 5,000-character value in chunks of at most 1800, and removeItem clears every chunk`
  - `starts loading, then signedOut when there is no stored session`
  - `signedIn with the user id and Google name from a stored session`
  - `an expired stored session with no network stays signedIn` — fake `getSession` resolves the session with `expires_at` in the past; no event follows; state stays `signedIn`.
  - `a SIGNED_OUT event returns to signedOut`
  - `auto-refresh runs only while the app is active`

- [ ] **Step 2: Run** `cd apps/mobile && npx jest src/__tests__/auth-session.test.tsx` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the three files to the interfaces above.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `Auth: session kept in SecureStore, Supabase client, useAuth (Plan 105)`.

### Task 2: `signInWithGoogle()` and its error messages

**Files:**
- Create: `apps/mobile/src/auth/google.ts`
- Test: `apps/mobile/src/__tests__/auth-google.test.ts`
- Modify: `apps/mobile/package.json` (`EXPO_OFFLINE=1 npx expo install @react-native-google-signin/google-signin`), `apps/mobile/app.config.ts` (add the package's config plugin; `extra.googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? null`), `apps/mobile/native-packages.json` (the package, "Development build only; Expo Go uses the browser sign-in")

**Interfaces:**
- Consumes: `authClient()` (Task 1); `isExpoGo()` from `@/lib/runtime`.
- Produces:
  - `signInWithGoogle(): Promise<void>` — native path when not Expo Go and `Platform.OS === 'android'`: require the module lazily inside the function, `configure({ webClientId })`, `hasPlayServices()`, `signIn()`, then `client.auth.signInWithIdToken({ provider: 'google', token: idToken })`. Otherwise the browser path: `client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: Linking.createURL('auth'), skipBrowserRedirect: true } })`, `WebBrowser.openAuthSessionAsync(url, redirectTo)`, then `client.auth.exchangeCodeForSession(code)` with `code` from the returned URL. A cancelled native or browser sign-in throws `SignInCancelled`.
  - `class SignInCancelled extends Error`
  - `signInErrorMessage(e: unknown): string | null` — `null` for `SignInCancelled`; the offline line for a `TypeError` whose message contains `Network request failed` or a Supabase `AuthRetryableFetchError`; otherwise the generic line.
  - `signOutOfGoogle(): Promise<void>` — native `signOut()` when the native path applies; nothing otherwise; never throws.

- [ ] **Step 1: Write the failing tests** (mock the Google module, `expo-web-browser`, `expo-linking`, `@/lib/runtime`, and `authClient`):
  - `in a build on Android, the Google ID token goes to signInWithIdToken`
  - `in Expo Go, the browser sheet opens and the returned code is exchanged; the native module is never required` (assert with `jest.isolateModules` and a factory that throws if required)
  - `closing the browser sheet throws SignInCancelled`
  - `signInErrorMessage: cancelled → null, network → the offline line, other → the generic line`

- [ ] **Step 2: Run** `cd apps/mobile && npx jest src/__tests__/auth-google.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `google.ts`, the install, the plugin, `extra` and `native-packages.json`.
- [ ] **Step 4: Run** the test, then `pnpm check:native` from the root — Expected: PASS for both.
- [ ] **Step 5: Commit** `Auth: Google sign-in, native in builds and a browser sheet in Expo Go (Plan 105)`.

### Task 3: One trips file and folder per account

**Files:**
- Create: `apps/mobile/src/data/account.ts`
- Modify: `apps/mobile/src/data/open.ts`, `apps/mobile/src/lib/photos.ts:43`, `apps/mobile/src/lib/files.ts:72`, `apps/mobile/src/lib/studio-export.ts:41`
- Test: `apps/mobile/src/__tests__/account-files.test.ts`

**Interfaces:**
- Produces:
  - `accountFiles(userId: string, expoGo: boolean): { db: string; key: string; encrypted: boolean; folder: string[] }` — `db` is `trips-<id>.db` (`trips-<id>-expo-go.db` in Expo Go, unencrypted), `key` is `trips-<id>.key`, `folder` is `['accounts', <id>]` under `Paths.document`. The id is reduced to `[A-Za-z0-9-]`.
  - `setCurrentAccount(userId: string | null): void` and `accountDir(...parts: string[]): Directory` — a `Directory` under the current account's folder; throws if no account is set.
  - `removeLegacyData(): void` — deletes `travelog.db` and `travelog-expo-go.db` (with `-wal`/`-shm`, via `deleteDatabaseSync` when they exist), the SecureStore key `travelog.db.key`, and the `photos`, `attachments` and `exports` folders directly under `Paths.document`. Safe to run when none exist.
  - `openAppDatabase(userId: string): Promise<{ db: Db; close(): void }>` — calls `removeLegacyData()`, `setCurrentAccount(userId)`, opens `accountFiles(...)` with a key per account (created on first use as today), migrates, returns `close` which closes the SQLite handle and clears the current account.
- `photos.ts`, `files.ts` and `studio-export.ts` use `accountDir('photos')`, `accountDir('attachments')` and `accountDir('exports', projectId)`.

- [ ] **Step 1: Write the failing tests** (mock `expo-file-system`, `expo-sqlite`, `expo-secure-store` with in-memory fakes):
  - `files are named from the account id, encrypted outside Expo Go, with a key each`
  - `two accounts get different files, keys and folders`
  - `photos are saved under the current account's folder` (call `pickPhotos` with a mocked picker after `setCurrentAccount('a')`; the copied file's path contains `accounts/a/photos`)
  - `removeLegacyData deletes the old file, key and folders once and is safe to repeat`
  - `accountDir throws when no account is set`

- [ ] **Step 2: Run** `cd apps/mobile && npx jest src/__tests__/account-files.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `account.ts` and change `open.ts` and the three file helpers.
- [ ] **Step 4: Run** the test, then the whole mobile suite (`cd apps/mobile && npx jest`) — Expected: PASS. Existing tests that save photos call `setCurrentAccount('test')` in their setup.
- [ ] **Step 5: Commit** `One trips file and folder per account; the pre-sign-in data is removed once (Plan 105)`.

### Task 4: The guard and the sign-in screen

**Files:**
- Create: `apps/mobile/src/components/sign-in.tsx`
- Modify: `apps/mobile/src/app/_layout.tsx`
- Test: `apps/mobile/src/__tests__/sign-in-guard.test.tsx`

**Interfaces:**
- Consumes: `AuthProvider`, `useAuth`, `authClient` (Task 1); `signInWithGoogle`, `signInErrorMessage` (Task 2); `openAppDatabase` (Task 3).
- Produces:
  - `SignInScreen({ onSignIn = signInWithGoogle })` — the app name, a one-line purpose, the `Continue with Google` button; while busy the button reads `Signing in…`, is disabled and ignores further taps; errors from `signInErrorMessage` show under it.
  - `AppRoot`: `AuthProvider` around everything. `loading` → nothing (splash stays). `signedOut` → `SignInScreen` inside `FontGate`, `GestureHandlerRootView`, `Themed`-equivalent without data; no `Stack`, so no route can draw. `signedIn` → `openAppDatabase(userId)` keyed by `userId`; on sign-out or another user the previous handle's `close()` runs after the data tree has unmounted; then the app as today. A missing Supabase config shows `ErrorScreen` with `Sign-in isn't set up in this build.`.
  - A deep link opened while signed out opens after sign-in (the `Stack` mounts only then, from the current URL).

- [ ] **Step 1: Write the failing tests** (`renderRouter` from `expo-router/testing-library` with the real routes where practical; a fake auth client; `openAppDatabase` mocked to return `makeDb()`):
  - `signed out, only the sign-in screen draws, even for a deep link to a trip`
  - `after signing in, that deep link opens`
  - `tapping Continue with Google twice runs one sign-in`
  - `offline, the offline line shows; cancelled, nothing shows`
  - `signing out while a trip screen is open returns to sign-in without an error, and closes the database after the screens are gone`

- [ ] **Step 2: Run** `cd apps/mobile && npx jest src/__tests__/sign-in-guard.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the sign-in screen and the root layout change.
- [ ] **Step 4: Run** the test and the whole mobile suite — Expected: PASS.
- [ ] **Step 5: Commit** `Sign-in first: the guard and the sign-in screen (Plan 105)`.

### Task 5: Welcome with the Google name, and Sign out

**Files:**
- Modify: `apps/mobile/src/app/welcome.tsx`, `apps/mobile/src/components/profile/settings.tsx`, `apps/mobile/src/lib/reminders.ts`
- Test: `apps/mobile/src/__tests__/welcome.test.tsx` (add cases; create if absent), `apps/mobile/src/__tests__/sign-out.test.tsx`

**Interfaces:**
- Consumes: `useAuth()` (Task 1), `signOutOfGoogle()` (Task 2).
- Produces:
  - Welcome's name starts from the saved profile, else the signed-in Google name, else empty.
  - `clearReminders(): Promise<void>` in `reminders.ts` — cancels every scheduled notification and resets the last-scheduled signature, so the next account's reminders are scheduled afresh.
  - Settings gains an `Account` section with `Sign out`; it confirms with the copy above, then `clearReminders()`, `signOutOfGoogle()`, `authClient().auth.signOut({ scope: 'local' })`.
  - `useSignOut(): () => void` exported from `settings.tsx` for the test.

- [ ] **Step 1: Write the failing tests:**
  - `Welcome starts with the Google name for a new account`
  - `Welcome starts empty for a Google account without a name`
  - `Sign out asks first; Cancel keeps you signed in`
  - `Sign out cancels reminders, signs out of Google and ends the session on this phone only`
  - `after clearReminders, the same reminders are scheduled again for the next account`

- [ ] **Step 2: Run** `cd apps/mobile && npx jest src/__tests__/welcome.test.tsx src/__tests__/sign-out.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the three changes.
- [ ] **Step 4: Run** the tests and the whole mobile suite — Expected: PASS.
- [ ] **Step 5: Commit** `Welcome with the Google name; Sign out in Settings (Plan 105)`.

### Task 6: Docs, the nightly run, bundle and checks

**Files:**
- Modify: `CLAUDE.md` (the "Name and ids" line: one trips file per account, `trips-<user id>.db`, replaces `travelog.db`), `docs/10-auth.md` §3 (the session is kept in SecureStore in chunks; sign-out keeps the account's file until sync exists, then clears it), `docs/14-owner-setup.md` §4 and §8 (redirect URLs `exp://**` and `triposaur://**`; `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` on expo.dev), `apps/mobile/e2e/01-plan-a-trip.yaml` (see below), `docs/plans/README.md` (row 105), this file (Status, Verification).
- The nightly Android run cannot sign in with Google on an emulator. Until email-code sign-in lands, the flow launches the app and checks that `Continue with Google` shows; the full trip flow returns with email codes. Record this in Verification.

- [ ] **Step 1: Run** `cd apps/mobile && EXPO_OFFLINE=1 npx expo export --platform android --output-dir /tmp/exp-android` — Expected: "Android Bundled".
- [ ] **Step 2: Edit** the docs and the e2e flow as listed; set Status to ✅ Built with a Verification section (tests, rulings, owner's phone checks: sign in in the development build and in Expo Go, Welcome shows the Google name, make a trip, sign out, sign back in and the trip is there; a second Google account sees an empty app).
- [ ] **Step 3: Run** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` — Expected: all pass.
- [ ] **Step 4: Commit** `Plan 105 built: docs, nightly run, owner steps`, push to `claude/kind-allen-2woote`.

## Verification

- Tests (mobile, Jest): `auth-session` (6), `auth-google` (6), `account-files` (5),
  `sign-in-guard` (5, on the real router), `welcome` (2), `sign-out` (3), with `files` and
  `profile` updated. Full mobile suite 454/454; Android bundle builds; `pnpm check:native` passes.
- Rulings while building:
  - No config plugin for Google sign-in yet: it requires an iOS client. Android needs none.
  - The guard is its own component (`AccountGate`), drawn by the root layout.
  - The account's database closes a tick after its screens are gone (React tears the outer
    component down first).
  - The splash is taken down by the sign-in screen or the opened account, so it stays while the
    stored session is read.
  - Sign out sits in a new Account section at the top of Settings; About no longer mentions accounts.
  - The licences list was rebuilt for the two new packages.
- The nightly Android run now checks that the app opens on the sign-in screen, with staging's
  public Supabase values in the workflow. The full trip walkthrough returns with email codes.
- Owner, before trying it:
  1. Supabase → Authentication → URL Configuration → Redirect URLs: add `exp://**` and
     `triposaur://**`.
  2. expo.dev → triposaur → Environment variables: `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
  3. A new development build (Google sign-in is a new native package).
- On the phone: sign in (development build and Expo Go); Welcome shows the Google name; make a
  trip; Settings → Account → Sign out; sign back in and the trip is there; a second Google account
  sees an empty app.
