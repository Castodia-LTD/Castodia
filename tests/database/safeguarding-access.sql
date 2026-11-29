-- Run on dedicated staging only. All fictional data is rolled back.
begin;

insert into auth.users (id, email) values
 ('a7200000-0000-4000-8000-000000000001', 'safeguarding-manager@example.test'),
 ('a7200000-0000-4000-8000-000000000002', 'safeguarding-support@example.test'),
 ('a7200000-0000-4000-8000-000000000003', 'safeguarding-other@example.test');
insert into public.organisations (id, name) values
 ('a7200000-0000-4000-8000-000000000004', 'Fictional safeguarding tenant A'),
 ('a7200000-0000-4000-8000-000000000005', 'Fictional safeguarding tenant B');
insert into public.profiles (id, organisation_id, full_name, role) values
 ('a7200000-0000-4000-8000-000000000001', 'a7200000-0000-4000-8000-000000000004', 'Fictional manager', 'manager'),
 ('a7200000-0000-4000-8000-000000000002', 'a7200000-0000-4000-8000-000000000004', 'Fictional support', 'support'),
 ('a7200000-0000-4000-8000-000000000003', 'a7200000-0000-4000-8000-000000000005', 'Fictional other manager', 'manager');
insert into public.service_users (id, organisation_id, full_name, house_name) values
 ('a7200000-0000-4000-8000-000000000006', 'a7200000-0000-4000-8000-000000000004', 'Fictional assigned person', 'Test house');
insert into public.staff_service_user_access (staff_id, service_user_id) values
 ('a7200000-0000-4000-8000-000000000002', 'a7200000-0000-4000-8000-000000000006');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a7200000-0000-4000-8000-000000000001', true);
select set_config('castodia_test.case_id', public.create_safeguarding_case(
  'a7200000-0000-4000-8000-000000000006', 'Fictional concern', 'other', 'medium',
  'Fictional safeguarding regression', now()
)::text, true);
do $$
begin
  if not exists (select 1 from public.safeguarding_cases where id = current_setting('castodia_test.case_id')::uuid) then
    raise exception 'Manager cannot read their case';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', 'a7200000-0000-4000-8000-000000000002', true);
select set_config('castodia_test.report_id', public.submit_support_safeguarding_report(
  'a7200000-0000-4000-8000-000000000006', 'Fictional support report', now()
)::text, true);
do $$
begin
  if exists (select 1 from public.safeguarding_cases
             where id in (current_setting('castodia_test.case_id')::uuid, current_setting('castodia_test.report_id')::uuid)) then
    raise exception 'Support can read a manager-only safeguarding case';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', 'a7200000-0000-4000-8000-000000000003', true);
do $$
begin
  if exists (select 1 from public.safeguarding_cases
             where id in (current_setting('castodia_test.case_id')::uuid, current_setting('castodia_test.report_id')::uuid)) then
    raise exception 'Other tenant can read a safeguarding case';
  end if;
  begin
    perform public.create_safeguarding_case(
      'a7200000-0000-4000-8000-000000000006', 'Fictional concern', 'other', 'medium',
      'Fictional cross-tenant case', now()
    );
    raise exception 'Other tenant created a safeguarding case';
  exception when raise_exception then
    if sqlerrm <> 'Service user is not in the current organisation' then raise; end if;
  end;
end
$$;

reset role;
update public.profiles set is_active = false where id = 'a7200000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a7200000-0000-4000-8000-000000000002', true);
do $$
begin
  begin
    perform public.submit_support_safeguarding_report(
      'a7200000-0000-4000-8000-000000000006', 'Fictional offboarded report', now()
    );
    raise exception 'Offboarded support submitted a report';
  exception when raise_exception then
    if sqlerrm <> 'Only active support staff can submit a confidential safeguarding report' then raise; end if;
  end;
end
$$;
rollback;
