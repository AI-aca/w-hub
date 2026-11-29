-- as: supabase/migrations/9999_x.sql
update storage.buckets set public = true where id = 'student-files';
