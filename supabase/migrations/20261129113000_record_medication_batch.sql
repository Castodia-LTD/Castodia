begin;

-- A selected round succeeds as one transaction, including its timeline and stock effects.
create function public.record_medication_batch(
  p_service_user_id uuid,
  p_event_time timestamptz,
  p_events jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item record;
begin
  if jsonb_typeof(p_events) is distinct from 'array' then
    raise exception 'Medication outcomes must be an array' using errcode = '22023';
  end if;
  if p_event_time is null or jsonb_array_length(p_events) not between 1 and 100 then
    raise exception 'Supply an event time and between 1 and 100 medication outcomes' using errcode = '22023';
  end if;

  for item in
    select * from jsonb_to_recordset(p_events) as outcome(
      request_id uuid, medication_profile_id uuid, round text, status text, reason text
    )
  loop
    if item.request_id is null or item.status is null or not exists (
      select 1 from public.medication_profiles medication
      where medication.id = item.medication_profile_id
        and medication.service_user_id = p_service_user_id
    ) then
      raise exception 'Medication recording is not authorised for this person' using errcode = '42501';
    end if;

    perform public.record_medication_event(
      item.request_id, item.medication_profile_id, item.round, item.status, item.reason, p_event_time
    );
  end loop;
end;
$$;

revoke all on function public.record_medication_batch(uuid, timestamptz, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.record_medication_batch(uuid, timestamptz, jsonb)
  to authenticated;

commit;
