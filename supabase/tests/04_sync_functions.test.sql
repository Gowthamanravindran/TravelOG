-- Plan 106: sync_push and sync_pull. Alice owns a trip, Vera views it, Bob is a stranger.
-- Run with: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.dev', '{"full_name":"Alice"}', now(), now()),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@test.dev', '{"full_name":"Bob"}', now(), now()),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'v@test.dev', '{"full_name":"Vera"}', now(), now());

create temp table batch as select $j$[
  {"id": "c1", "table": "trips", "op": "upsert", "row": {"id": "aaaaaaaa-0000-0000-0000-000000000001", "created_at": "2026-12-04T10:00:00.000Z", "updated_at": "2026-12-04T10:00:00.000Z", "deleted_at": null, "title": "Japan", "emoji": "🗾", "destination": "Japan", "destination_place_id": "ctry:JP", "start_date": "2026-12-10", "end_date": "2026-12-14", "time_zone": "Asia/Tokyo", "currency": "JPY", "ended_at": null, "archived_at": null}},
  {"id": "c2", "table": "trip_members", "op": "upsert", "row": {"id": "aaaaaaaa-0000-0000-0000-0000000000a1", "created_at": "x", "updated_at": "x", "trip_id": "aaaaaaaa-0000-0000-0000-000000000001", "user_id": "11111111-1111-1111-1111-111111111111", "display_name": "Alice", "role": "owner", "upi_id": null}},
  {"id": "c3", "table": "trip_members", "op": "upsert", "row": {"id": "aaaaaaaa-0000-0000-0000-0000000000a3", "created_at": "x", "updated_at": "x", "trip_id": "aaaaaaaa-0000-0000-0000-000000000001", "user_id": null, "display_name": "Vera", "role": "viewer"}},
  {"id": "c4", "table": "expenses", "op": "upsert", "row": {"id": "aaaaaaaa-0000-0000-0000-0000000000e1", "created_at": "x", "updated_at": "x", "trip_id": "aaaaaaaa-0000-0000-0000-000000000001", "title": "Ramen", "category": "food", "amount_minor": 120000, "currency": "JPY", "trip_amount_minor": 70000, "paid_by_member_id": "aaaaaaaa-0000-0000-0000-0000000000a1", "split_method": "equal", "spent_at": "2026-12-10T03:00:00.000Z"}},
  {"id": "c5", "table": "budgets", "op": "upsert", "row": {"id": "aaaaaaaa-0000-0000-0000-0000000000b1", "created_at": "x", "updated_at": "x", "trip_id": "aaaaaaaa-0000-0000-0000-000000000001", "category": "food", "amount_minor": 500000}}
]$j$::jsonb as changes;
grant select on batch to authenticated;

-- Alice
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

create temp table answers (n int, a jsonb);
insert into answers select 1, public.sync_push(1, (select changes from batch));
select is((select a -> 'applied' from answers where n = 1), '["c1","c2","c3","c4","c5"]'::jsonb, 'a trip, its members, an expense and a budget apply in order');
select is((select count(*) from public.expenses)::int, 1, 'the expense is on the server');

-- The same batch again (a retry after a dropped answer) is harmless
insert into answers select 2, public.sync_push(1, (select changes from batch));
select is((select jsonb_array_length(a -> 'applied') from answers where n = 2), 5, 'a retried batch applies again');
select is((select count(*) from public.trip_members)::int, 2, 'and adds nothing twice');

-- A second budget for the same category (made on another phone) merges into the first
insert into answers select 3, public.sync_push(1, $j$[{"id": "c6", "table": "budgets", "op": "upsert", "row": {"id": "aaaaaaaa-0000-0000-0000-0000000000b2", "created_at": "x", "updated_at": "x", "trip_id": "aaaaaaaa-0000-0000-0000-000000000001", "category": "food", "amount_minor": 600000}}]$j$::jsonb);
select is((select a -> 'merged' -> 0 ->> 'into' from answers where n = 3), 'aaaaaaaa-0000-0000-0000-0000000000b1', 'a second budget for one category is merged');
select is((select a -> 'merged' -> 0 -> 'row' ->> 'amount_minor' from answers where n = 3), '600000', 'with the newer amount');
select is((select count(*) from public.budgets)::int, 1, 'one budget per category stays');

-- A delete is soft
insert into answers select 4, public.sync_push(1, $j$[{"id": "c7", "table": "expenses", "op": "delete", "row": {"id": "aaaaaaaa-0000-0000-0000-0000000000e1", "created_at": "x", "updated_at": "y", "deleted_at": "2026-12-11T00:00:00.000Z", "trip_id": "aaaaaaaa-0000-0000-0000-000000000001", "title": "Ramen", "category": "food", "amount_minor": 120000, "currency": "JPY", "trip_amount_minor": 70000, "paid_by_member_id": "aaaaaaaa-0000-0000-0000-0000000000a1", "split_method": "equal", "spent_at": "2026-12-10T03:00:00.000Z"}}]$j$::jsonb);
select is((select deleted_at from public.expenses), '2026-12-11T00:00:00.000Z', 'a delete sets deleted_at and keeps the row');

-- The profile
insert into answers select 5, public.sync_push(1, $j$[{"id": "c8", "table": "profiles", "op": "upsert", "row": {"display_name": "Alice R", "home_currency": "JPY", "upi_id": "alice@upi", "set_up_at": "2026-12-04T10:00:00.000Z"}}]$j$::jsonb);
select is((select a -> 'applied' from answers where n = 5), '["c8"]'::jsonb, 'the profile change applies');

-- Pull: everything after cursor 0, in order, in pages
insert into answers select 10, public.sync_pull(1, 0, 2);
select is((select (a ->> 'has_more')::boolean from answers where n = 10), true, 'a small page says there is more');
select is((select jsonb_array_length(a -> 'rows' -> 'trips') from answers where n = 10), 1, 'the first page starts with the trip');
insert into answers select 11, public.sync_pull(1, (select (a ->> 'next_cursor')::bigint from answers where n = 10), 500);
select is((select (a ->> 'has_more')::boolean from answers where n = 11), false, 'the next page is the last');
select ok((select (b.a ->> 'next_cursor')::bigint > (p.a ->> 'next_cursor')::bigint from answers b, answers p where b.n = 11 and p.n = 10), 'the cursor moves on');
select is((select a -> 'profile' ->> 'upi_id' from answers where n = 11), 'alice@upi', 'the pull carries the profile');
select is((select a -> 'rows' -> 'expenses' -> 0 ->> 'deleted_at' from answers where n = 11), '2026-12-11T00:00:00.000Z', 'deleted rows come back so deletes sync');

-- Bob, a stranger
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into answers select 20, public.sync_pull(1, 0, 500);
select is((select a -> 'rows' from answers where n = 20), '{}'::jsonb, 'a stranger pulls nothing of Alice''s');
insert into answers select 21, public.sync_push(1, $j$[{"id": "c9", "table": "expenses", "op": "upsert", "row": {"id": "aaaaaaaa-0000-0000-0000-0000000000e1", "created_at": "x", "updated_at": "z", "trip_id": "aaaaaaaa-0000-0000-0000-000000000001", "title": "Hacked", "category": "food", "amount_minor": 1, "currency": "JPY", "trip_amount_minor": 1, "paid_by_member_id": "aaaaaaaa-0000-0000-0000-0000000000a1", "split_method": "equal", "spent_at": "x"}}]$j$::jsonb);
select is((select a -> 'rejected' -> 0 ->> 'id' from answers where n = 21), 'c9', 'a stranger''s change is rejected');
select is((select a -> 'rejected' -> 0 -> 'row' from answers where n = 21), 'null'::jsonb, 'with no row, since they can''t see it');

-- Vera, a viewer: her row gets her account the way invites will (by the server)
reset role;
update public.trip_members set user_id = '33333333-3333-3333-3333-333333333333' where id = 'aaaaaaaa-0000-0000-0000-0000000000a3';
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
set local request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into answers select 30, public.sync_push(1, $j$[{"id": "c10", "table": "trips", "op": "upsert", "row": {"id": "aaaaaaaa-0000-0000-0000-000000000001", "created_at": "x", "updated_at": "z", "title": "Renamed by a viewer", "emoji": "🗾", "time_zone": "Asia/Tokyo", "currency": "JPY"}}]$j$::jsonb);
select is((select a -> 'rejected' -> 0 -> 'row' ->> 'title' from answers where n = 30), 'Japan', 'a viewer''s change is rejected with the server''s row');
reset role;
select is((select title from public.trips), 'Japan', 'and nothing is written');

-- Old phones are told to update
set local role authenticated;
select throws_ok($$ select public.sync_pull(0, 0, 10) $$, 'P0001', 'sync_version_too_old', 'an old pull is refused');
select throws_ok($$ select public.sync_push(0, '[]'::jsonb) $$, 'P0001', 'sync_version_too_old', 'an old push is refused');

select * from finish();
rollback;
