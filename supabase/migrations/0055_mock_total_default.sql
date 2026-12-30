-- 실전특강 평가에 넣을 모의고사의 처음 값을 그 시험의 '모의 종합 반영'으로(총괄 결정 12-30, 0052 다음 · 서버 함수보다 먼저).
--   class.course_mocks 에 줄이 없는 시험(체크칸을 아직 건드리지 않은 시험)은 0052 에서 늘 넣은 것으로 봤다. 그래서 반영을 끈 시험(형성평가 등)도 저절로 들어갔다.
--   이제 줄이 없으면 assess.assessments.in_mock_total 을 따른다. 줄이 있으면 전과 같이 그 줄의 included 가 먼저라, 꺼 둔 시험도 체크하면 들어간다.
--   included 는 비워 둘 수 있게 한다. 빈 값 = 석차 기준 · 회차 번호 · 해설 날만 고치고 체크칸은 건드리지 않은 시험 → 줄이 없을 때와 같이 처음 값을 따른다.
-- 바꾸는 것은 included 의 not null 풀기와 보기 하나(칸 이름 · 차례 · 나머지 규칙은 0052 와 같음). 있는 자료는 고치지 않는다. 다시 실행해도 같다.
--   0052 를 다시 실행하면 이 파일도 다시 실행해야 한다(보기가 전 규칙으로 돌아가므로).
-- 되돌리기(서버 함수를 먼저 전 것으로): 0052 의 'create or replace view class.term_rounds …' 문장을 다시 실행하고, 빈 값을 지금 보이는 값으로 채운 뒤 not null 을 건다.
--   update class.course_mocks m set included = a.in_mock_total from assess.assessments a where a.id = m.assessment_id and m.included is null;
--   alter table class.course_mocks alter column included set not null;

set lock_timeout = '5s';

alter table class.course_mocks alter column included drop not null;

create or replace view class.term_rounds with (security_invoker = true) as
with cand as (
  select t.id as term_id, a.id as assessment_id, coalesce(l.id, 10000000 + a.id) as id, coalesce(cm.no, l.no, a.round) as want, (cm.no is null and l.no is null) as auto,
         coalesce(a.date, cm.on_date, l.on_date) as date, coalesce(cm.on_date, l.on_date) as on_date, case when cm.course_id is null then l.review_on else cm.review_on end as review_on,
         coalesce(cm.rank_basis, l.rank_basis, 'course') as rank_basis, coalesce(cm.ver, 0) as ver
    from class.terms t join class.courses c on c.id = t.course_id
    join assess.assessments a on a.workspace_id = c.workspace_id and a.kind = 'mock' and a.status = 'active'
    left join class.course_mocks cm on cm.course_id = c.id and cm.assessment_id = a.id
    left join class.term_mocks l on l.term_id = t.id and l.assessment_id = a.id
   where coalesce(cm.included, a.in_mock_total)
     and (l.id is not null or ((cm.included or a.school_year = (select class.course_year(t.course_id))
            or exists (select 1 from class.term_mocks m2 join class.terms t2 on t2.id = m2.term_id where t2.course_id = c.id and m2.assessment_id = a.id))
          and coalesce(a.date, cm.on_date) <= coalesce(t.ends_on, 'infinity'::date)))
), one as (
  -- 같은 번호가 둘이면 손으로 정한 번호가 먼저, 나머지는 맨 뒤 번호로
  select cand.*, row_number() over (partition by term_id, want order by auto, assessment_id) as dup, max(want) over (partition by term_id) as top from cand
)
select term_id, id, assessment_id, on_date, review_on, rank_basis, ver,
       (case when dup = 1 then want else top + row_number() over (partition by term_id, dup = 1 order by date, assessment_id) end)::int as no
  from one;
