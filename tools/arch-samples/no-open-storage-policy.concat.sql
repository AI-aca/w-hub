-- as: supabase/migrations/9999_x.sql
do $$ begin execute 'create policy p on storage.' || 'objects for select to authenticated using (bucket_id = ''f'')'; end $$;
