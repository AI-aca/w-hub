-- 0055 를 넣기 전: 모의고사 전부의 회차 · 제목 · 시행일(읽기만). 2028학년도 셋의 date 가 비어 있어야 한다.
select a.school_year, a.round, a.title, a.date
  from assess.assessments a
 where a.workspace_id = 'weiz' and a.kind = 'mock' and a.status = 'active'
 order by a.school_year, a.round;
