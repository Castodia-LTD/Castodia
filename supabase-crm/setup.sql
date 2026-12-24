-- Run manually ONLY against a newly designated, separate CRM Supabase project.
-- Never apply to care staging/production. No public API role has access.
begin;
create table public.crm_providers (
  provider_id text primary key,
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
  updated_by uuid not null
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
  insert into public.crm_providers(provider_id,provider_name,provider_type,registered_on,latest_location_registration,search_text,regions,service_types,locations,imported_by,created_by,updated_by)
  select provider_id,provider_name,provider_type,registered_on,latest_location_registration,search_text,regions,service_types,locations,actor,actor,actor
  from jsonb_to_recordset(records) as r(provider_id text,provider_name text,provider_type text,registered_on date,latest_location_registration date,search_text text,regions text,service_types text,locations jsonb)
  on conflict(provider_id) do update set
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
  where provider_id=pid and version=expected_version;
  return found;
end;
$$;
revoke all on function public.crm_record_activity(text,integer,text,date,text,text,uuid) from public,anon,authenticated;
grant execute on function public.crm_record_activity(text,integer,text,date,text,text,uuid) to service_role;
commit;
