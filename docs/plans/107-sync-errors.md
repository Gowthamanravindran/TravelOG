# Plan 107 — Sync: offline isn't the same as broken

**Status:** ✅ Built.

**Why:** In Plan 106, sync treated every failure as "offline". When a bug in the phone's sync
stopped every run, the app said "Will sync when you're online · 20 changes". Nothing was
logged, so nothing pointed at the cause. The owner was online and saw no error anywhere.

**What changed:**
- `syncOnce` returns `failed` separately from `offline`. Only a network failure counts as
  offline (`isNetworkError`): no connection, a timeout, a failed fetch. Anything else is a
  failure, whether a bug on the phone or an error from the server.
- A failed run is logged with `console.error('Sync failed:', …)` in every build. Development
  builds also log each run's counts, and show the reason under the note.
- The note says `Sync isn't working right now · <n> changes waiting` instead of blaming the
  connection.
- A failed run is retried after 2 and 10 minutes, then only at the usual moments (opening the
  app, coming back to it, Sync now). A local change doesn't retry it at once.
- **The cause found:** claiming "me" for the account (a Plan 106 review fix) also tried a
  deleted member row, which can't be edited, so every run stopped. It now skips deleted rows.

**Next (owner's call):** report these errors from real users' phones to Sentry (docs/09). This
is planned once the trip Overview and sync work is complete.

## Verification
- `sync.test`:
  - only a network failure is offline; anything else is a failure;
  - a failure on the phone before sending is a failure;
  - a deleted "me" row doesn't stop sync.
- `sync-app`: a broken sync shows its note and logs an error.
- Full checks green.
