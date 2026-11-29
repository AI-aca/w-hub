-- as: supabase/migrations/9999_x.sql
do $a1$ begin update storage.buckets set public = false where id = 'f'; end $a1$;
