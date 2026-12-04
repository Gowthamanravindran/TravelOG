-- Plan 106: the synced tables' access rules. Alice owns a trip, Vera is in it as a viewer, Bob
-- is a stranger. Run with: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(35);

-- RLS is on for every synced table
select ok((select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t || ' has RLS')
from unnest(array['trips','trip_members','plan_variants','itinerary_items','polls','poll_options',
  'votes','budgets','expenses','expense_splits','settlements','bookings','attachments','photos',
  'check_ins','studio_projects','trip_stops','saved_places','checklist_items']) as t;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.dev', '{"full_name":"Alice"}', now(), now()),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@test.dev', '{"full_name":"Bob"}', now(), now()),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'v@test.dev', '{"full_name":"Vera"}', now(), now());

-- Alice makes a trip, her own member row, Vera as a viewer, and an expense
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

select lives_ok($$ insert into public.trips (id, created_at, updated_at, title, time_zone)
  values ('aaaaaaaa-0000-0000-0000-000000000001', '2026-12-04T10:00:00.000Z', '2026-12-04T10:00:00.000Z', 'Japan', 'Asia/Tokyo') $$,
  'anyone signed in can create their own trip');
select lives_ok($$ insert into public.trip_members (id, created_at, updated_at, trip_id, user_id, display_name, role) values
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'x', 'x', 'aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Alice', 'owner') $$,
  'the trip''s creator adds their own member row');
-- Vera joins as a viewer the way invites will add her: by the server, not by Alice's phone.
reset role;
insert into public.trip_members (id, created_at, updated_at, trip_id, user_id, display_name, role) values
  ('aaaaaaaa-0000-0000-0000-0000000000a3', 'x', 'x', 'aaaaaaaa-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'Vera', 'viewer');
set local role authenticated;
select lives_ok($$ insert into public.expenses (id, created_at, updated_at, trip_id, title, category, amount_minor, currency, trip_amount_minor, paid_by_member_id, split_method, spent_at)
  values ('aaaaaaaa-0000-0000-0000-0000000000e1', 'x', 'x', 'aaaaaaaa-0000-0000-0000-000000000001', 'Ramen', 'food', 120000, 'JPY', 70000, 'aaaaaaaa-0000-0000-0000-0000000000a1', 'equal', '2026-12-10T03:00:00.000Z') $$,
  'an owner adds an expense');
select is((select created_by from public.trips), '11111111-1111-1111-1111-111111111111'::uuid, 'the creator is the caller');
select is((select updated_by from public.expenses), '11111111-1111-1111-1111-111111111111'::uuid, 'updated_by is the caller');

select throws_ok($$ insert into public.trips (id, created_at, updated_at, title, time_zone, created_by)
  values ('aaaaaaaa-0000-0000-0000-000000000009', 'x', 'x', 'Fake', 'UTC', '22222222-2222-2222-2222-222222222222') $$,
  '42501', null, 'nobody creates a trip in someone else''s name');

-- server_seq rises on every change; the creator never changes
create temp table seq_before as select server_seq from public.expenses;
update public.expenses set title = 'Ramen, Ichiran';
select ok((select e.server_seq > b.server_seq from public.expenses e, seq_before b), 'server_seq rises on update');
update public.trips set created_by = '22222222-2222-2222-2222-222222222222';
select is((select created_by from public.trips), '11111111-1111-1111-1111-111111111111'::uuid, 'the creator never changes');

insert into public.saved_places (id, created_at, updated_at, title) values
  ('aaaaaaaa-0000-0000-0000-0000000000f1', 'x', 'x', 'Fushimi Inari');

-- Bob, a stranger
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select is((select count(*) from public.trips)::int, 0, 'a stranger sees no trip');
select is((select count(*) from public.expenses)::int, 0, 'a stranger sees no expense');
select is((select count(*) from public.saved_places)::int, 0, 'a stranger sees no saved place');
select throws_ok($$ insert into public.expenses (id, created_at, updated_at, trip_id, title, category, amount_minor, currency, trip_amount_minor, paid_by_member_id, split_method, spent_at)
  values ('aaaaaaaa-0000-0000-0000-0000000000e2', 'x', 'x', 'aaaaaaaa-0000-0000-0000-000000000001', 'Sneaky', 'food', 1, 'JPY', 1, 'aaaaaaaa-0000-0000-0000-0000000000a1', 'equal', 'x') $$,
  '42501', null, 'a stranger can''t add to the trip');

-- Vera, a viewer
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
set local request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select is((select count(*) from public.trips)::int, 1, 'a viewer sees the trip');
select is((select count(*) from public.expenses)::int, 1, 'a viewer sees its expenses');
select throws_ok($$ insert into public.budgets (id, created_at, updated_at, trip_id, category, amount_minor)
  values ('aaaaaaaa-0000-0000-0000-0000000000b1', 'x', 'x', 'aaaaaaaa-0000-0000-0000-000000000001', 'food', 1) $$,
  '42501', null, 'a viewer can''t add');
update public.expenses set title = 'Changed by a viewer';
reset role;
select is((select title from public.expenses), 'Ramen, Ichiran', 'a viewer can''t change');

select * from finish();
rollback;
