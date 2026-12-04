# Ticket and document files (accounts piece 2b) — design

**Status:** draft for the owner's approval · 2026-12-05

## Why
Since Plan 106, every trip's rows sync, but the files behind tickets and documents stay on the
phone that added them. Another phone sees "On your other phone". At the airport, the ticket has
to be on the phone in your hand, offline. This piece backs up ticket and document files and
brings them to every phone of the account (and, once invites exist, to every member's phone).

## Goals
- Every ticket or document added to a trip is uploaded and survives a lost phone.
- Other phones signed in to the trip get the file. Upcoming trips download ahead of time, so the
  file opens offline.
- Only the trip's members can read a file. Only owners and editors can add or remove one.
- Limits are enforced on the server and can be changed without an app update.

## Non-goals
- **Trip photos.** They stay on the phone that took them. The owner chose not to hold people's
  photos: Memories and Studio work on the phone, and sharing to social media goes through the
  phone's share sheet.
- Paid tiers and the upgrade screen. Limits are settings now; payments come later.
- Invites. Files reach other members' phones once invites exist, with no change to this piece.
- Previews or thumbnails made on the server.

## Anti-goals
- A file readable by anyone outside its trip, or through a guessable address.
- R2 keys in the app or the repo.
- A file's bytes passing through Supabase.
- Triposaur becoming general file storage: arbitrary types, huge files, no limits.

## Decisions from the conversation
| Question | Owner's answer |
|---|---|
| Store photos? | **No.** Tickets and documents only, for now |
| Where files live | **Cloudflare R2**: a private bucket `triposaur-media-staging` (and `-prod` later) |
| Who decides access | A Supabase server function checks the trip rules, then signs a short-lived R2 link |
| Limits | **50 documents per trip, 5 MB per file**, 1 GB per account, all changeable server settings |

## Approaches
1. **R2 with links signed by a Supabase function (chosen).**
   - Downloads are free at any scale, and the destination photos already use R2.
   - Access is checked against the same trip rules as sync.
   - The file goes straight between the phone and R2.
2. Supabase Storage: the simplest, with access rules next to the sync rules and no setup. But
   downloads are metered beyond the plan's allowance, and it would mean moving to R2 later.
3. A Cloudflare Worker in front of R2: the fastest worldwide, but a third system that has to ask
   Supabase about access on every request. Rejected for now.

## Design

**Limits.** Kept in `app_config`, so they can change without a release:
- `files_per_trip` = 50 (live documents per trip);
- `file_max_bytes` = 5 MB;
- `files_bytes_per_account` = 1 GB (everything the account uploaded and hasn't removed);
- types: PDF, JPEG, PNG, HEIC and WebP.

The app shows the same limits when adding: "50 documents per trip" and "Files up to 5 MB".

**Server records.** A table `public.stored_files` records each stored object: id, the trip,
the attachment row, the uploader, the R2 key, its size and type, and whether the upload is
confirmed or deleted. Access rules: members of the trip read their trip's records; no one writes
them except the function. Limits are counted from this table, not from what the phone says.

**The function** `files` (a Supabase Edge Function) holds the R2 key as a secret. It runs as the
caller, so the trip rules apply, and handles four requests:
1. **Upload link** for an attachment: `{ attachment_id, trip_id, size, type }`.
   - Checks that the caller can write the trip, that the type is allowed and the size within
     `file_max_bytes`, and that the trip and the account stay under their limits.
   - Records a pending row and returns a link valid for 5 minutes that only accepts a PUT of that
     key, with that size and type.
   - The key is `trips/<trip_id>/<attachment_id>/<random>`: unguessable, and never shown to the
     person.
2. **Confirm**, after the upload. Checks the stored object's real size (a HEAD request to R2)
   against the record. If the size differs, the object is deleted. Otherwise the record is
   marked confirmed and the attachment's `remote_key` is set.
3. **Download link** for an attachment: checks that the caller is a member of its trip, then
   returns a GET link valid for 5 minutes.
4. **Remove**, when a document is deleted: an owner or editor marks the record deleted, and
   the function deletes the object from R2.

Pending records older than a day are cleaned up, objects included, by the same function on its
next call. There is no separate job.

**On the phone.**
- **Adding a document** works as today: it is saved on this phone at once. A queue then uploads
  it in the background: link, PUT, confirm. The queue retries with back-off when offline, and
  marks a document as refused when the server refuses it, with a reason: a limit, or the type.
- **The row syncs** as today. Once `remote_key` is set, other phones know there is a file.
- **Downloading:**
  - A document opened on a phone without the file downloads at once, on any connection.
  - Trips starting within 14 days, and trips under way, download all their documents ahead of
    time on Wi-Fi.
  - Files go into the account's own folder (Plan 105).
- **What the person sees:**
  - "Uploading…" or "Waiting to upload" on a document from this phone that isn't backed up yet.
  - "Couldn't back up: over 5 MB" (or the limit hit) when refused.
  - "Downloading…" while a file comes down.
  - "Tap to download" on another phone before it has the file. This replaces "On your other
    phone" once the file is backed up. A document added on another phone and not yet uploaded
    still says "On your other phone".
- **Removing a document** soft-deletes the row, as today, and asks the function to delete the
  file.

**Pricing doc.** docs/04 says 10 attachments per trip are free; this piece sets the free limit
to 50 (the owner's call). docs/04 is updated in the same change.

## Calls made after the builder check (owner can correct)
- **Who sets `remote_key`.** The phone does, after a confirm succeeds, as an ordinary edit
  that syncs. `sync_push` gains one rule: a stale copy can never set `remote_key` on
  `attachments` back to null. Otherwise an older edit from another phone could hide the file.
- **Order.** An upload starts only once the document's row is on the server: nothing for it is
  waiting in the change queue. The function looks the row up as the caller, so that lookup is
  also the access check.
- **How the function checks access and writes records.**
  - Access: a new SQL function `public.file_access(attachment uuid)`, run as the caller, answers
    `write`, `read` or nothing, using the trip rules.
  - Records: only the function writes `stored_files`, with the server's own key, after that
    check. Phones can only read their trips' records.
  - Sign-in: the function verifies the caller's sign-in in its code (deployed without the
    gateway check, like `place-search`, because of the new publishable keys).
- **Deleting objects** doesn't rely on the deleting phone. On each call, the function also
  removes a small batch of objects whose document or trip is deleted, or whose upload never
  finished within a day. "Remove" makes it happen sooner when the phone is online.
- **Limits when picking.** The phone refuses a file over 5 MB, or of another type, when it is
  picked, with the reason, so it's never added. The 50 per trip is checked when adding, and the
  server checks all limits again.
- **Documents from before this piece** are queued for upload once. Any that break a limit show
  "Couldn't back up" with the reason, and stay on the phone.
- **Deploy.** The Deploy workflow deploys `files` alongside `place-search`.

## Testing
- **Function** (Deno tests with a fake R2 signer and HEAD):
  - a stranger or a viewer gets no upload link;
  - no download link for another trip's file;
  - size, type, per-trip and per-account limits are enforced from `stored_files`;
  - a confirm whose size doesn't match deletes the object;
  - the links expire in 5 minutes and carry the exact size and type.
- **pgTAP:** `stored_files` access rules; a phone can't write or update it directly.
- **Phone:**
  - the upload queue: offline retry, refusal, the confirm setting `remote_key`;
  - downloads: on opening, and ahead of time for upcoming trips on Wi-Fi only;
  - the labels for each state.
- **Owner, on the phone:**
  - add a ticket on the phone and see it in R2;
  - sign out, clear the app, sign in: the ticket opens;
  - a 6 MB file is refused with the message.

## Owner setup for this piece
1. In Cloudflare, create a **private** R2 bucket `triposaur-media-staging`.
2. Make an R2 API token with Object Read & Write on that bucket only.
3. Add Supabase function secrets: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
   `R2_BUCKET=triposaur-media-staging`.
4. Run **Deploy database and functions** after the change lands.

## Left to the builder
- How links are signed (AWS SigV4, computed in the function).
- The upload queue's storage: a table or `outbox`-like rows.
- The back-off timings.
- Exactly where the labels sit.
- How the Wi-Fi check is made (`expo-network`, included in Expo Go).
