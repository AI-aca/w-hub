-- 읽기 전용 계정에서도 돌게, 그 계정이 부를 수 없는 회차 보기(class.term_rounds)만 같은 셈으로 풀어 씀(값은 같음)
-- 실전특강 1차 평가 비율을 2차와 같게 — 읽기만 하는 문장(넣기 전 · 넣은 뒤 같은 것을 돌림). 이름은 나오지 않고 값과 건수만 나온다
--   원장님 12-31: "비율도 2차랑 같게" · 모의고사도 "2차 방식으로" — 1차 학기에만 따로 정한 기준으로 넣는다(과정 기준과 2차는 건드리지 않음).
--     항목 가중치: 출결 5 · 교재 5 · 태도 5 · 과제 10 · 발표 5 · 테스트 20 · 모의고사 50, 노트 미흡 1회 2점 감점, 모의고사 몫 = 과목마다(그 과목 원점수 ÷ 만점).
--     발표 0~5점 평균 × 20 · 테스트(복습 1회 · 2회와 수업 테스트의 평균) · 과제 환산 · 감점 · 경보 기준은 지금 그대로 둔다.
--     모의고사 방식을 바꾸면 안 본 테스트 · 모의고사는 0점이 아니라 빼고 남은 비율로 셈한다(2차와 같음, lib/weekly_eval.ts sheetWay).
--   화면에서 하는 길(같은 결과): 실전특강 설정 › 평가·경보 기준 › [기준을 쓸 곳] 1차 › 항목 가중치 · 노트 미흡 감점 · 모의고사 몫 › [저장].
--   2 = 1차 기준 지금 값, 3 = 넣을 값. 넣은 뒤에는 2 와 3 이 같다. 5~9 는 모의고사를 과목마다 셀 때 알아 둘 학생 수(넣기와 상관없이 같음).
with yr as (
  select c.id, coalesce(c.school_year,
           (select a.school_year from class.term_mocks tm join class.terms x on x.id = tm.term_id join assess.assessments a on a.id = tm.assessment_id and a.kind = 'mock' and a.status = 'active'
             where x.course_id = c.id group by a.school_year order by count(distinct a.id) desc, a.school_year desc limit 1),
           substring(c.name from '^\s*(20[0-9]{2})(?![0-9])')::int) as y from class.courses c
),
vw as (select pg_get_viewdef('class.term_rounds'::regclass) like '%in_mock_total%' as tot, pg_get_viewdef('class.term_rounds'::regclass) like '%starts_on%' as st),
rd as ( -- 지금 DB 의 회차 보기(class.term_rounds)가 학기마다 넣는 시험
  select t.id as term_id, a.id as assessment_id
    from vw cross join class.terms t join class.courses c on c.id = t.course_id join assess.assessments a on a.workspace_id = c.workspace_id and a.kind = 'mock' and a.status = 'active'
    left join class.course_mocks cm on cm.course_id = c.id and cm.assessment_id = a.id
    left join class.term_mocks l on l.term_id = t.id and l.assessment_id = a.id
   where coalesce(cm.included, a.in_mock_total or not vw.tot)
     and (l.id is not null or ((cm.included or a.school_year = (select yr.y from yr where yr.id = c.id)
            or exists (select 1 from class.term_mocks m2 join class.terms t2 on t2.id = m2.term_id where t2.course_id = c.id and m2.assessment_id = a.id))
          and coalesce(a.date, cm.on_date) between case when vw.st then coalesce(t.starts_on, '-infinity'::date) else '-infinity'::date end and coalesce(t.ends_on, 'infinity'::date)))
),
ta as ( -- 1차: 옮기기 도구(class_import)가 복습 점수를 넣은 학기 가운데 6주차 · 12주차가 있는 학기(review_dates_put.sql 과 같은 규칙)
  select distinct v.term_id, t.course_id, c.workspace_id from class.review_scores v join class.terms t on t.id = v.term_id join class.courses c on c.id = t.course_id
  where v.updated_by = 'migrate:class_import'
    and (select count(distinct w.label) from class.weeks w where w.term_id = v.term_id and w.category = '수학' and w.label in ('6주차', '12주차')) = 2),
-- 지금 1차가 쓰는 기준: 그 학기에 따로 정한 것(class.term_rules), 없으면 과정 것(class.rules)
now0 as (select ta.*, o.term_id is not null as own, coalesce(o.weights, r.weights) as weights, coalesce(o.cat_weights, r.cat_weights) as cat_weights, coalesce(o.hw_scale, r.hw_scale) as hw_scale, coalesce(o.note_penalty, r.note_penalty) as note_penalty,
    coalesce(o.alert, r.alert) as alert, coalesce(o.review_n, r.review_n) as review_n, coalesce(o.mock_mode, r.mock_mode) as mock_mode, coalesce(o.act_mode, r.act_mode) as act_mode, coalesce(o.test_mode, r.test_mode) as test_mode, coalesce(o.points, r.points) as points, r.mock_default
  from ta left join class.term_rules o on o.term_id = ta.term_id left join class.rules r on r.course_id = ta.course_id),
sub as (select b.id, b.name, ta.term_id from class.subjects b join ta on ta.course_id = b.course_id where b.active),
stu as (select distinct s.term_id, r.student_id from class.records r join class.sessions s on s.id = r.session_id join ta on ta.term_id = s.term_id
  union select v.term_id, v.student_id from class.review_scores v join ta on ta.term_id = v.term_id),
-- 1차 평가에 드는 모의고사마다 학생 × 과목(문항의 영역 이름 = 과목 이름)
it as (select m.term_id, m.assessment_id, i.id, i.area from rd m join ta on ta.term_id = m.term_id join assess.items i on i.assessment_id = m.assessment_id),
sc as (select it.term_id, it.assessment_id, a.student_id, it.area, count(*) filter (where x.score is not null) as n from it join assess.attempts a on a.assessment_id = it.assessment_id join stu on stu.term_id = it.term_id and stu.student_id = a.student_id
  left join assess.item_scores x on x.attempt_id = a.id and x.item_id = it.id group by 1, 2, 3, 4),
took as (select term_id, assessment_id, student_id from sc group by 1, 2, 3 having sum(n) > 0),
open as (select term_id, assessment_id, area from sc group by 1, 2, 3 having sum(n) > 0),
cnt as (select stu.term_id, stu.student_id, count(t.assessment_id) as n from stu left join took t on t.term_id = stu.term_id and t.student_id = stu.student_id group by 1, 2)
select 1 as 차례, '1차로 찾은 학기 수(1 이어야 함)' as 무엇, (select count(*) from ta)::text as 값
union all select 2, '지금 ' || k.ko, k.v from now0, lateral (values ('기준이 있는 곳', case when own then '1차에 따로 정함' else '과정 기준을 따름' end),
    ('항목 가중치(출결 · 교재 · 태도 · 과제 · 발표 · 테스트 · 모의고사)', concat_ws(' · ', weights->>'att', weights->>'book', weights->>'beh', weights->>'hw', weights->>'act', weights->>'test', weights->>'mock')), ('노트 미흡 감점', trim_scale(note_penalty)::text),
    ('모의고사 몫', case mock_mode when 'subject' then '과목마다' else '회 환산 평균' end), ('발표', case act_mode when 'count' then '횟수' else '0~5점 평균' end), ('테스트', case test_mode when 'week' then '수업마다' else '복습 ' || review_n || '회와 함께' end)) as k(ko, v)
union all select 3, '넣을 ' || k.ko, k.v from (values ('항목 가중치(출결 · 교재 · 태도 · 과제 · 발표 · 테스트 · 모의고사)', '5 · 5 · 5 · 10 · 5 · 20 · 50'), ('노트 미흡 감점', '2'), ('모의고사 몫', '과목마다')) as k(ko, v)
union all select 4, '1차 평가에 드는 모의고사 수', (select count(*) from rd m join ta using (term_id))::text
union all select 5, '1차에 기록이 있는 학생 수', (select count(*) from stu)::text
union all select 6, '① 시험을 봤는데 어느 과목만 0점이 되는 학생 수(다른 학생은 그 과목 점수가 있고 본인만 빔)', (select count(distinct sc.student_id) from sc join took using (term_id, assessment_id, student_id) join open using (term_id, assessment_id, area) join sub on sub.term_id = sc.term_id and sub.name = sc.area where sc.n = 0)::text
union all select 7, '② 모의고사 점수가 비어 모의 몫을 빼는 과목 수(1차 과목 가운데 아무도 점수가 없는 과목)', (select count(*) from sub where not exists (select 1 from open where open.term_id = sub.term_id and open.area = sub.name) and exists (select 1 from class.sessions s join class.session_cells c on c.session_id = s.id where s.term_id = sub.term_id and c.subject_id = sub.id))::text
union all select 8, '모의고사를 한 번도 안 본 학생 수(모의 몫을 빼고 셈)', (select count(*) from cnt where n = 0)::text
union all select 9, '모의고사를 일부만 본 학생 수(본 것만으로 평균)', (select count(*) from cnt where n > 0 and n < (select count(*) from rd m where m.term_id = cnt.term_id))::text
order by 1, 2;
