-- as: supabase/migrations/9999_x.sql
insert into storage.buckets (id, name, public) select 'f', 'f', true;
