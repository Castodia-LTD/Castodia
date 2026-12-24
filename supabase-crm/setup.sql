-- Run manually ONLY against a newly designated, separate CRM Supabase project.
-- Never apply to care staging/production. No public API role has access.
begin;
create table public.crm_providers (
  provider_id text primary key,
  cqc_provider_id text unique,
  merged_into text references public.crm_providers(provider_id),
  lead_source text not null default 'cqc' check(lead_source in ('cqc','manual','research','linkedin','conference','referral','inbound','existing_relationship','other')),
  source_url text not null default '',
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
create index crm_stage_idx on public.crm_providers(stage);
create index crm_followup_idx on public.crm_providers(follow_up_on) where follow_up_on is not null;
create index crm_provider_date_idx on public.crm_providers(registered_on desc nulls last);
create index crm_location_date_idx on public.crm_providers(latest_location_registration desc nulls last);
alter table public.crm_providers enable row level security;
revoke all on public.crm_providers from public, anon, authenticated;
grant select, insert, update on public.crm_providers to service_role;

create function public.crm_import_providers(records jsonb, actor uuid)
returns void language sql security invoker set search_path = '' as $$
  insert into public.crm_providers(provider_id,cqc_provider_id,provider_name,provider_type,registered_on,latest_location_registration,search_text,regions,service_types,locations,imported_by,created_by,updated_by)
  select 'cqc-'||gen_random_uuid()::text,provider_id,provider_name,provider_type,registered_on,latest_location_registration,search_text,regions,service_types,locations,actor,actor,actor
  from jsonb_to_recordset(records) as r(provider_id text,provider_name text,provider_type text,registered_on date,latest_location_registration date,search_text text,regions text,service_types text,locations jsonb)
  on conflict(cqc_provider_id) do update set
    provider_name=excluded.provider_name,provider_type=excluded.provider_type,
    registered_on=coalesce(excluded.registered_on,crm_providers.registered_on),
    latest_location_registration=coalesce(excluded.latest_location_registration,crm_providers.latest_location_registration),
    search_text=excluded.search_text,regions=excluded.regions,service_types=excluded.service_types,locations=excluded.locations,
    imported_at=now(),imported_by=actor;
$$;
revoke all on function public.crm_import_providers(jsonb,uuid) from public,anon,authenticated;
grant execute on function public.crm_import_providers(jsonb,uuid) to service_role;

create function public.crm_record_activity(pid text,expected_version integer,next_stage text,follow_on date,note_text text,contact_channel text,actor uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if next_stage='follow_up' and follow_on is null then
    raise exception 'Follow-up date required';
  end if;
  if next_stage in ('won','lost','do_not_contact') then follow_on:=null; end if;
  update public.crm_providers set stage=next_stage,follow_up_on=follow_on,
    history=history||jsonb_build_array(jsonb_build_object('at',now(),'actor',actor,'stage',next_stage,'note',note_text,'follow_up_on',follow_on,'channel',contact_channel)),
    version=version+1,updated_at=now(),updated_by=actor
  where provider_id=pid and version=expected_version and merged_into is null;
  return found;
end;
$$;
revoke all on function public.crm_record_activity(text,integer,text,date,text,text,uuid) from public,anon,authenticated;
grant execute on function public.crm_record_activity(text,integer,text,date,text,text,uuid) to service_role;

-- Manual leads retain stable internal identities even when linked to CQC later.
create function public.crm_create_lead(pid text, lead jsonb, allow_name_duplicate boolean, actor uuid)
returns jsonb language plpgsql security invoker set search_path='' as $
declare match_id text; match_name text;
begin
  lock table public.crm_providers in share row exclusive mode;
  select provider_id,provider_name into match_id,match_name from public.crm_providers
    where merged_into is null and cqc_provider_id=lead->>'cqc_provider_id' limit 1;
  if found then return jsonb_build_object('status','cqc_duplicate','provider_id',match_id,'name',match_name); end if;
  if not allow_name_duplicate then
    select provider_id,provider_name into match_id,match_name from public.crm_providers where merged_into is null
      and (regexp_replace(lower(provider_name),'[^a-z0-9]','','g')=regexp_replace(lower(lead->>'provider_name'),'[^a-z0-9]','','g') or (business_email<>'' and lower(business_email)=lower(lead->>'business_email'))) limit 1;
    if found then return jsonb_build_object('status','name_duplicate','provider_id',match_id,'name',match_name); end if;
  end if;
  insert into public.crm_providers(provider_id,cqc_provider_id,provider_name,lead_source,source_url,contact_name,contact_role,business_email,business_phone,business_website,business_address,business_postcode,business_region,business_service_type,estimated_annual_value_pence,stage,follow_up_on,history,created_by,updated_by,imported_by)
  values(pid,lead->>'cqc_provider_id',lead->>'provider_name',lead->>'lead_source',lead->>'source_url',lead->>'contact_name',lead->>'contact_role',lead->>'business_email',lead->>'business_phone',lead->>'business_website',lead->>'business_address',lead->>'business_postcode',lead->>'business_region',lead->>'business_service_type',(lead->>'estimated_annual_value_pence')::integer,lead->>'stage',(lead->>'follow_up_on')::date,
    jsonb_build_array(jsonb_build_object('at',now(),'actor',actor,'stage',lead->>'stage','note',lead->>'note','follow_up_on',lead->>'follow_up_on','channel','lead created')),actor,actor,actor);
  return jsonb_build_object('status','created','provider_id',pid);
end;
$;
revoke all on function public.crm_create_lead(text,jsonb,boolean,uuid) from public,anon,authenticated;
grant execute on function public.crm_create_lead(text,jsonb,boolean,uuid) to service_role;

create function public.crm_update_lead(pid text, expected_version integer, lead jsonb, actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $
begin
  update public.crm_providers set
    provider_name=lead->>'provider_name',lead_source=lead->>'lead_source',source_url=lead->>'source_url',contact_name=lead->>'contact_name',contact_role=lead->>'contact_role',business_email=lead->>'business_email',business_phone=lead->>'business_phone',business_website=lead->>'business_website',business_address=lead->>'business_address',business_postcode=lead->>'business_postcode',business_region=lead->>'business_region',business_service_type=lead->>'business_service_type',estimated_annual_value_pence=(lead->>'estimated_annual_value_pence')::integer,
    version=version+1,updated_at=now(),updated_by=actor
  where provider_id=pid and version=expected_version and merged_into is null;
  return found;
end;
$;
revoke all on function public.crm_update_lead(text,integer,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.crm_update_lead(text,integer,jsonb,uuid) to service_role;

create function public.crm_link_cqc(pid text, expected_version integer, cqc_id text, confirm_merge boolean, actor uuid)
returns jsonb language plpgsql security invoker set search_path='' as $
declare own public.crm_providers%rowtype; other public.crm_providers%rowtype;
begin
  lock table public.crm_providers in share row exclusive mode;
  select * into own from public.crm_providers where provider_id=pid and merged_into is null for update;
  if not found or own.version<>expected_version then return jsonb_build_object('status','stale'); end if;
  if own.cqc_provider_id is not null then
    if own.cqc_provider_id=cqc_id then return jsonb_build_object('status','linked'); end if;
    return jsonb_build_object('status','already_linked');
  end if;
  select * into other from public.crm_providers where cqc_provider_id=cqc_id and merged_into is null for update;
  if found then
    if other.version<>0 or other.stage<>'new' or other.history<>'[]'::jsonb or other.lead_source<>'cqc' or other.follow_up_on is not null then
      return jsonb_build_object('status','active_duplicate','name',other.provider_name,'provider_id',other.provider_id);
    end if;
    if not confirm_merge then return jsonb_build_object('status','confirmation_required','name',other.provider_name,'provider_id',other.provider_id); end if;
    update public.crm_providers set cqc_provider_id=null,merged_into=pid,version=version+1,updated_at=now(),updated_by=actor where provider_id=other.provider_id;
    update public.crm_providers set cqc_provider_id=cqc_id,provider_name=other.provider_name,provider_type=other.provider_type,registered_on=other.registered_on,latest_location_registration=other.latest_location_registration,search_text=other.search_text,regions=other.regions,service_types=other.service_types,locations=other.locations,imported_at=other.imported_at,imported_by=other.imported_by,
      version=version+1,updated_at=now(),updated_by=actor where provider_id=pid;
  else
    update public.crm_providers set cqc_provider_id=cqc_id,version=version+1,updated_at=now(),updated_by=actor where provider_id=pid;
  end if;
  return jsonb_build_object('status','linked');
end;
$;
revoke all on function public.crm_link_cqc(text,integer,text,boolean,uuid) from public,anon,authenticated;
grant execute on function public.crm_link_cqc(text,integer,text,boolean,uuid) to service_role;
commit;
