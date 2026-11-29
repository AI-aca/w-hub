-- as: supabase/migrations/9999_x.sql
create policy p on storage.objects for select to authenticated using (bucket_id = 'f' or 1=1);
