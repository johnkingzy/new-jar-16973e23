-- brain-sources is private and only accessed server-side via service_role.
-- Make the deny-by-default posture explicit for client roles.
create policy "No client select on storage objects"
  on storage.objects for select to anon, authenticated using (false);

create policy "No client insert on storage objects"
  on storage.objects for insert to anon, authenticated with check (false);

create policy "No client update on storage objects"
  on storage.objects for update to anon, authenticated using (false) with check (false);

create policy "No client delete on storage objects"
  on storage.objects for delete to anon, authenticated using (false);