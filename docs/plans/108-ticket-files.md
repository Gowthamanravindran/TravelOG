# Plan 108 — Ticket and document files backed up to R2

**Status:** ✅ Built.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every ticket and document added to a trip is uploaded to a private R2 bucket and
reaches the account's other phones. It downloads ahead of time for upcoming trips, so it opens
offline. Photos stay on the phone.

**Architecture:**
- **Server:**
  - a `stored_files` table recording every stored object;
  - limits in `app_config`;
  - `public.file_access(attachment)`, run as the caller, answering `write`, `read` or nothing;
  - a Supabase Edge Function `files` that checks access, enforces limits, and signs 5-minute R2
    links (AWS SigV4).
- **Function logic:** plain TypeScript in `supabase/functions/_shared/`, so Vitest tests it.
  `index.ts` is a thin Deno shell around it.
- **Phone:** a file engine in `@triposaur/db` uploads attachments that have a file and no
  `remote_key`, and downloads those with a `remote_key` and no file. The app runs it after each
  sync and shows each document's state.

**Tech Stack:** Supabase Edge Functions (Deno), Postgres + pgTAP, Web Crypto (SigV4),
expo-file-system, expo-network, Drizzle, Vitest, Jest.

**Spec:** `docs/superpowers/specs/2026-12-05-ticket-files-design.md` (approved 2026-12-05).

## Global Constraints
- **Limits, in `app_config`:**
  - `files_per_trip` = `50`
  - `file_max_bytes` = `5242880`
  - `files_bytes_per_account` = `1073741824`
  - `file_types` = `["application/pdf","image/jpeg","image/png","image/heic","image/webp"]`
- **Object key:** `trips/<trip_id>/<attachment_id>/<24 random hex chars>`. Links last 300
  seconds. Uploads are signed for that key, with that exact `content-type` and
  `content-length`.
- **Secrets:** the function reads `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`
  and `R2_BUCKET` from its environment, and none of them is ever in the repo or the app. It
  writes `stored_files` with the platform's `SUPABASE_SERVICE_ROLE_KEY`, only after
  `file_access` allowed the action.
- **Device-only additions on `attachments`:** `upload_state` (`null`, `'waiting'`, `'refused'`)
  and `upload_note`. Added to `DEVICE_ONLY_COLUMNS`, and the server contract test still passes.
- **Copy (exact):**
  - `Waiting to upload`
  - `Uploading…`
  - `Downloading…`
  - `Tap to download`
  - `On your other phone`
  - `Couldn't back up: <reason>`, where the reason is `over 5 MB`, `not a PDF or image`, `this
    trip has 50 documents` or `your account is full`
  - when picking: `Files up to 5 MB` and `PDFs and images only`
- **Rules:** CLAUDE.md applies (RLS, policies and pgTAP with every table; no secrets; theme
  colours; `expo-network` added with `npx expo install` and listed if it has native code).
  Plan log here. Branch `claude/kind-allen-2woote` only.
- **Before finishing:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, plus a
  green CI `supabase test db` run.

## Review Focus
1. **A stranger, a viewer, or a member of another trip asking for a link:** an upload link
   for any of them, or a download link for another trip's file, is refused. Tasks 1–3 tests.
2. **A file larger than declared, uploaded through a valid link:** confirm deletes the object
   and refuses it, and `remote_key` stays null. Task 3 test.
3. **A stale copy of the attachment from another phone, pushed after `remote_key` was set:**
   the key stays set. Task 1 pgTAP.
4. **A document deleted offline, or by deleting its booking or its trip:** the sweep deletes
   the object, and the account's usage drops. Task 3 test.
5. **Documents from before this plan, including one over 5 MB:** the others upload, and that
   one shows `Couldn't back up: over 5 MB` and stays on the phone. Task 4 test.

---

### Task 1: Server records, limits, access check, and keeping `remote_key`

**Files:**
- Create: `supabase/migrations/20261205120000_stored_files.sql`, `supabase/tests/06_stored_files.test.sql`

**Interfaces:**
- Produces:
  - `public.stored_files`:
    - `id uuid pk default gen_random_uuid()`
    - `trip_id uuid not null`
    - `attachment_id uuid not null`
    - `uploader uuid not null`
    - `object_key text unique not null`
    - `size_bytes bigint not null`
    - `mime_type text not null`
    - `state text not null check (state in ('pending','stored','deleted'))`
    - `created_at timestamptz default now()`
    - `confirmed_at timestamptz`
    - `deleted_at timestamptz`
  - `stored_files` access: RLS on. Members read their trip's rows; there are no insert, update
    or delete policies, so only the service role writes. Indexes on `(trip_id)`,
    `(uploader, state)` and `(attachment_id)`.
  - `public.file_access(attachment uuid) → text`, security invoker. It returns `'write'`,
    `'read'` or null, from the attachment's trip, using `private.can_write_trip` and
    `private.is_trip_member`.
  - The `app_config` rows for the limits above.
  - `sync_push`: on `attachments`, an upsert never replaces a non-null `remote_key` with null.
    This is a new migration that recreates the function.

- [ ] **Step 1: Write the failing pgTAP tests** `06_stored_files.test.sql`:
  - RLS is on, and a member reads their trip's `stored_files` while a stranger reads none;
  - an authenticated insert or update is refused;
  - `file_access` is `write` for the owner, `read` for a viewer, and null for a stranger;
  - pushing an attachment with `remote_key: null` after it was set keeps the key;
  - the limit rows exist.
- [ ] **Step 2: Run** `/tmp/pg/reset.sh supabase/tests/06_stored_files.test.sql`. Expected: FAIL.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** all pgTAP files. Expected: 0 `not ok`. Push and check CI's `supabase test db`.
- [ ] **Step 5: Commit** `Files: stored file records, limits, access check, remote_key kept (Plan 108)`.

### Task 2: Signing R2 links and deciding uploads (shared, tested in Vitest)

**Files:**
- Create: `supabase/functions/_shared/sigv4.ts`, `supabase/functions/_shared/files-core.ts`, `packages/core/src/files-core.test.ts`

**Interfaces:**
- Produces:
  - `presign(opts: { method: 'GET'|'PUT'|'HEAD'|'DELETE'; accountId; accessKeyId; secret; bucket; key; expires: number; now: Date; contentType?: string; contentLength?: number }): Promise<string>`. It uses only Web Crypto, with host `<accountId>.r2.cloudflarestorage.com` and region `auto`.
  - `presignForHost(...)`, the same with an explicit host and region, for the AWS test vector.
  - `FileLimits { perTrip: number; maxBytes: number; perAccount: number; types: string[] }`
  - `checkUpload(input: { size: number; type: string }, usage: { tripFiles: number; accountBytes: number }, limits): { ok: true } | { ok: false; reason: 'too_big'|'wrong_type'|'trip_full'|'account_full' }`
  - `objectKey(tripId, attachmentId, random: string): string`

- [ ] **Step 1: Write the failing tests:**
  - **AWS's published presigned-URL example:** GET `examplebucket` `test.txt`, key id
    `AKIAIOSFODNN7EXAMPLE`, secret `wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY`, `us-east-1`,
    `20130524T000000Z`, 86400 seconds. The signature must be exactly
    `aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404`.
  - an R2 PUT link carries `X-Amz-Expires=300` and signs `content-length` and `content-type`;
  - `checkUpload` gives each reason at its boundary (5 MB exactly is allowed, one byte more is
    not);
  - `objectKey` builds the exact format.
- [ ] **Step 2: Run** `pnpm --filter @triposaur/core exec vitest run src/files-core.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `Files: R2 link signing and upload limits (Plan 108)`.

### Task 3: The `files` function

**Files:**
- Create: `supabase/functions/_shared/files-handler.ts` (`handle(req, deps)`), `supabase/functions/files/index.ts` (the Deno shell), `packages/core/src/files-handler.test.ts`
- Modify: `.github/workflows/db-deploy.yml` (deploy `files` with `--no-verify-jwt`; it checks sign-in itself)

**Interfaces:**
- Consumes: `presign`, `checkUpload` and `objectKey` (Task 2); `file_access` and `stored_files` (Task 1).
- Produces:
  - `POST /files`, with body `{ action, attachment_id, size?, type? }` and header `Authorization: Bearer <access token>`:
    - **`upload`:** needs `write`. Refuses with a reason as `checkUpload` does, counting from `stored_files`. Records a pending row and returns `{ url, key }`.
    - **`confirm`:** `{ key }` from the uploader. Checks the object's real size (signed HEAD) against the record. If it differs: delete the object and the record, and return `{ ok: false, reason: 'size_mismatch' }`. Otherwise mark it `stored` and return `{ ok: true, key }`.
    - **`download`:** needs `read`; the attachment's `remote_key` must match a `stored` record. Returns `{ url }`.
    - **`remove`:** needs `write`. Marks the records deleted and deletes the objects.
    - **Every call** also sweeps up to 20 objects whose attachment or trip is deleted, or that are still `pending` after 24 h: it deletes them and marks them deleted.
  - `deps`: `{ caller(token) → userId|null, access(token, attachmentId) → 'write'|'read'|null, attachment(id), usage(tripId, userId), records: {...}, r2: { head, delete }, now, random }`. The tests fill these with fakes.

- [ ] **Step 1: Write the failing tests** (fakes for `deps`):
  - no sign-in → 401;
  - a stranger or a viewer gets no upload link, and a stranger gets no download link;
  - each limit is refused with its reason;
  - a confirm with a size mismatch deletes the object;
  - remove deletes;
  - the sweep deletes a deleted attachment's object and a stale pending one;
  - a download link is only given for a stored record.
- [ ] **Step 2: Run** `pnpm --filter @triposaur/core exec vitest run src/files-handler.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the handler, the Deno shell, which builds `deps` from `supabase-js` (the caller's client and a service-role client) and `fetch` to R2, and the workflow change.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `Files: the files function (Plan 108)`.

### Task 4: The file engine on the phone

**Files:**
- Modify: `packages/db/src/schema.ts` (+ `upload_state`, `upload_note` on `attachments`), `packages/db/src/sync-columns.ts`; generate a Drizzle migration
- Create: `packages/db/src/files.ts`, `packages/db/src/files.test.ts`

**Interfaces:**
- Produces:
  - `interface FilesServer { upload(attachmentId, size, type): Promise<{ url: string; key: string } | { refused: Reason }>; confirm(attachmentId, key): Promise<{ ok: boolean; reason?: string }>; download(attachmentId): Promise<{ url: string }>; remove(attachmentId): Promise<void> }`
  - `interface FileIO { exists(uri): boolean; size(uri): number; put(url, uri, type): Promise<void>; get(url, attachmentId, name): Promise<string> }`. `get` returns the new local URI.
  - `filesOnce(db, server, io, opts: { wifi: boolean; today: string }): Promise<{ uploaded: number; downloaded: number; refused: number; offline: boolean }>`
    - **Upload:** every live attachment with a file on this phone, no `remote_key`, no pending change in the outbox, and `upload_state` not `'refused'`. After a confirm it calls `updateRow(..., { remoteKey: key })`; a refusal sets `upload_state = 'refused'` and `upload_note`.
    - **Download:** on Wi-Fi only, every live attachment of a trip that is under way or starts within 14 days and that has a `remote_key` and no file here. It sets `localUri` without queueing, because the column is device-only.
  - `downloadNow(db, server, io, attachmentId): Promise<string>`, for opening a document.
  - `pickLimitError(size, type): 'too_big'|'wrong_type'|null`, using the same 5 MB and type list.

- [ ] **Step 1: Write the failing tests** (better-sqlite3; a fake server and fake I/O):
  - a new document uploads, then `remote_key` is set through the outbox;
  - the upload waits while the row's change is still queued;
  - offline leaves it waiting;
  - a 6 MB document from before this plan is refused, with `over 5 MB`, and the others upload;
  - a pulled document with `remote_key` downloads on Wi-Fi for a trip starting in 10 days, and
    not for one in 30 days or when not on Wi-Fi;
  - `downloadNow` fetches at once;
  - a deleted document isn't uploaded;
  - the device-only columns are never sent.
- [ ] **Step 2: Run** `pnpm --filter @triposaur/db exec vitest run src/files.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** it, including the schema change and the Drizzle migration.
- [ ] **Step 4: Run** the db suite. Expected: PASS, including `server-contract`.
- [ ] **Step 5: Commit** `Files on the phone: upload queue, downloads for upcoming trips (Plan 108)`.

### Task 5: Files in the app

**Files:**
- Create: `apps/mobile/src/data/files.ts` (`filesServer()` through `fetch` to `<supabaseUrl>/functions/v1/files` with the session token; `fileIO()` on `expo-file-system`, saving into `accountDir('attachments')`)
- Modify:
  - `apps/mobile/src/data/sync.tsx`: run `filesOnce` after each successful sync, with `wifi` from `expo-network`.
  - `apps/mobile/src/lib/files.ts`: refuse when picking, with the copy above.
  - `apps/mobile/src/components/documents-view.tsx`: the labels, and tapping downloads then opens.
  - `apps/mobile/package.json`: `expo-network` through `npx expo install`, listed in `native-packages.json` if it has native code.
- Test: `apps/mobile/src/__tests__/files-app.test.tsx`

- [ ] **Step 1: Write the failing tests:**
  - a 6 MB pick shows `Files up to 5 MB`, and a .zip shows `PDFs and images only`;
  - each label: `Waiting to upload`, `Couldn't back up: over 5 MB`, `Tap to download`,
    `On your other phone`;
  - tapping `Tap to download` downloads, then opens;
  - after a sync, `filesOnce` runs with the Wi-Fi state.
- [ ] **Step 2: Run** `cd apps/mobile && npx jest src/__tests__/files-app.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the test and the mobile suite. Expected: PASS.
- [ ] **Step 5: Commit** `Files in the app: labels, download on tap, ahead of trips (Plan 108)`.

### Task 6: Docs and checks

- [ ] **Step 1:** Edit the docs:
  - `docs/04-pricing-and-costs.md`: free trips get 50 documents, 5 MB each.
  - `docs/11-local-db-and-sync.md`: how files work.
  - `docs/14-owner-setup.md`: the bucket, token, secrets and deploy.
  - `docs/plans/README.md`: row 108.
  - This file: Status and Verification.
- [ ] **Step 2: Run** the Android bundle export (`EXPO_OFFLINE=1 npx expo export --platform android`). Expected: "Android Bundled".
- [ ] **Step 3: Run** the full checks, and confirm CI's database job passes.
- [ ] **Step 4: Commit and push.**

## Verification

- **Tests:**
  - pgTAP `06_stored_files` (12) and `07_files_service` (6), run locally (Postgres 16 + pgTAP)
    and in CI.
  - Vitest:
    - `files-core`, including AWS's published presigned-URL signature (7);
    - `files-handler` (8);
    - `files` on the phone (8);
    - `server-contract`.
  - Jest `files-app` (4).
  - Full suites green; Android bundle builds.
- **Rulings while building:**
  - Server-only helpers `files_usage` and `files_sweepable`.
  - "Remove" needs no access check: it only acts on documents already deleted on the server.
  - The Deno shell isn't run in tests; its logic is in the tested handler.
  - Calls as the caller fall back to the service key when the legacy anon key is absent.
  - The core package's type check accepts Deno's `.ts` imports.
  - "Waiting to upload" is worked out, not stored; there's no "Uploading…" label.
  - The phone doesn't call "remove"; the server's sweep deletes those files.
  - `expo-network` is loaded only when present. The owner's current build doesn't download ahead
    until a new build; opening a document still downloads it.
- **Owner:**
  1. Create the private R2 bucket `triposaur-media-staging`, a token for it only, and the four
     Supabase function secrets (docs/14 §3).
  2. Run **Deploy database and functions (staging)**.
  3. Restart `pnpm dev -- --clear`. A new development build adds Wi-Fi downloads ahead of trips.
  4. Add a ticket and see it in the R2 bucket. On a second sign-in (after clearing the app), see
     "Tap to download" and open it. A 6 MB file is refused when picked.
