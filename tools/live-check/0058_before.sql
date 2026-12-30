-- 0058(담임을 학기마다) 을 넣기 바로 앞에 돌린다. 읽기 전용 · 숫자와 지문만(이름 · 학생 번호는 내지 않음).
--   결과 표를 그대로 남겨 두었다가 넣은 뒤 0058_after.sql 의 같은 줄과 견준다. '담임 지문' 이 같으면 있는 담임 값이 하나도 바뀌지 않은 것이다.
--   '새 표가 이미 있음' 은 false 여야 한다(true 면 이미 넣은 것 — 다시 넣어도 바뀌는 것은 없다).
begin transaction read only;
select w.what as "무엇", w.n as "줄 수", w.home as "담임이 있는 줄", w.print as "담임 지문",
       to_regclass('class.term_class_homerooms') is not null or to_regclass('class.term_student_homerooms') is not null as "새 표가 이미 있음"
from (
  select 1 as o, '반(과정에 적힌 반 담임)' as what, count(*) as n, count(homeroom_staff_id) as home,
         md5(coalesce(string_agg(id || ':' || coalesce(homeroom_staff_id::text, '-'), ',' order by id), '')) as print
  from class.classes
  union all
  select 2, '수강(과정에 적힌 학생별 담임)', count(*), count(homeroom_staff_id),
         md5(coalesce(string_agg(course_id || ':' || student_id || ':' || coalesce(homeroom_staff_id::text, '-'), ',' order by course_id, student_id), ''))
  from class.enrollments
) w order by w.o;
rollback;
