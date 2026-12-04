# Sign-in (accounts, piece 1 of 3) — design

**Status:** draft for the owner's approval · 2026-12-04

## Why
Triposaur is for planning trips with friends from their own phones. That needs accounts: first
sign-in (this piece), then sync of each account's trips to Supabase (piece 2), then invites
(piece 3). The owner wants the sign-in check built in first and tested on its own.

## Goals
- Nobody uses the app without signing in. The first screen is "Continue with Google".
- Google sign-in on Android, through Supabase Auth (`signInWithIdToken`, docs/10 §1).
- Each account on a phone sees only its own trips; signing out and back in brings them back.
- Stay signed in offline; the app opens with no network once signed in.
- Everyday testing in Expo Go keeps working.

## Non-goals (later pieces)
- Email code sign-in (next, needs Resend), Apple sign-in (before the App Store), phone code.
- Sync to Supabase, other devices, invites, co-members' profiles.
- Account deletion (needed before store release; it lands with sync, when there is server data
  to delete), account linking, "sign out of all devices".

## Anti-goals
- A trip, photo or expense from one account ever showing to another account on the same phone.
- Any screen or deep link reachable while signed out.
- Signing out losing an account's trips (until sync exists they live only on this phone).
- The Google client secret, or any secret, in the app or repo.

## Decisions from the conversation
| Question | Owner's answer |
|---|---|
| Must people sign in to use the app? | **Yes, sign-in first**, guard built in |
| Trips made before sign-in (the owner's test trips) | **Start fresh**: not carried into the account |
| Ways to sign in now | **Google only**; email code added soon after |
| How accounts are kept apart | **One trips file per account** on the phone |

## Approaches (how accounts are kept apart)
1. **One trips file per account — chosen.** Sign-in opens that account's encrypted SQLite file;
   sign-out closes it. Existing screens and queries don't change; matches docs/10 §3 and sync.
2. One shared file with every row marked by account — every query changes; one missed filter
   leaks another account's trip. Rejected.
3. One file wiped when a different account signs in — loses the other account's trips until
   sync exists. Rejected.

## Design
**Screens**
- **Sign-in screen:** the app's name, a line on what it's for, and "Continue with Google". While
  signing in: a busy state on the button. Errors in plain words: cancelled (no message), no
  network ("You're offline. Connect to sign in."), anything else ("Couldn't sign in. Try again.").
- **Welcome** (exists today: name, home currency, UPI) still appears once per account, after the
  first sign-in, with the name filled in from the Google account.
- **Profile** gains "Sign out", which asks to confirm and then returns to the sign-in screen.

**The guard**
- The root layout decides what is drawn: no session → only the sign-in screen; session → the
  account's database opens, then the app as today (including the Welcome redirect).
- A deep link opened while signed out waits and opens after sign-in.
- The splash stays up until the stored session has been read, so the sign-in screen never
  flashes for someone already signed in.

**Sessions**
- `@supabase/supabase-js` with the staging URL and publishable key (`EXPO_PUBLIC_SUPABASE_*`).
- The session is stored encrypted on the phone; its key lives in the Keychain/Keystore like the
  database key. Auto-refresh runs in the foreground only (AppState).
- Offline: a stored session counts as signed in, even if its access token has expired. If the
  server later rejects the refresh token, the user returns to the sign-in screen and their file
  stays on the phone.

**Google sign-in**
- Development and store builds: native `@react-native-google-signin/google-signin` with
  `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` → ID token → `supabase.auth.signInWithIdToken`.
  It is a native package: `npx expo install`, listed in `native-packages.json`, and the owner
  needs a new development build.
- Expo Go (no native module): the same button opens Google in a browser sheet
  (`supabase.auth.signInWithOAuth` + `expo-web-browser`, PKCE), returning to an `exp://` link.
- The Supabase project needs `exp://**` in Authentication → Redirect URLs (owner).

**Files on the phone**
- Each account's trips file is named from the Supabase user id, encrypted as today (Expo Go keeps
  its own unencrypted test files, also per account).
- Starting fresh: the old shared file (`travelog.db`, and `travelog-expo-go.db` in Expo Go) is
  deleted once, the first time anyone signs in on this version.
- This replaces the CLAUDE.md rule (Plan 100) that the phone keeps `travelog.db` so saved trips
  survive; CLAUDE.md is updated in the same change.
- Everything in today's file goes into the account's file, including device settings and the
  places cache; a second account on a phone reloads its own places cache.

## Testing
- The guard: signed out shows only sign-in, including for deep links; signed in shows the app.
- Account files: two accounts on one phone never see each other's trips; sign out and back in
  restores the same trips; the old shared file is removed once.
- Sessions: an expired access token offline stays signed in; a rejected refresh token returns to
  sign-in and keeps the file.
- Errors: cancel, offline, other.
- On the owner's phone (development build and Expo Go): sign in, Welcome with the Google name,
  make a trip, sign out, sign back in, trip is there.

## Owner setup for this piece
- Already done: Google Cloud project, consent screen in Testing, Web and Android client IDs,
  Google enabled in Supabase, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` on the Mac.
- Still to do: `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` on expo.dev; `exp://**` redirect URL in
  Supabase; a new development build after this is merged.

## Calls made after the builder check (owner can correct)
- **iPhone:** no iOS Google client yet, so iPhone (Expo Go or a build) uses the browser flow.
  Native Google sign-in on iPhone comes with Apple sign-in, before the App Store.
- **Reminders:** sign-out cancels every scheduled notification; signing in rebuilds that
  account's reminders, as opening its file does today. Another account's reminders never fire.
- **Photos and attachments:** kept in a folder per account, beside its trips file. Starting fresh
  deletes the old shared `photos` and `attachments` folders along with `travelog.db`.
- **Database key:** one key per account in the Keychain/Keystore, so one account's file can be
  wiped later without touching another's.
- **Supabase settings:** the app keeps reading `EXPO_PUBLIC_SUPABASE_URL` and
  `EXPO_PUBLIC_SUPABASE_ANON_KEY` (now holding the publishable key); both are set on the Mac and
  expo.dev for triposaur-staging.
- **Server side:** nothing beyond Supabase Auth. Welcome still saves to the phone only; the
  `profiles` row the existing trigger creates is filled in with sync (piece 2). No migration.
- **Offline message:** worked out from the error the sign-in call gives; no new package.
- **Docs:** docs/10 §3 (sign-out deletes the file; MMKV) is updated to match this design, and the
  change gets a numbered plan in `docs/plans/`.

## Left to the builder
How the session is encrypted at rest; the exact file naming; how the sign-in screen gets its
colours before any account's settings are open; the AppState wiring; copy beyond the lines above.
