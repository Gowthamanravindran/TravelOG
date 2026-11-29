# Destination photos (Plan 53)

> **Interim.** This bundles the photo list in the app, so a new photo needs an app release. Plan 56 replaces it with a Supabase catalogue (`destination_photos`) before beta; this folder and `pnpm media:destinations` are then removed.

Trip covers come from photos in our public Cloudflare R2 bucket, `triposaur-public` (Plan 55). Anyone with a link can view its files, so put nothing personal there; people's own photos live in the private `triposaur-media-*` buckets. Each photo is stored with five ready-made WebP copies, 320 to 1440 pixels wide, so nothing is resized when the app asks (Plan 99). To add photos:

1. Put each original in `data/destinations/photos/`, for example `data/destinations/photos/goa.jpg`. Use only photos you have the rights to use. This folder is not committed.
2. Add one row per photo to `destinations.csv`:

   | Column | What | Example |
   |---|---|---|
   | `file` | The file name in `photos/` | `goa.jpg` |
   | `places` | Place names it shows, separated by `;` (matched to a trip's destination) | `Goa;Panaji;North Goa` |
   | `place_ids` | Optional: our places ids, separated by `;` | `gn:1271157` |
   | `country` | Two-letter country code. A row with no `places` stands for the whole country | `IN` |
   | `credit` | Who took it, as shown on the card | `Asha Rao` |
   | `license` | The licence or permission | `Own photo` / `CC BY 4.0` |
   | `source` | Optional link to the original | `https://commons.wikimedia.org/…` |

3. Run `pnpm media:upload`. On a Mac it reads your R2 token for `triposaur-public` from the Keychain; the first time, it prints the three `security add-generic-password` commands that save it there (`docs/14` §3 step 6). On another computer, set the token in the terminal for that session and run the script directly:

   ```bash
   export R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=…
   pnpm media:destinations
   ```

   For each row it uploads the original as `destinations/goa.jpg` and its copies as `destinations/goa/320.webp` … `destinations/goa/1440.webp`. Every photo is read and checked first: if one can't be read, or two would share their copies (`goa.jpg` and `goa.png`), it stops before uploading anything. The original goes up without its hidden photo details (EXIF), which can say where it was taken and on what phone. Files already in the bucket are skipped, so running it again is safe. It then writes `apps/mobile/assets/destinations.json`: each photo's tiny blurred preview (BlurHash), size and credit, so covers show something at once and work offline.

   Without the token, the script stops before uploading anything and says which value is missing. `pnpm media:destinations -- --no-upload` only rewrites `destinations.json`. It reads originals from `photos/`, or from the bucket's public address in `EXPO_PUBLIC_MEDIA_URL` when there's no local copy.
4. Commit the CSV and `destinations.json`. Credits appear on the card and in Profile → Licences and credits.

**Never replace a file.** Phones and Cloudflare keep each photo's link for a year. To change a place's photo, add the new one under a new name (`goa-2.jpg`) and point the row at it.
