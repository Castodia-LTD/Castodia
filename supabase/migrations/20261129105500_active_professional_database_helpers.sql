begin;

create or replace function private.current_user_role()
returns text language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p
  where p.id = auth.uid() and p.is_active is true
$$;

create or replace function private.current_organisation_id()
returns uuid language sql stable security definer set search_path = ''
as $$
  select p.organisation_id from public.profiles p
  where p.id = auth.uid() and p.is_active is true
$$;

create or replace function private.current_user_organisation_id()
returns uuid language sql stable security definer set search_path = ''
as $$
  select private.current_organisation_id()
$$;

create or replace function private.current_user_is_manager()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(private.current_user_role() = 'manager', false)
$$;

create or replace function public.current_castodia_role()
returns text language sql stable security definer set search_path = ''
as $$
  select private.current_user_role()
$$;

create or replace function public.current_castodia_organisation_id()
returns uuid language sql stable security definer set search_path = ''
as $$
  select private.current_organisation_id()
$$;

create or replace function public.current_organisation_id()
returns uuid language sql stable security definer set search_path = ''
as $$
  select private.current_organisation_id()
$$;

revoke execute on function public.current_castodia_role(),
  public.current_castodia_organisation_id(), public.current_organisation_id()
  from public, anon;
grant execute on function public.current_castodia_role(),
  public.current_castodia_organisation_id(), public.current_organisation_id()
  to authenticated;

-- Retain the legacy function for rollback and dependency inspection.
-- The repository contains no application callers for this legacy RPC.
revoke execute on function public.record_medication_round(uuid, text, text, timestamptz, uuid, jsonb)
  from public, anon, authenticated;

revoke execute on function public.guard_memory_photo_update(),
  public.guard_memory_update(), public.rls_auto_enable()
  from public, anon, authenticated;

commit;
