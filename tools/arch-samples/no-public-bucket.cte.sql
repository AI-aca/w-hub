-- as: supabase/migrations/9999_x.sql
with b as (select 'f' as id) insert into storage.buckets (id, name, public) select id, id, true from b;
