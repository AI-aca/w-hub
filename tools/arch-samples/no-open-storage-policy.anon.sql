-- as: supabase/migrations/9999_x.sql
create policy "read" on storage.objects for select to anon using (bucket_id = 'student-files');
