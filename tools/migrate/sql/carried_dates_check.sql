-- 실전특강 1차 옮겨 온 횟수를 주에 나눠 넣기 — 읽기만 하는 문장(넣기 전 · 넣은 뒤 같은 것을 돌림). 이름은 나오지 않고 건수만 나온다
--   원장님 12-31: 날짜를 모르고 횟수만 옮겨 온 1차의 결석 · 지각 · 교재 미지참 · 태도 지적을 아무 주에나 나눠 넣는다("없으면 랜덤하게 넣어요 1차는 그냥").
--   넣는 곳: 그 학생이 그날 있던 반의 그 과목 수업 가운데 주차가 있고(주차 없는 수업은 주간 입력에 안 나옴) 이미 지난 날이고, 그 반이 기록을 하나라도 넣은 수업.
--     (아무도 안 넣은 수업에 한 줄이라도 넣으면 그 반 모두의 빈 과제가 B 로 세어져 다른 학생 점수가 바뀐다 — 그런 수업은 고르지 않는다)
--   결석 차례: 그 학생 기록이 없는 수업 → 과제가 이미 D 이거나 빈 수업 → 아무 수업(테스트 · 발표 · 교재 · 태도 값이 든 수업은 뒤로). 지각 · 교재 · 태도도 기록이 없는 수업부터.
--   같은 차례 안에서는 씨앗을 고정한 뒤섞기라 다시 돌려도 같은 수업이 골라진다. 출결이 이미 지각 · 결석인 칸은 건드리지 않고, 과제 · 테스트 · 발표 값도 건드리지 않는다.
--   넣기 전: 1 = 지금 남은 횟수, 2 = 그 가운데 넣을 곳이 있는 횟수, 3 = 못 넣고 남는 횟수(0 이면 모두 들어감). 넣은 뒤: 1 · 2 · 3 이 모두 0(못 넣은 것만 남음).
--   9 의 합(주간 기록에 든 횟수 + 옮겨 온 횟수)은 넣기 전과 뒤가 같아야 한다.
-- 넣을 곳을 고른다(넣는 문장과 보는 문장이 같은 글)
with car as (select c.*, t.course_id from class.carried_counts c join class.terms t on t.id = c.term_id where c.abs + c.late + c.book + c.beh > 0),
-- 날마다의 반(lib/class_on.ts classOn): 휴회 · 복귀 줄은 반을 바꾸지 않고, 바로잡음 줄은 바로 앞 줄과 함께 없던 것으로 본다
mv0 as (select m.*, lead(kind) over w as nx, lag(id) over w as pv from class.class_moves m where kind not in ('휴회', '복귀') window w as (partition by course_id, student_id order by on_date, id)),
mv as (select * from mv0 where nx is distinct from '바로잡음' and not (kind = '바로잡음' and pv is not null)),
rec as (select r.*, (r.att is not null or r.book is not null or r.beh is not null or r.nt is not null or r.hw is not null or r.act is not null or r.act_g is not null or r.test is not null or r.mock is not null) as any_v
  from class.records r join class.sessions s on s.id = r.session_id where s.term_id in (select term_id from car)),
ses as (select s.term_id, s.id as session_id, s.on_date, s.start_t, c.subject_id, c.class_id, w.label, w.no as wk
  from class.sessions s join class.session_cells c on c.session_id = s.id join class.weeks w on w.id = s.week_id
  where s.term_id in (select term_id from car) and s.kind = 'class' and s.on_date <= (now() at time zone 'Asia/Seoul')::date
    and exists (select 1 from rec x where x.session_id = s.id and x.class_id = c.class_id and x.any_v)),
cand as (select car.term_id, car.course_id, car.subject_id, car.student_id, car.abs, car.late, car.book, car.beh, ses.session_id, ses.class_id, ses.on_date, ses.label, ses.wk,
    r.att as r_att, r.book as r_book, r.beh as r_beh, r.hw as r_hw, r.student_id is not null as r_row, coalesce(r.any_v, false) as had,
    (r.test is not null or r.act_g is not null or coalesce(r.act, 0) > 0 or coalesce(r.beh, 0) > 0 or r.book is true) as busy
  from car join ses on ses.term_id = car.term_id and ses.subject_id = car.subject_id
    join class.enrollments e on e.course_id = car.course_id and e.student_id = car.student_id
    left join rec r on r.session_id = ses.session_id and r.class_id = ses.class_id and r.student_id = car.student_id
  where ses.class_id = case when e.status = 'left' then coalesce((select x.class_id from rec x join class.sessions y on y.id = x.session_id where x.student_id = car.student_id and y.term_id = car.term_id order by y.on_date desc, y.id desc limit 1), e.class_id)
      when exists (select 1 from mv where mv.course_id = car.course_id and mv.student_id = car.student_id)
        then coalesce((select mv.to_class from mv where mv.course_id = car.course_id and mv.student_id = car.student_id and mv.on_date <= ses.on_date order by mv.on_date desc, mv.id desc limit 1),
          case when not exists (select 1 from mv where mv.course_id = car.course_id and mv.student_id = car.student_id and mv.on_date <= ses.on_date)
            then (select mv.from_class from mv where mv.course_id = car.course_id and mv.student_id = car.student_id order by mv.on_date, mv.id limit 1) end)
      else e.class_id end
    -- 그날 휴회인 학생은 뺀다(lib/class_on.ts pausedOn: 휴회 · 복귀 줄이 없으면 지금 상태로)
    and case when exists (select 1 from class.class_moves p where p.course_id = car.course_id and p.student_id = car.student_id and p.kind in ('휴회', '복귀'))
      then coalesce((select p.kind = '복귀' from class.class_moves p where p.course_id = car.course_id and p.student_id = car.student_id and p.kind in ('휴회', '복귀') and p.on_date <= ses.on_date order by p.on_date desc, p.id desc limit 1), true)
      else e.status <> 'paused' end),
a1 as (select cand.*, coalesce(r_att, '출석') = '출석' as free, row_number() over (partition by term_id, subject_id, student_id
    order by (coalesce(r_att, '출석') <> '출석'), case when not had then 0 when coalesce(r_hw, 'D') = 'D' then 1 else 2 end, busy, md5('1차|결석|' || student_id || '|' || subject_id || '|' || session_id)) as rn from cand),
a2 as (select a1.*, free and rn <= abs as p_abs from a1),
l1 as (select a2.*, free and not p_abs as ok_late, r_att is distinct from '결석' and not p_abs as here,
    row_number() over (partition by term_id, subject_id, student_id order by not (free and not p_abs), had, md5('1차|지각|' || student_id || '|' || subject_id || '|' || session_id)) as rn_l from a2),
b1 as (select l1.*, ok_late and rn_l <= late as p_late, here and r_book is not true as ok_book,
    row_number() over (partition by term_id, subject_id, student_id order by not (here and r_book is not true), had, md5('1차|교재|' || student_id || '|' || subject_id || '|' || session_id)) as rn_b,
    count(*) filter (where here) over (partition by term_id, subject_id, student_id) as n_t,
    row_number() over (partition by term_id, subject_id, student_id order by not here, had, md5('1차|태도|' || student_id || '|' || subject_id || '|' || session_id)) as rn_t from l1),
-- 태도 지적은 한 수업에 하나씩, 횟수가 수업 수보다 많으면 한 바퀴 더
pick as (select b1.*, ok_book and rn_b <= book as p_book, case when here and n_t > 0 then beh / n_t + (rn_t <= beh % n_t)::int else 0 end as p_beh from b1),
n as (select coalesce(sum(abs), 0) as abs, coalesce(sum(late), 0) as late, coalesce(sum(book), 0) as book, coalesce(sum(beh), 0) as beh from car),
p as (select count(*) filter (where p_abs) as abs, count(*) filter (where p_late) as late, count(*) filter (where p_book) as book, coalesce(sum(p_beh), 0) as beh from pick),
o as (select count(*) filter (where r.att = '결석') as abs, count(*) filter (where r.att = '지각') as late, count(*) filter (where r.book) as book, coalesce(sum(r.beh), 0) as beh
  from class.records r join class.sessions s on s.id = r.session_id where s.term_id in (select term_id from class.carried_counts))
select 0 as 차례, '학기 수(1 이어야 함. 넣은 뒤 0)' as 무엇, (select count(distinct term_id) from car) as 건수
union all select 1, '옮겨 온 횟수 · ' || k.ko, k.v from n, lateral (values ('결석', n.abs), ('지각', n.late), ('교재 미지참', n.book), ('태도 지적', n.beh)) as k(ko, v)
union all select 2, '넣을 곳이 있는 횟수 · ' || k.ko, k.v from p, lateral (values ('결석', p.abs), ('지각', p.late), ('교재 미지참', p.book), ('태도 지적', p.beh)) as k(ko, v)
union all select 3, '넣을 곳이 없어 옮겨 온 횟수로 남음 · ' || k.ko, k.v from n, p, lateral (values ('결석', n.abs - p.abs), ('지각', n.late - p.late), ('교재 미지참', n.book - p.book), ('태도 지적', n.beh - p.beh)) as k(ko, v)
union all select 4, '결석이 들어가는 수업의 지금 과제: ' || case when not had then '그 학생 기록 없음(흐린 B → D)' when r_hw is null then '빈칸(흐린 B → D)' when r_hw = 'D' then 'D(그대로)' else r_hw || '(저장은 그대로, 셈은 D)' end, count(*) from pick where p_abs group by 2
union all select 5, '결석이 들어가는 수업에 테스트 · 발표 · 교재 · 태도 값이 있음', count(*) from pick where p_abs and busy
union all select 6, '출결이 ''출석''으로 적혀 있던 칸을 바꿈', count(*) from pick where (p_abs or p_late) and r_att = '출석'
union all select 7, '기록 줄을 새로 만듦', count(*) from pick where (p_abs or p_late or p_book or p_beh > 0) and not r_row
union all select 8, '횟수가 있는 학생 · 과목', count(*) from car
union all select 9, '합(주간 기록 + 옮겨 온 횟수) · ' || k.ko, k.v from o, (select coalesce(sum(abs), 0) as abs, coalesce(sum(late), 0) as late, coalesce(sum(book), 0) as book, coalesce(sum(beh), 0) as beh from class.carried_counts) c,
  lateral (values ('결석', o.abs + c.abs), ('지각', o.late + c.late), ('교재 미지참', o.book + c.book), ('태도 지적', o.beh + c.beh)) as k(ko, v)
order by 1, 2;
