import assert from 'node:assert/strict';
import { test } from 'node:test';

import { encode, isBlurhashValid } from 'blurhash';
import sharp from 'sharp';

import {
  SIZES,
  makeSizes,
  normalizePlace,
  parseCsv,
  r2Client,
  rowProblems,
  sizedKey,
  upload,
} from './destinations.mjs';

test('reads CSV rows, quoted fields included', () => {
  const rows = parseCsv(
    'file,places,credit,license\ngoa.jpg,"Goa;Panaji",Asha,"Own photo, with permission"\n',
  );
  assert.deepEqual(rows, [
    {
      file: 'goa.jpg',
      places: 'Goa;Panaji',
      credit: 'Asha',
      license: 'Own photo, with permission',
    },
  ]);
});

test('every photo needs a credit, a licence and something to match', () => {
  assert.deepEqual(
    rowProblems({ file: 'goa.jpg', places: 'Goa', credit: 'A', license: 'Own photo' }),
    [],
  );
  assert.deepEqual(
    rowProblems({ file: 'india.jpg', country: 'IN', credit: 'A', license: 'CC BY 4.0' }),
    [],
  );
  assert.ok(
    rowProblems({ file: 'goa.jpg', places: 'Goa', license: 'x' }).includes('credit is required'),
  );
  assert.ok(
    rowProblems({ file: 'goa.jpg', places: 'Goa', credit: 'A' }).includes('license is required'),
  );
  assert.equal(rowProblems({ file: 'x.jpg', credit: 'A', license: 'B' }).length, 1);
  assert.equal(
    rowProblems({ file: '../evil.jpg', places: 'Goa', credit: 'A', license: 'B' }).length,
    1,
  );
});

test('names normalise the same way as the app (accents, case, punctuation)', () => {
  assert.equal(normalizePlace('  São Paulo '), 'sao paulo');
  assert.equal(normalizePlace('Spiti-Valley'), 'spiti valley');
});

test('a photo turns into a valid BlurHash preview', async () => {
  const img = sharp({
    create: { width: 64, height: 40, channels: 3, background: { r: 30, g: 120, b: 200 } },
  });
  const small = await img
    .resize(32, 32, { fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const hash = encode(new Uint8ClampedArray(small.data), small.info.width, small.info.height, 4, 3);
  assert.equal(isBlurhashValid(hash).result, true);
});

test('sized keys match the app (Plan 99)', () => {
  assert.deepEqual(SIZES, [320, 480, 720, 1080, 1440]);
  assert.equal(sizedKey('destinations/goa.jpg', 1080), 'destinations/goa/1080.webp');
  assert.equal(sizedKey('destinations/New.York.JPG', 320), 'destinations/New.York/320.webp');
});

const photo = (width, height) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } })
    .jpeg()
    .toBuffer();

test('makes every size as WebP (Plan 99)', async () => {
  const sizes = await makeSizes(await photo(2000, 1000));
  assert.deepEqual(
    sizes.map((s) => s.width),
    SIZES,
  );
  for (const s of sizes) {
    const m = await sharp(s.body).metadata();
    assert.equal(m.format, 'webp');
    assert.equal(m.width, s.width);
    assert.equal(m.height, s.width / 2);
  }
});

test('does not enlarge a small photo (Plan 99)', async () => {
  const sizes = await makeSizes(await photo(600, 400));
  const widths = await Promise.all(sizes.map(async (s) => (await sharp(s.body).metadata()).width));
  assert.deepEqual(widths, [320, 480, 600, 600, 600]);
});

test('names missing credentials and nothing else (Plan 99)', () => {
  assert.deepEqual(r2Client({ R2_ACCOUNT_ID: 'a' }), {
    missing: ['R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'],
  });
  const partial = r2Client({ R2_SECRET_ACCESS_KEY: 'shh' });
  assert.ok(!JSON.stringify(partial).includes('shh'));
  assert.deepEqual(partial.missing, ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID']);
});

test('with credentials, asks the bucket at its R2 address (Plan 99)', async () => {
  const asked = [];
  const client = r2Client(
    { R2_ACCOUNT_ID: 'acct', R2_ACCESS_KEY_ID: 'id', R2_SECRET_ACCESS_KEY: 'secret' },
    async (req) => {
      asked.push(req);
      return new Response(null, { status: 404 });
    },
  );
  assert.equal(await client.head('destinations/goa/720.webp'), false);
  assert.equal(
    asked[0].url,
    'https://acct.r2.cloudflarestorage.com/travelog-public/destinations/goa/720.webp',
  );
  assert.equal(asked[0].method, 'HEAD');
  assert.match(asked[0].headers.get('authorization'), /^AWS4-HMAC-SHA256 Credential=id\//);
});

test('skips a key that exists (Plan 99)', async () => {
  let puts = 0;
  const client = { head: async () => true, put: async () => void puts++ };
  assert.equal(
    await upload(client, 'destinations/goa.jpg', Buffer.from('x'), 'image/jpeg'),
    'skipped',
  );
  assert.equal(puts, 0);
});

test('uploads with a year of caching (Plan 99)', async () => {
  const puts = [];
  const client = {
    head: async () => false,
    put: async (key, body, headers) => void puts.push({ key, headers }),
  };
  const body = Buffer.from('x');
  assert.equal(await upload(client, 'destinations/goa/720.webp', body, 'image/webp'), 'uploaded');
  assert.deepEqual(puts, [
    {
      key: 'destinations/goa/720.webp',
      headers: {
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Type': 'image/webp',
      },
    },
  ]);
});
