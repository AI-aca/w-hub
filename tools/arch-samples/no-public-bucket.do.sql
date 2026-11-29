-- as: supabase/migrations/9999_x.sql
do $$ begin insert into storage.buckets (id, name) values ('f', 'f'); end $$;
