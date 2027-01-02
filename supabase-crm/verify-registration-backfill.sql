-- Isolated staging only; rollback synthetic rows.
begin; set local role service_role;
do $$ declare tok uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); ids text[]; p crm.crm_providers%rowtype; n integer; begin
 insert into crm.crm_providers(provider_id,cqc_provider_id,provider_name,stage,created_by,updated_by,imported_by) values('test-registration-a','0-test-registration-a','Synthetic registration fixture','do_not_contact',actor,actor,actor),('test-registration-b','0-test-registration-b','Synthetic missing fixture','new',actor,actor,actor);
 if not crm.crm_cqc_api_claim(tok) or crm.crm_cqc_api_claim(other) then raise exception 'Lease serialization failed'; end if;
 ids:=crm.crm_cqc_registration_candidates(tok,20);
 if not ('0-test-registration-a'=any(ids) and '0-test-registration-b'=any(ids)) then raise exception 'Candidate missing'; end if;
 n:=crm.crm_cqc_registration_save(tok,'[{"id":"0-test-registration-a","registeredOn":"2026-12-29","status":"dated","registrationStatus":"Registered"},{"id":"0-test-registration-b","registeredOn":null,"status":"not_found"}]');
 if n<>2 then raise exception 'Save count wrong'; end if;
 select * into p from crm.crm_providers where cqc_provider_id='0-test-registration-a';
 if p.registered_on<>date '2026-12-29' or p.stage<>'do_not_contact' or p.cqc_details->>'status' is distinct from 'Registered' then raise exception 'Date or lead stage not preserved'; end if;
 if (select registered_on from crm.crm_providers where cqc_provider_id='0-test-registration-b') is not null then raise exception 'Fabricated date'; end if;
 if crm.crm_cqc_registration_save(tok,'[{"id":"0-test-registration-a","registeredOn":"2026-01-01","status":"dated"}]')<>0 then raise exception 'Duplicate save'; end if;
 ids:=crm.crm_cqc_registration_candidates(tok,20);
 if '0-test-registration-a'=any(ids) or '0-test-registration-b'=any(ids) then raise exception 'Completed rows repeated'; end if;
 perform crm.crm_cqc_api_release(tok);
end $$;rollback;
