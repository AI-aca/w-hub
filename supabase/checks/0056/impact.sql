-- 0056 을 넣기 전에 본다(읽기만): 시행일을 채우면 달라지는 실전특강 학기. 줄이 하나도 없으면 학기 평가 · 석차 · 리포트가 달라지지 않는다.
--   in_now · in_after = 그 학기 평가에 들어가는가(지금 · 채운 뒤). 거짓에서 참이 되면 그 학기의 평가 점수와 석차가 달라진다.
--   day_now · day_after = 시험 날(지금 · 채운 뒤). 달라지면 시험 날의 반 · 휴회 판정과 '그날까지' 셈이 달라진다.
--   reports = 그 학기에서 이 시험을 담은 리포트 수(만든 리포트 + 저장한 기간)
-- 0052 · 0055 가 들어간 뒤, 0056 바로 앞에 돌린다. 들어가는 규칙은 0055 뒤의 보기 class.term_rounds 와 같다: 과정에 넣기 줄이 없으면 그 시험의 '모의 종합에 반영' 값.
-- 학기 평가만 본다. 학생 목록의 연도처럼 평가 밖에서 달라지는 자리는 알려 주지 않는다.
with d(ref, on_date) as (values ('mock.exams:7', date '2026-11-07'), ('mock.exams:8', date '2026-11-21'), ('mock.exams:9', date '2026-11-21')),
e as (
  select a.id, a.round, a.title, a.school_year, a.in_mock_total, a.date, coalesce(a.date, d.on_date) as new_date
    from assess.assessments a join d on d.ref = a.legacy_ref
   where a.workspace_id = 'weiz' and a.kind = 'mock' and a.school_year = 2028 and a.status = 'active'
), x as (
  select c.name as course, t.name as term, t.starts_on, t.ends_on, e.round, e.title, e.in_mock_total,
         exists (select 1 from class.term_rounds r where r.term_id = t.id and r.assessment_id = e.id) as in_now,
         coalesce(cm.included, e.in_mock_total)
           and (l.id is not null
                or ((cm.included or e.school_year = class.course_year(c.id)
                       or exists (select 1 from class.term_mocks m2 join class.terms t2 on t2.id = m2.term_id where t2.course_id = c.id and m2.assessment_id = e.id))
                    and e.new_date <= coalesce(t.ends_on, 'infinity'::date))) as in_after,
         coalesce(e.date, cm.on_date, l.on_date) as day_now, e.new_date as day_after,
         (select count(*) from class.report_sets s where s.term_id = t.id and e.id = any(s.mock_ids))::int
           + (select count(*) from class.report_periods p where p.term_id = t.id and e.id = any(p.mock_ids))::int as reports
    from e cross join class.terms t join class.courses c on c.id = t.course_id and c.workspace_id = 'weiz'
    left join class.course_mocks cm on cm.course_id = c.id and cm.assessment_id = e.id
    left join class.term_mocks l on l.term_id = t.id and l.assessment_id = e.id
)
select course, term, ends_on, round, title, in_mock_total, coalesce(in_now, false) as in_now, coalesce(in_after, false) as in_after, day_now, day_after, reports
  from x
 where coalesce(in_now, false) <> coalesce(in_after, false)
    or ((coalesce(in_after, false) or reports > 0) and day_now is distinct from day_after)
 order by course, starts_on nulls last, term, round;
