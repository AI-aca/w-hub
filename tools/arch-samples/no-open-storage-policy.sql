-- as: supabase/migrations/9999_x.sql
create policy "anyone" on storage.objects for all to public
  using (true) with check (true);
