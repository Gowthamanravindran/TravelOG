import { describe, expect, it } from 'vitest';

import {
  checkUpload,
  objectKey,
  type FileLimits,
} from '../../../supabase/functions/_shared/files-core';
import { presign, presignForHost } from '../../../supabase/functions/_shared/sigv4';

const limits: FileLimits = {
  perTrip: 50,
  maxBytes: 5 * 1024 * 1024,
  perAccount: 1024 * 1024 * 1024,
  types: ['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'],
};

describe('R2 links (Plan 108)', () => {
  it("signs AWS's published presigned-URL example exactly", async () => {
    const url = await presignForHost({
      method: 'GET',
      host: 'examplebucket.s3.amazonaws.com',
      region: 'us-east-1',
      path: '/test.txt',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      expires: 86400,
      now: new Date('2013-05-24T00:00:00Z'),
    });
    expect(new URL(url).searchParams.get('X-Amz-Signature')).toBe(
      'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    );
    expect(url.startsWith('https://examplebucket.s3.amazonaws.com/test.txt?')).toBe(true);
  });

  it('an upload link lasts 5 minutes and signs the exact size and type', async () => {
    const url = new URL(
      await presign({
        method: 'PUT',
        accountId: 'acc123',
        accessKeyId: 'KEY',
        secret: 'SECRET',
        bucket: 'triposaur-media-staging',
        key: 'trips/t1/a1/abcdef',
        expires: 300,
        now: new Date('2026-12-05T10:00:00Z'),
        contentType: 'application/pdf',
        contentLength: 1234,
      }),
    );
    expect(url.host).toBe('acc123.r2.cloudflarestorage.com');
    expect(url.pathname).toBe('/triposaur-media-staging/trips/t1/a1/abcdef');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
    expect(url.searchParams.get('X-Amz-Credential')).toBe('KEY/20261205/auto/s3/aws4_request');
  });
});

describe('upload limits (Plan 108)', () => {
  const room = { tripFiles: 0, accountBytes: 0 };
  it('5 MB exactly is allowed; one byte more is not', () => {
    expect(checkUpload({ size: 5 * 1024 * 1024, type: 'application/pdf' }, room, limits)).toEqual({
      ok: true,
    });
    expect(
      checkUpload({ size: 5 * 1024 * 1024 + 1, type: 'application/pdf' }, room, limits),
    ).toEqual({ ok: false, reason: 'too_big' });
  });
  it('only PDFs and images', () => {
    expect(checkUpload({ size: 10, type: 'application/zip' }, room, limits)).toEqual({
      ok: false,
      reason: 'wrong_type',
    });
  });
  it('50 documents a trip', () => {
    expect(
      checkUpload({ size: 10, type: 'image/png' }, { ...room, tripFiles: 49 }, limits),
    ).toEqual({ ok: true });
    expect(
      checkUpload({ size: 10, type: 'image/png' }, { ...room, tripFiles: 50 }, limits),
    ).toEqual({
      ok: false,
      reason: 'trip_full',
    });
  });
  it('1 GB an account', () => {
    expect(
      checkUpload(
        { size: 10, type: 'image/png' },
        { tripFiles: 0, accountBytes: limits.perAccount - 5 },
        limits,
      ),
    ).toEqual({ ok: false, reason: 'account_full' });
  });
  it('object keys are trips/<trip>/<attachment>/<random>', () => {
    expect(objectKey('t1', 'a1', 'ff00')).toBe('trips/t1/a1/ff00');
  });
});
