-- as: supabase/migrations/9999_x.sql
comment on table people.students is E'it\'s; ok'; create policy p on storage.objects for select to anon using (bucket_id = 'f');
