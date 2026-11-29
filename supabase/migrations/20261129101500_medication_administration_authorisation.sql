begin;

create function private.guard_medication_administration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.administered_by is distinct from auth.uid()
     or not exists (
       select 1
       from public.profiles actor
       join public.service_users person on person.organisation_id = actor.organisation_id
       join public.medication_profiles medication on medication.service_user_id = person.id
       where actor.id = auth.uid()
         and actor.is_active is true
         and actor.role in ('manager', 'support')
         and person.id = new.service_user_id
         and person.is_active is true
         and medication.id = new.medication_profile_id
         and medication.active is true
         and private.can_access_service_user(person.id)
         and (
           new.medication_round_id is null or exists (
             select 1 from public.medication_rounds round
             where round.id = new.medication_round_id
               and round.organisation_id = person.organisation_id
               and round.service_user_id = person.id
               and pg_catalog.btrim(round.round_name) = pg_catalog.btrim(new.round)
           )
         )
     ) then
    raise exception 'Medication administration is not authorised' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_medication_administration() from public, anon, authenticated;

create trigger guard_medication_administration_insert
before insert on public.medication_administrations
for each row execute function private.guard_medication_administration();

-- The legacy eMAR form writes these fields directly. Derived engine fields are
-- written by the database function and existing history remains read-only.
revoke insert, update, delete, truncate on public.medication_administrations
  from public, anon, authenticated;
grant insert (service_user_id, medication_profile_id, administered_by, round,
  status, reason, administered_at, administration_date, medication_round_id)
  on public.medication_administrations to authenticated;

-- Retain the installed engine body and its transactional side effects.
alter function public.record_medication_event(uuid, uuid, text, text, text, timestamptz, uuid)
  set schema private;
revoke all on function private.record_medication_event(uuid, uuid, text, text, text, timestamptz, uuid)
  from public, anon, authenticated, service_role;

create function public.record_medication_event(
  p_client_request_id uuid,
  p_medication_profile_id uuid,
  p_round text,
  p_status text,
  p_reason text default null,
  p_event_time timestamptz default now(),
  p_medication_round_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.profiles actor
    join public.service_users person on person.organisation_id = actor.organisation_id
    join public.medication_profiles medication on medication.service_user_id = person.id
    where actor.id = auth.uid()
      and actor.is_active is true
      and actor.role in ('manager', 'support')
      and person.is_active is true
      and medication.id = p_medication_profile_id
      and private.can_access_service_user(person.id)
  ) then
    raise exception 'Medication recording is not authorised' using errcode = '42501';
  end if;

  return private.record_medication_event(
    p_client_request_id, p_medication_profile_id, p_round, p_status,
    p_reason, p_event_time, p_medication_round_id
  );
end;
$$;

revoke all on function public.record_medication_event(uuid, uuid, text, text, text, timestamptz, uuid)
  from public, anon;
grant execute on function public.record_medication_event(uuid, uuid, text, text, text, timestamptz, uuid)
  to authenticated, service_role;

commit;
