-- 0056 을 넣기 전: 모의고사 전부의 옛 자료 번호 · 회차 · 제목 · 시행일(읽기만). 2028학년도 셋의 date 가 비어 있고, mock.exams:7 · 8 · 9 가 1 · 2 · 3회여야 한다.
select a.legacy_ref, a.school_year, a.round, a.title, a.date
  from assess.assessments a
 where a.workspace_id = 'weiz' and a.kind = 'mock' and a.status = 'active'
 order by a.school_year, a.round;
