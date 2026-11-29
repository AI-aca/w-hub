-- as: supabase/migrations/9999_x.sql
insert into storage.buckets (id, name, public) values ('f', 'f', false) on conflict (id) do update set public = excluded.public or true;
