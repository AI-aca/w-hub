-- W-HUB 0056: 2028학년도 모의고사 셋의 빈 시행일 채우기(총괄 지시 12-30). 옛 자료에서 옮길 때 시행일이 없어 비어 있던 것이다.
--   mock.exams:7 = 2026-11-07 · mock.exams:8 = 2026-11-21 · mock.exams:9 = 2026-11-21
-- 작업공간 · 종류 · 학년도 · 옛 자료 번호가 모두 맞고 시행일이 비어 있을 때만 채운다. 이미 적힌 날은 그대로 두므로 다시 실행해도 같다.
-- 판 번호(ver)와 마지막으로 고친 때 · 사람은 그대로 둔다: 사람이 고친 것이 아니고, 시행일 칸 저장은 보고 있던 값과 견주므로 열어 둔 화면이 덮어쓰지 않는다.
-- 넣기 전 · 뒤 확인(읽기만): supabase/checks/0056/ 의 before.sql · impact.sql(달라지는 학기 평가) · after.sql
-- 되돌리기(그사이 선생님이 고친 날은 남는다):
--   update assess.assessments a set date = null from (values ('mock.exams:7', date '2026-11-07'), ('mock.exams:8', date '2026-11-21'), ('mock.exams:9', date '2026-11-21')) as d(ref, on_date)
--    where a.workspace_id = 'weiz' and a.kind = 'mock' and a.school_year = 2028 and a.legacy_ref = d.ref and a.date = d.on_date;

set lock_timeout = '5s';

update assess.assessments a set date = d.on_date
  from (values ('mock.exams:7', date '2026-11-07'), ('mock.exams:8', date '2026-11-21'), ('mock.exams:9', date '2026-11-21')) as d(ref, on_date)
 where a.workspace_id = 'weiz' and a.kind = 'mock' and a.school_year = 2028 and a.legacy_ref = d.ref and a.date is null;
