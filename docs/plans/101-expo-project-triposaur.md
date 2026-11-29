# Plan 101 — The Expo project is Triposaur

**Status:** ✅ Done in the repo. The owner still moves any EAS environment variables and makes a new development build.

## Context
Plan 100 left the Expo owner, slug and project id on the first project until the owner had renamed the
organisation on expo.dev. The owner has now done that and created the new project
`expo.dev/accounts/triposaur/projects/triposaur`, id `5767ff98-c5ec-48b7-a178-e1045ce9a3a7`.

## Changes
- `apps/mobile/app.config.ts`: `owner` is `triposaur`, `slug` is `triposaur`, and `extra.eas.projectId` is the new id. Builds, updates and the push-notification project id now go to the new project.
- `.github/workflows/eas-build.yml`: the build links point at the new project.
- `app-name.test.ts`: the Expo names are no longer on the allow-list. The test failed on the four old lines until they changed. Only the on-phone database names remain allowed.
- `docs/14` §5 and `docs/17`: the move is recorded as done, and the two remaining owner steps are listed.

## What the owner does
1. Add any environment variables from the old project to the new one (expo.dev → project → **Environment variables**).
2. Run **Actions → EAS build (Android development)** and install the new build. It installs as a separate "Triposaur" app. Then delete the old app and the old project.
