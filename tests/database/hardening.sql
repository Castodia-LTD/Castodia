-- Run with psql -X -v ON_ERROR_STOP=1 -f tests/database/hardening.sql
-- This fixture requires a fresh, disposable PostgreSQL database without Supabase schemas.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create schema storage;
create schema private;

create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select current_setting('request.jwt.claim.role', true)
$$;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select string_to_array(name, '/')
$$;

create table public.profiles (
  id uuid primary key, organisation_id uuid, role text, is_active boolean,
  email text, first_name text, full_name text, photo_url text, surname text, updated_at timestamptz
);
alter table public.profiles enable row level security;
create policy fixture_profiles on public.profiles for all to authenticated
using (true) with check (true);
create table public.family_users (auth_user_id uuid, service_user_id uuid, is_active boolean);
grant select, insert, update on public.profiles to authenticated;
grant select on public.family_users to authenticated;
grant usage on schema auth to authenticated;
create table public.service_users (id uuid primary key, organisation_id uuid, is_active boolean);
grant select on public.service_users to authenticated;
alter table public.service_users enable row level security;
create policy fixture_people on public.service_users for select to authenticated using (true);
create table public.staff_service_user_access (staff_id uuid, service_user_id uuid);
create table public.medication_profiles (id uuid primary key, service_user_id uuid, active boolean);
create table public.medication_rounds (id uuid primary key, organisation_id uuid, service_user_id uuid, round_name text);
create table public.medication_administrations (
  service_user_id uuid not null,
  medication_profile_id uuid not null,
  administered_by uuid not null,
  round text not null,
  medication_round_id uuid,
  status text, reason text, administered_at timestamptz, administration_date date,
  engine_event_id uuid
);
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema storage, private to authenticated;
grant usage on schema storage to anon;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.objects to anon;
grant insert on public.medication_administrations to authenticated;

create function private.can_access_service_user(person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    join public.service_users s on s.organisation_id = p.organisation_id
    where p.id = auth.uid() and s.id = person and (
      p.role = 'manager' or exists (
        select 1 from public.staff_service_user_access a
        where a.staff_id = p.id and a.service_user_id = s.id
      )
    )
  )
$$;

-- Fixture engine. The migration must preserve its implementation and invoke it under the guard.
create function public.record_medication_event(uuid, uuid, text, text, text, timestamptz, uuid)
returns jsonb language sql as $$ select jsonb_build_object('fixture_engine', true) $$;

\ir ../../supabase/migrations/20261129100500_version_profile_and_service_photo_guards.sql
\ir ../../supabase/migrations/20261129101500_medication_administration_authorisation.sql
\ir ../../supabase/migrations/20261129103000_private_staff_photos.sql
\ir ../../supabase/migrations/20261129110000_block_inactive_professional_data_access.sql

begin;

insert into profiles (id, organisation_id, role, is_active) values
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','manager',true),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','support',true),
 ('00000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','manager',true),
 ('00000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','manager',false),
 ('00000000-0000-0000-0000-000000000005',null,'castodia_owner',true),
 ('00000000-0000-0000-0000-000000000006',null,'castodia_admin',true);
insert into service_users values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',true),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',true),
 ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002',true);
insert into staff_service_user_access values
 ('00000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001');
insert into medication_profiles values
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',true),
 ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002',true);
insert into medication_rounds values
 ('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','AM'),
 ('40000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','AM');
insert into storage.objects values
 ('staff-photos','00000000-0000-0000-0000-000000000001/profile-test.jpg'),
 ('staff-photos','00000000-0000-0000-0000-000000000003/profile-test.jpg'),
 ('staff-photos','00000000-0000-0000-0000-000000000006/profile-test.jpg');

create function pg_temp.expect_denied(statement text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected insufficient privilege';
exception when insufficient_privilege then
  return;
end;
$$;

create function pg_temp.medication(person integer, medication integer, actor integer, medication_round integer)
returns void language sql as $$
  insert into public.medication_administrations
    (service_user_id, medication_profile_id, administered_by, round, medication_round_id)
  values (('20000000-0000-0000-0000-00000000000' || person)::uuid,
          ('30000000-0000-0000-0000-00000000000' || medication)::uuid,
          ('00000000-0000-0000-0000-00000000000' || actor)::uuid, 'AM',
          ('40000000-0000-0000-0000-00000000000' || medication_round)::uuid);
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select pg_temp.medication(1,1,1,1);
select pg_temp.expect_denied($q$update public.profiles set role = 'castodia_owner' where id = '00000000-0000-0000-0000-000000000001'$q$);
select pg_temp.expect_denied($q$insert into public.profiles (id, role) values ('00000000-0000-0000-0000-000000000011','castodia_owner')$q$);
update public.profiles set full_name = 'Fixture manager' where id = '00000000-0000-0000-0000-000000000001';
select pg_temp.expect_denied('select pg_temp.medication(1,2,1,1)');
select pg_temp.expect_denied('select pg_temp.medication(1,1,1,2)');
select pg_temp.expect_denied('select pg_temp.medication(1,1,2,1)');
select pg_temp.expect_denied('insert into public.medication_administrations (engine_event_id) values (null)');
do $$
begin
  if (select count(*) from storage.objects) <> 1 then
    raise exception 'Manager photo visibility is incorrect';
  end if;
  if (select public.record_medication_event(null,'30000000-0000-0000-0000-000000000001','AM','Administered')) <> '{"fixture_engine":true}'::jsonb then
    raise exception 'Medication wrapper did not call engine';
  end if;
end;
$$;
insert into storage.objects values ('staff-photos','00000000-0000-0000-0000-000000000001/profile-replacement.jpg');
delete from storage.objects where name like '%profile-replacement.jpg';
select pg_temp.expect_denied($q$insert into storage.objects values ('staff-photos','00000000-0000-0000-0000-000000000003/profile-forbidden.jpg')$q$);

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
select pg_temp.medication(1,1,2,1);
select pg_temp.expect_denied('select pg_temp.medication(2,2,2,2)');
select pg_temp.expect_denied($q$insert into storage.objects values ('staff-photos','00000000-0000-0000-0000-000000000002/profile-forbidden.jpg')$q$);

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select pg_temp.expect_denied('select pg_temp.medication(1,1,3,1)');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
select pg_temp.expect_denied('select pg_temp.medication(1,1,4,1)');
select pg_temp.expect_denied($q$select public.record_medication_event(null,'30000000-0000-0000-0000-000000000001','AM','Administered')$q$);
do $$ begin
  if exists (select 1 from storage.objects) then raise exception 'Inactive staff photo access'; end if;
  if exists (select 1 from public.service_users) then raise exception 'Inactive staff direct care data access'; end if;
  if exists (select 1 from public.profiles) then raise exception 'Inactive staff direct profile access'; end if;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',true);
do $$ begin
  if (select count(*) from storage.objects) <> 1 then raise exception 'Platform photo visibility is incorrect'; end if;
end $$;
insert into storage.objects values ('staff-photos','00000000-0000-0000-0000-000000000006/profile-platform.jpg');

set local role anon;
do $$ begin
  if exists (select 1 from storage.objects) then raise exception 'Anonymous staff photo access'; end if;
end $$;
reset role;
insert into storage.objects values
 ('service-user-photos','20000000-0000-0000-0000-000000000001/profile-test.jpg');
insert into public.family_users values
 ('00000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000009',true);
do $$ begin
  if (select count(*) from storage.objects) <> 1 then raise exception 'Linked family photo visibility is incorrect'; end if;
end $$;
reset role;
do $$ begin
  if (select public from storage.buckets where id = 'staff-photos') is distinct from false then
    raise exception 'Staff bucket is not private';
  end if;
end $$;
rollback;
