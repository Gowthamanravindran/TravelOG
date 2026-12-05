-- Plan 108: ticket and document files in a private R2 bucket. The `files` Edge Function signs
-- 5-minute links after checking access here; it alone writes stored_files (with the server's
-- own key). Limits are settings, changeable without an app release.

create table public.stored_files (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  attachment_id uuid not null,
  uploader uuid not null,
  object_key text not null unique,
  size_bytes bigint not null check (size_bytes >= 0),
  mime_type text not null,
  state text not null check (state in ('pending', 'stored', 'deleted')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  deleted_at timestamptz
);

alter table public.stored_files enable row level security;

-- Members see their trips' records; nobody writes them through the API (no write policies):
-- the files function writes with the service role, after file_access allowed it.
create policy "Members read their trips' stored files" on public.stored_files for select to authenticated
  using (private.is_trip_member(trip_id));
create index stored_files_trip_idx on public.stored_files (trip_id);
create index stored_files_uploader_idx on public.stored_files (uploader, state);
create index stored_files_attachment_idx on public.stored_files (attachment_id);

-- What the caller may do with an attachment's file: 'write' (owners and editors), 'read'
-- (any member) or null. Run as the caller, so the attachment must be visible to them.
create or replace function public.file_access(attachment uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when private.can_write_trip(a.trip_id) then 'write'
    when private.is_trip_member(a.trip_id) then 'read'
  end
  from public.attachments a
  where a.id = attachment and a.deleted_at is null;
$$;

revoke execute on function public.file_access(uuid) from anon, public;
grant execute on function public.file_access(uuid) to authenticated;

-- Limits (owner's call, Plan 108): 50 documents per trip, 5 MB each, 1 GB per account.
insert into public.app_config (key, value) values
  ('files_per_trip', '50'),
  ('file_max_bytes', '5242880'),
  ('files_bytes_per_account', '1073741824'),
  ('file_types', '["application/pdf","image/jpeg","image/png","image/heic","image/webp"]');

/*
 * Applies the phone's queued changes, oldest first, each on its own: one refused change doesn't
 * undo the others. A change is `{ id, table, op: 'upsert'|'delete', row }` with snake_case keys.
 * An upsert inserts the row or updates it by id, so a retried change is harmless; a delete keeps
 * the row with deleted_at set. The same thing made twice (a budget per category, a vote per
 * option) is applied to the row already there and reported as merged.
 * Answers { applied: [id], merged: [{ id, into, row }], rejected: [{ id, reason, code, row }] }, where a
 * rejected change carries the server's current row (null when the caller can't see one).
 */
create or replace function public.sync_push(schema_version int, changes jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  applied jsonb := '[]';
  merged jsonb := '[]';
  rejected jsonb := '[]';
  change jsonb;
  tbl text;
  rec jsonb;
  row_id uuid;
  into_id uuid;
  cols text;
  sets text;
  server_row jsonb;
begin
  perform public.sync_check_version(schema_version);
  if jsonb_typeof(changes) <> 'array' or jsonb_array_length(changes) > 100 then
    raise exception 'sync_push takes an array of at most 100 changes' using errcode = '22023';
  end if;

  for change in select value from jsonb_array_elements(changes) loop
    tbl := change ->> 'table';
    rec := change -> 'row';
    into_id := null;
    begin
      if tbl = 'profiles' then
        update public.profiles set
          display_name = coalesce(left(rec ->> 'display_name', 60), display_name),
          home_currency = coalesce(rec ->> 'home_currency', home_currency),
          upi_id = rec ->> 'upi_id',
          set_up_at = coalesce((rec ->> 'set_up_at')::timestamptz, set_up_at)
        where id = (select auth.uid());
        applied := applied || to_jsonb(change ->> 'id');
        continue;
      end if;
      if not tbl = any (public.sync_tables()) then
        raise exception 'unknown table %', tbl using errcode = '22023';
      end if;

      -- The server sets these; the owner of a new trip or saved place is the caller.
      rec := rec - 'server_seq' - 'updated_by' - 'synced_at' - 'created_by' - 'owner_id';
      if tbl = 'trips' then rec := rec || jsonb_build_object('created_by', (select auth.uid())); end if;
      if tbl = 'saved_places' then rec := rec || jsonb_build_object('owner_id', (select auth.uid())); end if;
      if change ->> 'op' = 'delete' then
        rec := rec || jsonb_build_object('deleted_at',
          coalesce(rec ->> 'deleted_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
      end if;
      row_id := (rec ->> 'id')::uuid;

      if tbl = 'budgets' then
        select b.id into into_id from public.budgets b
        where b.trip_id = (rec ->> 'trip_id')::uuid and b.category = rec ->> 'category' and b.id <> row_id;
      elsif tbl = 'votes' then
        select v.id into into_id from public.votes v
        where v.option_id = (rec ->> 'option_id')::uuid and v.member_id = (rec ->> 'member_id')::uuid
          and v.id <> row_id;
      end if;
      if into_id is not null then
        rec := rec || jsonb_build_object('id', into_id, 'created_at',
          (select to_jsonb(t) ->> 'created_at' from public.budgets t where t.id = into_id
           union all select to_jsonb(t) ->> 'created_at' from public.votes t where t.id = into_id limit 1));
        row_id := into_id;
      end if;

      select string_agg(format('%I', c.column_name), ', ' order by c.ordinal_position),
             string_agg(
               case
                 -- Once a file is stored, an older copy of the row never takes its key away (Plan 108).
                 when tbl = 'attachments' and c.column_name = 'remote_key'
                   then format('%I = coalesce(excluded.%I, %I.%I)', c.column_name, c.column_name, tbl, c.column_name)
                 else format('%I = excluded.%I', c.column_name, c.column_name)
               end, ', ' order by c.ordinal_position)
             filter (where c.column_name not in ('id', 'created_by', 'owner_id', 'created_at'))
        into cols, sets
      from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = tbl and rec ? c.column_name;

      execute format(
        'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) '
        'on conflict (id) do update set %s',
        tbl, cols, cols, tbl, sets)
      using rec;

      if into_id is not null then
        execute format('select to_jsonb(t) from public.%I t where t.id = $1', tbl) into server_row using row_id;
        merged := merged || jsonb_build_object('id', change ->> 'id', 'into', row_id, 'row', server_row);
      else
        applied := applied || to_jsonb(change ->> 'id');
      end if;
    exception when others then
      -- A passing problem (deadlock, lock or serialization failure, the server going down) fails
      -- the whole push, so the phone keeps everything queued and tries again; only a real
      -- refusal (access, validation) is answered per change (final review, Plan 106).
      if left(sqlstate, 2) in ('08', '40', '53', '55', '57', '58') then
        raise;
      end if;
      server_row := null;
      begin
        if tbl = any (public.sync_tables()) then
          execute format('select to_jsonb(t) from public.%I t where t.id = $1', tbl)
            into server_row using (change -> 'row' ->> 'id')::uuid;
        end if;
      exception when others then
        server_row := null;
      end;
      rejected := rejected || jsonb_build_object(
        'id', change ->> 'id', 'reason', sqlerrm, 'code', sqlstate, 'row', server_row);
    end;
  end loop;

  return jsonb_build_object('applied', applied, 'merged', merged, 'rejected', rejected);
end;
$$;

