-- 실전특강 1차 평가 비율을 2차와 같게 — 넣는 문장(총괄이 실제 DB 에서 한 번)
--   원장님 12-31: "비율도 2차랑 같게" · 모의고사도 "2차 방식으로" — 1차 학기에만 따로 정한 기준으로 넣는다(과정 기준과 2차는 건드리지 않음).
--     항목 가중치: 출결 5 · 교재 5 · 태도 5 · 과제 10 · 발표 5 · 테스트 20 · 모의고사 50, 노트 미흡 1회 2점 감점, 모의고사 몫 = 과목마다(그 과목 원점수 ÷ 만점).
--     발표 0~5점 평균 × 20 · 테스트(복습 1회 · 2회와 수업 테스트의 평균) · 과제 환산 · 감점 · 경보 기준은 지금 그대로 둔다.
--     모의고사 방식을 바꾸면 안 본 테스트 · 모의고사는 0점이 아니라 빼고 남은 비율로 셈한다(2차와 같음, lib/weekly_eval.ts sheetWay).
--   화면에서 하는 길(같은 결과): 실전특강 설정 › 평가·경보 기준 › [기준을 쓸 곳] 1차 › 항목 가중치 · 노트 미흡 감점 · 모의고사 몫 › [저장].
--   지금 1차가 쓰는 기준을 그대로 베껴 1차 줄(class.term_rules)로 두고 셋(항목 가중치 · 노트 미흡 감점 · 모의고사 몫)만 바꾼다. 두 번 돌리면 두 번째는 바뀌는 것이 없다.
--   바꾸기 전 값은 바뀐 내역(class.change_log)과 감사 기록에 남는다. 되돌리기는 맨 아래 문장.
begin;
set local lock_timeout = '5s';
create temp table _now on commit drop as with ta as ( -- 1차: 옮기기 도구(class_import)가 복습 점수를 넣은 학기 가운데 6주차 · 12주차가 있는 학기(review_dates_put.sql 과 같은 규칙)
  select distinct v.term_id, t.course_id, c.workspace_id from class.review_scores v join class.terms t on t.id = v.term_id join class.courses c on c.id = t.course_id
  where v.updated_by = 'migrate:class_import'
    and (select count(distinct w.label) from class.weeks w where w.term_id = v.term_id and w.category = '수학' and w.label in ('6주차', '12주차')) = 2),
-- 지금 1차가 쓰는 기준: 그 학기에 따로 정한 것(class.term_rules), 없으면 과정 것(class.rules)
now0 as (select ta.*, o.term_id is not null as own, coalesce(o.weights, r.weights) as weights, coalesce(o.cat_weights, r.cat_weights) as cat_weights, coalesce(o.hw_scale, r.hw_scale) as hw_scale, coalesce(o.note_penalty, r.note_penalty) as note_penalty,
    coalesce(o.alert, r.alert) as alert, coalesce(o.review_n, r.review_n) as review_n, coalesce(o.mock_mode, r.mock_mode) as mock_mode, coalesce(o.act_mode, r.act_mode) as act_mode, coalesce(o.test_mode, r.test_mode) as test_mode, coalesce(o.points, r.points) as points, r.mock_default
  from ta left join class.term_rules o on o.term_id = ta.term_id left join class.rules r on r.course_id = ta.course_id)
select now0.*, '{"att":5,"book":5,"beh":5,"hw":10,"act":5,"test":20,"mock":50}'::jsonb as new_weights from now0;
do $$ begin
  if (select count(*) from _now) <> 1 then raise exception '1차로 찾은 학기가 하나가 아닙니다. 아무것도 넣지 않았습니다.'; end if;
  if exists (select 1 from _now where weights is null) then raise exception '과정 기준도 1차 기준도 없습니다. 아무것도 넣지 않았습니다.'; end if;
  if (select course_id from _now) is not null then perform pg_advisory_xact_lock(hashtext('weekly-rules|' || (select course_id from _now))); end if; -- 화면 저장(rulesSave)과 같은 잠금
end $$;
delete from _now where own and weights = new_weights and note_penalty = 2 and mock_mode = 'subject'; -- 이미 같으면 할 일이 없음
insert into core.audit_log (email, workspace_id, area, action, detail)
  select 'migrate:first_rules', workspace_id, 'scores_weekly', '1차 평가 비율을 2차와 같게', jsonb_build_object('term', term_id, 'course_id', course_id, 'own', own, 'was', jsonb_build_object('weights', weights, 'hw_scale', hw_scale, 'note_penalty', note_penalty, 'alert', alert, 'mock_default', coalesce(mock_default, '{}'::jsonb), 'cat_weights', cat_weights, 'review_n', review_n, 'mock_mode', mock_mode, 'act_mode', act_mode, 'test_mode', test_mode, 'points', points)) from _now;
insert into class.change_log (workspace_id, course_id, term_id, target, field, kind, before, after, label, email)
  select workspace_id, course_id, term_id, 'rules', '*', 'edit', jsonb_build_object('weights', weights, 'hw_scale', hw_scale, 'note_penalty', note_penalty, 'alert', alert, 'mock_default', coalesce(mock_default, '{}'::jsonb), 'cat_weights', cat_weights, 'review_n', review_n, 'mock_mode', mock_mode, 'act_mode', act_mode, 'test_mode', test_mode, 'points', points),
    jsonb_build_object('weights', new_weights, 'hw_scale', hw_scale, 'note_penalty', 2, 'alert', alert, 'mock_default', coalesce(mock_default, '{}'::jsonb), 'cat_weights', cat_weights, 'review_n', review_n, 'mock_mode', 'subject', 'act_mode', act_mode, 'test_mode', test_mode, 'points', points), '이 학기 기준', 'migrate:first_rules' from _now;
insert into class.term_rules (term_id, weights, cat_weights, hw_scale, note_penalty, alert, review_n, mock_mode, act_mode, test_mode, points, updated_by)
  select term_id, new_weights, cat_weights, hw_scale, 2, alert, review_n, 'subject', act_mode, test_mode, points, 'migrate:first_rules' from _now
  on conflict (term_id) do update set weights = excluded.weights, note_penalty = excluded.note_penalty, mock_mode = excluded.mock_mode, updated_by = excluded.updated_by, updated_at = now()
  returning term_id as 학기, weights as 항목_가중치, note_penalty as 노트_감점, mock_mode as 모의고사_몫;
commit;

-- 되돌리기(필요할 때만 따로): 1차에 따로 정한 기준이 없던 때로(과정 기준을 따름). 감사 기록의 own 이 true 였으면 둘째 문장으로 앞 값을 되돌린다.
--   delete from class.term_rules where updated_by = 'migrate:first_rules' and term_id = (select (l.detail->>'term')::bigint from (select * from core.audit_log where action = '1차 평가 비율을 2차와 같게' order by id desc limit 1) l where l.detail->>'own' = 'false');
--   update class.term_rules t set weights = l.detail->'was'->'weights', note_penalty = (l.detail->'was'->>'note_penalty')::numeric, mock_mode = l.detail->'was'->>'mock_mode', updated_at = now()
--     from (select * from core.audit_log where action = '1차 평가 비율을 2차와 같게' order by id desc limit 1) l where l.detail->>'own' = 'true' and t.term_id = (l.detail->>'term')::bigint;
