-- Dedicated CRM test project only, AFTER setup.sql. Synthetic records; rollback at end.
begin;
do $$
declare actor uuid := '00000000-0000-4000-8000-000000000001';
  lead jsonb := '{"provider_name":"CRM Fixture Example Care","lead_source":"research","source_url":"","manager_name":"Fixture Manager","manager_source_url":"https://example.invalid/manager","contact_name":"","contact_role":"","business_email":"info@example.invalid","business_phone":"","business_website":"","business_address":"","business_postcode":"","business_region":"Devon","business_service_type":"Supported living","estimated_annual_value_pence":300000,"cqc_provider_id":null,"stage":"contacted","follow_up_on":"2027-01-05","note":"Synthetic note"}';
  imported jsonb := '[{"provider_id":"test-crm-123","provider_name":"CRM Fixture Example Care","provider_type":"Care","registered_on":"2026-12-01","latest_location_registration":"2026-12-02","search_text":"Fixture","regions":"South West","service_types":"Supported living","locations":[{"id":"test-loc","name":"Fixture location"}]}]';
  result jsonb; row_data crm.crm_providers%rowtype;
begin
  if has_function_privilege('anon','crm.crm_create_lead(text,jsonb,boolean,uuid)','execute') or has_function_privilege('authenticated','crm.crm_link_cqc(text,integer,text,boolean,uuid)','execute') then raise exception 'Public function grant'; end if;
  result:=crm.crm_create_lead('manual-test-fixture',lead,false,actor);
  if result->>'status'<>'created' then raise exception 'Create failed: %',result; end if;
  result:=crm.crm_create_lead('manual-test-duplicate',lead,false,actor);
  if result->>'status'<>'name_duplicate' then raise exception 'Expected duplicate'; end if;
  perform crm.crm_import_providers(imported,actor);
  result:=crm.crm_link_cqc('manual-test-fixture',0,'test-crm-123',false,actor);
  if result->>'status'<>'confirmation_required' then raise exception 'Expected confirmation'; end if;
  result:=crm.crm_link_cqc('manual-test-fixture',0,'test-crm-123',true,actor);
  if result->>'status'<>'linked' then raise exception 'Link failed'; end if;
  perform crm.crm_import_providers(imported,actor);
  select * into row_data from crm.crm_providers where provider_id='manual-test-fixture';
  if row_data.cqc_provider_id<>'test-crm-123' or row_data.stage<>'contacted' or row_data.follow_up_on<>'2027-01-05'::date or row_data.history->0->>'note'<>'Synthetic note' or row_data.manager_name<>'Fixture Manager' or row_data.manager_source_url<>'https://example.invalid/manager' or row_data.business_email<>'info@example.invalid' or jsonb_array_length(row_data.locations)<>1 then raise exception 'Link/import did not preserve lead'; end if;
  if (select count(*) from crm.crm_providers where cqc_provider_id='test-crm-123' and merged_into is null)<>1 then raise exception 'Duplicate after refresh'; end if;
  if not crm.crm_record_activity('manual-test-fixture',1,'do_not_contact',null,'Synthetic opt out','other',actor) then raise exception 'Activity failed'; end if;
  perform crm.crm_import_providers(imported,actor);
  if (select stage from crm.crm_providers where provider_id='manual-test-fixture')<>'do_not_contact' then raise exception 'Import cleared suppression'; end if;
  if crm.crm_update_lead('manual-test-fixture',1,lead,actor) then raise exception 'Stale update accepted'; end if;
  select * into row_data from crm.crm_providers where provider_id='manual-test-fixture';
  if not crm.crm_update_lead('manual-test-fixture',row_data.version,lead||'{"manager_name":"Updated Fixture Manager"}'::jsonb,actor) then raise exception 'Manager update failed'; end if;
  if (select manager_name from crm.crm_providers where provider_id='manual-test-fixture')<>'Updated Fixture Manager' then raise exception 'Manager update not persisted'; end if;
end;
$$;
rollback;
