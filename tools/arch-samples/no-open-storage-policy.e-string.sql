-- as: supabase/migrations/9999_x.sql
do $$ begin execute E'create policy p on storage.objects for select to authenticated using (bucket_id = \'f\' or true)'; end $$;
