begin;

-- Keep the existing production identity controls in migration history.
create or replace function private.guard_profile_privileged_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' or auth.role() = 'authenticated' then
    if tg_op = 'INSERT' and new.role not in ('manager', 'support') then
      raise exception 'Platform roles cannot be assigned by provider accounts' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and (
      new.role is distinct from old.role
      or new.organisation_id is distinct from old.organisation_id
      or new.id is distinct from old.id
    ) then
      raise exception 'Privileged profile fields cannot be changed by provider accounts' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function private.guard_profile_privileged_fields() from public, anon, authenticated;

drop trigger if exists guard_profile_privileged_fields on public.profiles;
create trigger guard_profile_privileged_fields
before insert or update on public.profiles
for each row execute function private.guard_profile_privileged_fields();

revoke update on public.profiles from public, anon, authenticated;
grant update (email, first_name, full_name, is_active, photo_url, surname, updated_at)
on public.profiles to authenticated;

-- Preserve production service-user photo access rules on rebuilt databases.
drop policy if exists "Authenticated users can view service user photos" on storage.objects;
create policy "Authenticated users can view service user photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'service-user-photos' and (
      exists (
        select 1 from public.service_users person
        join public.profiles actor on actor.id = auth.uid()
        where person.id::text = (storage.foldername(objects.name))[1]
          and person.organisation_id = actor.organisation_id
          and actor.is_active is true
          and actor.role in ('manager', 'support')
      )
      or exists (
        select 1 from public.service_users person
        join public.family_users family on family.service_user_id = person.id
        where person.id::text = (storage.foldername(objects.name))[1]
          and family.auth_user_id = auth.uid()
          and family.is_active is true
      )
    )
  );

drop policy if exists "Authenticated users can upload service user photos" on storage.objects;
create policy "Authenticated users can upload service user photos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'service-user-photos' and (
      exists (
        select 1 from public.service_users person
        join public.profiles actor on actor.id = auth.uid()
        where person.id::text = (storage.foldername(objects.name))[1]
          and person.organisation_id = actor.organisation_id
          and actor.is_active is true
          and actor.role = 'manager'
      )
    )
  );

drop policy if exists "Authenticated users can update service user photos" on storage.objects;
create policy "Authenticated users can update service user photos" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'service-user-photos' and (
      exists (
        select 1 from public.service_users person
        join public.profiles actor on actor.id = auth.uid()
        where person.id::text = (storage.foldername(objects.name))[1]
          and person.organisation_id = actor.organisation_id
          and actor.is_active is true
          and actor.role = 'manager'
      )
    )
  )
  with check (
    bucket_id = 'service-user-photos' and (
      exists (
        select 1 from public.service_users person
        join public.profiles actor on actor.id = auth.uid()
        where person.id::text = (storage.foldername(objects.name))[1]
          and person.organisation_id = actor.organisation_id
          and actor.is_active is true
          and actor.role = 'manager'
      )
    )
  );

drop policy if exists "Authenticated users can delete service user photos" on storage.objects;
create policy "Authenticated users can delete service user photos" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'service-user-photos' and (
      exists (
        select 1 from public.service_users person
        join public.profiles actor on actor.id = auth.uid()
        where person.id::text = (storage.foldername(objects.name))[1]
          and person.organisation_id = actor.organisation_id
          and actor.is_active is true
          and actor.role = 'manager'
      )
    )
  );

insert into storage.buckets (id, name, public)
values ('service-user-photos', 'service-user-photos', false)
on conflict (id) do update set public = false;

commit;
