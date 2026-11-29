-- as: supabase/migrations/9999_x.sql
-- 'to' 를 빼면 public 이다
create policy "upload" on storage.objects for insert with check (bucket_id = 'student-files');
