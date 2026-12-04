-- Plan 106: the two sync functions (docs/11 §4–5). Both run with the caller's rights (security
-- invoker), so every row goes through the tables' access rules.

-- The synced tables, in the order a pull lists them.
create or replace function public.sync_tables()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['trips','trip_members','plan_variants','itinerary_items','polls','poll_options',
    'votes','budgets','expenses','expense_splits','settlements','bookings','attachments','photos',
    'check_ins','studio_projects','trip_stops','saved_places','checklist_items'];
$$;

create or replace function public.sync_check_version(schema_version int)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  minimum int := coalesce(
    (select (value #>> '{}')::int from public.app_config where key = 'min_sync_schema_version'), 1);
begin
  if schema_version is null or schema_version < minimum then
    raise exception 'sync_version_too_old' using errcode = 'P0001';
  end if;
end;
$$;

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
             string_agg(format('%I = excluded.%I', c.column_name, c.column_name), ', ' order by c.ordinal_position)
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

/*
 * Rows changed after `cursor` (their server_seq), from trips the caller belongs to and their own
 * saved places, oldest change first, at most `page_size` (≤ 500). Deleted rows come back too, so
 * deletes reach every phone. Answers { rows: { <table>: [row] }, profile, next_cursor, has_more }.
 */
create or replace function public.sync_pull(schema_version int, cursor bigint, page_size int default 500)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  size int := least(greatest(coalesce(page_size, 500), 1), 500);
  parts text;
  page jsonb;
  last_seq bigint;
  more boolean;
begin
  perform public.sync_check_version(schema_version);

  select string_agg(
    format('select %L as tbl, t.server_seq, to_jsonb(t) as r from public.%I t where t.server_seq > $1', name, name),
    ' union all ')
  into parts
  from unnest(public.sync_tables()) as name;

  execute format(
    'with changed as (select * from (%s) u order by server_seq limit $2 + 1), '
    'page as (select * from changed order by server_seq limit $2) '
    'select coalesce((select jsonb_object_agg(tbl, rows) from ( '
    '  select tbl, jsonb_agg(r order by server_seq) as rows from page group by tbl) g), ''{}''::jsonb), '
    '(select max(server_seq) from page), (select count(*) > $2 from changed)',
    parts)
  into page, last_seq, more
  using coalesce(cursor, 0), size;

  return jsonb_build_object(
    'rows', page,
    'profile', (select to_jsonb(p) from public.profiles p where p.id = (select auth.uid())),
    'next_cursor', coalesce(last_seq, cursor, 0),
    'has_more', coalesce(more, false));
end;
$$;

revoke execute on function public.sync_push(int, jsonb), public.sync_pull(int, bigint, int) from anon, public;
grant execute on function public.sync_push(int, jsonb), public.sync_pull(int, bigint, int) to authenticated;
