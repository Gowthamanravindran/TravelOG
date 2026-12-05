-- Plan 108: helpers the files function calls with the service role (never phones): what counts
-- against the limits, and which stored objects can go.

create or replace function public.files_usage(trip uuid, usr uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'trip_files', (select count(*) from public.stored_files s
                   where s.trip_id = trip and s.state in ('pending', 'stored')),
    'account_bytes', (select coalesce(sum(s.size_bytes), 0) from public.stored_files s
                      where s.uploader = usr and s.state in ('pending', 'stored')));
$$;

-- Objects nobody needs: their document or trip is deleted, or the upload never finished in a day.
create or replace function public.files_sweepable(lim int)
returns setof public.stored_files
language sql
stable
security invoker
set search_path = ''
as $$
  select s.* from public.stored_files s
  left join public.attachments a on a.id = s.attachment_id
  left join public.trips t on t.id = s.trip_id
  where s.state <> 'deleted'
    and (a.id is null or t.id is null or a.deleted_at is not null or t.deleted_at is not null
         or (s.state = 'pending' and s.created_at < now() - interval '1 day'))
  order by s.created_at
  limit greatest(least(lim, 100), 1);
$$;

revoke execute on function public.files_usage(uuid, uuid), public.files_sweepable(int)
  from public, anon, authenticated;
grant execute on function public.files_usage(uuid, uuid), public.files_sweepable(int)
  to service_role;
