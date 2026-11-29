-- as: supabase/migrations/9999_x.sql
alter table if exists storage.objects disable row level security;
