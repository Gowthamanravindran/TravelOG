-- Plan 108: stored file records, limits, the access check, and remote_key kept.
-- Alice owns a trip with a ticket; Vera views it; Bob is a stranger. Run with: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.dev', '{}', now(), now()),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@test.dev', '{}', now(), now()),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'v@test.dev', '{}', now(), now());

select ok((select relrowsecurity from pg_class where oid = 'public.stored_files'::regclass), 'stored_files has RLS');
select is((select count(*)::int from public.app_config where key in ('files_per_trip','file_max_bytes','files_bytes_per_account','file_types')), 4, 'the file limits are settings');

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.trips (id, created_at, updated_at, title, time_zone) values ('c0000000-0000-0000-0000-000000000001', 'x', 'x', 'Japan', 'Asia/Tokyo');
insert into public.trip_members (id, created_at, updated_at, trip_id, user_id, display_name, role) values
  ('c0000000-0000-0000-0000-0000000000a1', 'x', 'x', 'c0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Alice', 'owner');
insert into public.attachments (id, created_at, updated_at, trip_id, name, mime_type, size_bytes) values
  ('c0000000-0000-0000-0000-0000000000f1', 'x', 'x', 'c0000000-0000-0000-0000-000000000001', 'ticket.pdf', 'application/pdf', 1000);

select is(public.file_access('c0000000-0000-0000-0000-0000000000f1'), 'write', 'the owner may upload');

-- The function records objects with the server's own key; phones can't write the records
reset role;
insert into public.stored_files (trip_id, attachment_id, uploader, object_key, size_bytes, mime_type, state) values
  ('c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000f1', '11111111-1111-1111-1111-111111111111', 'trips/c1/f1/abc', 1000, 'application/pdf', 'stored');
insert into public.trip_members (id, created_at, updated_at, trip_id, user_id, display_name, role) values
  ('c0000000-0000-0000-0000-0000000000a3', 'x', 'x', 'c0000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'Vera', 'viewer');
set local role authenticated;

select is((select count(*)::int from public.stored_files), 1, 'a member reads their trip''s records');
select throws_ok($$ insert into public.stored_files (trip_id, attachment_id, uploader, object_key, size_bytes, mime_type, state)
  values ('c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000f1', '11111111-1111-1111-1111-111111111111', 'trips/x', 1, 'application/pdf', 'stored') $$,
  '42501', null, 'a phone can''t write a record');
update public.stored_files set size_bytes = 1;
reset role;
select is((select size_bytes::int from public.stored_files), 1000, 'nor change one');
set local role authenticated;

-- remote_key is set once the file is stored; a stale copy never takes it away
select is((public.sync_push(1, $j$[{"id": "k1", "table": "attachments", "op": "upsert", "row": {"id": "c0000000-0000-0000-0000-0000000000f1", "created_at": "x", "updated_at": "y", "trip_id": "c0000000-0000-0000-0000-000000000001", "name": "ticket.pdf", "mime_type": "application/pdf", "size_bytes": 1000, "remote_key": "trips/c1/f1/abc"}}]$j$::jsonb)) -> 'applied', '["k1"]'::jsonb, 'the phone sets remote_key');
select is((public.sync_push(1, $j$[{"id": "k2", "table": "attachments", "op": "upsert", "row": {"id": "c0000000-0000-0000-0000-0000000000f1", "created_at": "x", "updated_at": "z", "trip_id": "c0000000-0000-0000-0000-000000000001", "name": "Ticket, renamed", "mime_type": "application/pdf", "size_bytes": 1000, "remote_key": null}}]$j$::jsonb)) -> 'applied', '["k2"]'::jsonb, 'an older copy from another phone still applies');
select is((select remote_key from public.attachments), 'trips/c1/f1/abc', 'but keeps remote_key');
select is((select name from public.attachments), 'Ticket, renamed', 'and its other changes land');

-- Vera views; Bob is a stranger
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
set local request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select is(public.file_access('c0000000-0000-0000-0000-0000000000f1'), 'read', 'a viewer may only download');
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select is(public.file_access('c0000000-0000-0000-0000-0000000000f1'), null, 'a stranger gets nothing');

select * from finish();
rollback;
