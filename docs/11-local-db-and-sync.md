# 11 · On-Device Database and Sync

The app keeps a copy of the user's trips in an encrypted SQLite database on the phone. Screens read only from it, so the app is instant and works offline. A small sync engine keeps it in step with Supabase.

## 1. Stack
- **expo-sqlite** with SQLCipher enabled (config plugin) — tickets, PNRs and expenses are personal data. The database key is random per install and kept in the Keychain/Keystore.
- **Drizzle ORM** for the schema, typed queries and live queries (`useLiveQuery`) that re-render screens when rows change.
- **drizzle-kit** for device migrations ([12](12-migrations.md)).
- One database file per signed-in user: `trips-<userId>.db` (Plan 105).

## 2. What's stored on the phone
Only the user's slice: trips they belong to and everything inside them, plus caches.

| Table | Mirrors server table | Notes |
|---|---|---|
| `trips`, `trip_members` | same | |
| `plan_variants`, `itinerary_items` | same | Days aren't a table: they come from the trip's dates, and each plan variant stores its `day_date` (changed in Plan 12, simpler to sync) |
| `polls`, `poll_options`, `votes` | same | |
| `budgets`, `expenses`, `expense_splits`, `settlements` | same | Amounts in minor units; `expenses.fx_rate` keeps the rate used for a foreign-currency expense (Plan 13) |
| `bookings`, `attachments` | same | `attachments.local_path` for downloaded files |
| `photos` | same | Trip photo pool; `local_uri` on the phone, `remote_key` once uploads exist (added in Plan 13) |
| `check_ins` | same | Manual "I'm here" moments with an optional one-off position (added in Plan 13) |
| `studio_projects` | same | Studio carousels: the whole editor document as JSON in `doc` (last write wins per project); `thumbnail_uri` is device-only (added in Plan 15) |
| `places_cache` | subset of `places` | Places referenced by the user's trips + recent Nearby results |
| `profiles_cache` | subset of `profiles` | Names/avatars of co-members |
| `outbox` | — | Queued local changes |
| `settings` | — | Device-only key/value (local profile until sign-in, reminder and location switches, saved exchange rates; sync cursor later) |
| `sync_state` | — | Cursor and status per scope |
| `file_queue` | — | Pending photo/attachment uploads and downloads |

Feed, Explore and AI previews are **not** synced; they're fetched online and cached briefly.

## 3. Row rules (server and device)
| Column | Purpose |
|---|---|
| `id` | UUID v7 generated on the device, so rows can be created offline and inserts are idempotent |
| `updated_at` | Last change time (server time once synced) |
| `deleted_at` | Soft delete; rows are hidden, not removed, so deletes sync |
| `server_seq` | Bigint from one global Postgres sequence, set by a trigger on every insert/update; the sync cursor |
| `updated_by` | Who changed it (for "Riya edited this") |

Server-side, a nightly job hard-deletes rows soft-deleted more than 90 days ago (after all active devices have synced past them).

## 4. Pull (server → phone)
```
sync_pull(schema_version int, cursor bigint, page_size int default 500)
  → { rows: { table: [row, …] }, profile, next_cursor, has_more }
```
Built in Plan 106 as a Postgres function run with the caller's rights. It also returns the
caller's profile, so a new phone skips Welcome once it was done anywhere.
- Returns rows from all synced tables with `server_seq > cursor` for trips where the caller is a member (RLS applies).
- Also returns removals: if the user was removed from a trip, the trip id comes back in `revoked_trips` and the device deletes that trip locally.
- The device applies each page in one transaction, then saves `next_cursor`. Repeats while `has_more`.

**When it runs:** app launch, app returns to foreground, a Realtime nudge for an open trip, after a successful push, and pull-to-refresh. Never on a timer.

## 5. Push (phone → server)
Every local write does two things in one transaction: update the local table and add an `outbox` row.

| `outbox` column | Example |
|---|---|
| `id` | UUID |
| `table` | `expenses` |
| `op` | `upsert` or `delete` |
| `row` | JSON of the row |
| `client_ts` | When it happened on the phone |
| `attempts`, `last_error` | Retry state |

```
sync_push(schema_version int, changes jsonb)
  → { applied: [ids], merged: [{ id, into, row }], rejected: [{ id, reason, row }] }
```
Plan 106:
- Each change is applied on its own, so one refusal doesn't undo the others.
- The phone sends each queued row as it is now, so a delete carries the whole row.
- The same thing made twice offline (a budget per category, a vote per member per option) is
  applied to the row already there and comes back `merged`. The phone then replaces its row.
- A rejection carries the server's current row, or null. The phone puts it back, or removes its
  row, at once: the next pull would never send an unchanged row.
- Dates and times are stored on the server exactly as the phone wrote them (text).
- Sent in batches of up to 100, oldest first, whenever online.
- The server applies each change under RLS. Inserting an id that already exists is an update, so retries are safe.
- **Conflicts — last write wins per row**, using server receive order. Two people editing the same itinerary item: the later save wins; the earlier editor sees the new value on next pull, and the item shows "edited by Arjun just now".
- **Tables that can't conflict by design:** each vote, expense and split is its own row created by one person, so concurrent changes simply add up.
- **Rejected changes** (no permission, trip deleted, validation): removed from the outbox, the local row is restored from the server on the next pull, and the user sees a short message.
- After a successful push the device runs a pull to pick up server-side effects (e.g. a locked poll adding an itinerary item).

## 6. Files
- **Files (Plan 108):** tickets and documents only; photos stay on the phone that took them.
  - **Uploads:** an attachment with a file on this phone and no `remote_key` uploads once its row is
    on the server. The `files` Edge Function checks `file_access`, the limits (in `app_config`) and
    `stored_files`, then signs a 5-minute R2 PUT for the exact size and type. A confirm checks the
    stored size, and the phone sets `remote_key`, which syncs. `sync_push` never sets a stored
    `remote_key` back to null.
  - **Downloads:** on opening a document, or on Wi-Fi for trips under way or starting within 14 days.
  - **Deletes:** the function sweeps the objects of deleted documents and trips, and uploads that
    never finished.
- **Downloads:** when a trip becomes Upcoming (or the user taps "Make available offline"), its ticket attachments and an offline map pack for its area download on Wi-Fi by default.
- Cleanup per [08](08-app-optimizations.md): files for trips ended more than 30 days ago are removed (re-downloadable).

## 7. Sync states shown to the user
| State | UI |
|---|---|
| All synced | Nothing shown |
| Offline with queued changes | Small cloud icon with a count; "Will sync when you're online" |
| Syncing | Subtle spinner in the header |
| A change was rejected | Toast explaining what happened, with the restored value |

## 8. Schema versions and recovery
- The device's Drizzle schema has a version; `sync_pull` and `sync_push` receive `schema_version`. The server keeps supporting older versions until `min_supported_version` moves past them ([12](12-migrations.md)).
- **If a device migration fails:** export the outbox to a JSON file, delete the database, recreate it, run a full pull, then replay the outbox. The user sees "Refreshing your trips" once.
- **If the user signs out with unsynced changes:** warn and offer to wait for sync; if they insist, the outbox is discarded.

## 9. What gets tested
- Unit tests for the sync engine with a fake server: offline edits, retries, duplicate pushes, rejected writes, removed membership, paging.
- Two-device end-to-end test (Maestro + two emulators): both edit the same trip offline, reconnect, both converge.
- pgTAP tests that `sync_pull` never returns rows from trips the caller isn't in.
