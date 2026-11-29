-- as: supabase/migrations/9999_x.sql
insert into storage.buckets (id, name) values ('f', 'f') on conflict (id) do update set public = true;
