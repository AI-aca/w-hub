-- 실전특강 1차 옮겨 온 횟수를 주에 나눠 넣기 — 넣는 문장(총괄이 실제 DB 에서 한 번)
--   원장님 12-31: 날짜를 모르고 횟수만 옮겨 온 1차의 결석 · 지각 · 교재 미지참 · 태도 지적을 아무 주에나 나눠 넣는다("없으면 랜덤하게 넣어요 1차는 그냥").
--   넣는 곳: 그 학생이 그날 있던 반의 그 과목 수업 가운데 주차가 있고(주차 없는 수업은 주간 입력에 안 나옴) 이미 지난 날이고, 그 반이 기록을 하나라도 넣은 수업.
--     (아무도 안 넣은 수업에 한 줄이라도 넣으면 그 반 모두의 빈 과제가 B 로 세어져 다른 학생 점수가 바뀐다 — 그런 수업은 고르지 않는다)
--   결석 차례: 그 학생 기록이 없는 수업 → 과제가 이미 D 이거나 빈 수업 → 아무 수업(테스트 · 발표 · 교재 · 태도 값이 든 수업은 뒤로). 지각 · 교재 · 태도도 기록이 없는 수업부터.
--   같은 차례 안에서는 씨앗을 고정한 뒤섞기라 다시 돌려도 같은 수업이 골라진다. 출결이 이미 지각 · 결석인 칸은 건드리지 않고, 과제 · 테스트 · 발표 값도 건드리지 않는다.
--   넣은 만큼만 옮겨 온 횟수(class.carried_counts)에서 뺀다 — 두 번 세지 않는다. 넣을 곳이 없는 횟수는 그대로 남는다. 두 번 돌리면 두 번째는 0줄(모두 들어갔을 때).
--   학생 · 과목마다 합(주간 기록 + 옮겨 온 횟수)이 앞뒤로 같지 않으면 아무것도 넣지 않고 멈춘다. 고친 칸은 바뀐 내역(class.change_log)과 감사 기록(되돌리기에 쓰는 앞 값)에 남는다.
begin;
set local lock_timeout = '5s';
lock table class.records, class.carried_counts in share row exclusive mode; -- 넣는 동안 화면 저장은 잠깐 기다린다(합을 견주는 사이 값이 바뀌지 않게)
create temp table _pick on commit drop as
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
pick as (select b1.*, ok_book and rn_b <= book as p_book, case when here and n_t > 0 then beh / n_t + (rn_t <= beh % n_t)::int else 0 end as p_beh from b1)
select term_id, course_id, subject_id, student_id, session_id, class_id, label, p_abs, p_late, p_book, p_beh::int as p_beh, r_row, r_att, r_book, r_beh from pick where p_abs or p_late or p_book or p_beh > 0;
do $$ begin if (select count(distinct term_id) from class.carried_counts where abs + late + book + beh > 0) > 1 then raise exception '옮겨 온 횟수가 있는 학기가 둘 이상입니다. 아무것도 넣지 않았습니다.'; end if; end $$;
create temp table _was on commit drop as select term_id, subject_id, student_id, sum(abs) as abs, sum(late) as late, sum(book) as book, sum(beh) as beh from (
  select term_id, subject_id, student_id, abs, late, book, beh from class.carried_counts
  union all select s.term_id, c.subject_id, r.student_id, (r.att = '결석')::int, (r.att = '지각')::int, (r.book)::int, r.beh from class.records r join class.sessions s on s.id = r.session_id join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id
    where s.term_id in (select term_id from class.carried_counts)) x group by 1, 2, 3;
insert into core.audit_log (email, workspace_id, area, action, detail)
  select 'migrate:carried_dates', c.workspace_id, 'scores_weekly', '옮겨 온 횟수 주에 나눠 넣기', jsonb_build_object('term', p.term_id, 'rows', jsonb_agg(jsonb_build_object('s', p.session_id, 'c', p.class_id, 'u', p.student_id, 'j', p.subject_id,
    'abs', p.p_abs::int, 'late', p.p_late::int, 'book', p.p_book::int, 'beh', p.p_beh, 'row', p.r_row, 'att0', p.r_att, 'book0', p.r_book, 'beh0', p.r_beh)))
  from _pick p join class.courses c on c.id = p.course_id group by c.workspace_id, p.term_id;
insert into class.change_log (workspace_id, course_id, term_id, target, session_id, class_id, subject_id, student_id, field, kind, before, after, row_new, label, email)
  select c.workspace_id, p.course_id, p.term_id, 'record', p.session_id, p.class_id, p.subject_id, p.student_id, f.field, 'bulk', f.b, f.a, not p.r_row, '날짜 없는 횟수를 주에 넣음', 'migrate:carried_dates'
  from _pick p join class.courses c on c.id = p.course_id, lateral (values
    ('att', p.p_abs or p.p_late, coalesce(to_jsonb(p.r_att), 'null'::jsonb), to_jsonb(case when p.p_abs then '결석' else '지각' end)),
    ('book', p.p_book, coalesce(to_jsonb(p.r_book), 'null'::jsonb), 'true'::jsonb),
    ('beh', p.p_beh > 0, coalesce(to_jsonb(p.r_beh), 'null'::jsonb), to_jsonb(coalesce(p.r_beh, 0) + p.p_beh))) as f(field, go, b, a) where f.go;
insert into class.records (session_id, class_id, student_id, att, book, beh, updated_by)
  select session_id, class_id, student_id, case when p_abs then '결석' when p_late then '지각' end, case when p_book then true end, nullif(p_beh, 0), 'migrate:carried_dates' from _pick
  on conflict (session_id, class_id, student_id) do update set att = coalesce(excluded.att, class.records.att), book = coalesce(excluded.book, class.records.book),
    beh = case when excluded.beh is null then class.records.beh else coalesce(class.records.beh, 0) + excluded.beh end, ver = class.records.ver + 1, updated_at = now(), updated_by = excluded.updated_by;
update class.carried_counts c set abs = c.abs - p.abs, late = c.late - p.late, book = c.book - p.book, beh = c.beh - p.beh, ver = c.ver + 1, updated_at = now(), updated_by = 'migrate:carried_dates'
  from (select term_id, subject_id, student_id, sum(p_abs::int)::int as abs, sum(p_late::int)::int as late, sum(p_book::int)::int as book, sum(p_beh)::int as beh from _pick group by 1, 2, 3) p
  where c.term_id = p.term_id and c.subject_id = p.subject_id and c.student_id = p.student_id;
do $$ declare n int; begin
  select count(*) into n from _was w full join (select term_id, subject_id, student_id, sum(abs) as abs, sum(late) as late, sum(book) as book, sum(beh) as beh from (
      select term_id, subject_id, student_id, abs, late, book, beh from class.carried_counts
      union all select s.term_id, c.subject_id, r.student_id, (r.att = '결석')::int, (r.att = '지각')::int, (r.book)::int, r.beh from class.records r join class.sessions s on s.id = r.session_id join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id
        where s.term_id in (select term_id from class.carried_counts)) x group by 1, 2, 3) z using (term_id, subject_id, student_id)
    where (coalesce(w.abs, 0), coalesce(w.late, 0), coalesce(w.book, 0), coalesce(w.beh, 0)) is distinct from (coalesce(z.abs, 0), coalesce(z.late, 0), coalesce(z.book, 0), coalesce(z.beh, 0));
  if n > 0 then raise exception '횟수 합이 앞뒤로 다른 학생 · 과목이 % 줄 있습니다. 아무것도 넣지 않았습니다.', n; end if;
end $$;
select count(*) filter (where p_abs) as 결석, count(*) filter (where p_late) as 지각, count(*) filter (where p_book) as 교재_미지참, coalesce(sum(p_beh), 0) as 태도_지적, count(distinct student_id) as 학생 from _pick;
commit;

-- 되돌리기(필요할 때만 따로, 통째로 한 번): 넣기 전 값으로 되돌리고 옮겨 온 횟수에 다시 더한다. 넣은 뒤 화면에서 고친 칸(updated_by 가 바뀐 줄)은 건드리지 않고, 그 줄의 횟수도 더하지 않는다.
--   begin;
--   create temp table _b on commit drop as select (l.detail->>'term')::bigint as term, x.* from (select * from core.audit_log where action = '옮겨 온 횟수 주에 나눠 넣기' order by id desc limit 1) l,
--     jsonb_to_recordset(l.detail->'rows') as x(s bigint, c bigint, u uuid, j bigint, abs int, late int, book int, beh int, "row" boolean, att0 text, book0 boolean, beh0 int);
--   delete from _b b where not exists (select 1 from class.records r where r.session_id = b.s and r.class_id = b.c and r.student_id = b.u and r.updated_by = 'migrate:carried_dates');
--   update class.carried_counts k set abs = k.abs + b.abs, late = k.late + b.late, book = k.book + b.book, beh = k.beh + b.beh, ver = k.ver + 1, updated_at = now() from (select term, j, u, sum(abs)::int as abs, sum(late)::int as late, sum(book)::int as book, sum(beh)::int as beh from _b group by 1, 2, 3) b where k.term_id = b.term and k.subject_id = b.j and k.student_id = b.u;
--   update class.records r set att = b.att0, book = b.book0, beh = b.beh0, ver = r.ver + 1, updated_at = now(), updated_by = 'migrate:carried_undo' from _b b where r.session_id = b.s and r.class_id = b.c and r.student_id = b.u;
--   delete from class.records r using _b b where not b."row" and r.session_id = b.s and r.class_id = b.c and r.student_id = b.u and r.att is null and r.book is null and r.beh is null and r.nt is null and r.hw is null and r.act is null and r.act_g is null and r.test is null and r.mock is null;
--   commit;
