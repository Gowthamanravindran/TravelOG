-- Plan 106 review fixes: the holes found in the final review stay closed.
-- Alice owns a trip with a poll; Vera views it; Bob is a stranger. Run with: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.dev', '{}', now(), now()),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@test.dev', '{}', now(), now()),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'v@test.dev', '{}', now(), now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.trips (id, created_at, updated_at, title, time_zone) values ('a0000000-0000-0000-0000-000000000001', 'x', 'x', 'Japan', 'Asia/Tokyo');
insert into public.trip_members (id, created_at, updated_at, trip_id, user_id, display_name, role) values
  ('a0000000-0000-0000-0000-0000000000a1', 'x', 'x', 'a0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Alice', 'owner');
insert into public.polls (id, created_at, updated_at, trip_id, type, question) values ('a0000000-0000-0000-0000-0000000000c1', 'x', 'x', 'a0000000-0000-0000-0000-000000000001', 'custom', 'Ramen?');
insert into public.poll_options (id, created_at, updated_at, poll_id, label) values ('a0000000-0000-0000-0000-0000000000d1', 'x', 'x', 'a0000000-0000-0000-0000-0000000000c1', 'Yes');

-- The trip's creator can't put another account on their trip (invites come later)
select throws_ok($$ insert into public.trip_members (id, created_at, updated_at, trip_id, user_id, display_name, role)
  values ('a0000000-0000-0000-0000-0000000000f9', 'x', 'x', 'a0000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Bob', 'owner') $$,
  '42501', null, 'nobody adds another account to their trip');
select throws_ok($$ update public.trip_members set user_id = '22222222-2222-2222-2222-222222222222' where id = 'a0000000-0000-0000-0000-0000000000a1' $$,
  '42501', null, 'nobody moves a member row onto another account');
select lives_ok($$ insert into public.trip_members (id, created_at, updated_at, trip_id, user_id, display_name, role)
  values ('a0000000-0000-0000-0000-0000000000f1', 'x', 'x', 'a0000000-0000-0000-0000-000000000001', null, 'Riya', 'editor') $$,
  'people added by name only are fine');

-- Every change takes the sync lock, so change numbers commit in order (no skipped rows)
select ok((select count(*) > 0 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()), 'writes take the sync lock until commit');

-- The access helpers aren't callable through the API
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('is_trip_member','can_write_trip','poll_trip','expense_trip')), 'access helpers live outside the API schema');

-- Vera (a viewer of Alice's trip) runs her own trip and poll
reset role;
insert into public.trip_members (id, created_at, updated_at, trip_id, user_id, display_name, role, server_seq) values
  ('a0000000-0000-0000-0000-0000000000a3', 'x', 'x', 'a0000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'Vera', 'viewer', 0);
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
set local request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into public.trips (id, created_at, updated_at, title, time_zone) values ('b0000000-0000-0000-0000-000000000001', 'x', 'x', 'Vera''s', 'UTC');
insert into public.polls (id, created_at, updated_at, trip_id, type, question) values ('b0000000-0000-0000-0000-0000000000c1', 'x', 'x', 'b0000000-0000-0000-0000-000000000001', 'custom', 'Mine');

-- A vote under her own poll for Alice's option is refused (it would block Alice's vote for good)
select throws_ok($$ insert into public.votes (id, created_at, updated_at, poll_id, option_id, member_id)
  values ('b0000000-0000-0000-0000-0000000000e1', 'x', 'x', 'b0000000-0000-0000-0000-0000000000c1', 'a0000000-0000-0000-0000-0000000000d1', 'a0000000-0000-0000-0000-0000000000a1') $$,
  '42501', null, 'a vote must be for an option of its own poll');

-- So Alice's own vote still goes in
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select lives_ok($$ insert into public.votes (id, created_at, updated_at, poll_id, option_id, member_id)
  values ('a0000000-0000-0000-0000-0000000000e1', 'x', 'x', 'a0000000-0000-0000-0000-0000000000c1', 'a0000000-0000-0000-0000-0000000000d1', 'a0000000-0000-0000-0000-0000000000a1') $$,
  'Alice votes');

-- A refusal says why in a code the phone can act on
select is((public.sync_push(1, $j$[{"id": "c1", "table": "budgets", "op": "upsert", "row": {"id": "b0000000-0000-0000-0000-0000000000bb", "created_at": "x", "updated_at": "x", "trip_id": "b0000000-0000-0000-0000-000000000001", "category": "food", "amount_minor": 1}}]$j$::jsonb)) -> 'rejected' -> 0 ->> 'code', '42501', 'a refusal carries its code');

select * from finish();
rollback;
