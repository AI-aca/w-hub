-- as: supabase/migrations/9999_x.sql
update storage.buckets set public = (select true) where id = 'f';
