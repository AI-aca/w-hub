-- as: supabase/migrations/9999_x.sql
do $a1$ begin create policy p on storage.objects for select to authenticated using (bucket_id = 'f'); end $a1$;
