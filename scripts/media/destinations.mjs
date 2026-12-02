// Plan 53: turns data/destinations/destinations.csv into apps/mobile/assets/destinations.json:
// for each photo in the media bucket, its BlurHash preview, size and credit, bundled with the
// app so covers show something at once and work offline. See data/destinations/README.md.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { AwsClient } from 'aws4fetch';
import { encode } from 'blurhash';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.join(root, 'data/destinations');

/** The widths each photo is uploaded at; the app's WIDTH_STEPS (apps/mobile/src/lib/media.ts). */
export const SIZES = [320, 480, 720, 1080, 1440];

/** Same rule as sizedKey in the app: "destinations/goa.jpg" at 720 is "destinations/goa/720.webp". */
export function sizedKey(key, width) {
  return `${key.replace(/^\/+/, '').replace(/\.[^./]+$/, '')}/${width}.webp`;
}

/**
 * The photo at each of SIZES, as WebP at quality 75, turned upright by its EXIF. A photo narrower
 * than a size is not enlarged: that copy is the photo at its own width, so every size exists.
 * `width` is the size's step, which names the file, not the copy's pixel width.
 */
export async function makeSizes(bytes) {
  return Promise.all(
    SIZES.map(async (width) => ({
      width,
      body: await sharp(bytes)
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 75 })
        .toBuffer(),
    })),
  );
}

const CREDENTIALS = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'];

/**
 * Our R2 bucket, through its S3 API, signed with the owner's R2 token from the shell (never kept
 * in the repo). With a credential missing it gives only the missing names, never a value.
 * `fetcher` is for tests.
 */
export function r2Client(env, fetcher = fetch) {
  const missing = CREDENTIALS.filter((name) => !env[name]);
  if (missing.length) return { missing };
  const aws = new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    service: 's3',
    region: 'auto',
  });
  const bucket = env.R2_BUCKET || 'triposaur-public';
  const url = (key) =>
    `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${bucket}/${encodeURI(key)}`;
  return {
    async head(key) {
      const res = await fetcher(await aws.sign(url(key), { method: 'HEAD' }));
      if (res.status === 200) return true;
      if (res.status === 404) return false;
      throw new Error(`${key}: R2 answered ${res.status}`);
    },
    async put(key, body, headers) {
      const res = await fetcher(await aws.sign(url(key), { method: 'PUT', body, headers }));
      if (!res.ok) throw new Error(`${key}: upload failed (${res.status})`);
    },
  };
}

/**
 * Uploads one file, unless its key is already there: a link is kept for a year by phones and
 * Cloudflare, so a file is never replaced; a new photo gets a new name.
 */
export async function upload(client, key, body, contentType) {
  if (await client.head(key)) return 'skipped';
  await client.put(key, body, {
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Content-Type': contentType,
  });
  return 'uploaded';
}

/** Same as normalizePlace in @triposaur/core: lowercase, no accents, single spaces. */
export function normalizePlace(s) {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** CSV with quoted fields allowed. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') ((cell += '"'), i++);
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') (row.push(cell), (cell = ''));
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      (row.push(cell), rows.push(row), (row = []), (cell = ''));
    } else cell += c;
  }
  if (cell || row.length) (row.push(cell), rows.push(row));
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

/** Checks a row; returns problems (an empty list when it's fine). */
export function rowProblems(r) {
  const p = [];
  if (!/^[\w.-]+\.(jpe?g|png|webp|avif)$/i.test(r.file ?? ''))
    p.push('file must be a name like goa.jpg');
  if (!r.credit) p.push('credit is required');
  if (!r.license) p.push('license is required');
  if (!r.places && !/^[A-Z]{2}$/.test(r.country ?? ''))
    p.push('give places, or a two-letter country for a country-wide photo');
  return p;
}

const split = (s) =>
  s
    ? s
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean)
    : [];

async function photoBytes(file) {
  const local = path.join(dir, 'photos', file);
  if (existsSync(local)) return readFileSync(local);
  const base = process.env.EXPO_PUBLIC_MEDIA_URL;
  if (!base)
    throw new Error(
      `${file}: no local copy in data/destinations/photos and EXPO_PUBLIC_MEDIA_URL isn't set`,
    );
  const res = await fetch(`${base.replace(/\/+$/, '')}/destinations/${file}`);
  if (!res.ok) throw new Error(`${file}: download failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * The original as uploaded: turned upright, in its own format, with its metadata dropped. The
 * bucket is public, and a photo's EXIF can say where it was taken and on what phone.
 */
async function cleanOriginal(bytes) {
  const img = sharp(bytes).rotate();
  const { format } = await img.metadata();
  if (format === 'jpeg')
    return { body: await img.jpeg({ quality: 92 }).toBuffer(), type: 'image/jpeg' };
  if (format === 'png') return { body: await img.png().toBuffer(), type: 'image/png' };
  if (format === 'webp')
    return { body: await img.webp({ quality: 92 }).toBuffer(), type: 'image/webp' };
  if (format === 'heif')
    return { body: await img.avif({ quality: 70 }).toBuffer(), type: 'image/avif' };
  throw new Error(`not a JPEG, PNG, WebP or AVIF photo (${format})`);
}

/** The photo's entry in the bundled list: its tiny blurred preview, size and credit. */
async function listEntry(r, bytes) {
  const img = sharp(bytes).rotate();
  // The size it's seen at: a phone photo is often stored sideways with a tag to turn it, which
  // the copies follow (Plan 103).
  const meta = await img.metadata();
  const turned = (meta.orientation ?? 1) >= 5;
  const width = turned ? meta.height : meta.width;
  const height = turned ? meta.width : meta.height;
  const small = await img
    .clone()
    .resize(32, 32, { fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    key: `destinations/${r.file}`,
    names: [...new Set(split(r.places).map(normalizePlace))],
    placeIds: split(r.place_ids),
    country: r.country || null,
    blurhash: encode(new Uint8ClampedArray(small.data), small.info.width, small.info.height, 4, 3),
    width,
    height,
    credit: r.credit,
    license: r.license,
    source: r.source || null,
  };
}

/**
 * Plan 99: every photo is read and made ready first (cleaned original, five sizes, list entry);
 * only then is anything uploaded. A photo that can't be read, or two photos that would share
 * their sizes (goa.jpg and goa.png), stop the run before a file reaches the bucket, where it
 * could never be replaced. `client` is null for a run that only rewrites the list.
 */
export async function run(rows, { client, readBytes }) {
  const byName = new Map();
  for (const r of rows) {
    const name = sizedKey(r.file, 0).toLowerCase();
    if (byName.has(name))
      throw new Error(`${byName.get(name)} and ${r.file} would share their sizes; rename one`);
    byName.set(name, r.file);
  }
  const ready = [];
  for (const r of rows) {
    try {
      const bytes = await readBytes(r.file);
      ready.push({
        r,
        original: await cleanOriginal(bytes),
        sizes: await makeSizes(bytes),
        entry: await listEntry(r, bytes),
      });
    } catch (e) {
      throw new Error(`${r.file}: ${e.message}`);
    }
  }
  const done = { uploaded: 0, skipped: 0 };
  if (client) {
    for (const { r, original, sizes } of ready) {
      const key = `destinations/${r.file}`;
      done[await upload(client, key, original.body, original.type)]++;
      for (const { width, body } of sizes)
        done[await upload(client, sizedKey(key, width), body, 'image/webp')]++;
    }
  }
  return { photos: ready.map((x) => x.entry), ...done };
}

async function main() {
  // Plan 99: each original and its sizes go to the bucket, unless --no-upload is passed
  // (for a run that only rewrites the bundled list). Checked before any photo is read.
  const client = process.argv.includes('--no-upload') ? null : r2Client(process.env);
  if (client?.missing) {
    console.error(
      `Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY (an R2 token for triposaur-public), or pass --no-upload. Missing: ${client.missing.join(', ')}`,
    );
    process.exit(1);
  }
  const rows = parseCsv(readFileSync(path.join(dir, 'destinations.csv'), 'utf8'));
  const bad = rows.flatMap((r, i) =>
    rowProblems(r).map((p) => `row ${i + 2} (${r.file || '?'}): ${p}`),
  );
  if (bad.length) {
    console.error(bad.join('\n'));
    process.exit(1);
  }
  let result;
  try {
    result = await run(rows, { client, readBytes: photoBytes });
  } catch (e) {
    console.error(`${e.message}\nNothing was uploaded.`);
    process.exit(1);
  }
  const out = path.join(root, 'apps/mobile/assets/destinations.json');
  writeFileSync(out, JSON.stringify({ photos: result.photos }, null, 1) + '\n');
  if (client)
    console.log(`Uploaded ${result.uploaded} files, skipped ${result.skipped} already there.`);
  console.log(`Wrote ${result.photos.length} destination photos to ${path.relative(root, out)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
