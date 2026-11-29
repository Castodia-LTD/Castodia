-- Run only against the dedicated Castodia test database after migrations.
-- The transaction rolls back every synthetic identity and care record.
begin;

insert into auth.users (id, email) values
 ('a7100000-0000-4000-8000-000000000001', 'medication-manager@example.test');
insert into public.organisations (id, name) values
 ('a7100000-0000-4000-8000-000000000002', 'Medication regression tenant');
insert into public.profiles (id, organisation_id, full_name, role) values
 ('a7100000-0000-4000-8000-000000000001', 'a7100000-0000-4000-8000-000000000002',
  'Medication test manager', 'manager');
insert into public.service_users (id, organisation_id, full_name, house_name) values
 ('a7100000-0000-4000-8000-000000000003', 'a7100000-0000-4000-8000-000000000002',
  'Fictional medication test person', 'Test house');
insert into public.medication_profiles
 (id, service_user_id, medication_name, dose, round, administration_quantity, administration_unit)
values
 ('a7100000-0000-4000-8000-000000000004', 'a7100000-0000-4000-8000-000000000003',
  'Fictional test medication', '1 tablet', 'AM', 1, 'tablet');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a7100000-0000-4000-8000-000000000001', true);
do $$
declare
  first_result jsonb;
  retry_result jsonb;
begin
  first_result := public.record_medication_event(
    'a7100000-0000-4000-8000-000000000005', 'a7100000-0000-4000-8000-000000000004',
    'AM', 'Administered'
  );
  retry_result := public.record_medication_event(
    'a7100000-0000-4000-8000-000000000005', 'a7100000-0000-4000-8000-000000000004',
    'AM', 'Administered'
  );
  if first_result is null or first_result is distinct from retry_result then
    raise exception 'Engine idempotency failed';
  end if;
end
$$;

reset role;
do $$
begin
  if (select count(*) from public.medication_administrations
    where medication_profile_id = 'a7100000-0000-4000-8000-000000000004'
      and resolved_dose_quantity = 1 and status = 'Administered') <> 1 then
    raise exception 'Expected exactly one administration with the resolved dose';
  end if;
  if (select count(*) from public.medication_stock_transactions
    where medication_profile_id = 'a7100000-0000-4000-8000-000000000004'
      and quantity = -1) <> 1 then
    raise exception 'Expected exactly one matching stock movement';
  end if;
  if (select count(*) from public.timeline_entries
    where service_user_id = 'a7100000-0000-4000-8000-000000000003') <> 1 then
    raise exception 'Expected exactly one timeline record';
  end if;
end
$$;

update public.profiles set is_active = false
where id = 'a7100000-0000-4000-8000-000000000001';
set local role authenticated;
do $$
begin
  if exists (select 1 from public.service_users
             where id = 'a7100000-0000-4000-8000-000000000003') then
    raise exception 'Offboarded account retains direct person access';
  end if;
  begin
    perform public.record_medication_event(
      'a7100000-0000-4000-8000-000000000005', 'a7100000-0000-4000-8000-000000000004',
      'AM', 'Administered'
    );
    raise exception 'Offboarded account replayed an engine event';
  exception when insufficient_privilege then
    null;
  end;
end
$$;
rollback;
