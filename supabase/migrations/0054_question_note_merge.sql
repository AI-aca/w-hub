-- W-HUB 0054: 기출 문항의 '비고'를 '세부 내용' 아래 줄로 옮긴다(원장님 12-29).
--   exam_analysis.paper_questions.content 아래에 '[메모] 비고 글'을 새 줄로 붙인다. 세부 내용이 비어 있으면 그 한 줄. 이미 그 줄로 끝나면 그대로.
--   비고가 배점뿐인 줄('3' · '3점' · '(4.5점)')은 옮기지 않는다. 몇 줄인지만 알린다(notice). 화면 · 서버 응답에도 나가지 않는다(lib/paper_calc.ts POINTS_ONLY 와 같은 식).
--   합친 글이 2,000자(content 칸의 한도)를 넘는 줄이 하나라도 있으면 아무것도 옮기지 않고 멈춘다(몇 줄인지 알림). 그 줄을 줄인 뒤 다시 돌린다.
--   note 칸과 값은 지우지 않는다(원본). 옮긴 줄마다 옮기기 전 · 뒤 글을 exam_analysis.question_note_moves 에 남긴다.
--   홈페이지 · 리포트 · 인쇄에 나가는 글은 '[메모]'로 시작하는 줄 앞까지다. 그 셈은 이 기록이 아니라 글의 그 줄만 본다(lib/paper_calc.ts publicContent).
-- 더하기만 한다(새 표 하나). 두 번 실행해도 두 번 붙지 않는다. 옮긴 뒤 새로 적힌 비고(앞에 옮긴 것과 다름)만 더 옮긴다.
-- 차례: ① 이 SQL → ② 비고 칸이 없는 서버 함수 → ③ 이 SQL 한 번 더 → ④ 비고 칸이 없는 화면. 쓰는 사람이 없는 때 바로 이어 넣고, 넣기 전에 비고가 든 줄을 두 번(첫 ① 앞 · ② 바로 앞) 따로 떠 둔다.
--   ①이 먼저인 까닭: 서버가 먼저면 비고가 아직 세부 내용에 없는 동안 문항을 통째로 바꿀 때(엑셀 · 가져오기) 비고가 어디에도 남지 않는다. ①이 먼저면 글이 이 표의 기록과 바뀐 내역 · 이전 버전에 남는다.
--   ①과 ② 사이: 리포트 · 인쇄 · 저장 그림 · 한글 파일에 '[메모]' 줄이 보인다. ②를 넣으면 리포트 · 인쇄 · 저장 그림에서 빠지고, 옛 화면의 한글 파일에만 ④까지 남을 수 있다.
--   ③은 ①과 ② 사이에 새로 적힌 비고(엑셀의 비고 열 · 이전 버전 되돌리기로 돌아온 비고 포함)를 옮긴다. 이미 붙은 줄에는 다시 붙지 않는다. 통째로 바뀐 줄의 비고는 새 내용의 것이다(앞 비고는 그 줄과 함께 바뀐다).
--   ②와 ③ 사이에도 새 서버는 안 옮긴 비고를 메모로 함께 읽고, 그 시험을 고칠 때 이 파일과 같은 규칙으로 옮겨 이 표에 적는다(③은 그 줄을 건너뛴다). 그래서 새 서버에는 이 표가 꼭 있어야 한다.
-- 되돌리기(서버 · 화면을 비고 칸이 있는 판으로 먼저 되돌린 뒤) — 아래 '--sql' 줄을 차례로 돌린다. note 에 원본이 있으므로 되돌린 뒤 이 파일을 다시 돌리면 다시 옮겨진다.
--   고치지 않은 줄은 옮기기 전 글로, 세부 내용만 고친 줄은 붙은 '[메모]' 줄만 뗀다. 메모 쪽까지 고친 줄과, 엑셀로 올리기처럼 통째로 다시 저장해 줄 번호가 바뀐 줄은 그대로 둔다(마지막 줄이 '[메모]'가 남은 줄 수).
--   옮긴 기록도 '[메모]'가 남지 않은 줄은 지운다(남겨 두면 다시 돌릴 때 이미 옮긴 줄로 보아 건너뛴다).
--sql with last as (select distinct on (q_id) * from exam_analysis.question_note_moves order by q_id, id desc)
--sql update exam_analysis.paper_questions q set content = case when q.content = m.after then m.before when q.content = '[메모] ' || m.note then '' else left(q.content, length(q.content) - length('[메모] ' || m.note) - 1) end
--sql   from last m where m.q_id = q.id and (q.content in (m.after, '[메모] ' || m.note) or right(q.content, length('[메모] ' || m.note) + 1) = E'\n[메모] ' || m.note);
--sql update exam_analysis.papers p set ver = ver + 1 where id in (select paper_id from exam_analysis.question_note_moves);
--sql delete from exam_analysis.question_note_moves m where not exists (select 1 from exam_analysis.paper_questions q where q.id = m.q_id and q.content ~ '(^|\n)\s*\[메모\]');
--sql select count(*) from exam_analysis.paper_questions where content ~ '(^|\n)\s*\[메모\]';

set lock_timeout = '5s';

create table if not exists exam_analysis.question_note_moves (
  id         bigint generated always as identity primary key,
  q_id       bigint not null,                                             -- paper_questions.id(줄을 지워도 기록은 남김 — 그래서 잇지 않음)
  paper_id   bigint not null,
  before     text not null,                                               -- 옮기기 전 세부 내용
  note       text not null,                                               -- 옮긴 비고
  after      text not null,                                               -- 옮긴 뒤 세부 내용
  moved_at   timestamptz not null default now()
);
create index if not exists question_note_moves_q on exam_analysis.question_note_moves (q_id);

-- 권한: 화면에서 바로 읽을 수 없다. 서버 함수는 '이미 옮긴 비고'인지 보고, 안 옮긴 비고를 옮길 때 한 줄 더한다(lib/paper_notes.ts)
alter table exam_analysis.question_note_moves enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'exam_analysis' and tablename = 'question_note_moves' and policyname = 'whub_app_all') then
    create policy whub_app_all on exam_analysis.question_note_moves for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert on exam_analysis.question_note_moves to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on exam_analysis.question_note_moves from anon, authenticated';
  end if;
end $$;

do $$
declare moved int; over int; points int;
begin
  select count(*) into points from exam_analysis.paper_questions where btrim(note, E' \t\r\n\u00a0\u3000') ~ '^[\(\[]?\s*[0-9]+(\.[0-9]+)?\s*점?\s*[\)\]]?$';
  create temp table _note_move on commit drop as
    select q.id, q.paper_id, q.content as before, q.note,
           case when q.content = '[메모] ' || q.note or right(q.content, length('[메모] ' || q.note) + 1) = E'\n[메모] ' || q.note then q.content
                when q.content !~ '\S' then '[메모] ' || q.note
                else q.content || E'\n[메모] ' || q.note end as after
    from exam_analysis.paper_questions q
    where q.note ~ '\S'
      and btrim(q.note, E' \t\r\n\u00a0\u3000') !~ '^[\(\[]?\s*[0-9]+(\.[0-9]+)?\s*점?\s*[\)\]]?$'
      and not exists (select 1 from exam_analysis.question_note_moves m where m.q_id = q.id and m.note = q.note);
  select count(*) into over from _note_move where length(after) > 2000;
  if over > 0 then
    raise exception '0054: 합치면 2,000자를 넘는 줄이 %개라 아무것도 옮기지 않았습니다. 그 줄을 줄인 뒤 다시 돌리세요.', over;
  end if;

  insert into exam_analysis.question_note_moves (q_id, paper_id, before, note, after) select id, paper_id, before, note, after from _note_move order by id;
  update exam_analysis.paper_questions q set content = m.after from _note_move m where m.id = q.id and m.after <> m.before;
  -- 열어 둔 화면이 옛 글로 덮지 않게 저장 표시를 올린다(고친 때 · 고친 사람은 그대로)
  update exam_analysis.papers p set ver = ver + 1 where p.id in (select paper_id from _note_move where after <> before);
  select count(*) into moved from _note_move;
  drop table _note_move;
  raise notice '0054: 비고를 세부 내용으로 옮긴 줄 %, 배점뿐이라 옮기지 않은 줄 %', moved, points;
end $$;
