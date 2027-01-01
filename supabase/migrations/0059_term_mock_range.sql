-- 실전특강 평가의 모의고사 = 그 학기 기간(시작 날 ~ 끝 날) 안에 본 것만(원장님 결정 12-31 "해당 학년도 중 해당하는 차시 기간내의 모의고사", 0055 다음 · 서버 함수보다 먼저).
--   0052 · 0055 의 보기는 끝 날까지만 걸러, 앞 학기에 본 시험이 뒤 학기 평가에도 들어갔다. 시작 날 이상을 더한다. 시작 날이 빈 학기는 전과 같이 끝 날만 본다.
--   학기에 손으로 이은 시험(class.term_mocks)은 날짜와 상관없이 그 학기에 그대로 들어간다. 학기와 학기 사이(어느 학기 기간에도 안 드는 날)에 본 시험은 어느 학기 평가에도 들어가지 않는다.
-- 바꾸는 것은 보기 하나의 날짜 조건 한 줄(칸 이름 · 차례 · 나머지 규칙은 0055 와 같음). 있는 자료는 고치지 않는다. 다시 실행해도 같다.
--   0052 나 0055 를 다시 실행하면 이 파일도 다시 실행해야 한다(보기가 전 규칙으로 돌아가므로).
-- 되돌리기: 0055 의 'create or replace view class.term_rounds …' 문장을 다시 실행한다.

set lock_timeout = '5s';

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
          and coalesce(a.date, cm.on_date) between coalesce(t.starts_on, '-infinity'::date) and coalesce(t.ends_on, 'infinity'::date)))
), one as (
  -- 같은 번호가 둘이면 손으로 정한 번호가 먼저, 나머지는 맨 뒤 번호로
  select cand.*, row_number() over (partition by term_id, want order by auto, assessment_id) as dup, max(want) over (partition by term_id) as top from cand
)
select term_id, id, assessment_id, on_date, review_on, rank_basis, ver,
       (case when dup = 1 then want else top + row_number() over (partition by term_id, dup = 1 order by date, assessment_id) end)::int as no
  from one;
