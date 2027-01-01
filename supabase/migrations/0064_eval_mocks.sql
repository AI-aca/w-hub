-- 실전특강 평가 · 리포트에 드는 모의고사를 사람이 체크하지 않고 셈으로 정한다(원장님 결정 12-31, 0059 다음 · 서버 함수보다 먼저).
--   평가에 드는 시험 = 그 학기의 모의고사(과정 학년도의 시험이거나 전에 그 과정의 학기에 손으로 이은 시험 가운데, 그 학기 기간 안에 본 것)이면서, 그 과정에 등록한 학생 가운데 한 명이라도 점수가 있는 시험.
--   손으로 이은 시험(class.term_mocks)도 시험 날짜가 그 학기 기간 밖이면 들지 않는다(0059 에서는 날짜와 상관없이 들었다). 이은 줄은 지우지 않으므로 날짜나 학기 기간을 고쳐 다시 안에 들어오면 저절로 든다. 날짜가 없는 시험을 이은 줄은 전과 같이 든다.
--   모의고사 설정에서 모의 종합 반영을 끈 시험(in_mock_total = false)은 전과 같이 뺀다. 시험마다 체크하던 값(class.course_mocks.included)은 읽지 않는다 — 칸과 값은 그대로 남겨 둔다.
--   보기 둘:
--     class.term_mock_plan(새로) = 시간표 · 해설 날 · 설정이 보는 그 학기 모의고사. 아직 아무도 점수가 없는 시험(앞으로 볼 시험)도 든다. 과정 밖 학생만 본 시험은 없다. taken = 과정 학생의 점수가 있음.
--     class.term_rounds = 그 가운데 taken 인 것(평가 · 관리 대상 · 리포트의 셈). 칸 이름 · 차례는 0059 와 같고, 회차 번호는 plan 에서 센 것이라 점수가 들어와도 번호가 바뀌지 않는다.
-- 있는 자료는 고치지 않는다. 다시 실행해도 같다. 0052 · 0055 · 0059 를 다시 실행하면 이 파일도 다시 실행해야 한다(term_rounds 가 전 규칙으로 돌아가므로).
-- 되돌리기: 0059 의 'create or replace view class.term_rounds …' 문장을 다시 실행한 뒤 drop view class.term_mock_plan;

-- 점수가 있는지는 응시 한 줄마다 점수 하나만 찾는다: item_scores 를 join 하면 시험마다 점수 표를 처음부터 훑어 6만 7천 줄에서 1초가 걸렸다(검수가 잼. tests/server/term_rounds_speed_test.ts).

set lock_timeout = '5s';

create or replace view class.term_mock_plan with (security_invoker = true) as
with cand as (
  select t.id as term_id, c.id as course_id, a.id as assessment_id, coalesce(l.id, 10000000 + a.id) as id, coalesce(cm.no, l.no, a.round) as want, (cm.no is null and l.no is null) as auto,
         coalesce(a.date, cm.on_date, l.on_date) as date, coalesce(cm.on_date, l.on_date) as on_date, case when cm.course_id is null then l.review_on else cm.review_on end as review_on,
         coalesce(cm.rank_basis, l.rank_basis, 'course') as rank_basis, coalesce(cm.ver, 0) as ver
    from class.terms t join class.courses c on c.id = t.course_id
    join assess.assessments a on a.workspace_id = c.workspace_id and a.kind = 'mock' and a.status = 'active'
    left join class.course_mocks cm on cm.course_id = c.id and cm.assessment_id = a.id
    left join class.term_mocks l on l.term_id = t.id and l.assessment_id = a.id
   where a.in_mock_total
     and ((l.id is not null and a.date is null) or ((a.school_year = (select class.course_year(t.course_id))
            or exists (select 1 from class.term_mocks m2 join class.terms t2 on t2.id = m2.term_id where t2.course_id = c.id and m2.assessment_id = a.id))
          and coalesce(a.date, cm.on_date) between coalesce(t.starts_on, '-infinity'::date) and coalesce(t.ends_on, 'infinity'::date)))
), seen as (
  select cand.*, exists (select 1 from assess.attempts x join class.enrollments e on e.course_id = cand.course_id and e.student_id = x.student_id
                          where x.assessment_id = cand.assessment_id and x.kind = 'mock' and (select true from assess.item_scores s where s.attempt_id = x.id and s.score is not null limit 1)) as taken from cand
), mine as (
  select seen.* from seen
   where taken or not exists (select 1 from assess.attempts x where x.assessment_id = seen.assessment_id and x.kind = 'mock' and (select true from assess.item_scores s where s.attempt_id = x.id and s.score is not null limit 1))
), one as (
  -- 같은 번호가 둘이면 손으로 정한 번호가 먼저, 나머지는 맨 뒤 번호로
  select mine.*, row_number() over (partition by term_id, want order by auto, assessment_id) as dup, max(want) over (partition by term_id) as top from mine
)
select term_id, id, assessment_id, on_date, review_on, rank_basis, ver,
       (case when dup = 1 then want else top + row_number() over (partition by term_id, dup = 1 order by date, assessment_id) end)::int as no, taken
  from one;

create or replace view class.term_rounds with (security_invoker = true) as
select term_id, id, assessment_id, on_date, review_on, rank_basis, ver, no from class.term_mock_plan where taken;

-- 권한: class 의 다른 보기와 같은 규칙(서버 역할만)
do $$ begin
  grant select on class.term_mock_plan to whub_app;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on class.term_mock_plan from anon, authenticated';
  end if;
end $$;
