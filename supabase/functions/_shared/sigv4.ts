// Plan 108 · AWS Signature V4 presigned links for Cloudflare R2 (S3-compatible), with Web Crypto
// only, so it runs in Deno (the files function) and in Node (Vitest). Checked against AWS's
// published presigned-URL example.

const enc = new TextEncoder();

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

async function hmac(key: ArrayBuffer | Uint8Array, text: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey(
    'raw',
    key as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return crypto.subtle.sign('HMAC', k, enc.encode(text));
}

/** RFC 3986 encoding, as SigV4 requires (encodeURIComponent leaves !'()* alone). */
function rfc3986(s: string): string {
  return encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function amzDate(now: Date): string {
  return now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

export interface PresignForHost {
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE';
  host: string;
  region: string;
  /** Path starting with '/', not yet encoded. */
  path: string;
  accessKeyId: string;
  secret: string;
  expires: number;
  now: Date;
  contentType?: string;
  contentLength?: number;
}

/** A presigned S3 link for any host (used by the AWS example test and by `presign`). */
export async function presignForHost(o: PresignForHost): Promise<string> {
  const date = amzDate(o.now);
  const day = date.slice(0, 8);
  const scope = `${day}/${o.region}/s3/aws4_request`;

  const headers: Record<string, string> = { host: o.host };
  if (o.contentLength !== undefined) headers['content-length'] = String(o.contentLength);
  if (o.contentType !== undefined) headers['content-type'] = o.contentType;
  const names = Object.keys(headers).sort();
  const signedHeaders = names.join(';');

  const query: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${o.accessKeyId}/${scope}`,
    'X-Amz-Date': date,
    'X-Amz-Expires': String(o.expires),
    'X-Amz-SignedHeaders': signedHeaders,
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${rfc3986(k)}=${rfc3986(query[k]!)}`)
    .join('&');
  const canonicalPath = o.path.split('/').map(rfc3986).join('/');

  const canonicalRequest = [
    o.method,
    canonicalPath,
    canonicalQuery,
    names.map((n) => `${n}:${headers[n]!.trim()}\n`).join(''),
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', date, scope, await sha256Hex(canonicalRequest)].join(
    '\n',
  );

  const kDate = await hmac(enc.encode(`AWS4${o.secret}`), day);
  const kRegion = await hmac(kDate, o.region);
  const kService = await hmac(kRegion, 's3');
  const kSigning = await hmac(kService, 'aws4_request');
  const signature = hex(await hmac(kSigning, stringToSign));

  return `https://${o.host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export interface Presign {
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE';
  accountId: string;
  accessKeyId: string;
  secret: string;
  bucket: string;
  key: string;
  expires: number;
  now: Date;
  contentType?: string;
  contentLength?: number;
}

/** A presigned link to one object in an R2 bucket (path-style, region `auto`). */
export function presign(o: Presign): Promise<string> {
  return presignForHost({
    method: o.method,
    host: `${o.accountId}.r2.cloudflarestorage.com`,
    region: 'auto',
    path: `/${o.bucket}/${o.key}`,
    accessKeyId: o.accessKeyId,
    secret: o.secret,
    expires: o.expires,
    now: o.now,
    contentType: o.contentType,
    contentLength: o.contentLength,
  });
}
