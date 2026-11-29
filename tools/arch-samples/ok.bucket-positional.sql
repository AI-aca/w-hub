-- as: supabase/migrations/9999_x.sql
-- 정상: 칸 목록 없이 넣어도 public(6번째 칸)이 거짓이면 막지 않는다(id '1' 을 참으로 읽지 않게)
insert into storage.buckets values ('1', 'f', null, now(), now(), false);
insert into storage.buckets values ('1', 'f');
