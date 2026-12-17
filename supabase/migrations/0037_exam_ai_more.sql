-- 0037 시험지로 AI 분석 마무리(feat/naesin-finish). 추가만 한다(지우기·바꾸기 없음 — 다시 돌려도 같음).
--   1) 원문 고친 이력(exam_analysis.ai_page_edits): 사람이 원문을 고칠 때마다(AI 원본으로 되돌림 = transcript null 포함) 한 줄.
--      ai_pages.transcript_edit 은 지금 값 한 칸이라 이력이 없었다(독립 점검 Rvk98 고치면 좋은 것 10 · 프롬프트 '사람이 수정한 원문은 별도 버전으로 보존').
--   2) 학교 작업공간 바꾸기 막기(org.check_school_workspace)가 시험지 AI 분석(ai_runs)이 있는 학교도 막는다(검수 Rv265 L-4).
--   3) base_paper_id · 4) 한글 변환 전용 모드(mode) · 5) 문항 범주(paper_questions.category) · 6) 단원 설명(unit_notes) · 7) AI 대상 과목(ai_settings) — 아래 각 줄.
--   올린 원본·쪽 그림은 자동으로 지우지 않는다(총괄 결정 8 — 지우는 코드·저장소 수명 규칙 없음).
--   번호 0037 은 총괄이 정함(0034·0035 = prep/diag-all, 0036 = feat/diag-leftovers). 합칠 때 번호를 다시 확인한다.
--   잠금 기다림 한도(검수 Rv286 2차 3): 칸 더하기(check 포함)는 표 독점 잠금을 잡는다 — 운영 중 요청과 겹치면 5초 넘게 기다리지 않고 실패(다시 돌리면 됨).

set lock_timeout = '5s';

create table if not exists exam_analysis.ai_page_edits (
  id          bigint generated always as identity primary key,
  run_id      bigint not null references exam_analysis.ai_runs(id) on delete cascade,
  page_key    text not null,
  transcript  jsonb,                       -- 고친 원문(null = AI 원본으로 되돌림)
  edited_by   text not null default '',
  edited_at   timestamptz not null default now()
);
create index if not exists ai_page_edits_run on exam_analysis.ai_page_edits (run_id, page_key, edited_at desc);

alter table exam_analysis.ai_page_edits enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'exam_analysis' and tablename = 'ai_page_edits' and policyname = 'whub_app_all') then
    create policy whub_app_all on exam_analysis.ai_page_edits for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on exam_analysis.ai_page_edits to whub_app;
grant usage, select on all sequences in schema exam_analysis to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on exam_analysis.ai_page_edits from anon, authenticated';
  end if;
end $$;

create or replace function org.check_school_workspace() returns trigger language plpgsql as $$
begin
  if new.workspace_id is distinct from old.workspace_id and (
       exists (select 1 from exam_analysis.papers p where p.school_id = old.id)
       or exists (select 1 from exam_analysis.paper_backups b where b.school_id = old.id)
       or exists (select 1 from exam_analysis.ai_runs r where r.school_id = old.id)
       or exists (select 1 from assess.attempts a where a.school_id = old.id)) then
    raise exception '기록이 있는 학교는 작업공간을 바꿀 수 없습니다.';
  end if;
  return new;
end $$;

-- 3) 확정 충돌 검사에 시험 번호도(검수 Rv265 L-1): 시작(또는 시험 정보 바꿈) 때 그 시험의 번호. 0 = 그때 시험이 없었음. null = 이 칸을 만들기 전 분석(판만 비교)
alter table exam_analysis.ai_runs add column if not exists base_paper_id bigint;

-- 4) 한글 변환 전용 모드(원장님 프롬프트 15줄 — 1·2·5단계만): full = 분석·총평까지 · hwpx = 쪽 방향·원문 읽기 뒤 검수(원문)에서 한글 파일.
--    같은 원문으로 나중에 3·4단계를 이어 돌리면 full 로 바뀐다(anaAiRedo analyze). 있는 분석은 모두 full.
alter table exam_analysis.ai_runs add column if not exists mode text not null default 'full' check (mode in ('full', 'hwpx'));

-- 5) 문항 범주(원장님 프롬프트 ③ category: 일반/교과·신경향·융합). 있는 칸 가운데 범주를 담는 칸이 없어 더한다(총괄 결정 6).
--    수동 입력 칸(QF)에는 넣지 않는다 — AI 확정이 쓰고, 통째 저장(writeQs)은 번호·내용이 같은 줄의 범주를 이어 둔다. 빈 값 = 모름
alter table exam_analysis.paper_questions add column if not exists category text not null default '' check (length(category) <= 40);

-- 6) 단원 설명(원장님 프롬프트 63줄 '해당 과목의 단원 목록과 설명'): 선택 목록(codes) 단원 이름마다 설명 한 칸.
--    선택 목록 저장(anaCodesSave)은 목록을 지우고 다시 넣으므로 설명은 따로 둔다(이름이 같으면 이어짐). 설명이 없으면 빈 채로 ③ 에 보낸다
create table if not exists exam_analysis.unit_notes (
  workspace_id text not null references core.workspaces(id) on update cascade,
  subject      text not null check (length(subject) between 1 and 20),
  level        text not null check (level in ('중', '고')),
  name         text not null check (length(name) between 1 and 60),
  note         text not null default '' check (length(note) <= 500),
  updated_by   text not null default '',
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, subject, level, name)
);

-- 7) 시험지 AI 분석 설정(작업공간마다 한 줄): subjects = AI 분석 대상 과목 이름들(과목 이름에 이 글자가 들어 있으면 대상). 줄이 없으면 서버 기본값(총괄 결정 11)
create table if not exists exam_analysis.ai_settings (
  workspace_id text primary key references core.workspaces(id) on update cascade,
  subjects     jsonb not null default '[]'::jsonb check (jsonb_typeof(subjects) = 'array'),
  updated_by   text not null default '',
  updated_at   timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['unit_notes', 'ai_settings'] loop
    execute format('alter table exam_analysis.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'exam_analysis' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on exam_analysis.%I for all to whub_app using (true) with check (true)', t);
    end if;
  end loop;
end $$;
grant select, insert, update, delete on exam_analysis.unit_notes, exam_analysis.ai_settings to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on exam_analysis.unit_notes, exam_analysis.ai_settings from anon, authenticated';
  end if;
end $$;

reset lock_timeout;
