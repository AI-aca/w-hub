-- as: supabase/migrations/9999_x.sql
-- 정상: to authenticated + 저장소·소유자 조건. 저장소 이름에 public·anon 글자가 들어가도, 역할에 따옴표를 붙여도, 문자열 안에 -- 가 있어도 막지 않는다
create policy "own read" on storage.objects for select to authenticated using (bucket_id = 'public-assets' and owner = auth.uid());
create policy "own upload" on storage.objects for insert to "authenticated" with check (bucket_id = 'anon-uploads' and owner = auth.uid());
create policy "note" on storage.objects for select to authenticated using (bucket_id = 'a--b' and owner = auth.uid());
insert into storage.buckets (id, name, public) values ('student-files', 'student-files', false);
insert into storage.buckets (id, name) values ('true', 'f');
