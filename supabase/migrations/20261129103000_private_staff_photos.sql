begin;

create function private.can_access_staff_photo(object_name text, write_access boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles actor
    join public.profiles subject
      on subject.id::text = (storage.foldername(object_name))[1]
    where actor.id = auth.uid()
      and actor.is_active is true
      and (
        (
          actor.organisation_id = subject.organisation_id
          and actor.role in ('manager', 'support')
          and (not write_access or actor.role = 'manager')
        )
        or (
          actor.organisation_id is null
          and subject.organisation_id is null
          and subject.role in ('castodia_owner', 'castodia_admin')
          and actor.role in ('castodia_owner', 'castodia_admin')
          and (not write_access or actor.role = 'castodia_owner')
        )
      )
  );
$$;

revoke all on function private.can_access_staff_photo(text, boolean) from public, anon;
grant execute on function private.can_access_staff_photo(text, boolean) to authenticated;

drop policy if exists "Authenticated users can view staff photos" on storage.objects;
create policy "Authenticated users can view staff photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'staff-photos' and private.can_access_staff_photo(name, false));

drop policy if exists "Authenticated users can upload staff photos" on storage.objects;
create policy "Authenticated users can upload staff photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'staff-photos' and private.can_access_staff_photo(name, true));

drop policy if exists "Authenticated users can update staff photos" on storage.objects;
create policy "Authenticated users can update staff photos" on storage.objects
  for update to authenticated
  using (bucket_id = 'staff-photos' and private.can_access_staff_photo(name, true))
  with check (bucket_id = 'staff-photos' and private.can_access_staff_photo(name, true));

drop policy if exists "Authenticated users can delete staff photos" on storage.objects;
create policy "Authenticated users can delete staff photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'staff-photos' and private.can_access_staff_photo(name, true));

insert into storage.buckets (id, name, public)
values ('staff-photos', 'staff-photos', false)
on conflict (id) do update set public = false;

commit;
