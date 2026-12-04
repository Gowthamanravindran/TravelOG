# Sync (accounts, piece 2 of 3) — design

**Status:** draft for the owner's approval · 2026-12-04

## Why
Trips live only on the phone today: losing the phone loses them. Sync backs every account's
trips up to Supabase and brings them back on any phone that signs in with that account. It is
also what invites (piece 3) build on. Sync has to exist before real users.

## Goals
- Every change made on a phone reaches Supabase when there is a connection, and survives
  retries, crashes and long offline spells.
- Signing in on a new (or wiped) phone brings back all of the account's trips.
- Two phones with the same account converge on the same data.
- The server never returns or accepts rows from trips the caller isn't a member of.
- The app stays instant and fully usable offline; sync runs in the background.

## Non-goals (later pieces)
- Uploading photo and ticket **files** (next piece, before real users). Their rows sync; the
  files stay on the phone that took them.
- Invites, other people joining a trip, member claiming ("I'm Riya"), co-members' profiles.
- Live updates while two phones have a trip open (Realtime nudges, with invites).
- Clearing the phone on sign-out (comes with the file backup).
- Account deletion (before store release).

## Anti-goals
- A change silently lost: a queued change is only dropped after the server applied it or
  explicitly rejected it.
- One account's rows readable or writable by another account.
- Sync making screens wait, flicker or show spinners while working offline.
- Paying for a sync service or adding native packages for it.

## Decisions from the conversation
| Question | Owner's answer |
|---|---|
| Back up photo and ticket files now? | **Data now, files in the next piece** |
| How to build sync | **Our own sync** per docs/11: a push and a pull function on Supabase |

## Approaches
1. **Our own sync (chosen).** `sync_push` applies the phone's queued changes under the access
   rules; `sync_pull` returns rows changed after a cursor from the caller's trips. Builds on the
   phone's existing change queue (`outbox`); free on Supabase's plan.
2. A third-party sync engine: replaces the encrypted database and change queue, adds a monthly
   bill and native packages. Rejected.
3. Plain per-table reads and writes from the phone: phone clocks drift (missed changes) and it
   takes 17+ requests per sync. Rejected.

## Design
**What syncs.** Trip-scoped tables: `trips`, `trip_members`, `plan_variants`, `itinerary_items`,
`polls`, `poll_options`, `votes`, `budgets`, `expenses`, `expense_splits`, `settlements`,
`bookings`, `trip_stops`, `attachments`, `photos`, `check_ins`, `studio_projects`,
`checklist_items`. Per-account: `saved_places`. The profile (name, home currency, UPI) syncs
through `profiles`. Not synced: `places`/`place_names` (reference data, same on every phone),
`settings` (device-only), `outbox`.

**Device-only columns** never leave the phone: `trip_members.is_me`, `photos.local_uri`,
`attachments.local_path`, `studio_projects.thumbnail_uri`, and `server_seq` (the server sets it).

**Which member is me.** A member row carries the account id (`user_id`). Trips created after
sign-in put the signed-in account on its own member row. On the phone, "me" is the member whose
`user_id` is the signed-in account; `is_me` is kept as a local convenience and set from that when
rows are pulled.

**Server tables.** One Postgres table per synced table, same columns (snake_case, `uuid` ids,
`timestamptz` times, integer money), plus `server_seq bigint` from one global sequence set by a
trigger on every insert and update, `updated_at` set by the server, `updated_by` = the caller.
Every table: RLS on, policies, indexes for its policies, a pgTAP test, in the same migration
(CLAUDE.md). Access: a member of a trip can read and write that trip's rows; anyone signed in can
create a trip they own; `saved_places` and `profiles` are the caller's own only.

**Push.** `sync_push(schema_version, changes)` takes up to 100 queued changes, oldest first, and
applies each one under RLS as an insert-or-update by id (so a retried change is harmless).
Deletes are soft (`deleted_at`). It answers which ids were applied and which were rejected, with
a reason. Applied changes leave the queue; rejected ones leave the queue and the row is restored
from the server on the next pull; anything else (network, server error) stays queued and is
retried with back-off.

**Pull.** `sync_pull(schema_version, cursor, limit 500)` returns rows from all synced tables with
`server_seq` above the cursor, from trips the caller belongs to, plus their own saved places,
with the next cursor and whether there is more. The phone applies each page in one transaction
and saves the cursor. Pulled rows don't go back into the queue. A row the phone still has a
newer queued change for keeps the local version (the queue will overwrite the server).

**Conflicts.** Last write wins per row, in the order the server receives changes (docs/11 §5).

**When it runs.** On opening the app (after sign-in), when the app comes back to the
foreground, shortly after a local change while online, and on pull-to-refresh on the trips list.
Never on a timer. One run at a time. A run pushes everything queued, then pulls.

**What the person sees.** Nothing when everything is synced. While changes are waiting offline,
a small note "Will sync when you're online" (with a count) on the trips list and Profile. A
rejected change shows a short message saying what was restored. Photos and tickets pulled onto
another phone show "On your other phone" instead of the picture or file.

**New phone.** Signing in on a phone with no file for that account runs a full pull before the
trips list shows ("Getting your trips…"); if offline, the empty app says trips will appear once
online.

**Versions.** Both functions take the phone's schema version; the server refuses versions below
its minimum with a clear reason, and the phone shows "Update Triposaur to keep syncing" (docs/12).

## Calls made after the builder check (owner can correct)
- **Where the functions live:** `sync_push` and `sync_pull` are Postgres functions run with the
  caller's rights (security invoker), so the access rules apply to every row and pgTAP tests them
  directly. They ship through **Deploy database and functions**.
- **Who owns a new trip:** server `trips` gets `created_by` (the caller, set by the server). Anyone
  signed in may create a trip they create; the first member row is allowed for the trip's creator;
  after that, members write the trip's rows. **Viewers are read-only** already (the role exists).
- **Restoring a rejected change:** each rejection comes back with the server's current row, or
  "not on the server". The phone puts that row back, or removes its local row, at once — the
  next pull would never send an unchanged row.
- **The same thing made twice offline** (a budget for one category, or one person's vote on one
  option): the server keeps one row per such pair. A second one is applied as an update to the
  existing row and comes back as "merged into <id>"; the phone replaces its own row with that one.
  A pulled row that matches a local row this way replaces it too, so the phone's own unique rules
  never stop a page from applying.
- **Profile:** the server profile gains `upi_id` (readable only by its owner) and `set_up_at`
  (when Welcome was finished). Welcome's answers go through the change queue like everything
  else, and win over the name from Google. A pull returns the profile; a new phone whose profile
  has `set_up_at` skips Welcome.
- **Schema version:** a whole number `SYNC_SCHEMA_VERSION` in `@triposaur/core`, raised whenever
  a synced table changes. The server compares it with `app_config` key
  `min_sync_schema_version`.
- **First sync on a phone:** recognised by having no saved sync cursor (the trips file exists from
  sign-in already), not by a missing file.

## Testing
- pgTAP: every table's policies; `sync_pull` never returns another account's rows;
  `sync_push` refuses writes to a trip the caller isn't in; retried pushes are harmless.
- Sync engine (phone) with a fake server: offline edits queue and send later; retries and
  back-off; duplicate pushes; a rejected change is restored; paging; a pulled row doesn't
  re-enter the queue; a newer local change isn't overwritten by a pull.
- Two phones, one account (owner): make a trip on one, it appears on the other; edit on both
  offline, reconnect, both show the same.

## Owner setup for this piece
None beyond running **Deploy database and functions (staging)** after merge.

## Left to the builder
Migration layout; the exact SQL of the two functions (dynamic per table or generated); batch
and page sizes within the limits above; back-off timings; where the waiting note sits exactly;
how "me" is set on trips made before this piece (the owner started fresh, so there are none
beyond test data).
