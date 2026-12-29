-- Staging only, idle new registration-backfill schema. Synthetic fixtures, always rollback.
begin;
set local role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001'; t uuid:=gen_random_uuid(); r jsonb; ids text[]; result jsonb; p crm.crm_providers%rowtype;
begin
  if exists(select 1 from crm.crm_cqc_reg_queue) or exists(select 1 from crm.crm_cqc_reg_job where state<>'idle') then raise exception 'Use idle isolated staging or rollback-only test database'; end if;
  if has_table_privilege('anon','crm.crm_cqc_reg_queue','SELECT') or has_table_privilege('authenticated','crm.crm_cqc_reg_job','SELECT') or has_function_privilege('authenticated','crm.crm_cqc_reg_command(text,uuid,jsonb)','EXECUTE') then raise exception 'CRM grants too broad'; end if;
  insert into crm.crm_providers(provider_id,cqc_provider_id,provider_name,imported_by,created_by,updated_by,stage,history)
    select 'reg-fixture-'||g,'0-reg-fixture-'||lpad(g::text,5,'0'),'Synthetic registration test',a,a,a,'do_not_contact','[{"note":"retain"}]'::jsonb from generate_series(1,2005) g;
  r:=crm.crm_cqc_reg_command('start',null,'[]');
  if (r->'progress'->>'total')::int<>2000 or r->'progress'->>'state'<>'running' then raise exception 'Start failed: %',r; end if;
  r:=crm.crm_cqc_reg_command('start',null,'[]');
  if (r->'progress'->>'total')::int<>2000 then raise exception 'Duplicate run'; end if;
  r:=crm.crm_cqc_reg_command('claim',t,'[]');
  if r->>'status'<>'claimed' or jsonb_array_length(r->'ids')<>10 then raise exception 'Claim failed: %',r; end if;
  select array_agg(value) into ids from jsonb_array_elements_text(r->'ids');
  r:=crm.crm_cqc_reg_command('claim',gen_random_uuid(),'[]');
  if r->>'status'<>'busy' then raise exception 'Concurrent claim allowed'; end if;
  select jsonb_agg(jsonb_build_object('id',u,'kind','ok','registeredOn','2026-12-28','providerStatus','Registered')) into result from unnest(ids) u;
  r:=crm.crm_cqc_reg_command('finish',gen_random_uuid(),result);
  if r->>'status'<>'stale' then raise exception 'Stale lease accepted'; end if;
  r:=crm.crm_cqc_reg_command('finish',t,result);
  if (r->'progress'->>'enriched')::int<>10 then raise exception 'Finish failed: %',r; end if;
  select * into p from crm.crm_providers where cqc_provider_id=ids[1];
  if p.registered_on is distinct from '2026-12-28'::date or p.stage<>'do_not_contact' or p.history<>'[{"note":"retain"}]'::jsonb or p.cqc_details->>'status'<>'Registered' or p.cqc_synced_at is not null then raise exception 'Lead field preservation failed'; end if;
  r:=crm.crm_cqc_reg_command('claim',gen_random_uuid(),'[]');
  if r->>'status'<>'wait' then raise exception 'Microbatch pacing failed'; end if;
  r:=crm.crm_cqc_reg_command('pause',null,'[]');
  r:=crm.crm_cqc_reg_command('claim',gen_random_uuid(),'[]');
  if r->>'status'<>'paused' then raise exception 'Pause failed'; end if;
  r:=crm.crm_cqc_reg_command('start',null,'[]');
  update crm.crm_cqc_reg_job set request_slots=array_fill(clock_timestamp(),array[100]) where singleton;
  r:=crm.crm_cqc_reg_command('claim',gen_random_uuid(),'[]');
  if r->>'status'<>'wait' then raise exception 'Rate limit failed'; end if;
  update crm.crm_cqc_reg_job set request_slots='{}' where singleton;
  t:=gen_random_uuid();
  r:=crm.crm_cqc_reg_command('claim',t,'[]');
  if r->>'status'<>'claimed' or exists(select 1 from jsonb_array_elements_text(r->'ids') v where v=any(ids)) then raise exception 'Duplicate request'; end if;
  select jsonb_agg(jsonb_build_object('id',v,'kind',case when n=1 then 'rate_limit' when n=2 then 'not_found' else 'ok' end,'registeredOn',null,'providerStatus','Registered','retrySeconds',120)) into result from jsonb_array_elements_text(r->'ids') with ordinality as e(v,n);
  r:=crm.crm_cqc_reg_command('finish',t,result);
  if (r->'progress'->>'noDate')::int<>8 or (r->'progress'->>'notFound')::int<>1 or (r->'progress'->>'waitMs')::numeric<100000 then raise exception 'Retry/unknown handling failed: %',r; end if;
  r:=crm.crm_cqc_reg_status();
  if (r->>'eligible')::int<5 or (r->>'known')::int<10 then raise exception 'Coverage wrong: %',r; end if;
  -- Simulate completing this run to verify the next run cannot re-queue identities.
  update crm.crm_cqc_reg_queue set state='no_date' where state='pending';
  update crm.crm_cqc_reg_job set state='complete' where singleton;
  r:=crm.crm_cqc_reg_command('start',null,'[]');
  if (r->'progress'->>'total')::int<5 or (r->'progress'->>'total')::int>6 then raise exception 'Next batch duplicate or missing: %',r; end if;
  if (select count(*) from crm.crm_cqc_reg_queue where cqc_provider_id like '0-reg-fixture-%')<>2005 then raise exception 'Duplicate or missing fixture identities'; end if;
end $$;
select 'registration backfill transaction tests passed' as result;
rollback;