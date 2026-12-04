# Plan 106 — Sync: every account's trips backed up and on every phone

**Status:** ✅ Built.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every change made on a phone reaches Supabase, and every phone signed in to the same
account ends up with the same trips. Photo and ticket files stay on the phone that made them
(next plan).

**Architecture:**
- **Server:** one Postgres table per synced phone table, with access rules, plus two SQL
  functions run with the caller's rights: `sync_push` applies queued changes, and `sync_pull`
  returns rows after a cursor.
- **Phone:** a sync engine in `@triposaur/db` (pure, tested on better-sqlite3 against a fake
  server) pushes the existing `outbox` and applies pulled pages. The app runs it at the right
  moments and shows its state.

**Tech Stack:** Supabase Postgres (SQL functions, RLS, pgTAP in CI), Drizzle + SQLite,
`@supabase/supabase-js` `rpc`, Vitest, Jest.

**Spec:** `docs/superpowers/specs/2026-12-04-sync-design.md` (approved 2026-12-04).

## Global Constraints
- **Synced tables, exactly the keys of `syncedTables`:** trips, trip_members, plan_variants,
  itinerary_items, polls, poll_options, votes, budgets, expenses, expense_splits, settlements,
  bookings, attachments, photos, check_ins, studio_projects, trip_stops, saved_places and
  checklist_items. The profile also syncs, as `profiles`.
- **Device-only columns, never sent:** `trip_members.is_me`, `photos.local_uri`,
  `attachments.local_path`, `studio_projects.thumbnail_uri`, `server_seq`. Check the schema for
  other `local*`/`thumbnail*` columns and treat them the same way.
- **Server rows:**
  - Columns are snake_case; ids are `uuid`; times are `timestamptz`; money is `bigint`.
  - Local date columns (`start_date`, `day_date`) are `date`.
  - `server_seq bigint` comes from the one sequence `public.sync_seq`, set by a trigger on
    insert and update. The same trigger sets `updated_at = now()` and
    `updated_by = auth.uid()`.
- **CLAUDE.md, per table:** RLS, policies, indexes for those policies, and a pgTAP test, in the
  same migration change. Merged migrations are never edited.
- **Access:**
  - A trip's members read its rows; owners and editors write them; viewers only read.
  - Anyone signed in may insert a trip with `created_by = auth.uid()`.
  - The first member row is allowed for the trip's creator.
  - `saved_places` and `profiles` are the caller's own only.
- **Limits:** a push batch is at most 100 changes, and a pull page at most 500 rows.
- **Schema version:** `SYNC_SCHEMA_VERSION = 1` in `@triposaur/core`. Server key:
  `app_config` row `min_sync_schema_version` = `1`. If a phone's version is below it, both
  functions raise `sync_version_too_old`.
- **Copy (exact):**
  - `Will sync when you're online` (with ` · <n> changes` when n > 1)
  - `Getting your trips…`
  - `Your trips will appear once you're online.`
  - `On your other phone`
  - `Update Triposaur to keep syncing`
  - A rejected change: `Couldn't save a change to <table label>. It's back to how it was.`
- **Rules:** no new native packages; colours from `useTheme()`; plan log in this file; branch
  `claude/kind-allen-2woote` only.
- **Before finishing:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, plus a
  green CI `supabase test db` run.

## Review Focus
1. **A pulled row for something with a queued local change:** the local version stays; the
   queued change still goes out. Task 4 test.
2. **Two offline budgets for one category, or two votes for one option:**
   - the server keeps one row;
   - both phones end with that row;
   - a page that holds such a row still applies.

   Tasks 2 and 4 tests.
3. **A push cut off midway (network drops after the server applied it):** the retry is harmless,
   and the queue empties. Tasks 2 and 4 tests.
4. **Signing in on a phone with nothing:** a full pull runs in pages. Trips appear, the cursor is
   saved, and Welcome is skipped when the profile was already set up. Tasks 4 and 5 tests.
5. **A viewer, or a stranger, pushing into a trip:** rejected, with the server row returned, and
   nothing written. Task 2 pgTAP.

---

### Task 1: Server tables, access rules and the sequence

**Files:**
- Create: `supabase/migrations/20261204120000_sync_tables.sql`, `supabase/tests/03_sync_tables.test.sql`, `packages/db/src/server-contract.test.ts`

**Interfaces:**
- Produces:
  - Tables `public.<name>` for every synced table, with the phone's columns minus device-only ones.
  - Plus `created_by uuid` on `trips`, and `updated_by uuid` on every table.
  - Functions `public.is_trip_member(trip uuid) → boolean` and `public.can_write_trip(trip uuid) → boolean` (security definer, `search_path = ''`, `stable`).
  - Unique constraints `budgets (trip_id, category)` and `votes (option_id, member_id)`; profiles gains `upi_id text` and `set_up_at timestamptz`.
  - `app_config` row `min_sync_schema_version`.

- [ ] **Step 1: Write the failing tests:**
  - `server-contract.test.ts` (Vitest) reads the migration text and asserts that every column of every `syncedTables` table, except the device-only list, appears in its `create table public.<name>`. The test is named `every synced column exists on the server`.
  - `03_sync_tables.test.sql` (pgTAP), as two users and a viewer:
    - every table has RLS on;
    - a member reads their trip's rows, and a stranger reads none;
    - a viewer can't insert or update;
    - creating a trip with `created_by` = self works, and with someone else's id it fails;
    - `server_seq` increases on update;
    - `saved_places` and `profiles` are self-only.
- [ ] **Step 2: Run** `pnpm --filter @triposaur/db exec vitest run src/server-contract.test.ts`. Expected: FAIL (no migration). The pgTAP file runs in CI only.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** the Vitest test again. Expected: PASS. Then push, and check that CI `supabase test db` passes (`gh run list -R Gowthamanravindran/triposaur --workflow ci.yml -L 1`).
- [ ] **Step 5: Commit** `Sync: server tables, access rules and change numbers (Plan 106)`.

### Task 2: `sync_push` and `sync_pull`

**Files:**
- Create: `supabase/migrations/20261204130000_sync_functions.sql`, `supabase/tests/04_sync_functions.test.sql`

**Interfaces:**
- Consumes: Task 1 tables and functions.
- Produces:
  - `public.sync_push(schema_version int, changes jsonb) → jsonb`, security invoker. `changes` is an array of `{ id, table, op: 'upsert'|'delete', row }`, where `row` has snake_case keys. The answer is `{ applied: [id], merged: [{ id, into, row }], rejected: [{ id, reason, row|null }] }`.
    - Each change runs in its own savepoint: one rejection doesn't undo the others.
    - An upsert is an insert, or an update by id. A delete sets `deleted_at`.
    - A natural-key clash (budgets, votes) becomes an update of the existing row, and is reported as `merged`.
    - A rejection returns the server's current row, or null when there is none.
    - `profiles` changes update the caller's own row.
  - `public.sync_pull(schema_version int, cursor bigint, page_size int default 500) → jsonb`, security invoker.
    - Returns `{ rows: { <table>: [row] }, profile: row|null, next_cursor, has_more }`.
    - The rows are those with `server_seq > cursor`, ordered by `server_seq`, at most `page_size`, and all visible under RLS.
  - Both raise `sync_version_too_old` below `min_sync_schema_version`.

- [ ] **Step 1: Write the failing pgTAP tests** in `04_sync_functions.test.sql`:
  - pushing a trip, then its owner member, then an expense applies all three;
  - pushing the same batch again applies it again and changes nothing else;
  - a stranger's push into the trip is rejected, and the server row comes back;
  - a viewer's update is rejected;
  - a second budget for the same category comes back `merged` into the first;
  - pull returns only the caller's trips' rows, in order, and pages with `has_more`;
  - another account's rows never appear;
  - an old schema version raises `sync_version_too_old`.
- [ ] **Step 2: Push** the tests alone. Expected: CI `supabase test db` FAILS (the functions are missing).
- [ ] **Step 3: Write the functions migration.**
- [ ] **Step 4: Push** again. Expected: CI `supabase test db` passes.
- [ ] **Step 5: Commit** `Sync: push and pull functions (Plan 106)`.

### Task 3: The account on the phone, and "me"

**Files:**
- Modify: `packages/db/src/repo/settings.ts`, `packages/db/src/repo/trips.ts` (createTrip's own member, and any other code that writes `isMe: true`), `apps/mobile/src/data/open.ts`
- Test: `packages/db/src/account.test.ts`

**Interfaces:**
- Produces:
  - `setAccountId(db, userId: string): void` and `accountId(db): string | null`, stored in device-only settings as `account.userId`.
  - Every member row written with `isMe: true` also gets `userId: accountId(db)`.
  - `openAppDatabase` calls `setAccountId` after migrating.

- [ ] **Step 1: Write the failing test** `account.test.ts`. A trip created after `setAccountId(db, 'u1')` has a member with `isMe: true` and `userId: 'u1'`, and the outbox payload carries `userId: 'u1'`.
- [ ] **Step 2: Run** `pnpm --filter @triposaur/db exec vitest run src/account.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the db suite (`pnpm --filter @triposaur/db test`). Expected: PASS.
- [ ] **Step 5: Commit** `Sync: member rows carry the account (Plan 106)`.

### Task 4: The sync engine

**Files:**
- Create: `packages/db/src/sync.ts`, `packages/db/src/sync.test.ts`; modify `packages/db/src/index.ts`, `packages/core/src/index.ts` (+ `SYNC_SCHEMA_VERSION`)
- Modify: `packages/db/src/repo/settings.ts`. `saveLocalProfile` also queues a `profiles` change with `set_up_at`. Add `applyPulledProfile(db, row)` and `profileSetUp(db): boolean`.

**Interfaces:**
- Consumes: `accountId` (Task 3); the push and pull answer shapes (Task 2).
- Produces:
  - `interface SyncServer { push(schemaVersion, changes): Promise<PushAnswer>; pull(schemaVersion, cursor, pageSize): Promise<PullAnswer> }`
  - `syncOnce(db, server, opts?: { batch?: number; page?: number }): Promise<SyncResult>`, where `SyncResult = { pushed: number; pulled: number; rejected: { table: string; rowId: string }[]; offline: boolean; tooOld: boolean }`. It pushes the outbox oldest first, in batches, then pulls pages until `has_more` is false.
  - `pendingChanges(db): number`, and `syncCursor(db): number | null` (null means never synced).
  - **Push rules:**
    - Payload keys go to snake_case, and device-only columns are dropped.
    - Applied and merged changes leave the queue.
    - A merged change also replaces the local row with the returned one.
    - A rejected change leaves the queue; the returned row is written locally, or the local row is removed when the server returns null.
    - A thrown error (network) leaves everything queued, bumps `attempts`, records `last_error`, and sets `offline: true`.
  - **Pull rules:**
    - Each page is applied in one transaction, and the cursor is saved in `sync.cursor`.
    - Pulled rows never enter the outbox.
    - A row with a queued local change is skipped.
    - A pulled row that clashes on a natural key with a local row of a different id replaces it.
    - `is_me` is set to `user_id === accountId(db)`.
    - The profile goes through `applyPulledProfile`.

- [ ] **Step 1: Write the failing tests** in `sync.test.ts`, using better-sqlite3 and a fake server held in memory:
  - `offline edits stay queued and go out later`
  - `a push cut off after the server applied it is retried harmlessly and the queue empties`
  - `a rejected change is put back to the server's row, or removed when the server has none`
  - `a merged budget replaces the local one`
  - `a pulled row doesn't re-enter the queue`
  - `a pulled row doesn't overwrite a queued local change`
  - `a pulled row with the same budget category but another id replaces the local one, and the page applies`
  - `paging saves the cursor after each page`
  - `is_me follows the account`
  - `device-only columns are never sent`
  - `a pulled profile that was set up marks Welcome done`
  - `an old schema version stops sync and reports tooOld`
- [ ] **Step 2: Run** `pnpm --filter @triposaur/db exec vitest run src/sync.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the db and core suites. Expected: PASS.
- [ ] **Step 5: Commit** `Sync engine: push the queue, pull pages (Plan 106)`.

### Task 5: Sync in the app

**Files:**
- Create: `apps/mobile/src/data/sync.tsx` (`SyncProvider`, `useSyncStatus`, `supabaseServer()`), `apps/mobile/src/components/sync-note.tsx`
- Modify:
  - `apps/mobile/src/components/account-gate.tsx` (`SyncProvider` inside `DataProvider`; first-sync screen)
  - `apps/mobile/src/data/provider.tsx` (a change listener, so sync runs after local writes)
  - the trips list screen (pull-to-refresh and the note)
  - `apps/mobile/src/components/profile-view.tsx` (the note)
  - photo and attachment views (`On your other phone` when there's no local file)
  - `apps/mobile/src/app/(home)/_layout.tsx` (Welcome skipped when `profileSetUp(db)`)
- Test: `apps/mobile/src/__tests__/sync-app.test.tsx`

**Interfaces:**
- Consumes: `syncOnce`, `pendingChanges`, `syncCursor`, `profileSetUp` (Task 4); `authClient()` (Plan 105).
- Produces:
  - `supabaseServer(): SyncServer`, built on `rpc('sync_push')` and `rpc('sync_pull')`.
  - `SyncProvider` runs `syncOnce`:
    - on mount, and when the app becomes active;
    - 2 s after the last local change;
    - when `useSyncStatus().refresh()` is called.

    It runs once at a time, retries with back-off after an offline result (5 s, 30 s, 2 min, 10 min, then only on those triggers), and shows rejected changes as a toast.
  - `useSyncStatus(): { pending: number; offline: boolean; tooOld: boolean; syncing: boolean; refresh(): Promise<void> }`.
  - `SyncNote` shows the waiting copy only when `pending > 0 && offline`, and the update copy when `tooOld`.
  - First sync (`syncCursor(db) === null`) shows `Getting your trips…` until the first pull finishes, or `Your trips will appear once you're online.` if offline. The app shows after that either way.

- [ ] **Step 1: Write the failing tests** in `sync-app.test.tsx`, with a fake `SyncServer` passed to `SyncProvider`:
  - `a new phone shows Getting your trips… and then the pulled trip`
  - `offline, the trips list says Will sync when you're online · 2 changes`
  - `a local change syncs about 2 seconds later` (fake timers)
  - `pull-to-refresh runs a sync`
  - `a rejected change shows the message`
  - `a photo without a file on this phone says On your other phone`
  - `Welcome is skipped when the pulled profile was set up`
  - `an old version shows Update Triposaur to keep syncing`
- [ ] **Step 2: Run** `cd apps/mobile && npx jest src/__tests__/sync-app.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the test, then the whole mobile suite. Expected: PASS.
- [ ] **Step 5: Commit** `Sync in the app: when it runs, what it shows (Plan 106)`.

### Task 6: Docs, bundle and checks

**Files:**
- Modify:
  - `docs/11-local-db-and-sync.md`: the answer shapes, merged changes, the restore on rejection, one file per account.
  - `docs/14-owner-setup.md`: run Deploy after merge.
  - `docs/plans/README.md`: row 106.
  - This file: Status and Verification.

- [ ] **Step 1: Run** `cd apps/mobile && EXPO_OFFLINE=1 npx expo export --platform android --output-dir /tmp/exp-android`. Expected: "Android Bundled".
- [ ] **Step 2: Edit** the docs. Set Status to ✅ Built and add Verification: the tests; the rulings; and the owner's checks.
  - Run **Deploy database and functions (staging)**.
  - Make a trip with a stop, booking and expense on the phone, and see the rows in Supabase's table editor.
  - Sign out, clear the app's data, sign in again: the trip comes back.
  - Edit the trip offline, reconnect: the "Will sync" note goes away.
- [ ] **Step 3: Run** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, and confirm CI is green. Expected: all pass.
- [ ] **Step 4: Commit** `Plan 106 built: docs and owner steps`, then push to `claude/kind-allen-2woote`.

## Verification

- **Tests:**
  - **Server:** pgTAP `03_sync_tables` (35) and `04_sync_functions` (22). They run locally on
    Postgres 16 with pgTAP and a small auth stand-in, and in CI with `supabase test db`.
  - **Contract:** `server-contract` checks every synced column exists on the server.
  - **Phone engine:** `sync` (14) and `account` (2).
  - **App:** `sync-app` (8).
  - **Full suites:** green. The Android bundle builds.
- **Rulings while building:**
  - The server keeps the phone's dates and times as text: the phone sorts and compares them as
    strings.
  - The tables were generated from the Drizzle schema, and a contract test keeps them in step.
  - The trips read policy also lets the creator read directly: an insert-or-update checks the
    new row before it exists for the membership check.
  - A push sends each row as it is now, because a queued delete holds only its id.
  - A refused change also drops later queued changes to the same row.
  - A refused change shows in the sync note: there is no toast in the app.
  - Pull-to-refresh is on the plain trips list. Settings → Account has **Sync now**, because a
    pull inside the globe's drawer would fight its drag.
  - A new phone shows the app after 15 s even if the first pull hasn't answered.
- **Owner:**
  1. Run **Deploy database and functions (staging)** on `claude/kind-allen-2woote`.
  2. On the phone: make a trip with a stop, a booking and an expense, then see them in
     Supabase's Table Editor.
  3. Settings → Account → Sign out, uninstall or clear the app, sign in again: the trip comes back.
  4. Turn on flight mode, edit the trip: the note shows "Will sync when you're online". Turn it
     off: the note goes away.
