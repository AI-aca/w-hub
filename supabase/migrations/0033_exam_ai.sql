-- W-HUB 0033: 시험지 AI 분석(항목 150) — 올린 파일·쪽·AI 결과·검수 초안. 설계: 내신분석 자동화 설계서 3절.
-- 더하기만 한다(새 표·새 색인·허용 값 넓히기). 있는 표(papers·paper_questions)의 칸·자료는 고치지 않는다. 두 번 실행해도 같다.
-- exam_analysis 스키마만 건드린다(진단 0031·0032 와 겹치는 표·제약이 없다 — 번호는 진단이 먼저 들어가 0031 에서 0033 으로 옮김).
--
-- 흐름: 사용자가 시험 열쇠(학교·학년도·과목·학년·학기·중간/기말)를 고르고 시험지 파일을 올림(ai_runs·ai_files·ai_pages)
--   → ① 쪽 방향 → ② 글자 읽기(쪽마다 transcript, 시험지에 인쇄된 정보 detected_meta) → 고른 값과 대조(meta_check)
--   → ③ 문항 분석 → ④ 총평 → 사람이 검수(draft) → 확정 = 기존 writePaper 로 papers·paper_questions 에 저장.
--   확정 전 자료는 이 새 표에만 있다. 홈페이지 보내기는 지금처럼 papers·paper_questions 만 읽는다.
-- AI 작업 줄은 core.jobs(area analysis, kind exam_orient·exam_read·exam_analyze)를 그대로 쓴다(표 변경 없음).
-- 파일은 비공개 저장소 exam-papers(서버가 처음 쓸 때 만듦, lib/exam_ai_store.ts) — 위치에 학교·사람 이름을 넣지 않는다.

-- 1) 분석 한 번(시험지 묶음 하나)
create table if not exists exam_analysis.ai_runs (
  id             bigint generated always as identity primary key,
  workspace_id   text not null references core.workspaces(id) on update cascade,
  -- 지금 열쇠(처음 = 사용자가 고른 값, 미스매칭을 시험지 값으로 바꾸면 갱신) — papers 열쇠와 같은 6칸
  school_id      bigint not null references org.schools(id),
  school_year    int not null check (school_year between 2000 and 2100),
  subject        text not null check (length(subject) between 1 and 20),
  grade          smallint not null check (grade between 1 and 3),
  semester       smallint not null check (semester in (1, 2)),
  period         text not null check (period in ('중간', '기말')),
  picked         jsonb not null,                -- 사용자가 처음 고른 6칸(기록용)
  status         text not null default 'uploading' check (status in
                 ('uploading', 'orienting', 'rotate', 'reading', 'meta', 'analyzing', 'review', 'confirmed', 'failed', 'cancelled')),
  job_id         uuid references core.jobs(id) on delete set null,   -- 지금(마지막) 단계 작업
  detected_meta  jsonb,                         -- 쪽마다 읽은 시험지 정보를 합친 것
  meta_check     jsonb,                         -- 칸별 match / mismatch / unknown / conflict + 근거
  meta_choice    text not null default '' check (meta_choice in ('', 'sheet')),
  analysis       jsonb,                         -- ③ 문항 분석 AI 원본
  summary        text not null default '' check (length(summary) <= 10000),  -- ④ 총평 AI 원본
  stats          jsonb,                         -- ④ 에 넣은 앱 계산 통계
  draft          jsonb,                         -- 검수 중 초안(문항·총평·작성자)
  draft_ver      int not null default 0,
  base_paper_ver int not null default 0,        -- 시작(또는 열쇠 바꿈) 때 papers.ver(없으면 0) — 확정 때 충돌 검사
  paper_id       bigint references exam_analysis.papers(id) on delete set null,
  q_map          jsonb,                         -- 확정 문항 자리 ↔ 번호(HWPX 등 다음 단계 연결)
  model          text not null default '' check (length(model) <= 80),
  prompt_vers    jsonb not null default '{}'::jsonb,   -- {지시문 키: 버전}
  error          text not null default '' check (length(error) <= 300),
  client_key     text check (client_key is null or length(client_key) between 8 and 60),
  created_by     text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  confirmed_by   text not null default '',
  confirmed_at   timestamptz
);
-- 같은 열쇠에 진행 중인 분석은 하나만(중복 경고·동시 시작 막기)
create unique index if not exists ai_runs_open_key on exam_analysis.ai_runs (school_id, school_year, subject, grade, semester, period)
  where status not in ('confirmed', 'failed', 'cancelled');
create unique index if not exists ai_runs_client_key on exam_analysis.ai_runs (workspace_id, client_key) where client_key is not null;
create index if not exists ai_runs_list on exam_analysis.ai_runs (workspace_id, created_at desc);

-- 2) 올린 원본(PDF·JPG·PNG), 올린 순서
create table if not exists exam_analysis.ai_files (
  id             bigint generated always as identity primary key,
  run_id         bigint not null references exam_analysis.ai_runs(id) on delete cascade,
  seq            smallint not null check (seq between 1 and 20),
  kind           text not null check (kind in ('pdf', 'jpg', 'png')),
  storage_bucket text not null check (length(storage_bucket) between 1 and 60),
  storage_path   text not null check (length(storage_path) between 1 and 300),
  file_size      bigint not null default 0,
  unique (run_id, seq),
  unique (storage_bucket, storage_path)
);

-- 3) 쪽 하나(전체 순서 seq, 안정된 이름 page_key 예: f1p3 = 1번 파일 3쪽)
create table if not exists exam_analysis.ai_pages (
  id              bigint generated always as identity primary key,
  run_id          bigint not null references exam_analysis.ai_runs(id) on delete cascade,
  file_id         bigint not null references exam_analysis.ai_files(id) on delete cascade,
  seq             smallint not null check (seq between 1 and 60),
  page_key        text not null check (page_key ~ '^f[0-9]{1,2}p[0-9]{1,3}$'),
  thumb_path      text not null check (length(thumb_path) between 1 and 300),   -- 검사용 작은 그림
  image_path      text not null check (length(image_path) between 1 and 300),   -- 본 그림
  fixed_path      text not null default '' check (length(fixed_path) <= 300),   -- 회전 보정 그림('' = 돌릴 필요 없음)
  width           int not null default 0 check (width between 0 and 20000),
  height          int not null default 0 check (height between 0 and 20000),
  rotate_cw       smallint check (rotate_cw in (0, 90, 180, 270)),
  orient_note     text not null default '' check (length(orient_note) <= 300),
  page_kind       text not null default '' check (length(page_kind) <= 20),
  transcript      jsonb,                         -- ② AI 원본
  transcript_edit jsonb,                         -- 사람이 고친 원문(따로 보존)
  edited_by       text not null default '',
  edited_at       timestamptz,
  status          text not null default 'pending' check (status in ('pending', 'oriented', 'read', 'failed')),
  error           text not null default '' check (length(error) <= 300),
  unique (run_id, seq),
  unique (run_id, page_key)
);
create index if not exists ai_pages_file on exam_analysis.ai_pages (file_id);
create index if not exists ai_runs_job on exam_analysis.ai_runs (job_id);

-- 4) 작업공간 맞춤: 분석의 학교는 그 줄의 작업공간 것만(0014 exam_analysis.check_workspace 를 그대로 씀 — school_id 로 본다)
drop trigger if exists ai_runs_workspace on exam_analysis.ai_runs;
create trigger ai_runs_workspace before insert or update of workspace_id, school_id on exam_analysis.ai_runs
  for each row execute function exam_analysis.check_workspace();

-- 5) 바뀐 내역(paper_log) 종류에 'ai'(AI 분석 확정 — 시험 내용을 통째로 바꾸는 길)를 더한다. 허용 값만 넓힌다(있는 줄은 모두 옛 값이라 그대로 맞음).
do $$
declare c text;
begin
  if not exists (select 1 from pg_constraint where conrelid = 'exam_analysis.paper_log'::regclass and contype = 'c'
                 and pg_get_constraintdef(oid) like '%kind%' and pg_get_constraintdef(oid) like '%''ai''%') then
    for c in select x.conname from pg_constraint x where x.conrelid = 'exam_analysis.paper_log'::regclass and x.contype = 'c'
               and pg_get_constraintdef(x.oid) like '%kind%' and pg_get_constraintdef(x.oid) like '%''import''%' loop
      execute format('alter table exam_analysis.paper_log drop constraint %I', c);
    end loop;
    alter table exam_analysis.paper_log add constraint paper_log_kind_check
      check (kind in ('edit', 'paste', 'spell', 'add', 'delete', 'move', 'upload', 'undo', 'save', 'restore', 'import', 'ai'));
  end if;
end $$;

-- 6) 권한(exam_analysis 다른 표와 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음
do $$
declare t text;
begin
  foreach t in array array['ai_runs', 'ai_files', 'ai_pages'] loop
    execute format('alter table exam_analysis.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'exam_analysis' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on exam_analysis.%I for all to whub_app using (true) with check (true)', t);
    end if;
  end loop;
end $$;
grant select, insert, update, delete on exam_analysis.ai_runs, exam_analysis.ai_files, exam_analysis.ai_pages to whub_app;
grant usage, select on sequence exam_analysis.ai_runs_id_seq, exam_analysis.ai_files_id_seq, exam_analysis.ai_pages_id_seq to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on exam_analysis.ai_runs, exam_analysis.ai_files, exam_analysis.ai_pages from anon, authenticated';
  end if;
end $$;
