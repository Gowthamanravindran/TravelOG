# Plan 100 — The app is Triposaur

**Status:** ✅ Done in the repo. The owner still renames the Expo organisation and project, and the GitHub repository.

## Context
The owner named the app **Triposaur** and bought `triposaur.app`. Their answers to the questions about the rename:
- **Spelling:** "Triposaur", with a capital T.
- **Store id:** change it now to `app.triposaur.mobile`, before anything is published. It can never change after that.
- **Cloudflare buckets:** not created yet, so they take the new name.
- **Internal names:** rename the package names, the Expo project and the repository too.

## Changes
- **What people see:** every "TravelOG" in the app, the web pages, the mockups and the living docs is now "Triposaur". This covers the welcome screen, the settings footer, Licences, "Made with Triposaur" on Studio slides, the UPI payment note, the permission prompts and the Android Photos folder. `THIRD_PARTY_NOTICES.md` and the licence lists were rebuilt.
- **Ids** (`apps/mobile/app.config.ts`):
  - store id `app.triposaur.mobile` for iOS and Android;
  - scheme `triposaur://`;
  - domain `triposaur.app` (universal links);
  - the end-to-end test's `appId`;
  - the local Supabase `project_id` and its `site_url`.
- **Native share module:** the Kotlin package is now `app.triposaur.socialshare` and its folder moved. Changing it needs a development build anyway, because the store id changed.
- **Cloud names in the docs:**
  - buckets `triposaur-public`, `triposaur-media-staging` and `triposaur-media-prod`;
  - Supabase projects `triposaur-staging` and `triposaur-prod`;
  - Google Cloud project `triposaur`.
- **Internal packages:** `@travelog/*` is now `@triposaur/*` (core, db, globe, ui, mobile), with the imports, `pnpm --filter` commands, `CLAUDE.md` and the lockfile. The root package is `triposaur`.
- **Kept on purpose:**
  - The database file and its key on the phone, `travelog.db` and `travelog.db.key`, plus Expo Go's `travelog-expo-go.db`. Nobody sees these names, and renaming them would lose trips already saved on a phone.
  - The Expo owner (`travelogapp`), slug (`travelog`) and project id, and the build links in `.github/workflows/eas-build.yml`. EAS ties builds to the project id and its slug, so these change only once the owner has renamed the organisation and created the `triposaur` project (`docs/14` §5, "To do (Plan 100)").
- **Guard test** (`app-name.test.ts`): no file outside the plan history may contain the old name, in its text or its path, except the kept names above. Written first, it failed on 463 lines and 4 paths.
- Earlier plans keep the old name, as plan history is never edited.

## Verification
- `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` (app 393, packages and scripts all pass), `pnpm check:native`.
- `expo export --platform android` bundles with the renamed packages (2,298 modules).

## What the owner does
1. **Expo** (`docs/14` §5, "To do (Plan 100)"):
   - rename the organisation to `triposaur`;
   - create the `triposaur` project, and send Claude the account name and the new project id;
   - add any EAS environment variables again in the new project.
2. **Development build:** build and install a new one. It installs as a new app, "Triposaur", next to the old one, which can then be deleted. Expo Go keeps working as before, with its saved trips.
3. **GitHub:** rename the repository to `triposaur`. GitHub forwards the old address, so nothing breaks. The local folder can be renamed any time.
4. **Local Supabase,** if used: run `supabase stop` before pulling, because the local `project_id` changed. Then `pnpm db:start && pnpm db:reset`.
