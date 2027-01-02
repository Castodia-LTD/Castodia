begin;
-- Registration-date backfill: CRM only. Apply before deploying the corresponding API.
alter table crm.crm_providers add column if not exists registration_checked_at timestamptz;
alter table crm.crm_providers add column if not exists registration_lookup_status text
  check (registration_lookup_status in ('dated','date_unavailable','not_found'));
create index if not exists crm_registration_pending_idx on crm.crm_providers(cqc_provider_id)
  where merged_into is null and cqc_provider_id is not null and registered_on is null and registration_checked_at is null;

-- One shared API lease across change feeds and backfill prevents competing
-- requests from exceeding the subscription pacing or repeating the same IDs.
create table if not exists crm.crm_cqc_api_lease(
  singleton boolean primary key default true check(singleton),
  lease_token uuid, lease_until timestamptz
);
insert into crm.crm_cqc_api_lease(singleton) values(true) on conflict do nothing;
alter table crm.crm_cqc_api_lease enable row level security;
revoke all on crm.crm_cqc_api_lease from public,anon,authenticated;
grant select,update on crm.crm_cqc_api_lease to service_role;

create or replace function crm.crm_cqc_api_claim(token uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  update crm.crm_cqc_api_lease set lease_token=token,lease_until=clock_timestamp()+interval '90 seconds'
  where singleton and (lease_until is null or lease_until<=clock_timestamp());
  return found;
end;
$$;
create or replace function crm.crm_cqc_api_release(token uuid)
returns void language sql security invoker set search_path='' as $$
  update crm.crm_cqc_api_lease set lease_token=null,lease_until=null where singleton and lease_token=token;
$$;

create or replace function crm.crm_cqc_registration_coverage()
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('total',count(*),'dated',count(registered_on),
    'pending',count(*) filter(where registered_on is null and registration_checked_at is null),
    'unavailable',count(*) filter(where registered_on is null and registration_checked_at is not null))
  from crm.crm_providers where merged_into is null and cqc_provider_id is not null;
$$;

create or replace function crm.crm_cqc_registration_candidates(token uuid,batch_size integer)
returns text[] language plpgsql security invoker set search_path='' as $$
declare ids text[];
begin
  if batch_size is null or batch_size<1 or batch_size>20 then raise exception 'Invalid batch size'; end if;
  if not exists(select 1 from crm.crm_cqc_api_lease where singleton and lease_token=token and lease_until>clock_timestamp()) then raise exception 'CQC lease expired'; end if;
  select coalesce(array_agg(cqc_provider_id order by cqc_provider_id),array[]::text[]) into ids
    from (select cqc_provider_id from crm.crm_providers
      where merged_into is null and cqc_provider_id is not null and registered_on is null and registration_checked_at is null
      order by cqc_provider_id limit batch_size) candidates;
  return ids;
end;
$$;

create or replace function crm.crm_cqc_registration_save(token uuid,results jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare item jsonb; saved integer:=0; n integer; result_date date; result_status text; provider_status text;
begin
  perform 1 from crm.crm_cqc_api_lease where singleton and lease_token=token and lease_until>clock_timestamp() for update;
  if not found then raise exception 'CQC lease expired'; end if;
  if jsonb_typeof(results) is distinct from 'array' or jsonb_array_length(results)>20 then raise exception 'Invalid batch'; end if;
  if (select count(distinct value->>'id') from jsonb_array_elements(results))<>jsonb_array_length(results) then raise exception 'Duplicate or missing CQC ID'; end if;
  for item in select value from jsonb_array_elements(results) loop
    result_date:=(item->>'registeredOn')::date;
    result_status:=item->>'status';
    if result_status is null or result_status not in ('dated','date_unavailable','not_found') or
      (result_status='dated') is distinct from (result_date is not null) or
      (item->>'id') !~ '^[A-Za-z0-9-]{1,80}$' then raise exception 'Invalid registration result'; end if;
    provider_status:=case lower(item->>'registrationStatus') when 'registered' then 'Registered' when 'deregistered' then 'Deregistered' else null end;
    update crm.crm_providers set registered_on=result_date,registration_checked_at=clock_timestamp(),registration_lookup_status=result_status,
      cqc_details=case when result_status='not_found' then cqc_details else cqc_details||jsonb_build_object('registeredOn',result_date)||case when provider_status is null then '{}'::jsonb else jsonb_build_object('status',provider_status) end end
      where cqc_provider_id=item->>'id' and merged_into is null and registered_on is null and registration_checked_at is null;
    get diagnostics n=row_count;
    saved:=saved+n;
  end loop;
  return saved;
end;
$$;

revoke all on function crm.crm_cqc_api_claim(uuid),crm.crm_cqc_api_release(uuid),crm.crm_cqc_registration_coverage(),crm.crm_cqc_registration_candidates(uuid,integer),crm.crm_cqc_registration_save(uuid,jsonb) from public,anon,authenticated;
grant execute on function crm.crm_cqc_api_claim(uuid),crm.crm_cqc_api_release(uuid),crm.crm_cqc_registration_coverage(),crm.crm_cqc_registration_candidates(uuid,integer),crm.crm_cqc_registration_save(uuid,jsonb) to service_role;

commit;
