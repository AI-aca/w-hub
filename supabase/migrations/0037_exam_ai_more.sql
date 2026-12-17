-- 0037 시험지로 AI 분석 마무리(feat/naesin-finish). 추가만 한다(지우기·바꾸기 없음 — 다시 돌려도 같음).
--   1) 원문 고친 이력(exam_analysis.ai_page_edits): 사람이 원문을 고칠 때마다(AI 원본으로 되돌림 = transcript null 포함) 한 줄.
--      ai_pages.transcript_edit 은 지금 값 한 칸이라 이력이 없었다(독립 점검 Rvk98 고치면 좋은 것 10 · 프롬프트 '사람이 수정한 원문은 별도 버전으로 보존').
--   2) 학교 작업공간 바꾸기 막기(org.check_school_workspace)가 시험지 AI 분석(ai_runs)이 있는 학교도 막는다(검수 Rv265 L-4).
--   번호 0037 은 총괄이 정함(0034·0035 = prep/diag-all, 0036 = feat/diag-leftovers). 합칠 때 번호를 다시 확인한다.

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
