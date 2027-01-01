-- 실전특강 복습 테스트 날짜 넣기 — 읽기만 하는 문장(넣기 전 · 넣은 뒤 같은 것을 돌림). 이름은 나오지 않고 건수만 나온다
--   원장님 12-31: 날짜를 모르고 옮겨 온 1차 복습 테스트 점수에 날짜를 넣는다 — 1회차는 중간 주(6주차), 2회차는 마지막 주(12주차).
--   학생마다 그 수업 날 있던 반(반 이력) · 그 과목의 수업을 찾는다. 그 주에 없으면 주차가 있는 가장 가까운 수업.
--   넣기 전: '채움' = 채워질 줄 수, 나머지 = 못 채우는 까닭마다의 줄 수. 넣은 뒤: '채움' 0, '이미 날짜 있음' = 채운 줄 수.
--   점수합 · 줄수는 넣기 전과 뒤가 같아야 한다(점수를 바꾸지 않았다는 뜻).
-- 날짜 없는 복습 점수마다 붙일 수업을 고른다(넣는 문장과 보는 문장이 같은 글)
with ta as ( -- 1차: 옮기기 도구(class_import)가 복습 점수를 넣은 학기 가운데 6주차 · 12주차가 있는 학기
  select distinct v.term_id, t.course_id from class.review_scores v join class.terms t on t.id = v.term_id
  where v.updated_by = 'migrate:class_import'
    and (select count(distinct w.label) from class.weeks w where w.term_id = v.term_id and w.category = '수학' and w.label in ('6주차', '12주차')) = 2),
rv as (select v.term_id, ta.course_id, v.subject_id, v.student_id, v.no, v.class_id, v.session_id, case v.no when 1 then '6주차' else '12주차' end as want
  from class.review_scores v join ta using (term_id) where v.no in (1, 2)),
-- 날마다의 반(lib/class_on.ts classOn): 휴회 · 복귀 줄은 반을 바꾸지 않고, 바로잡음 줄은 바로 앞 줄과 함께 없던 것으로 본다
mv0 as (select m.*, lead(kind) over w as nx, lag(id) over w as pv from class.class_moves m where kind not in ('휴회', '복귀') window w as (partition by course_id, student_id order by on_date, id)),
mv as (select * from mv0 where nx is distinct from '바로잡음' and not (kind = '바로잡음' and pv is not null)),
-- 붙일 수 있는 수업: 그 과목 칸이 있고 주차에 이어진 수업(주차가 없는 수업은 주간 입력에 나오지 않아 붙여도 볼 수 없다)
ses as (select s.term_id, s.id as session_id, s.on_date, s.start_t, c.subject_id, c.class_id, w.label, w.no as wk
  from class.sessions s join ta using (term_id) join class.session_cells c on c.session_id = s.id join class.weeks w on w.id = s.week_id where s.kind = 'class'),
mid as (select term_id, label, min(on_date) as a, max(on_date) as b from ses group by term_id, label),
cand as (select rv.*, ses.session_id as to_id, ses.on_date, ses.start_t, ses.label, ses.wk,
    greatest(mid.a - ses.on_date, ses.on_date - mid.b, 0) as far
  from rv join ses on ses.term_id = rv.term_id and ses.subject_id = rv.subject_id
    join class.enrollments e on e.course_id = rv.course_id and e.student_id = rv.student_id
    join mid on mid.term_id = rv.term_id and mid.label = rv.want
  where ses.class_id = case when e.status = 'left' then rv.class_id
    when exists (select 1 from mv where mv.course_id = rv.course_id and mv.student_id = rv.student_id)
      then coalesce((select q.x from (select mv.to_class as x, 1 as o, mv.on_date, mv.id from mv where mv.course_id = rv.course_id and mv.student_id = rv.student_id and mv.on_date <= ses.on_date order by mv.on_date desc, mv.id desc limit 1) q),
        case when not exists (select 1 from mv where mv.course_id = rv.course_id and mv.student_id = rv.student_id and mv.on_date <= ses.on_date)
          then (select mv.from_class from mv where mv.course_id = rv.course_id and mv.student_id = rv.student_id order by mv.on_date, mv.id limit 1) end)
    else e.class_id end),
-- 그 주 수업이 먼저(한 주에 둘이면 이른 수업), 없으면 날짜가 가장 가까운 수업(같으면 앞 수업)
best as (select distinct on (term_id, subject_id, student_id, no) * from cand order by term_id, subject_id, student_id, no, (label <> want), far, on_date, start_t, to_id),
pick as (select rv.term_id, rv.subject_id, rv.student_id, rv.no, rv.session_id, b.to_id, b.label, b.want, b.on_date,
    case when rv.session_id is not null then '이미 날짜 있음'
         when b.to_id is null then '붙일 수업 없음'
         when rv.no = 2 and b.to_id = o.to_id then '1회차와 같은 수업'
         when exists (select 1 from class.review_scores z where z.term_id = rv.term_id and z.subject_id = rv.subject_id and z.student_id = rv.student_id and z.no <> rv.no and z.session_id = b.to_id) then '다른 회차가 이미 있는 수업'
         when exists (select 1 from class.records r where r.session_id = b.to_id and r.student_id = rv.student_id and r.test is not null) then '그 수업에 테스트 점수가 있음'
         else '채움' end as act
  from rv left join best b using (term_id, subject_id, student_id, no)
    left join best o on o.term_id = rv.term_id and o.subject_id = rv.subject_id and o.student_id = rv.student_id and o.no = 1 and rv.no = 2)
select 1 as 차례, no || '회차 ' || act as 무엇, count(*) as 건수 from pick group by no, act
union all select 2, no || '회차 → ' || label || case when label = want then '' else '(그 주에 수업이 없어 가까운 수업)' end, count(*) from pick where act = '채움' group by no, label, want
union all select 3, '지금 붙어 있는 주: ' || v.no || '회차 ' || coalesce(w.label, '주차 없음'), count(*) from class.review_scores v join ta using (term_id) join class.sessions s on s.id = v.session_id left join class.weeks w on w.id = s.week_id group by v.no, w.label
union all select 4, '줄수(모든 회차)', count(*) from class.review_scores v join ta using (term_id)
union all select 5, '점수합 × 10', coalesce(sum(v.score) * 10, 0)::bigint from class.review_scores v join ta using (term_id)
union all select 6, '학기 수(1 이어야 함)', count(*) from ta
order by 1, 2;
