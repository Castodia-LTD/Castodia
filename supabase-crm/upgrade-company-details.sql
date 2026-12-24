-- For installations with the original CRM setup already applied. Staging first.
begin;
alter table crm.crm_providers add column if not exists manager_name text not null default '', add column if not exists manager_source_url text not null default '';
create or replace function crm.crm_create_lead(pid text, lead jsonb, allow_name_duplicate boolean, actor uuid)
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

create or replace function crm.crm_update_lead(pid text, expected_version integer, lead jsonb, actor uuid)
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


commit;
