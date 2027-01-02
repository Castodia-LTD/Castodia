-- CRM schema: apply to staging first, or a dedicated project. Production requires separate approval.
-- No public API role has access.
begin;
create schema crm;
revoke all on schema crm from public,anon,authenticated;
grant usage on schema crm to service_role;
create table crm.crm_providers (
  provider_id text primary key,
  cqc_provider_id text unique,
  cqc_details jsonb not null default '{}'::jsonb,
  cqc_synced_at timestamptz,
  merged_into text references crm.crm_providers(provider_id),
  lead_source text not null default 'cqc' check(lead_source in ('cqc','manual','research','linkedin','conference','referral','inbound','existing_relationship','other')),
  source_url text not null default '',
  manager_name text not null default '',
  manager_source_url text not null default '',
  contact_name text not null default '',
  contact_role text not null default '',
  business_email text not null default '',
  business_phone text not null default '',
  business_website text not null default '',
  business_address text not null default '',
  business_postcode text not null default '',
  business_region text not null default '',
  business_service_type text not null default '',
  estimated_annual_value_pence integer not null default 300000 check(estimated_annual_value_pence between 0 and 100000000),
  provider_name text not null,
  provider_type text not null default '',
  registered_on date,
  latest_location_registration date,
  search_text text not null default '',
  regions text not null default '',
  service_types text not null default '',
  locations jsonb not null default '[]'::jsonb check (jsonb_typeof(locations)='array'),
  stage text not null default 'new' check(stage in ('new','contacted','follow_up','interested','demo','proposal','won','lost','do_not_contact')),
  follow_up_on date,
  history jsonb not null default '[]'::jsonb check(jsonb_typeof(history)='array'),
  version integer not null default 0 check(version>=0),
  imported_at timestamptz not null default now(),
  imported_by uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  updated_at timestamptz not null default now(),
  updated_by uuid not null,
  combined_search text generated always as (search_text||' '||provider_name||' '||coalesce(cqc_provider_id,'')||' '||contact_name||' '||business_email||' '||business_phone||' '||business_address||' '||business_postcode||' '||business_website||' '||business_service_type||' '||business_region) stored,
  combined_regions text generated always as (regions||' '||business_region) stored,
  combined_service_types text generated always as (service_types||' '||business_service_type) stored
);
create index crm_stage_idx on crm.crm_providers(stage);
create index crm_followup_idx on crm.crm_providers(follow_up_on) where follow_up_on is not null;
create index crm_provider_date_idx on crm.crm_providers(registered_on desc nulls last);
create index crm_location_date_idx on crm.crm_providers(latest_location_registration desc nulls last);
alter table crm.crm_providers enable row level security;
revoke all on crm.crm_providers from public, anon, authenticated;
grant select, insert, update on crm.crm_providers to service_role;

create function crm.crm_import_providers(records jsonb, actor uuid)
returns void language sql security invoker set search_path = '' as $$
  insert into crm.crm_providers(provider_id,cqc_provider_id,provider_name,provider_type,registered_on,latest_location_registration,search_text,regions,service_types,locations,imported_by,created_by,updated_by)
  select 'cqc-'||gen_random_uuid()::text,provider_id,provider_name,provider_type,registered_on,latest_location_registration,search_text,regions,service_types,locations,actor,actor,actor
  from jsonb_to_recordset(records) as r(provider_id text,provider_name text,provider_type text,registered_on date,latest_location_registration date,search_text text,regions text,service_types text,locations jsonb)
  on conflict(cqc_provider_id) do update set
    provider_name=excluded.provider_name,provider_type=excluded.provider_type,
    registered_on=coalesce(excluded.registered_on,crm_providers.registered_on),
    latest_location_registration=coalesce(excluded.latest_location_registration,crm_providers.latest_location_registration),
    search_text=excluded.search_text,regions=excluded.regions,service_types=excluded.service_types,locations=excluded.locations,
    imported_at=now(),imported_by=actor where crm_providers.cqc_synced_at is null;
$$;
revoke all on function crm.crm_import_providers(jsonb,uuid) from public,anon,authenticated;
grant execute on function crm.crm_import_providers(jsonb,uuid) to service_role;

create function crm.crm_record_activity(pid text,expected_version integer,next_stage text,follow_on date,note_text text,contact_channel text,actor uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if next_stage='follow_up' and follow_on is null then
    raise exception 'Follow-up date required';
  end if;
  if next_stage in ('won','lost','do_not_contact') then follow_on:=null; end if;
  update crm.crm_providers set stage=next_stage,follow_up_on=follow_on,
    history=history||jsonb_build_array(jsonb_build_object('at',now(),'actor',actor,'stage',next_stage,'note',note_text,'follow_up_on',follow_on,'channel',contact_channel)),
    version=version+1,updated_at=now(),updated_by=actor
  where provider_id=pid and version=expected_version and merged_into is null;
  return found;
end;
$$;
revoke all on function crm.crm_record_activity(text,integer,text,date,text,text,uuid) from public,anon,authenticated;
grant execute on function crm.crm_record_activity(text,integer,text,date,text,text,uuid) to service_role;

-- Manual leads retain stable internal identities even when linked to CQC later.
create function crm.crm_create_lead(pid text, lead jsonb, allow_name_duplicate boolean, actor uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare match_id text; match_name text;
begin
  lock table crm.crm_providers in share row exclusive mode;
  select provider_id,provider_name into match_id,match_name from crm.crm_providers
    where merged_into is null and cqc_provider_id=lead->>'cqc_provider_id' limit 1;
  if found then return jsonb_build_object('status','cqc_duplicate','provider_id',match_id,'name',match_name); end if;
  if not allow_name_duplicate then
    select provider_id,provider_name into match_id,match_name from crm.crm_providers where merged_into is null
      and (regexp_replace(lower(provider_name),'[^a-z0-9]','','g')=regexp_replace(lower(lead->>'provider_name'),'[^a-z0-9]','','g') or (business_email<>'' and lower(business_email)=lower(lead->>'business_email'))) limit 1;
    if found then return jsonb_build_object('status','name_duplicate','provider_id',match_id,'name',match_name); end if;
  end if;
  insert into crm.crm_providers(provider_id,cqc_provider_id,provider_name,lead_source,source_url,manager_name,manager_source_url,contact_name,contact_role,business_email,business_phone,business_website,business_address,business_postcode,business_region,business_service_type,estimated_annual_value_pence,stage,follow_up_on,history,created_by,updated_by,imported_by)
  values(pid,lead->>'cqc_provider_id',lead->>'provider_name',lead->>'lead_source',lead->>'source_url',coalesce(lead->>'manager_name',''),coalesce(lead->>'manager_source_url',''),lead->>'contact_name',lead->>'contact_role',lead->>'business_email',lead->>'business_phone',lead->>'business_website',lead->>'business_address',lead->>'business_postcode',lead->>'business_region',lead->>'business_service_type',(lead->>'estimated_annual_value_pence')::integer,lead->>'stage',(lead->>'follow_up_on')::date,
    jsonb_build_array(jsonb_build_object('at',now(),'actor',actor,'stage',lead->>'stage','note',lead->>'note','follow_up_on',lead->>'follow_up_on','channel','lead created')),actor,actor,actor);
  return jsonb_build_object('status','created','provider_id',pid);
end;
$$;
revoke all on function crm.crm_create_lead(text,jsonb,boolean,uuid) from public,anon,authenticated;
grant execute on function crm.crm_create_lead(text,jsonb,boolean,uuid) to service_role;

create function crm.crm_update_lead(pid text, expected_version integer, lead jsonb, actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  update crm.crm_providers set
    provider_name=lead->>'provider_name',lead_source=lead->>'lead_source',source_url=lead->>'source_url',manager_name=coalesce(lead->>'manager_name',''),manager_source_url=coalesce(lead->>'manager_source_url',''),contact_name=lead->>'contact_name',contact_role=lead->>'contact_role',business_email=lead->>'business_email',business_phone=lead->>'business_phone',business_website=lead->>'business_website',business_address=lead->>'business_address',business_postcode=lead->>'business_postcode',business_region=lead->>'business_region',business_service_type=lead->>'business_service_type',estimated_annual_value_pence=(lead->>'estimated_annual_value_pence')::integer,
    version=version+1,updated_at=now(),updated_by=actor
  where provider_id=pid and version=expected_version and merged_into is null;
  return found;
end;
$$;
revoke all on function crm.crm_update_lead(text,integer,jsonb,uuid) from public,anon,authenticated;
grant execute on function crm.crm_update_lead(text,integer,jsonb,uuid) to service_role;

create function crm.crm_link_cqc(pid text, expected_version integer, cqc_id text, confirm_merge boolean, actor uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare own crm.crm_providers%rowtype; other crm.crm_providers%rowtype;
begin
  lock table crm.crm_providers in share row exclusive mode;
  select * into own from crm.crm_providers where provider_id=pid and merged_into is null for update;
  if not found or own.version<>expected_version then return jsonb_build_object('status','stale'); end if;
  if own.cqc_provider_id is not null then
    if own.cqc_provider_id=cqc_id then return jsonb_build_object('status','linked'); end if;
    return jsonb_build_object('status','already_linked');
  end if;
  select * into other from crm.crm_providers where cqc_provider_id=cqc_id and merged_into is null for update;
  if found then
    if other.version<>0 or other.stage<>'new' or other.history<>'[]'::jsonb or other.lead_source<>'cqc' or other.follow_up_on is not null then
      return jsonb_build_object('status','active_duplicate','name',other.provider_name,'provider_id',other.provider_id);
    end if;
    if not confirm_merge then return jsonb_build_object('status','confirmation_required','name',other.provider_name,'provider_id',other.provider_id); end if;
    update crm.crm_providers set cqc_provider_id=null,merged_into=pid,version=version+1,updated_at=now(),updated_by=actor where provider_id=other.provider_id;
    update crm.crm_providers set cqc_provider_id=cqc_id,provider_name=other.provider_name,provider_type=other.provider_type,cqc_details=other.cqc_details,cqc_synced_at=other.cqc_synced_at,registered_on=other.registered_on,latest_location_registration=other.latest_location_registration,search_text=other.search_text,regions=other.regions,service_types=other.service_types,locations=other.locations,imported_at=other.imported_at,imported_by=other.imported_by,
      version=version+1,updated_at=now(),updated_by=actor where provider_id=pid;
  else
    update crm.crm_providers set cqc_provider_id=cqc_id,version=version+1,updated_at=now(),updated_by=actor where provider_id=pid;
  end if;
  return jsonb_build_object('status','linked');
end;
$$;
revoke all on function crm.crm_link_cqc(text,integer,text,boolean,uuid) from public,anon,authenticated;
grant execute on function crm.crm_link_cqc(text,integer,text,boolean,uuid) to service_role;

create table crm.crm_cqc_sync(
 kind text primary key check(kind in ('provider','location')),
 completed_through timestamptz not null default (now()-interval '7 days'),
 window_start timestamptz,window_end timestamptz,
 page integer not null default 1,item_offset integer not null default 0,
 lease_token uuid,lease_until timestamptz,last_success_at timestamptz,updated_by uuid
);
alter table crm.crm_cqc_sync enable row level security;
revoke all on crm.crm_cqc_sync from public,anon,authenticated;
grant select,insert,update on crm.crm_cqc_sync to service_role;
insert into crm.crm_cqc_sync(kind) values('provider'),('location');
create function crm.crm_cqc_claim(feed text,token uuid,actor uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r crm.crm_cqc_sync%rowtype; cutoff timestamptz:=now()-interval '5 minutes';
begin
 select * into r from crm.crm_cqc_sync where kind=feed for update;
 if not found then raise exception 'Invalid feed'; end if;
 if r.lease_until>now() then return jsonb_build_object('status','busy'); end if;
 if r.window_start is null then
   if r.completed_through>=cutoff then return jsonb_build_object('status','caught_up'); end if;
   r.window_start:=r.completed_through;r.window_end:=least(r.completed_through+interval '1 day',cutoff);r.page:=1;r.item_offset:=0;
 end if;
 update crm.crm_cqc_sync set window_start=r.window_start,window_end=r.window_end,page=r.page,item_offset=r.item_offset,lease_token=token,lease_until=now()+interval '90 seconds',updated_by=actor where kind=feed;
 return jsonb_build_object('status','claimed','start',r.window_start,'end',r.window_end,'page',r.page,'offset',r.item_offset);
end;
$$;
revoke all on function crm.crm_cqc_claim(text,uuid,uuid) from public,anon,authenticated;
grant execute on function crm.crm_cqc_claim(text,uuid,uuid) to service_role;

create function crm.crm_cqc_release(feed text,token uuid)
returns void language sql security invoker set search_path='' as $$
 update crm.crm_cqc_sync set lease_token=null,lease_until=null where kind=feed and lease_token=token;
$$;
revoke all on function crm.crm_cqc_release(text,uuid) from public,anon,authenticated;
grant execute on function crm.crm_cqc_release(text,uuid) to service_role;

create function crm.crm_cqc_finish(feed text,token uuid,updates jsonb,next_page integer,next_offset integer,complete boolean,actor uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare cursor_row crm.crm_cqc_sync%rowtype; item jsonb; p jsonb; loc jsonb; existing crm.crm_providers%rowtype; new_locs jsonb; created_count integer:=0; updated_count integer:=0; skipped_count integer:=0;
begin
 select * into cursor_row from crm.crm_cqc_sync where kind=feed and lease_token=token and lease_until>now() for update;
 if not found then return jsonb_build_object('status','stale'); end if;
 if jsonb_typeof(updates)<>'array' or jsonb_array_length(updates)>3 or next_page<cursor_row.page or next_offset<0 or next_offset>10 then raise exception 'Invalid batch'; end if;
 lock table crm.crm_providers in share row exclusive mode;
 for item in select value from jsonb_array_elements(updates) loop
   p:=item->'provider';loc:=item->'location';
   select * into existing from crm.crm_providers where cqc_provider_id=p->>'id' and merged_into is null for update;
   if not found then
     if not coalesce((item->>'allow_new')::boolean,false) then skipped_count:=skipped_count+1; continue; end if;
     insert into crm.crm_providers(provider_id,cqc_provider_id,provider_name,provider_type,registered_on,cqc_details,cqc_synced_at,created_by,updated_by,imported_by)
     values('cqc-'||gen_random_uuid()::text,p->>'id',p->>'name',p->>'type',(p->>'registeredOn')::date,p,now(),actor,actor,actor) returning * into existing;
     created_count:=created_count+1;
   else updated_count:=updated_count+1;
   end if;
   new_locs:=existing.locations;
   if loc is not null and loc<>'null'::jsonb then
     select coalesce(jsonb_agg(value),'[]'::jsonb) into new_locs from jsonb_array_elements(existing.locations) where value->>'id'<>loc->>'id';
     new_locs:=new_locs||jsonb_build_array(loc);
   end if;
   update crm.crm_providers set provider_name=p->>'name',provider_type=p->>'type',registered_on=coalesce((p->>'registeredOn')::date,existing.registered_on),cqc_details=p,cqc_synced_at=now(),imported_at=now(),imported_by=actor,locations=new_locs,
     latest_location_registration=(select max((value->>'registeredOn')::date) from jsonb_array_elements(new_locs)),
     regions=coalesce((select string_agg(distinct value->>'region',' | ') from jsonb_array_elements(new_locs)),'')||' | '||coalesce(p->>'region',''),
     service_types=coalesce((select string_agg(distinct value->>'serviceTypes',' | ') from jsonb_array_elements(new_locs)),''),
     search_text=left(coalesce(p->>'name','')||' '||coalesce(p->>'address','')||' '||coalesce(p->>'postcode','')||' '||coalesce(p->>'phone','')||' '||coalesce(p->>'activities','')||' '||coalesce((select string_agg(concat_ws(' ',value->>'name',value->>'address',value->>'postcode',value->>'serviceTypes',value->>'specialisms'),' ') from jsonb_array_elements(new_locs)),''),30000)
   where provider_id=existing.provider_id;
 end loop;
 update crm.crm_cqc_sync set completed_through=case when complete then window_end else completed_through end,window_start=case when complete then null else window_start end,window_end=case when complete then null else window_end end,page=case when complete then 1 else next_page end,item_offset=case when complete then 0 else next_offset end,lease_token=null,lease_until=null,last_success_at=now(),updated_by=actor where kind=feed;
 return jsonb_build_object('status','saved','created',created_count,'updated',updated_count,'skipped',skipped_count);
end;
$$;
revoke all on function crm.crm_cqc_finish(text,uuid,jsonb,integer,integer,boolean,uuid) from public,anon,authenticated;
grant execute on function crm.crm_cqc_finish(text,uuid,jsonb,integer,integer,boolean,uuid) to service_role;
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
