-- Plan 108: the helpers only the files function (service role) may call.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.dev', '{}', now(), now());
insert into public.trips (id, created_at, updated_at, title, time_zone, created_by, server_seq) values
  ('d0000000-0000-0000-0000-000000000001', 'x', 'x', 'Japan', 'Asia/Tokyo', '11111111-1111-1111-1111-111111111111', 0);
insert into public.attachments (id, created_at, updated_at, trip_id, name, deleted_at, server_seq) values
  ('d0000000-0000-0000-0000-0000000000f1', 'x', 'x', 'd0000000-0000-0000-0000-000000000001', 'live.pdf', null, 0),
  ('d0000000-0000-0000-0000-0000000000f2', 'x', 'x', 'd0000000-0000-0000-0000-000000000001', 'gone.pdf', '2026-12-01T00:00:00Z', 0);
insert into public.stored_files (trip_id, attachment_id, uploader, object_key, size_bytes, mime_type, state, created_at) values
  ('d0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000f1', '11111111-1111-1111-1111-111111111111', 'k-live', 1000, 'application/pdf', 'stored', now()),
  ('d0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000f2', '11111111-1111-1111-1111-111111111111', 'k-gone', 2000, 'application/pdf', 'stored', now()),
  ('d0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000f1', '11111111-1111-1111-1111-111111111111', 'k-stale', 3000, 'application/pdf', 'pending', now() - interval '2 days'),
  ('d0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000f1', '11111111-1111-1111-1111-111111111111', 'k-old', 4000, 'application/pdf', 'deleted', now());

select is(public.files_usage('d0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  '{"trip_files": 3, "account_bytes": 6000}'::jsonb, 'usage counts stored and pending files, not deleted ones');
select is((select array_agg(object_key order by object_key) from public.files_sweepable(20)),
  array['k-gone', 'k-stale'], 'the sweep finds deleted documents'' files and stale uploads');
insert into public.stored_files (trip_id, attachment_id, uploader, object_key, size_bytes, mime_type, state) values
  ('d0000000-0000-0000-0000-00000000dead', 'd0000000-0000-0000-0000-0000000000f1', '11111111-1111-1111-1111-111111111111', 'k-no-trip', 10, 'application/pdf', 'stored');
select ok('k-no-trip' = any (select object_key from public.files_sweepable(20)), 'a file whose trip no longer exists is swept');
delete from public.stored_files where object_key = 'k-no-trip';

update public.trips set deleted_at = '2026-12-02T00:00:00Z';
select is((select count(*)::int from public.files_sweepable(20)), 3, 'a deleted trip''s files are swept too');

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select throws_ok($$ select public.files_usage('d0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111') $$,
  '42501', null, 'phones can''t call files_usage');
select throws_ok($$ select * from public.files_sweepable(20) $$, '42501', null, 'phones can''t call files_sweepable');
reset role;
select ok(has_function_privilege('service_role', 'public.files_sweepable(int)', 'execute'), 'the files function can');

select * from finish();
rollback;
