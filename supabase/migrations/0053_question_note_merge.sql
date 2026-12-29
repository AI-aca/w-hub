-- W-HUB 0053: 기출 문항의 '비고'를 '세부 내용'으로 옮긴다(원장님 12-29).
--   exam_analysis.paper_questions.content 뒤에 note 를 줄을 바꿔 붙인다. 세부 내용이 비어 있으면 비고 글 그대로, 둘이 같거나 이미 끝에 붙어 있으면 세부 내용은 그대로.
--   합친 글이 2,000자(content 칸의 한도)를 넘는 줄은 옮기지 않는다 — 몇 줄인지 알림(notice)으로 낸다.
--   note 값은 지우지 않는다. 옮긴 줄마다 옮기기 전 세부 내용 · 비고 · 옮긴 뒤 글을 exam_analysis.question_note_moves 에 남긴다: before_len 다음부터가 옛 비고.
-- 더하기만 한다(새 표 하나). 두 번 실행해도 두 번 붙지 않는다. 옮긴 뒤 새로 적힌 비고(note 가 앞에 옮긴 것과 다름)만 더 옮긴다.
-- 차례: ① 이 SQL → ② 비고 칸이 없는 서버 함수 · 화면. ①만 넣어도 앞의 서버 · 화면이 그대로 돈다(비고가 두 칸에 보일 뿐). ②를 넣은 뒤 한 번 더 실행하면 ①과 ② 사이에 적힌 비고도 옮긴다.
-- 되돌리기(②를 넣었으면 비고 칸이 있는 판으로 먼저 되돌린 뒤): 옮긴 뒤 고치지 않은 줄은 옮기기 전 글로, 앞쪽만 고친 줄은 끝에 붙은 옛 비고만 뗀다. 옛 비고 쪽까지 고친 줄은 그대로 두니 세어 볼 것(아래 끝 줄).
--   비고만 있어 그대로 옮긴 줄도 옮기기 전(빈 글)으로 돌아간다. 엑셀로 올리기처럼 줄을 통째로 새로 넣은 시험은 줄 번호가 바뀌어 되돌리지 않는다.
--   with last as (select distinct on (q_id) * from exam_analysis.question_note_moves order by q_id, id desc)
--   update exam_analysis.paper_questions q set content = case when q.content = m.after then m.before else left(q.content, length(q.content) - length(m.note) - 1) end
--     from last m where m.q_id = q.id and m.after <> m.before and (q.content = m.after or (m.before <> '' and right(q.content, length(m.note) + 1) = E'\n' || m.note));
--   남은 줄 세기: select count(*) from exam_analysis.question_note_moves m join exam_analysis.paper_questions q on q.id = m.q_id where m.after <> m.before and strpos(q.content, m.note) > 0;
--   이 표는 지우지 않는다: 홈페이지로 보내기(문항별 표)가 세부 내용에서 옛 비고(내부 메모)를 뗄 때 읽는다(areas/analysis/homepage.ts).

set lock_timeout = '5s';

create table if not exists exam_analysis.question_note_moves (
  id         bigint generated always as identity primary key,
  q_id       bigint not null,                                             -- paper_questions.id(줄을 지워도 기록은 남김 — 그래서 잇지 않음)
  paper_id   bigint not null,
  before     text not null,                                               -- 옮기기 전 세부 내용
  note       text not null,                                               -- 옮긴 비고
  after      text not null,                                               -- 옮긴 뒤 세부 내용
  before_len int  generated always as (length(before)) stored,            -- 옮긴 뒤 글에서 이 글자 수까지가 옛 세부 내용
  moved_at   timestamptz not null default now()
);
create index if not exists question_note_moves_q on exam_analysis.question_note_moves (q_id);

-- 권한: 화면에서 바로 읽을 수 없다. 서버 함수는 홈페이지로 보낼 때 읽기만 한다
alter table exam_analysis.question_note_moves enable row level security;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on exam_analysis.question_note_moves from anon, authenticated';
  end if;
end $$;

do $$
declare moved int; over int;
begin
  create temp table _note_move on commit drop as
    select q.id, q.paper_id, q.content as before, q.note,
           case when q.content = q.note or right(q.content, length(q.note) + 1) = E'\n' || q.note then q.content
                when q.content !~ '\S' then q.note
                else q.content || E'\n' || q.note end as after
    from exam_analysis.paper_questions q
    where q.note ~ '\S'
      and not exists (select 1 from exam_analysis.question_note_moves m where m.q_id = q.id and m.note = q.note);
  select count(*) into over from _note_move where length(after) > 2000;
  delete from _note_move where length(after) > 2000;

  insert into exam_analysis.question_note_moves (q_id, paper_id, before, note, after) select id, paper_id, before, note, after from _note_move order by id;
  update exam_analysis.paper_questions q set content = m.after from _note_move m where m.id = q.id and m.after <> m.before;
  -- 열어 둔 화면이 옛 글로 덮지 않게 저장 표시를 올린다(고친 때 · 고친 사람은 그대로)
  update exam_analysis.papers p set ver = ver + 1 where p.id in (select paper_id from _note_move where after <> before);
  select count(*) into moved from _note_move;
  drop table _note_move;
  raise notice '0053: 비고를 세부 내용으로 옮긴 줄 %, 2,000자를 넘어 옮기지 않은 줄 %', moved, over;
end $$;
