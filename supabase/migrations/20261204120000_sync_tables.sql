-- Plan 106: sync. One table per synced phone table (docs/11 §2), the same columns, plus
-- server_seq (the sync cursor, from one sequence), updated_by and synced_at, set by a trigger.
-- Dates and times stay as the phone wrote them (text): the phone compares and sorts them as
-- strings. Access: a trip's members read its rows, owners and editors write them, viewers only
-- read; saved places and profiles are the owner's own. Rows are never hard-deleted through the
-- API: a delete sets deleted_at. Tables generated from packages/db/src/schema.ts.

create sequence public.sync_seq;

-- Stamps every insert and update with the next change number, who changed it, and when.
create or replace function public.sync_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- One writer at a time until commit, so a change number never becomes visible after a higher
  -- one a phone has already pulled past (final review, Plan 106).
  perform pg_advisory_xact_lock(hashtext('triposaur.sync_seq'));
  new.server_seq := nextval('public.sync_seq');
  new.updated_by := auth.uid();
  new.synced_at := now();
  return new;
end;
$$;

-- A trip's creator and a saved place's owner never change.
create or replace function public.keep_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'trips' then
    new.created_by := old.created_by;
  else
    new.owner_id := old.owner_id;
  end if;
  return new;
end;
$$;

-- Tables ---------------------------------------------------------------

create table public.trips (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  title text not null,
  emoji text not null default '🧳',
  destination text,
  destination_place_id text,
  start_date text,
  end_date text,
  time_zone text not null,
  currency text not null default 'INR',
  ended_at text,
  archived_at text,
  created_by uuid not null default auth.uid(),
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.trip_members (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  user_id uuid,
  display_name text not null,
  role text not null default 'editor',
  upi_id uuid,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.plan_variants (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  day_date text not null,
  name text not null,
  author_member_id uuid,
  is_main boolean not null default false,
  sort_order bigint not null default 0,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.itinerary_items (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  variant_id uuid not null,
  type text not null,
  title text not null,
  start_time text,
  duration_min bigint,
  est_cost_minor bigint,
  currency text,
  notes text,
  sort_order bigint not null default 0,
  place_name text,
  address text,
  lat double precision,
  lng double precision,
  poi_id text,
  url text,
  saved_place_id uuid,
  must_do boolean not null default false,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.polls (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  type text not null,
  question text not null,
  style text not null default 'single',
  deadline text,
  locked_option_id uuid,
  locked_at text,
  created_by_member_id uuid,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.poll_options (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  poll_id uuid not null,
  label text not null,
  payload text,
  sort_order bigint not null default 0,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.votes (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  poll_id uuid not null,
  option_id uuid not null,
  member_id uuid not null,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.budgets (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  category text not null,
  amount_minor bigint not null,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.expenses (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  title text not null,
  category text not null,
  amount_minor bigint not null,
  currency text not null,
  trip_amount_minor bigint not null,
  fx_rate text,
  paid_by_member_id uuid not null,
  split_method text not null,
  spent_at text not null,
  booking_id uuid,
  notes text,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.expense_splits (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  expense_id uuid not null,
  member_id uuid not null,
  share_minor bigint not null,
  weight bigint,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.settlements (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  from_member_id uuid not null,
  to_member_id uuid not null,
  amount_minor bigint not null,
  method text not null,
  settled_at text not null,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.bookings (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  type text not null,
  title text not null,
  provider text,
  reference text,
  starts_at text,
  ends_at text,
  cost_minor bigint,
  currency text,
  notes text,
  from_place_id text,
  to_place_id text,
  place_id text,
  address text,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.attachments (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  booking_id uuid,
  name text not null,
  mime_type text,
  size_bytes bigint,
  remote_key text,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.photos (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  added_by_member_id uuid,
  remote_key text,
  width bigint,
  height bigint,
  taken_at text not null,
  day_date text,
  caption text,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.check_ins (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  member_id uuid,
  item_id uuid,
  title text not null,
  at text not null,
  day_date text not null,
  lat double precision,
  lng double precision,
  accuracy_m bigint,
  note text,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.studio_projects (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  title text not null,
  format text not null,
  slides bigint not null,
  doc text not null,
  exported_at text,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.trip_stops (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  kind text not null,
  place_id text,
  to_place_id text,
  start_date text not null,
  end_date text not null,
  label text,
  address text,
  notes text,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.saved_places (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  title text not null,
  type text not null default 'place',
  address text,
  area text,
  country_code text,
  lat double precision,
  lng double precision,
  poi_id text,
  source text not null default 'typed',
  url text,
  source_title text,
  thumb_url text,
  note text,
  owner_id uuid not null default auth.uid(),
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

create table public.checklist_items (
  id uuid primary key,
  created_at text not null,
  updated_at text not null,
  deleted_at text,
  trip_id uuid not null,
  list text not null,
  title text not null,
  section text not null default 'other',
  due_date text,
  remind boolean not null default false,
  note text,
  done_at text,
  sort_order bigint not null default 0,
  check_in_id uuid,
  updated_by uuid,
  server_seq bigint not null,
  synced_at timestamptz not null default now()
);

-- The same thing made twice (Plan 106): one budget per category, one vote per member per option.
alter table public.budgets add constraint budgets_trip_category_key unique (trip_id, category);
alter table public.votes add constraint votes_option_member_key unique (option_id, member_id);

-- Access helpers (security definer, so policies don't recurse through trip_members' own policy),
-- kept in a schema the API doesn't expose, so nobody calls them directly.
create schema if not exists private;
grant usage on schema private to authenticated;
create or replace function private.is_trip_member(trip uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trips t
    where t.id = trip and t.created_by = (select auth.uid())
  ) or exists (
    select 1 from public.trip_members m
    where m.trip_id = trip and m.user_id = (select auth.uid()) and m.deleted_at is null
  );
$$;

create or replace function private.can_write_trip(trip uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trips t
    where t.id = trip and t.created_by = (select auth.uid())
  ) or exists (
    select 1 from public.trip_members m
    where m.trip_id = trip and m.user_id = (select auth.uid()) and m.deleted_at is null
      and m.role in ('owner', 'editor')
  );
$$;

create or replace function private.poll_trip(poll uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select trip_id from public.polls where id = poll $$;

create or replace function private.option_poll(option uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select poll_id from public.poll_options where id = option $$;

create or replace function private.expense_trip(expense uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select trip_id from public.expenses where id = expense $$;

revoke execute on function private.is_trip_member(uuid), private.can_write_trip(uuid),
  private.poll_trip(uuid), private.option_poll(uuid), private.expense_trip(uuid) from anon, public;
grant execute on function private.is_trip_member(uuid), private.can_write_trip(uuid),
  private.poll_trip(uuid), private.option_poll(uuid), private.expense_trip(uuid) to authenticated;

-- Change numbers, RLS on -----------------------------------------------

create trigger trips_sync_stamp before insert or update on public.trips
  for each row execute function public.sync_stamp();
create index trips_server_seq_idx on public.trips (server_seq);
alter table public.trips enable row level security;

create trigger trip_members_sync_stamp before insert or update on public.trip_members
  for each row execute function public.sync_stamp();
create index trip_members_server_seq_idx on public.trip_members (server_seq);
alter table public.trip_members enable row level security;

create trigger plan_variants_sync_stamp before insert or update on public.plan_variants
  for each row execute function public.sync_stamp();
create index plan_variants_server_seq_idx on public.plan_variants (server_seq);
alter table public.plan_variants enable row level security;

create trigger itinerary_items_sync_stamp before insert or update on public.itinerary_items
  for each row execute function public.sync_stamp();
create index itinerary_items_server_seq_idx on public.itinerary_items (server_seq);
alter table public.itinerary_items enable row level security;

create trigger polls_sync_stamp before insert or update on public.polls
  for each row execute function public.sync_stamp();
create index polls_server_seq_idx on public.polls (server_seq);
alter table public.polls enable row level security;

create trigger poll_options_sync_stamp before insert or update on public.poll_options
  for each row execute function public.sync_stamp();
create index poll_options_server_seq_idx on public.poll_options (server_seq);
alter table public.poll_options enable row level security;

create trigger votes_sync_stamp before insert or update on public.votes
  for each row execute function public.sync_stamp();
create index votes_server_seq_idx on public.votes (server_seq);
alter table public.votes enable row level security;

create trigger budgets_sync_stamp before insert or update on public.budgets
  for each row execute function public.sync_stamp();
create index budgets_server_seq_idx on public.budgets (server_seq);
alter table public.budgets enable row level security;

create trigger expenses_sync_stamp before insert or update on public.expenses
  for each row execute function public.sync_stamp();
create index expenses_server_seq_idx on public.expenses (server_seq);
alter table public.expenses enable row level security;

create trigger expense_splits_sync_stamp before insert or update on public.expense_splits
  for each row execute function public.sync_stamp();
create index expense_splits_server_seq_idx on public.expense_splits (server_seq);
alter table public.expense_splits enable row level security;

create trigger settlements_sync_stamp before insert or update on public.settlements
  for each row execute function public.sync_stamp();
create index settlements_server_seq_idx on public.settlements (server_seq);
alter table public.settlements enable row level security;

create trigger bookings_sync_stamp before insert or update on public.bookings
  for each row execute function public.sync_stamp();
create index bookings_server_seq_idx on public.bookings (server_seq);
alter table public.bookings enable row level security;

create trigger attachments_sync_stamp before insert or update on public.attachments
  for each row execute function public.sync_stamp();
create index attachments_server_seq_idx on public.attachments (server_seq);
alter table public.attachments enable row level security;

create trigger photos_sync_stamp before insert or update on public.photos
  for each row execute function public.sync_stamp();
create index photos_server_seq_idx on public.photos (server_seq);
alter table public.photos enable row level security;

create trigger check_ins_sync_stamp before insert or update on public.check_ins
  for each row execute function public.sync_stamp();
create index check_ins_server_seq_idx on public.check_ins (server_seq);
alter table public.check_ins enable row level security;

create trigger studio_projects_sync_stamp before insert or update on public.studio_projects
  for each row execute function public.sync_stamp();
create index studio_projects_server_seq_idx on public.studio_projects (server_seq);
alter table public.studio_projects enable row level security;

create trigger trip_stops_sync_stamp before insert or update on public.trip_stops
  for each row execute function public.sync_stamp();
create index trip_stops_server_seq_idx on public.trip_stops (server_seq);
alter table public.trip_stops enable row level security;

create trigger saved_places_sync_stamp before insert or update on public.saved_places
  for each row execute function public.sync_stamp();
create index saved_places_server_seq_idx on public.saved_places (server_seq);
alter table public.saved_places enable row level security;

create trigger checklist_items_sync_stamp before insert or update on public.checklist_items
  for each row execute function public.sync_stamp();
create index checklist_items_server_seq_idx on public.checklist_items (server_seq);
alter table public.checklist_items enable row level security;

-- Until invites exist (piece 3), a member row may carry only the caller's own account or none
-- (people added by name). Otherwise anyone could push their trip onto another account's phones.
create or replace function public.trip_members_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and new.user_id is not null
     and new.user_id is distinct from (select auth.uid())
     and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id) then
    raise exception 'a member row can only carry your own account' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger trip_members_guard before insert or update on public.trip_members
  for each row execute function public.trip_members_guard();

create trigger trips_keep_owner before update on public.trips
  for each row execute function public.keep_owner();
create trigger saved_places_keep_owner before update on public.saved_places
  for each row execute function public.keep_owner();

-- Policies and their indexes ------------------------------------------

-- The creator is checked directly too: an insert-or-update checks the new row against this
-- policy before the trip exists for is_trip_member() to find.
create policy "Members read their trips" on public.trips for select to authenticated
  using (created_by = (select auth.uid()) or private.is_trip_member(id));
create policy "Anyone signed in creates their own trips" on public.trips for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy "Owners and editors change trips" on public.trips for update to authenticated
  using (private.can_write_trip(id)) with check (private.can_write_trip(id));
create index trips_created_by_idx on public.trips (created_by);

create policy "Members read plan_variants" on public.plan_variants for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add plan_variants" on public.plan_variants for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change plan_variants" on public.plan_variants for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index plan_variants_trip_idx on public.plan_variants (trip_id);

create policy "Members read itinerary_items" on public.itinerary_items for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add itinerary_items" on public.itinerary_items for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change itinerary_items" on public.itinerary_items for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index itinerary_items_trip_idx on public.itinerary_items (trip_id);

create policy "Members read polls" on public.polls for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add polls" on public.polls for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change polls" on public.polls for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index polls_trip_idx on public.polls (trip_id);

create policy "Members read budgets" on public.budgets for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add budgets" on public.budgets for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change budgets" on public.budgets for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index budgets_trip_idx on public.budgets (trip_id);

create policy "Members read expenses" on public.expenses for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add expenses" on public.expenses for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change expenses" on public.expenses for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index expenses_trip_idx on public.expenses (trip_id);

create policy "Members read settlements" on public.settlements for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add settlements" on public.settlements for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change settlements" on public.settlements for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index settlements_trip_idx on public.settlements (trip_id);

create policy "Members read bookings" on public.bookings for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add bookings" on public.bookings for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change bookings" on public.bookings for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index bookings_trip_idx on public.bookings (trip_id);

create policy "Members read attachments" on public.attachments for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add attachments" on public.attachments for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change attachments" on public.attachments for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index attachments_trip_idx on public.attachments (trip_id);

create policy "Members read photos" on public.photos for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add photos" on public.photos for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change photos" on public.photos for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index photos_trip_idx on public.photos (trip_id);

create policy "Members read check_ins" on public.check_ins for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add check_ins" on public.check_ins for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change check_ins" on public.check_ins for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index check_ins_trip_idx on public.check_ins (trip_id);

create policy "Members read studio_projects" on public.studio_projects for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add studio_projects" on public.studio_projects for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change studio_projects" on public.studio_projects for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index studio_projects_trip_idx on public.studio_projects (trip_id);

create policy "Members read trip_stops" on public.trip_stops for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add trip_stops" on public.trip_stops for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change trip_stops" on public.trip_stops for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index trip_stops_trip_idx on public.trip_stops (trip_id);

create policy "Members read checklist_items" on public.checklist_items for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add checklist_items" on public.checklist_items for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change checklist_items" on public.checklist_items for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index checklist_items_trip_idx on public.checklist_items (trip_id);

create policy "Members read trip_members" on public.trip_members for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owners and editors add trip_members" on public.trip_members for insert to authenticated
  with check (private.can_write_trip(trip_id));
create policy "Owners and editors change trip_members" on public.trip_members for update to authenticated
  using (private.can_write_trip(trip_id)) with check (private.can_write_trip(trip_id));
create index trip_members_trip_idx on public.trip_members (trip_id);

create index trip_members_user_idx on public.trip_members (user_id, trip_id);

create policy "Members read poll_options" on public.poll_options for select to authenticated
  using (private.is_trip_member(private.poll_trip(poll_id)));
create policy "Owners and editors add poll_options" on public.poll_options for insert to authenticated
  with check (private.can_write_trip(private.poll_trip(poll_id)));
create policy "Owners and editors change poll_options" on public.poll_options for update to authenticated
  using (private.can_write_trip(private.poll_trip(poll_id))) with check (private.can_write_trip(private.poll_trip(poll_id)));
create index poll_options_poll_id_idx on public.poll_options (poll_id);

create policy "Members read votes" on public.votes for select to authenticated
  using (private.is_trip_member(private.poll_trip(poll_id)));
-- The option must be one of the vote's own poll (final review: a vote planted under another
-- poll would otherwise block that member's real vote through the unique key).
create policy "Owners and editors add votes" on public.votes for insert to authenticated
  with check (private.can_write_trip(private.poll_trip(poll_id)) and private.option_poll(option_id) = poll_id);
create policy "Owners and editors change votes" on public.votes for update to authenticated
  using (private.can_write_trip(private.poll_trip(poll_id)))
  with check (private.can_write_trip(private.poll_trip(poll_id)) and private.option_poll(option_id) = poll_id);
create index votes_poll_id_idx on public.votes (poll_id);

create policy "Members read expense_splits" on public.expense_splits for select to authenticated
  using (private.is_trip_member(private.expense_trip(expense_id)));
create policy "Owners and editors add expense_splits" on public.expense_splits for insert to authenticated
  with check (private.can_write_trip(private.expense_trip(expense_id)));
create policy "Owners and editors change expense_splits" on public.expense_splits for update to authenticated
  using (private.can_write_trip(private.expense_trip(expense_id))) with check (private.can_write_trip(private.expense_trip(expense_id)));
create index expense_splits_expense_id_idx on public.expense_splits (expense_id);

create policy "Owners read their saved places" on public.saved_places for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owners add saved places" on public.saved_places for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owners change saved places" on public.saved_places for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create index saved_places_owner_idx on public.saved_places (owner_id);

-- Profile fields that sync (Plan 106): UPI (owner-only, like the whole row) and when Welcome was done.
alter table public.profiles add column upi_id text check (char_length(upi_id) <= 100);
alter table public.profiles add column set_up_at timestamptz;

-- The oldest phone sync format the server still accepts (docs/12).
insert into public.app_config (key, value) values ('min_sync_schema_version', '1');
