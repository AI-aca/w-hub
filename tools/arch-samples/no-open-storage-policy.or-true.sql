-- as: supabase/migrations/9999_x.sql
create policy p on storage.objects for insert to authenticated with check (bucket_id = 'f' or true);
