-- as: supabase/migrations/9999_x.sql
create policy p on storage . objects for select to anon using (bucket_id = 'f');
