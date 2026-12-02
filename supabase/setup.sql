-- ScoutConnect: Supabase storage setup. Paste into the Supabase SQL editor once, on a new project.
-- Both buckets are PRIVATE. People may upload only into a folder named after their own user id (the app uploads to
-- "<user id>/<file>"). Nobody reads files directly: the API server uses the service role key to hand out short-lived
-- signed links to the people who are allowed to see them.

insert into storage.buckets (id, name, public)
values ('athlete-photos', 'athlete-photos', false),
       ('verification-docs', 'verification-docs', false)
on conflict (id) do nothing;

do $$
declare b text;
begin
  foreach b in array array['athlete-photos', 'verification-docs'] loop
    execute format($f$drop policy if exists "%1$s own folder insert" on storage.objects$f$, b);
    execute format($f$drop policy if exists "%1$s own folder update" on storage.objects$f$, b);
    execute format($f$drop policy if exists "%1$s own folder select" on storage.objects$f$, b);

    execute format($f$create policy "%1$s own folder insert" on storage.objects for insert to authenticated
      with check (bucket_id = %1$L and (storage.foldername(name))[1] = auth.uid()::text)$f$, b);
    execute format($f$create policy "%1$s own folder update" on storage.objects for update to authenticated
      using (bucket_id = %1$L and (storage.foldername(name))[1] = auth.uid()::text)
      with check (bucket_id = %1$L and (storage.foldername(name))[1] = auth.uid()::text)$f$, b);
    execute format($f$create policy "%1$s own folder select" on storage.objects for select to authenticated
      using (bucket_id = %1$L and (storage.foldername(name))[1] = auth.uid()::text)$f$, b);
  end loop;
end $$;
