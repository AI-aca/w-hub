-- W-HUB 0019: 문항 입력 바뀐 내역 표 + '이어서 하기' 조회 색인(새 [내신] 메뉴 서버 바탕 3, PR #88 · 총괄 결정 12-11).
-- 더하기만 한다(있는 표·자료를 고치거나 지우지 않음). 두 번 실행해도 같음.
--
-- exam_analysis.paper_log: 문항 입력 자동 저장(areas/analysis/cells.ts)의 칸·줄 단위 기록 — 누가·언제·어느 시험·어느 줄·어느 칸·이전→이후.
--   성적 입력의 칸 기록(assess.attempt_log)처럼 따로 된 표에 둔다: 칸마다 한 줄씩 쌓여도 원장님 관리 › 변경 기록(core.audit_log)이 밀리지 않게,
--   시험·사람으로 찾는 색인을 두려고. core.audit_log 에는 사람·시험·날짜마다 한 줄만 남긴다(서버 lib/paper_cells.ts).
--   시험이 삭제돼도 기록은 딸려 지워지지 않는다: 시험 번호(paper_id)에 외래 키를 걸지 않는다(직전 저장본 paper_backups 가 시험 열쇠로 남는 것과 같은 생각,
--   0015 '실제 자료는 지워지지 않게'). 지운 시험의 기록은 화면에서 열 길이 없을 뿐 남는다.
--   kind: edit(칸) · paste · spell(존칭·오타 정정) · add · delete · move · upload(엑셀로 올리기) · undo
--         · save(옛 통째 저장) · restore(직전 저장본 되돌리기) · import(일괄 가져오기) — 시험 내용을 통째로 바꾸는 길. 바뀐 내역에 보이고 그 앞 기록의 되돌리기를 막는다(검수 Z7mK 중간-1).
--   field: 문항 칸 이름 · author/comment/memo(시험 칸) · ''(줄 생김/없어짐) · '#order'(자리) · '*'(통째: 엑셀로 올리기·save·restore·import).
--   before/after: 칸 = 글, 줄 = {q, after_id, seq} 또는 null, 자리 = 위 줄 번호, 올리기 = 올리기 전·후 내용 전체(되돌리기에 씀),
--                 save·restore·import = {n(문항 수), comment_chars, author}(되돌리기 없음 — 직전 저장본이 대신).
create table if not exists exam_analysis.paper_log (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  paper_id     bigint not null,
  q_id         bigint,
  field        text not null default '' check (length(field) <= 20),
  kind         text not null check (kind in ('edit', 'paste', 'spell', 'add', 'delete', 'move', 'upload', 'undo', 'save', 'restore', 'import')),
  before       jsonb,
  after        jsonb,
  label        text not null default '' check (length(label) <= 100),
  client_key   text not null default '' check (length(client_key) <= 40),
  email        text not null default '',
  at           timestamptz not null default now()
);
create index if not exists paper_log_paper_idx on exam_analysis.paper_log(paper_id, at desc);
create index if not exists paper_log_email_idx on exam_analysis.paper_log(email, at desc);

-- 권한(exam_analysis 다른 표와 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음
alter table exam_analysis.paper_log enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'exam_analysis' and tablename = 'paper_log' and policyname = 'whub_app_all') then
    create policy whub_app_all on exam_analysis.paper_log for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on exam_analysis.paper_log to whub_app;
grant usage, select on sequence exam_analysis.paper_log_id_seq to whub_app; -- 0014 의 다른 표와 같게(번호표)
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on exam_analysis.paper_log from anon, authenticated';
  end if;
end $$;

-- 첫 화면 '이어서 하기'(lib/home_recent.ts)가 '내가 최근 고친 것'을 사람으로 찾는 색인(전에 미뤄 둔 것)
create index if not exists audit_log_email_idx on core.audit_log(email, at desc);
create index if not exists attempt_log_email_idx on assess.attempt_log(email, at desc);

-- 바뀐 내역(areas/analysis/cells.ts anaLog·되돌리기)이 0019 전의 옛 통째 저장 기록을 시험 번호로 찾는 색인 — 변경 기록 표를 통째로 훑지 않게(검수 Z7mK 낮음-4).
--   조건(area·action)이 서버 조회의 글자와 같아야 쓰인다. 지금 서버의 통째 저장은 paper_log 에도 남는다(위 kind save·restore).
create index if not exists audit_log_paper_save_idx on core.audit_log (workspace_id, (detail->>'paper_id'), at desc)
  where area = 'analysis' and action in ('문항 분석 저장', '문항 분석 직전 저장본 되돌리기');
