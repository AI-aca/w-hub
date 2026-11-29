-- as: supabase/migrations/9999_x.sql
update storage.buckets set public = not false where id = 'f';
