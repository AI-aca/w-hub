-- 만든 학생 리포트가 나중에 바뀌지 않게 하는 두 칸(총괄 승인 12-29, 0052 다음 · 서버 함수보다 먼저).
--   1) class.report_sets.class_on: 학생 명단(student_ids)과 반을 정한 날. 비어 있으면 0052 의 규칙(대상 · 끝 주)으로 본다.
--   2) class.terms.report_last_no: 그 학기에서 마지막으로 내준 리포트 번호. 지운 번호를 다시 내주지 않는다(발송 기록이 남아 있음).
-- 더하기만 한다. 처음 값 = 지금 그 학기에 있는 리포트 · 기간 · 총평 · 실행 계획 · 발송 기록의 가장 큰 번호. 다시 실행해도 이미 더 큰 값은 줄지 않는다.
-- 되돌리기(서버 함수를 이 칸을 읽지 않는 판으로 먼저 되돌린 뒤. 만든 때의 반을 본 날과 내준 번호 기억이 없어진다):
--   alter table class.report_sets drop column if exists class_on; alter table class.terms drop column if exists report_last_no;

set lock_timeout = '5s';

alter table class.report_sets add column if not exists class_on date;
alter table class.terms add column if not exists report_last_no int not null default 0 check (report_last_no >= 0);

update class.terms t set report_last_no = x.no
  from (select term_id, max(no)::int as no from (
          select term_id, no from class.report_sets union all select term_id, no from class.report_periods
          union all select term_id, k from class.reports union all select term_id, k from class.report_plans
          union all select term_id, k from class.sends where kind = 'report') a group by term_id) x
 where x.term_id = t.id and x.no > t.report_last_no;
