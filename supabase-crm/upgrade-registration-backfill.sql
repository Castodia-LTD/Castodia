-- Apply to staging first. Production requires explicit approval.
-- Dedicated CRM only: backfill fills missing provider dates without creating leads.
begin;
create table crm.crm_cqc_reg_job (
  singleton boolean primary key default true check(singleton),
  run_id uuid,
  state text not null default 'idle' check(state in ('idle','running','paused','complete')),
  lease_token uuid,
  lease_until timestamptz,
  lease_ids text[] not null default '{}',
  request_slots timestamptz[] not null default '{}',
  retry_not_before timestamptz,
  last_error text not null default ''
);
create table crm.crm_cqc_reg_queue (
  cqc_provider_id text primary key,
  run_id uuid not null,
  state text not null default 'pending' check(state in ('pending','enriched','no_date','not_found','skipped','failed')),
  attempts integer not null default 0 check(attempts>=0),
  failures integer not null default 0 check(failures>=0),
  checked_at timestamptz,
  last_error text not null default ''
);
create index crm_cqc_reg_queue_run_idx on crm.crm_cqc_reg_queue(run_id,state,cqc_provider_id);
alter table crm.crm_cqc_reg_job enable row level security;
alter table crm.crm_cqc_reg_queue enable row level security;
revoke all on crm.crm_cqc_reg_job,crm.crm_cqc_reg_queue from public,anon,authenticated;
grant select,insert,update on crm.crm_cqc_reg_job,crm.crm_cqc_reg_queue to service_role;
insert into crm.crm_cqc_reg_job(singleton) values(true);

create function crm.crm_cqc_reg_progress()
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('state',j.state,'runId',j.run_id,'lastError',j.last_error,
    'total',count(q.cqc_provider_id),
    'processed',count(q.cqc_provider_id) filter(where q.state<>'pending'),
    'enriched',count(q.cqc_provider_id) filter(where q.state='enriched'),
    'noDate',count(q.cqc_provider_id) filter(where q.state='no_date'),
    'notFound',count(q.cqc_provider_id) filter(where q.state='not_found'),
    'skipped',count(q.cqc_provider_id) filter(where q.state='skipped'),
    'failed',count(q.cqc_provider_id) filter(where q.state='failed'),
    'waitMs', greatest(0,ceil(extract(epoch from (greatest(j.retry_not_before,(select max(s)+interval '6.5 seconds' from unnest(j.request_slots) s))-clock_timestamp()))*1000)))
  from crm.crm_cqc_reg_job j left join crm.crm_cqc_reg_queue q on q.run_id=j.run_id
  where j.singleton group by j.singleton,j.run_id,j.state,j.last_error,j.retry_not_before;
$$;
revoke all on function crm.crm_cqc_reg_progress() from public,anon,authenticated;
grant execute on function crm.crm_cqc_reg_progress() to service_role;

create function crm.crm_cqc_reg_status()
returns jsonb language sql stable security invoker set search_path='' as $$
  select crm.crm_cqc_reg_progress()||jsonb_build_object(
    'linked',count(*),'known',count(*) filter(where p.registered_on is not null),
    'eligible',count(*) filter(where p.registered_on is null and q.cqc_provider_id is null and p.cqc_provider_id ~ '^[A-Za-z0-9-]{1,80}$' and p.cqc_provider_id !~* '^(manual-|cqc-)'),
    'unresolved',count(*) filter(where p.registered_on is null and q.state in ('no_date','not_found','failed')))
  from crm.crm_providers p left join crm.crm_cqc_reg_queue q on q.cqc_provider_id=p.cqc_provider_id
  where p.merged_into is null and p.cqc_provider_id is not null;
$$;
revoke all on function crm.crm_cqc_reg_status() from public,anon,authenticated;
grant execute on function crm.crm_cqc_reg_status() to service_role;

-- One durable lease across all browser tabs/requests. Rate reservations are retained
-- across job boundaries and failures; 65 seconds provides a margin for dispatch.
create function crm.crm_cqc_reg_command(action text, token uuid, outcomes jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  j crm.crm_cqc_reg_job%rowtype;
  tick timestamptz;
  ids text[];
  available integer;
  item jsonb;
  pid text;
  outcome text;
  regdate date;
  regstatus text;
  tries integer;
  wait_seconds integer;
  delay_until timestamptz;
  pause_job boolean:=false;
  last_message text:='';
begin
  select * into j from crm.crm_cqc_reg_job where singleton for update;
  tick:=clock_timestamp();
  if action='start' then
    if j.state in ('running','paused') then
      update crm.crm_cqc_reg_job set state='running',last_error='' where singleton;
    else
      j.run_id:=gen_random_uuid();
      insert into crm.crm_cqc_reg_queue(cqc_provider_id,run_id)
        select p.cqc_provider_id,j.run_id from crm.crm_providers p
        where p.merged_into is null and p.registered_on is null
          and p.cqc_provider_id ~ '^[A-Za-z0-9-]{1,80}$'
          and p.cqc_provider_id !~* '^(manual-|cqc-)'
          and not exists(select 1 from crm.crm_cqc_reg_queue q where q.cqc_provider_id=p.cqc_provider_id)
        order by p.cqc_provider_id limit 2000 on conflict(cqc_provider_id) do nothing;
      update crm.crm_cqc_reg_job set run_id=j.run_id,state=case when found then 'running' else 'complete' end,
        lease_token=null,lease_until=null,lease_ids='{}',last_error='' where singleton;
    end if;
    return jsonb_build_object('status','started','progress',crm.crm_cqc_reg_progress());
  elsif action='pause' then
    update crm.crm_cqc_reg_job set state='paused' where singleton and state='running';
    return jsonb_build_object('status','paused','progress',crm.crm_cqc_reg_progress());
  elsif action='claim' then
    if j.state<>'running' then return jsonb_build_object('status',j.state,'progress',crm.crm_cqc_reg_progress()); end if;
    if j.lease_until>tick then return jsonb_build_object('status','busy','waitMs',2000,'progress',crm.crm_cqc_reg_progress()); end if;
    if j.retry_not_before>tick then
      return jsonb_build_object('status','wait','waitMs',ceil(extract(epoch from(j.retry_not_before-tick))*1000),'progress',crm.crm_cqc_reg_progress());
    end if;
    -- The ordinary change sync may have filled a date or merged a lead while queued.
    update crm.crm_cqc_reg_queue q set state='skipped',checked_at=tick where q.run_id=j.run_id and q.state='pending'
      and not exists(select 1 from crm.crm_providers p where p.cqc_provider_id=q.cqc_provider_id and p.merged_into is null and p.registered_on is null);
    if not exists(select 1 from crm.crm_cqc_reg_queue q where q.run_id=j.run_id and q.state='pending') then
      update crm.crm_cqc_reg_job set state='complete',lease_token=null,lease_until=null,lease_ids='{}' where singleton;
      return jsonb_build_object('status','complete','progress',crm.crm_cqc_reg_progress());
    end if;
    select coalesce(array_agg(s),array[]::timestamptz[]) into j.request_slots from unnest(j.request_slots) s where s>tick-interval '65 seconds';
    available:=100-cardinality(j.request_slots);
    if available<=0 then
      select min(s)+interval '65 seconds' into delay_until from unnest(j.request_slots) s;
      return jsonb_build_object('status','wait','waitMs',greatest(100,ceil(extract(epoch from(delay_until-tick))*1000)),'progress',crm.crm_cqc_reg_progress());
    end if;
    -- Pace ten-request microbatches as well as bounding the rolling window.
    select max(s)+interval '6.5 seconds' into delay_until from unnest(j.request_slots) s;
    if delay_until>tick then return jsonb_build_object('status','wait','waitMs',ceil(extract(epoch from(delay_until-tick))*1000),'progress',crm.crm_cqc_reg_progress()); end if;
    if token is null then raise exception 'Lease token required'; end if;
    select array_agg(candidate.cqc_provider_id order by candidate.cqc_provider_id) into ids
      from (select q.cqc_provider_id from crm.crm_cqc_reg_queue q where q.run_id=j.run_id and q.state='pending'
        order by q.cqc_provider_id limit least(10,available)) candidate;
    update crm.crm_cqc_reg_job set lease_token=token,lease_until=tick+interval '90 seconds',lease_ids=ids,
      request_slots=j.request_slots||array_fill(tick,array[cardinality(ids)]),retry_not_before=null where singleton;
    update crm.crm_cqc_reg_queue q set attempts=attempts+1 where q.run_id=j.run_id and q.cqc_provider_id=any(ids);
    return jsonb_build_object('status','claimed','ids',to_jsonb(ids),'progress',crm.crm_cqc_reg_progress());
  elsif action='finish' then
    if token is null or j.lease_token is distinct from token or j.lease_until is null or j.lease_until<=tick then
      return jsonb_build_object('status','stale','progress',crm.crm_cqc_reg_progress());
    end if;
    if jsonb_typeof(outcomes) is distinct from 'array' or jsonb_array_length(outcomes)<>cardinality(j.lease_ids) then raise exception 'Invalid result batch'; end if;
    if (select count(distinct value->>'id') from jsonb_array_elements(outcomes))<>cardinality(j.lease_ids) then raise exception 'Duplicate or missing result'; end if;
    for item in select value from jsonb_array_elements(outcomes) loop
      pid:=item->>'id';outcome:=item->>'kind';
      if pid is null or not(pid=any(j.lease_ids)) or outcome is null or outcome not in ('ok','not_found','retry','rate_limit','auth') then raise exception 'Invalid result'; end if;
      select failures into tries from crm.crm_cqc_reg_queue where cqc_provider_id=pid and run_id=j.run_id and state='pending';
      if not found then raise exception 'Unexpected queue result'; end if;
      if outcome='ok' then
        regdate:=(item->>'registeredOn')::date;regstatus:=left(coalesce(item->>'providerStatus',''),200);
        -- Update only missing official fields. A concurrently refreshed or merged lead wins.
        update crm.crm_providers p set registered_on=regdate,
          cqc_details=case when coalesce(p.cqc_details->>'status','')='' and regstatus<>'' then jsonb_set(p.cqc_details,'{status}',to_jsonb(regstatus)) else p.cqc_details end
          where p.cqc_provider_id=pid and p.merged_into is null and p.registered_on is null;
        update crm.crm_cqc_reg_queue set state=case when not found then 'skipped' when regdate is null then 'no_date' else 'enriched' end,
          checked_at=tick,last_error='' where cqc_provider_id=pid and run_id=j.run_id;
      elsif outcome='not_found' then
        update crm.crm_cqc_reg_queue set state='not_found',checked_at=tick,last_error='CQC record not found' where cqc_provider_id=pid and run_id=j.run_id;
      elsif outcome='auth' then
        pause_job:=true;last_message:='CQC rejected the subscription credential. Verify it before resuming.';
        update crm.crm_cqc_reg_queue set last_error='CQC authentication failed' where cqc_provider_id=pid and run_id=j.run_id;
      elsif outcome='rate_limit' then
        wait_seconds:=greatest(60,least(604800,coalesce((item->>'retrySeconds')::integer,60)));
        delay_until:=greatest(delay_until,tick+make_interval(secs=>wait_seconds));
        if not pause_job then last_message:='CQC requested a rate-limit pause; progress saved.'; end if;
        update crm.crm_cqc_reg_queue set last_error='CQC rate limit' where cqc_provider_id=pid and run_id=j.run_id;
      else
        tries:=tries+1;
        if tries>=3 then
          update crm.crm_cqc_reg_queue set state='failed',failures=tries,checked_at=tick,last_error='CQC request failed after three attempts' where cqc_provider_id=pid and run_id=j.run_id;
        else
          delay_until:=greatest(delay_until,tick+make_interval(secs=>10*tries));
          update crm.crm_cqc_reg_queue set failures=tries,last_error='Transient CQC request failure' where cqc_provider_id=pid and run_id=j.run_id;
        end if;
      end if;
    end loop;
    update crm.crm_cqc_reg_job set lease_token=null,lease_until=null,lease_ids='{}',
      retry_not_before=delay_until,last_error=last_message,
      state=case when not exists(select 1 from crm.crm_cqc_reg_queue q where q.run_id=j.run_id and q.state='pending') then 'complete'
        when pause_job or j.state='paused' then 'paused' else 'running' end where singleton;
    return jsonb_build_object('status','saved','progress',crm.crm_cqc_reg_progress());
  else raise exception 'Unknown registration backfill action';
  end if;
end;
$$;
revoke all on function crm.crm_cqc_reg_command(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function crm.crm_cqc_reg_command(text,uuid,jsonb) to service_role;
commit;
