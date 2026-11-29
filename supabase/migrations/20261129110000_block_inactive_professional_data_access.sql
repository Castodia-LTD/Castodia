begin;

-- Evaluate current account status on every data request, including when the
-- caller still holds a valid access token issued before offboarding.
create function private.active_professional_or_non_professional()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from public.profiles
    where id = (select auth.uid()) and is_active is not true
  )
$$;

revoke all on function private.active_professional_or_non_professional() from public, anon;
grant execute on function private.active_professional_or_non_professional() to authenticated;

-- Restrictive policies combine with the existing tenant, role and family
-- policies. Accounts without a professional profile still need a positive
-- grant from an existing policy. Tables without policies remain default-deny.
do $$
declare
  relation record;
begin
  for relation in
    select distinct n.nspname, c.relname
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_policy p on p.polrelid = c.oid
    where c.relrowsecurity
      and (n.nspname = 'public' or (n.nspname = 'storage' and c.relname = 'objects'))
  loop
    execute format(
      'create policy deny_inactive_professional on %I.%I as restrictive
       for all to authenticated
       using ((select private.active_professional_or_non_professional()))
       with check ((select private.active_professional_or_non_professional()))',
      relation.nspname, relation.relname
    );
  end loop;
end
$$;

commit;
