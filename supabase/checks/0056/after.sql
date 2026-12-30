-- 0056 을 넣은 뒤: 2028학년도 셋만 2026-11-07 · 2026-11-21 · 2026-11-21 로 차고, 나머지는 before.sql 의 결과와 같아야 한다(읽기만).
select a.legacy_ref, a.school_year, a.round, a.title, a.date
  from assess.assessments a
 where a.workspace_id = 'weiz' and a.kind = 'mock' and a.status = 'active'
 order by a.school_year, a.round;
