-- Staging/dedicated CRM project only. Synthetic data; rollback.
begin;
set local role service_role;
do $$
declare actor uuid:='00000000-0000-4000-8000-000000000001'; token uuid:='00000000-0000-4000-8000-000000000002'; r jsonb; lead_id text; old_through timestamptz; new_through timestamptz; p crm.crm_providers%rowtype;
  updates jsonb:='[{"provider":{"id":"test-cqc-sync","name":"Synthetic Care","type":"Social Care Org","status":"Registered","registeredOn":"2026-12-01","region":"South West","address":"Test","postcode":"EX1","phone":"","activities":"Personal care"},"location":{"id":"test-location","name":"Synthetic Location","region":"South West","serviceTypes":"Supported living","registeredOn":"2026-12-02","registrationStatus":"Registered"},"allow_new":true}]';
begin
 select completed_through into old_through from crm.crm_cqc_sync where kind='location';
 r:=crm.crm_cqc_claim('location',token,actor);
 if r->>'status'<>'claimed' then raise exception 'Claim failed'; end if;
 r:=crm.crm_cqc_claim('location',gen_random_uuid(),actor);
 if r->>'status'<>'busy' then raise exception 'Concurrent claim allowed'; end if;
 r:=crm.crm_cqc_finish('location',gen_random_uuid(),updates,1,1,false,actor);
 if r->>'status'<>'stale' then raise exception 'Stale lease accepted'; end if;
 r:=crm.crm_cqc_finish('location',token,updates,1,1,false,actor);
 if r->>'status'<>'saved' or (r->>'created')::int<>1 then raise exception 'Sync create failed: %',r; end if;
 select provider_id into lead_id from crm.crm_providers where cqc_provider_id='test-cqc-sync';
 if not crm.crm_record_activity(lead_id,0,'do_not_contact',null,'Synthetic suppression','other',actor) then raise exception 'Opt-out failed'; end if;
 r:=crm.crm_cqc_claim('location',token,actor);
 if (r->>'offset')::int<>1 then raise exception 'Checkpoint not retained'; end if;
 r:=crm.crm_cqc_finish('location',token,updates,1,0,true,actor);
 if (r->>'updated')::int<>1 then raise exception 'Sync retry failed'; end if;
 select * into p from crm.crm_providers where provider_id=lead_id;
 if p.stage<>'do_not_contact' or jsonb_array_length(p.history)<>1 or jsonb_array_length(p.locations)<>1 or p.registered_on<>'2026-12-01'::date then raise exception 'Refresh did not preserve lead'; end if;
 select completed_through into new_through from crm.crm_cqc_sync where kind='location';
 if new_through<=old_through then raise exception 'Window did not advance'; end if;
end;
$$;
rollback;
