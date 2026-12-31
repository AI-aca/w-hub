-- 0057(담임을 학기마다) 을 넣은 바로 뒤, 서버 함수를 올리기 전에 돌린다. 읽기 전용 · 숫자와 지문만(이름 · 학생 번호는 내지 않음).
--   앞 두 줄: 0057_before.sql 의 결과와 줄 수 · 담임이 있는 줄 · 담임 지문이 같아야 한다(그사이 선생님들이 담임을 고쳤으면 다를 수 있다 — 사람이 적은 때에 넣는다).
--   뒤 두 줄(새 표): 서버 함수를 올리기 전이면 줄 수 0. '접근 막음' 은 네 가지가 모두 맞아야 true — 줄 단위 보호 켜짐 · 규칙 있음 · 서버 역할은 읽고 씀 · 밖(anon · authenticated)은 못 읽음.
begin transaction read only;
with rights as (
  select c.relname as t,
         c.relrowsecurity
         and exists (select 1 from pg_policies p where p.schemaname = 'class' and p.tablename = c.relname and p.policyname = 'whub_app_all')
         and has_table_privilege('whub_app', c.oid, 'select, insert, update, delete')
         and not exists (select 1 from pg_roles r where r.rolname in ('anon', 'authenticated') and has_table_privilege(r.rolname, c.oid, 'select, insert, update, delete')) as ok
  from pg_class c where c.relnamespace = 'class'::regnamespace and c.relname in ('term_class_homerooms', 'term_student_homerooms')
)
select w.what as "무엇", w.n as "줄 수", w.home as "담임이 있는 줄", w.print as "담임 지문", w.ok as "접근 막음"
from (
  select 1 as o, '반(과정에 적힌 반 담임)' as what, count(*) as n, count(homeroom_staff_id) as home,
         md5(coalesce(string_agg(id || ':' || coalesce(homeroom_staff_id::text, '-'), ',' order by id), '')) as print, null::boolean as ok
  from class.classes
  union all
  select 2, '수강(과정에 적힌 학생별 담임)', count(*), count(homeroom_staff_id),
         md5(coalesce(string_agg(course_id || ':' || student_id || ':' || coalesce(homeroom_staff_id::text, '-'), ',' order by course_id, student_id), '')), null
  from class.enrollments
  union all
  select 3, '새 표: 학기마다 반 담임', count(*), count(staff_id), null, (select ok from rights where t = 'term_class_homerooms') from class.term_class_homerooms
  union all
  select 4, '새 표: 학기마다 학생별 담임', count(*), count(staff_id), null, (select ok from rights where t = 'term_student_homerooms') from class.term_student_homerooms
) w order by w.o;
rollback;
