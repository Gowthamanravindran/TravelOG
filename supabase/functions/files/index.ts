// Plan 108 · files: 5-minute R2 links for ticket and document files, after checking the trip's
// rules and the limits. The logic is in _shared/files-handler.ts (tested in Vitest); this file
// wires the real database and R2.
// Secrets: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET (Supabase function
// secrets). SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by
// Supabase. Deployed with --no-verify-jwt: it checks the caller's sign-in itself.
import type { FileLimits } from '../_shared/files-core.ts';
import { handle, type FileRecord, type FilesDeps } from '../_shared/files-handler.ts';
import { presign } from '../_shared/sigv4.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
// Calls made as the caller carry a public key, never the service key (final review): the app's
// own publishable key from the request, or the project's legacy anon key.
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const R2 = {
  accountId: Deno.env.get('R2_ACCOUNT_ID') ?? '',
  accessKeyId: Deno.env.get('R2_ACCESS_KEY_ID') ?? '',
  secret: Deno.env.get('R2_SECRET_ACCESS_KEY') ?? '',
  bucket: Deno.env.get('R2_BUCKET') ?? '',
};
const LINK_SECONDS = 300;

/** A REST call to our database, as the service (bypasses RLS: only after access was checked). */
async function service(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res;
}

const r2Link = (
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE',
  key: string,
  o: { contentType?: string; contentLength?: number } = {},
) => presign({ method, ...R2, key, expires: LINK_SECONDS, now: new Date(), ...o });

/** The two calls made as the caller, with a public key (per request). */
function asCaller(publicKey: string): Pick<FilesDeps, 'caller' | 'access'> {
  return {
    async caller(token) {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: { apikey: publicKey, Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return null;
      return ((await res.json()) as { id?: string }).id ?? null;
    },
    async access(token, attachmentId) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/file_access`, {
        method: 'POST',
        headers: {
          apikey: publicKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ attachment: attachmentId }),
      });
      if (!res.ok) return null;
      const v = await res.json();
      return v === 'write' || v === 'read' ? v : null;
    },
  };
}

/** A key that is safe to send as the caller: the app's publishable key, or the anon key. */
function publicKeyFor(req: Request): string | null {
  const given = req.headers.get('apikey') ?? '';
  if (given.startsWith('sb_publishable_')) return given;
  return ANON_KEY || null;
}

const deps: Omit<FilesDeps, 'caller' | 'access'> = {
  async attachment(id) {
    const rows = (await (
      await service(
        `attachments?id=eq.${encodeURIComponent(id)}&select=id,trip_id,remote_key,deleted_at`,
      )
    ).json()) as {
      id: string;
      trip_id: string;
      remote_key: string | null;
      deleted_at: string | null;
    }[];
    const a = rows[0];
    return a
      ? { id: a.id, trip_id: a.trip_id, remote_key: a.remote_key, deleted: a.deleted_at !== null }
      : null;
  },
  async limits(): Promise<FileLimits> {
    const rows = (await (
      await service(
        'app_config?key=in.(files_per_trip,file_max_bytes,files_bytes_per_account,file_types)&select=key,value',
      )
    ).json()) as { key: string; value: unknown }[];
    const v = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      perTrip: Number(v.files_per_trip ?? 50),
      maxBytes: Number(v.file_max_bytes ?? 5242880),
      perAccount: Number(v.files_bytes_per_account ?? 1073741824),
      types: Array.isArray(v.file_types) ? (v.file_types as string[]) : ['application/pdf'],
    };
  },
  async usage(tripId, userId) {
    const u = (await (
      await service('rpc/files_usage', {
        method: 'POST',
        body: JSON.stringify({ trip: tripId, usr: userId }),
      })
    ).json()) as { trip_files: number; account_bytes: number };
    return { tripFiles: Number(u.trip_files), accountBytes: Number(u.account_bytes) };
  },
  records: {
    async insert(r) {
      await service('stored_files', {
        method: 'POST',
        body: JSON.stringify(r),
        headers: { Prefer: 'return=minimal' },
      });
    },
    async byKey(key) {
      const rows = (await (
        await service(`stored_files?object_key=eq.${encodeURIComponent(key)}&select=*`)
      ).json()) as FileRecord[];
      return rows[0] ?? null;
    },
    async setState(id, state) {
      const patch: Record<string, unknown> = { state };
      if (state === 'stored') patch.confirmed_at = new Date().toISOString();
      if (state === 'deleted') patch.deleted_at = new Date().toISOString();
      await service(`stored_files?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
        headers: { Prefer: 'return=minimal' },
      });
    },
    async sweepable(_now, limit) {
      return (await (
        await service('rpc/files_sweepable', {
          method: 'POST',
          body: JSON.stringify({ lim: limit }),
        })
      ).json()) as FileRecord[];
    },
    async forAttachment(attachmentId) {
      return (await (
        await service(
          `stored_files?attachment_id=eq.${encodeURIComponent(attachmentId)}&state=neq.deleted&select=*`,
        )
      ).json()) as FileRecord[];
    },
  },
  r2: {
    sign: (method, key, o) => r2Link(method, key, o),
    async head(key) {
      const res = await fetch(await r2Link('HEAD', key), { method: 'HEAD' });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`R2 HEAD ${res.status}`);
      return Number(res.headers.get('content-length'));
    },
    async remove(key) {
      const res = await fetch(await r2Link('DELETE', key), { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new Error(`R2 DELETE ${res.status}`);
    },
  },
  now: () => new Date(),
  random: () =>
    [...crypto.getRandomValues(new Uint8Array(12))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(''),
};

Deno.serve(async (req) => {
  if (!R2.accountId || !R2.accessKeyId || !R2.secret || !R2.bucket) {
    return new Response(JSON.stringify({ error: 'File storage is not set up' }), { status: 503 });
  }
  const publicKey = publicKeyFor(req);
  if (!publicKey) {
    return new Response(JSON.stringify({ error: 'File storage is not set up' }), { status: 503 });
  }
  try {
    return await handle(req, { ...deps, ...asCaller(publicKey) });
  } catch (e) {
    console.error('files:', e);
    return new Response(JSON.stringify({ error: 'Something went wrong' }), { status: 500 });
  }
});
