# Plan 99 — Destination photos are resized once, when they're uploaded

**Status:** ✅ Built (photos appear once the owner uploads them; see Verification)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Destination photos are served as ready-made WebP files in a few fixed widths, made by our upload script, so Cloudflare never resizes anything on request.

**Architecture:**
- `pnpm media:destinations` (`scripts/media/destinations.mjs`) already reads each original to compute its BlurHash. It will also:
  - make the five widths the app already rounds to;
  - upload the original and those five files to `travelog-public` through R2's S3 API, with the R2 token from the shell environment.
- The app builds a plain file link, `destinations/<name>/<width>.webp`, in place of a `/cdn-cgi/image/` resize link.
- `RemoteImage`, the 3D art fallback, BlurHash and caching (Plan 53) stay as they are.

**Tech Stack:**
- `sharp` (already a dev tool at the root) for resizing.
- `aws4fetch` (new, dev-only, at the repo root, no dependencies) to sign R2 requests.
- Node's test runner for the script, Jest for the app.

**Spec:** The owner's decision in chat on 2026-11-28. The alternative was a Worker that resizes on the first request and saves the copy; it is kept in mind for user uploads, not used here. This plan changes how Plan 53 delivers photos and replaces the transformation steps of Plan 55. Plan 56 (the catalogue in Supabase) is still to come, and its `pnpm media:add` will reuse this plan's `makeSizes` and `upload`.

## Why
- Resizing on request counts against Cloudflare's 5,000 free unique transformations, which reset each calendar month. The same photo at the same size counts again every month.
- Destination photos are a fixed set the owner picks: a few hundred photos at known sizes. Making the sizes once, at upload, means:
  - no monthly count;
  - nothing to turn on in Cloudflare;
  - each link is a plain file.
- What we give up:
  - AVIF on phones that support it; every phone gets WebP;
  - a new width later means re-running the script over every photo;
  - about 200 MB of storage for 400 photos (5 sizes of about 100 KB each), well inside R2's free storage.

## Global Constraints
- Widths: exactly the app's `WIDTH_STEPS`, `[320, 480, 720, 1080, 1440]`. A photo narrower than a width is not enlarged; that file is the photo at its own width.
- Format: WebP, quality 75, EXIF rotation applied (`.rotate()`).
- Key rule, the same in the script and the app: `destinations/goa.jpg` at 720 → `destinations/goa/720.webp`. Only the last extension is dropped: `new.york.jpg` → `destinations/new.york/720.webp`.
- The original is uploaded too, at `destinations/<file>`, so sizes can be made again later.
- Every upload sets `Cache-Control: public, max-age=31536000, immutable` and the right `Content-Type`.
- **Never overwrite.** A key that already exists is skipped. To change a place's photo, add a new file name (for example `goa-2.jpg`) and a new CSV row, because phones and Cloudflare keep a link's copy for a year.
- Credentials come only from the shell: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`, plus optional `R2_BUCKET` (default `travelog-public`).
  - They are never written to a file, never printed and never committed.
  - The token should have Object Read & Write on `travelog-public` only.
- No new native packages; nothing new ships in the app. `aws4fetch` is a root dev dependency.
- CLAUDE.md applies: never name reference apps; plan log rules; `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` before finishing.

## Review Focus
1. **A photo narrower than 1440:** the larger sizes must not be enlarged or blurry. Each must still exist at its key, so the app never asks for a missing file (Task 2 test).
2. **Re-running the script:** existing keys are skipped and the manifest is rewritten the same way. Nothing is uploaded twice (Task 3 test).
3. **Missing or partial credentials:** the script stops before uploading anything. The message names the missing variables and never prints a secret (Task 3 test).
4. **File names with several dots or upper-case extensions** (`New.York.JPG`): the same key in the script and the app (Task 1 tests on both sides).
5. **Phones with the old resize links cached:** the old `/cdn-cgi/image/` links stop being asked for, and new links are new keys. Nothing needs clearing; covers fall back to the art until the new file loads. No test; it follows from the key rule.

---

### Task 1: One key rule for sized photos, in the script and the app

**Files:**
- Modify: `scripts/media/destinations.mjs` (add `sizedKey`, `SIZES`)
- Modify: `apps/mobile/src/lib/media.ts` (`sizedKey`, new `mediaUrlFrom`, `mediaUrl`; drop the `quality` option)
- Test: `scripts/media/destinations.test.mjs`, `apps/mobile/src/__tests__/remote-images.test.tsx`

**Interfaces:**
- Produces (script):
  - `export const SIZES = [320, 480, 720, 1080, 1440]`
  - `export function sizedKey(key: string, width: number): string`
- Produces (app):
  - `export function sizedKey(key: string, width: number): string`
  - `mediaUrlFrom(base: string | null | undefined, key: string, { width }: { width: number }): string | null`
  - `mediaUrl(key: string, points: number): string | null`

- [ ] **Step 1: Write the failing tests.** In `remote-images.test.tsx`, change the URL test to:

```ts
expect(mediaUrlFrom('https://media.example.com/', 'destinations/goa.jpg', { width: 1000 })).toBe(
  'https://media.example.com/destinations/goa/1080.webp',
);
expect(sizedKey('destinations/New.York.JPG', 320)).toBe('destinations/New.York/320.webp');
```

In `destinations.test.mjs`, add `test('sized keys match the app', …)`, asserting the same two examples with the script's `sizedKey`, and `assert.deepEqual(SIZES, [320, 480, 720, 1080, 1440])`.

- [ ] **Step 2: Run them and watch them fail.** Run `pnpm --filter @travelog/mobile exec jest src/__tests__/remote-images.test.tsx` and `node --test scripts/media/destinations.test.mjs`. Expected: both FAIL; the app on the old `/cdn-cgi/image/` link, the script on `sizedKey` not exported.

- [ ] **Step 3: Implement.** `sizedKey` drops the last `.ext` and appends `/<width>.webp`. `mediaUrlFrom` returns `` `${root}/${sizedKey(key, stepWidth(width))}` ``, or null without a base. Remove `quality` from both functions; no caller passes it. Update the comment at the top of `media.ts`: resized once at upload (Plan 99).

- [ ] **Step 4: Run them and watch them pass**, plus the whole app suite: `pnpm test`. Expected: PASS.

- [ ] **Step 5: Commit.** "Photo links point at ready-made sizes (Plan 99)".

### Task 2: Make the five sizes from an original

**Files:**
- Modify: `scripts/media/destinations.mjs`
- Test: `scripts/media/destinations.test.mjs`

**Interfaces:**
- Consumes: `SIZES` (Task 1)
- Produces: `export async function makeSizes(bytes: Buffer): Promise<{ width: number; body: Buffer }[]>`. There is one entry per `SIZES` value, in order; `width` is the size's step, not the pixel width.

- [ ] **Step 1: Write the failing tests:**
  - `test('makes every size as WebP', …)`: from a generated 2000×1000 JPEG (`sharp({ create: … })`), the result has 5 entries. Each body's metadata has `format: 'webp'` and `width` equal to its step.
  - `test('does not enlarge a small photo', …)`: from a 600-wide image, the 720, 1080 and 1440 entries all have pixel width 600, and the 320 and 480 entries have 320 and 480.
- [ ] **Step 2: Run them; expected FAIL** (`makeSizes` not exported).
- [ ] **Step 3: Implement.** Use `sharp(bytes).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 75 }).toBuffer()` for each step.
- [ ] **Step 4: Run them; expected PASS.**
- [ ] **Step 5: Commit.** "Script makes the five photo sizes (Plan 99)".

### Task 3: Upload to R2 with the owner's token, never overwriting

**Files:**
- Modify: `scripts/media/destinations.mjs` (`r2Client`, `upload`, `main`)
- Modify: `package.json` (root dev dependency `aws4fetch`; a `--no-upload` flag documented in Task 4)
- Test: `scripts/media/destinations.test.mjs`

**Interfaces:**
- Consumes: `makeSizes`, `sizedKey` (Tasks 1–2)
- Produces:
  - `export function r2Client(env): { missing: string[] } | { head(key): Promise<boolean>; put(key, body, headers): Promise<void> }`
    - It returns `missing` with the absent variable names when `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` or `R2_SECRET_ACCESS_KEY` is unset.
    - Otherwise it returns a client on `https://<account>.r2.cloudflarestorage.com/<bucket>/<key>`, signed with `aws4fetch`'s `AwsClient` (`service: 's3'`, `region: 'auto'`).
  - `export async function upload(client, key, body, contentType): Promise<'uploaded' | 'skipped'>`

- [ ] **Step 1: Write the failing tests:**
  - `test('names missing credentials and nothing else', …)`: `r2Client({ R2_ACCOUNT_ID: 'a' })` gives `{ missing: ['R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'] }`. `JSON.stringify` of the result for `{ R2_SECRET_ACCESS_KEY: 'shh' }` does not contain `shh`.
  - `test('skips a key that exists', …)`: with a fake client whose `head` returns true, `upload` returns `'skipped'` and `put` is never called.
  - `test('uploads with a year of caching', …)`: with `head` false, `put` receives `Cache-Control: public, max-age=31536000, immutable` and `Content-Type: image/webp`, and `upload` returns `'uploaded'`.
- [ ] **Step 2: Run them; expected FAIL** (not exported).
- [ ] **Step 3: Implement:**
  - `head` uses a `HEAD` request; 200 means exists, 404 means not, anything else throws with the status.
  - `put` uses a `PUT` request with the body and headers.
  - `main`:
    - unless `--no-upload` is passed, call `r2Client(process.env)` before reading any photo. If variables are missing, print `Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY (an R2 token for travelog-public), or pass --no-upload` with the missing names, and exit 1;
    - for each row, upload the original (`Content-Type` from its extension) and each of `makeSizes`, then build the manifest entry as today;
    - end with a count, for example `Uploaded 12, skipped 18, wrote 5 photos`.
- [ ] **Step 4: Run** `node --test scripts/media/destinations.test.mjs` **and** `pnpm test`; **expected PASS.**
- [ ] **Step 5: Commit.** "Script uploads the original and its sizes to R2, never overwriting (Plan 99)".

### Task 4: Owner docs and the plan log

**Files:**
- Modify: `data/destinations/README.md`:
  - new steps: put originals in `data/destinations/photos/`, add CSV rows, set the three variables, run `pnpm media:destinations`;
  - the never-overwrite rule.
- Modify: `docs/14-owner-setup.md` §3 step 6:
  - remove "Images → Transformations" and the `/cdn-cgi/image/` rate limit;
  - add creating the R2 API token (Object Read & Write, `travelog-public` only) and keeping it in the shell, never in the repo;
  - set the custom domain before beta, as Plan 56 says.
- Modify: `docs/08-app-optimizations.md` (images section) and `docs/09-tech-stack.md` (Destination photos row): "WebP in five widths made at upload" in place of "Cloudflare Images transformations".
- Modify: this file's **Status** to ✅ Built, with a Verification section; and `docs/plans/README.md` (already has the row).

- [ ] **Step 1: Write the docs changes above.**
- [ ] **Step 2: Run** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`; **expected all pass.**
- [ ] **Step 3: Owner check, by hand:**
  - put one photo in `data/destinations/photos/`, add its row and run the script with the token;
  - its six files appear in `travelog-public`, and a second run reports them as skipped;
  - with `EXPO_PUBLIC_MEDIA_URL` set to the bucket's public address, the trip card shows the photo, and the trip header shows the 320-wide file.
- [ ] **Step 4: Commit.** "Owner docs for photos resized at upload (Plan 99)".

## Verification
- `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.
- `scripts/media/destinations.test.mjs`:
  - the key rule matches the app's;
  - every size is WebP at its width, and a 600-wide photo isn't enlarged;
  - missing credentials are named without printing a value;
  - the signed request goes to `<account>.r2.cloudflarestorage.com/travelog-public/…`;
  - existing keys are skipped;
  - uploads carry a year of caching.
- `remote-images.test.tsx`: links point at `destinations/<name>/<width>.webp`.
- By hand:
  - the script stops with the missing names when no token is set;
  - `--no-upload` only rewrites the list;
  - a signed PUT carries its body and headers.
- Ruling: `r2Client(env, fetcher)` takes an optional `fetcher`, so tests can check the signed request without the network.
- Final review (a fresh reviewer on the whole change) found two important problems, both fixed test-first. The script's main flow is now `run(rows, { client, readBytes })`, with its own tests:
  - two originals with one name (`goa.jpg`, `goa.png`) would share their copies. They are now refused before anything is uploaded;
  - a photo that couldn't be read left its original in the bucket for good. Every photo is now read and prepared before the first upload.
- One minor note was raised to important and fixed: originals were uploaded with their EXIF, which can hold where a photo was taken, into a public bucket. They now go up turned upright, in their own format, without metadata.
- Deferred minors:
  - `R2_BUCKET` can change the target bucket but isn't in the owner docs;
  - `EXPO_PUBLIC_MEDIA_URL` must be exported in the shell for the script's download fallback, because `.env` isn't read;
  - keys are encoded with `encodeURI`, which is fine for the allowed file names.

### What the owner does
1. Create an R2 token with *Object Read & Write* on `travelog-public` only (`docs/14` §3 step 6.3).
2. Give the bucket a public address:
   - the custom domain, once the domain is on Cloudflare;
   - or, to try it first, the `r2.dev` Public Development URL, which is for testing only.
3. Put a photo in `data/destinations/photos/`, add its row, set the three values in the terminal and run `pnpm media:destinations`.
   - Its six files appear in the bucket.
   - A second run reports them as skipped.
4. Set `EXPO_PUBLIC_MEDIA_URL` to the bucket's public address in `apps/mobile/.env`, restart `pnpm dev:go`, and open a trip to that place: the card and header show the photo.
