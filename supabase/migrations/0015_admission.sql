-- W-HUB 0015: 6단계 6-1 — 영재학교·과학고 입시(admission) 표 묶음 + AI 지시문(ai.prompts)
--   기준: docs/인수인계/57_구분_기준.md, 대조표 52_6단계_입시와이즈만_원본대조표.md(8절 초안·3-3 선생님 잠금(59)),
--         작업 카드 docs/tasks/6_입시와이즈만.md('6-A'·'중복 정리'·'개발 조각 순서' 6-1), 결정 등록부 56번.
--   추가만 한다(새 스키마·새 표·새 색인·새 함수·새 트리거). 기존 표·칸·자료는 바꾸지 않는다. 두 번 실행해도 결과가 같다.
--   admission 영역은 켜지 않는다(core.workspace_areas.ready 그대로 — 켜는 것은 원장님 승인 뒤 총괄이 따로).
--
--   이미 있는 것에 잇고 새로 만들지 않은 것(카드 '중복 정리'):
--     학생 이름·학교·센터·연락처·선생님 메모 = people.students · 입시 대상 등록과 입시 학년도 = people.student_tracks(track 'sci', school_year)
--     학생 링크 = people.student_access(purpose 'essay') · 옛 링크·옛 학생 번호 = people.student_aliases(source 'sci'·'record')
--     센터 = org.centers · 오래 걸리는 일 = core.jobs · AI 키·모델 = core.settings(gemini_key·gemini_model, 5-D 와 같이 씀)
--     목표 점수·점수 구간 설정 = core.settings(서버가 읽음, 처음 값은 lib/admission_score.ts 의 310·290·270·250 — 이 파일은 값을 넣지 않음)
--     감사 기록 = core.audit_log · 같은 학생 확인 대기 = people.merge_queue
--   그래서 입시 표에는 학년도·학생 이름·센터·숨김 칸을 따로 두지 않는다(숨김 = student_tracks.status 'done' + 학생 링크 만료, 카드 '중복 정리' 3).
--   legacy_key = 옛 자료 옮기기(6-7·6-12)가 다시 돌려도 같은 결과가 나오게 하는 옛 행 표시(예: 'sci:<옛 id>'). 새로 만든 행은 빈 값(null).

--   학생·등록 줄을 가리키는 외래 키는 모두 on delete restrict(총괄 결정 12-07, 원장님 지시 '실제 자료는 절대 지워지지 않게'):
--     입시 자료(입시 칸·지원학교·자소서·피드백·AI 결과·첨삭·예상질문·생기부·진단)가 있는 학생·등록 줄은 지울 수 없다. 말없이 같이 지워지지 않는다.
--     학년도를 고칠 때는 등록 줄을 지우고 새로 만들지 않고 그 줄의 school_year 를 바꾼다. 입시 표 안쪽(문항→세부 항목 등 설정)은 cascade 그대로.

create schema if not exists admission;
create schema if not exists ai;

-- 1) 학생 입시 칸: 입시 대상 등록(student_tracks) 한 줄에 한 줄. 학년도·학생은 등록 줄에서 읽는다(같은 값을 두 곳에 두지 않음).
create table if not exists admission.profiles (
  track_id           bigint primary key references people.student_tracks(id) on delete restrict,
  is_reference       boolean not null default false,                                    -- 참고용 학생(정렬 맨 뒤)
  math_teacher       text not null default '' check (length(math_teacher) <= 40),       -- 담당 글자(강사 명부와 잇지 않음, D-15)
  science_teacher    text not null default '' check (length(science_teacher) <= 40),
  teacher_name       text not null default '' check (length(teacher_name) <= 40),       -- 생기부분석의 담당 교사 글자
  result_1st         text not null default '' check (result_1st in ('', '합', '불', '대기')),
  result_2nd         text not null default '' check (result_2nd in ('', '합', '불', '대기')),
  result_final       text not null default '' check (result_final in ('', '합', '불', '대기')),
  essay_status       text not null default '작성전' check (essay_status in ('작성전', '작성중', '최종제출')),
  student_memo       text not null default '' check (length(student_memo) <= 5000),    -- 학생이 쓰는 메모(선생님 메모는 people.students.memo)
  essay_teacher_lock boolean not null default false,                                    -- (59) 선생님 잠금: 최종제출과 별개
  essay_lock_note    text not null default '' check (length(essay_lock_note) <= 300),   -- (59) 잠글 때 학생에게 보일 메모
  essay_locked_at    timestamptz,                                                       -- (59) 잠근 시각(풀면 빈 값)
  ver                int  not null default 1,
  created_at         timestamptz not null default now(),
  created_by         text not null default '',
  updated_at         timestamptz not null default now(),
  updated_by         text not null default ''
);

-- 2) 실제 지원학교: 등록(학생 × 입시 학년도) × 학교. sort 가 가장 작은 줄이 '지원학교'(원본은 한 곳).
--    실전특강 1·2지망(class.enrollments.hope1/hope2)은 그대로 두고 화면이 읽기로만 보여 준다(카드 '중복 정리' 5).
create table if not exists admission.targets (
  id          bigint generated always as identity primary key,
  track_id    bigint not null references people.student_tracks(id) on delete restrict,
  school_name text not null check (length(school_name) between 1 and 60),
  sort        int  not null default 0,
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  unique (track_id, school_name)
);
create index if not exists targets_track_idx on admission.targets(track_id, sort);

-- 3) 생기부 파일(비공개 저장소) + 변환 글자. 과학고 생기부 탭과 생기부 진단이 같은 파일을 본다(카드 '중복 정리' 8).
--    stage: A(1-2까지)·B(2-1까지)·C(2-2까지)·ALL(옛 과학고 전 학기).
--    생기부는 학생 자체의 것이라 학생에 붙인다(등록 줄이 아님, 총괄 결정 12-07).
--    storage_path 빈 값(null) = 파일 없이 변환 글자만 있는 학생(옛 자료). 파일도 글자도 없는 줄은 막는다.
create table if not exists admission.record_files (
  id             bigint generated always as identity primary key,
  student_id     uuid not null references people.students(id) on delete restrict,
  stage          text not null check (stage in ('A', 'B', 'C', 'ALL')),
  storage_bucket text not null default 'records' check (storage_bucket ~ '^[a-z][a-z0-9_-]{1,40}$'),
  storage_path   text check (storage_path is null or length(storage_path) between 1 and 300),
  file_name      text not null default '' check (length(file_name) <= 200),
  file_size      bigint not null default 0 check (file_size >= 0),
  sha256         text not null default '' check (sha256 = '' or sha256 ~ '^[0-9a-f]{64}$'),
  parsed_text    text,
  parsed_at      timestamptz,
  via_bulk       boolean not null default false,
  status         text not null default 'active' check (status in ('active', 'archived')),
  legacy_key     text unique,
  uploaded_by    text not null default '',
  uploaded_at    timestamptz not null default now(),
  unique (storage_bucket, storage_path),
  constraint record_files_file_or_text check (storage_path is not null or parsed_text is not null)
);
create index if not exists record_files_student_idx on admission.record_files(student_id, uploaded_at desc);

-- 4) 진단(채점) 결과: 엔진 하나(D-1). engine 'record' = 단계 방식(새 진단·옛 생기부분석), 'sci' = 옛 과학고 채점(P-3, 보관·보기).
--    scores_json·advice_json 은 원본 구조 그대로(진단지 화면 호환). total 은 목록 정렬용(= scores_json.currentTotal).
create table if not exists admission.diagnoses (
  id              bigint generated always as identity primary key,
  student_id      uuid not null references people.students(id) on delete restrict,
  record_file_id  bigint references admission.record_files(id) on delete set null,
  engine          text not null default 'record' check (engine in ('record', 'sci')),
  stage           text not null check (stage in ('A', 'B', 'C', 'ALL')),
  total           numeric check (total is null or total between -100 and 400),
  gate_status     text not null default '' check (gate_status in ('', 'pass', 'warn', 'fail')),
  missing_terms   boolean not null default false,          -- 옛 과학고: 성적이 빠진 학기를 만점으로 본 점수(🚨)
  extracted_json  jsonb not null default '{}'::jsonb,      -- AI 가 뽑은 근거(점수는 이것에 계산을 다시 돌려 만든다)
  scores_json     jsonb not null default '{}'::jsonb,
  advice_json     jsonb,
  report_md       text,                                    -- 옛 과학고 보고서 글(보관만)
  model           text not null default '' check (length(model) <= 80),
  job_id          uuid references core.jobs(id) on delete set null,
  legacy_key      text unique,
  created_by      text not null default '',
  created_by_role text not null default '' check (length(created_by_role) <= 20),
  created_at      timestamptz not null default now()
);
create index if not exists diagnoses_student_idx on admission.diagnoses(student_id, created_at desc);

-- 5) 자소서 문항 설정: 학교(× 학년도, 빈 값 = 기본 세트) → 문항 → 세부 항목. 작업공간 칸(7단계 외고가 같은 표를 씀).
create table if not exists admission.essay_schools (
  id             bigint generated always as identity primary key,
  workspace_id   text not null references core.workspaces(id) on update cascade,
  school_name    text not null check (length(school_name) between 1 and 60),
  school_year    int  check (school_year is null or school_year between 2000 and 2100),
  include_spaces boolean not null default true,             -- 글자 수에 띄어쓰기 포함(학교 단위)
  sort           int  not null default 0,
  ver            int  not null default 1,
  updated_at     timestamptz not null default now(),
  updated_by     text not null default ''
);
create unique index if not exists essay_schools_key_idx on admission.essay_schools(workspace_id, school_name, coalesce(school_year, 0));

create table if not exists admission.essay_questions (
  id          bigint generated always as identity primary key,
  school_id   bigint not null references admission.essay_schools(id) on delete cascade,
  label       text not null check (length(label) between 1 and 40),     -- 문항 라벨(자소서 행의 question_label 과 같은 글자)
  content     text not null default '' check (length(content) <= 3000),
  limit_chars int  check (limit_chars is null or limit_chars between 0 and 100000),  -- 빈 값·0 = 세부 항목 제한 합
  sort        int  not null default 0,
  unique (school_id, label)
);

create table if not exists admission.essay_question_details (
  id          bigint generated always as identity primary key,
  question_id bigint not null references admission.essay_questions(id) on delete cascade,
  title       text not null default '' check (length(title) <= 200),
  limit_chars int  check (limit_chars is null or limit_chars between 0 and 100000),
  sort        int  not null default 0
);
create index if not exists essay_question_details_q_idx on admission.essay_question_details(question_id, sort);

-- 6~10) 자소서·피드백·AI 결과·첨삭·예상질문은 학생이 아니라 그 해 입시 등록 줄(student_tracks, profiles 와 같은 단위)에 붙인다.
--    한 학생이 두 학년도에 등록돼도(예: 중2 영재학교 준비 → 중3 다시) 해마다 따로 쌓인다(총괄 결정 12-07). 자소서 상태도 그 해 것만 본다.
--    (7단계 외고가 이 표들을 쓰려면 student_tracks.track 의 허용 값(지금 'sci' 하나, 0012)을 넓혀야 한다 — 7단계에서 칸 추가로)
-- 6) 자소서 이력: 저장할 때마다 한 줄 추가(고치지 않는다, D-8). 같은 시각 = 한 묶음. 학교 꼬리표 빈 값 = 옛 글.
--    세부 분할 글은 원본 구분자 '[상세분할]' 그대로 한 칸에(D-17).
create table if not exists admission.essays (
  id             bigint generated always as identity primary key,
  track_id       bigint not null references people.student_tracks(id) on delete restrict,
  school_name    text not null default '' check (length(school_name) <= 60),
  question_label text not null check (length(question_label) between 1 and 40),
  content        text check (content is null or length(content) <= 100000),
  writer         text not null default '' check (writer in ('', '학생', '선생님')),
  saved_by       text not null default '',
  saved_at       timestamptz not null default now(),
  legacy_key     text unique
);
create index if not exists essays_track_idx on admission.essays(track_id, saved_at, id);

create or replace function admission.essays_no_update() returns trigger language plpgsql as $$
begin
  raise exception '자소서 이력은 고칠 수 없습니다. 새로 저장해 주세요.';
end $$;
drop trigger if exists essays_no_update on admission.essays;
create trigger essays_no_update before update on admission.essays
  for each row execute function admission.essays_no_update();

-- 7) 문항별 선생님 피드백(등록 줄 × 학교 × 문항 한 줄)
create table if not exists admission.essay_feedback (
  id             bigint generated always as identity primary key,
  track_id       bigint not null references people.student_tracks(id) on delete restrict,
  school_name    text not null default '' check (length(school_name) <= 60),
  question_label text not null check (length(question_label) between 1 and 40),
  feedback       text not null default '' check (length(feedback) <= 20000),
  ver            int  not null default 1,
  updated_at     timestamptz not null default now(),
  updated_by     text not null default '',
  unique (track_id, school_name, question_label)
);

-- 8) AI 결과(도움받기·체크리스트): 등록 줄 × 문항
create table if not exists admission.ai_results (
  id             bigint generated always as identity primary key,
  track_id       bigint not null references people.student_tracks(id) on delete restrict,
  kind           text not null check (kind in ('help', 'checklist')),
  school_name    text not null default '' check (length(school_name) <= 60),
  question_label text not null check (length(question_label) between 1 and 40),
  body           text not null default '',
  model          text not null default '' check (length(model) <= 80),
  legacy_key     text unique,
  created_by     text not null default '',
  created_at     timestamptz not null default now()
);
create index if not exists ai_results_track_idx on admission.ai_results(track_id, kind, school_name, question_label, created_at desc);

-- 9) 첨삭(색·메모): 문장 + 몇 번째(D-7). 학생 글은 바꾸지 않는다.
create table if not exists admission.annotations (
  id              bigint generated always as identity primary key,
  track_id        bigint not null references people.student_tracks(id) on delete restrict,
  school_name     text not null default '' check (length(school_name) <= 60),
  question_label  text not null check (length(question_label) between 1 and 40),
  quote           text not null check (length(quote) between 1 and 5000),
  occurrence      int  not null default 0 check (occurrence >= 0),
  color           text not null check (color in ('red', 'green', 'blue')),
  memo            text not null default '' check (length(memo) <= 2000),
  created_by_role text not null default '' check (length(created_by_role) <= 20),
  created_by      text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  legacy_key      text unique
);
create index if not exists annotations_track_idx on admission.annotations(track_id, school_name, question_label);

-- 10) 예상질문(등록 줄 × 종류 한 묶음, 다시 만들면 바뀜) + 학생 답(질문 제목마다 한 줄)
create table if not exists admission.interviews (
  id             bigint generated always as identity primary key,
  track_id       bigint not null references people.student_tracks(id) on delete restrict,
  kind           text not null check (kind in ('ps', 'record')),
  questions_json jsonb not null default '[]'::jsonb,
  base_version   text not null default '' check (length(base_version) <= 200),
  model          text not null default '' check (length(model) <= 80),
  created_by     text not null default '',
  created_at     timestamptz not null default now(),
  unique (track_id, kind)
);

create table if not exists admission.interview_answers (
  id             bigint generated always as identity primary key,
  track_id       bigint not null references people.student_tracks(id) on delete restrict,
  kind           text not null check (kind in ('ps', 'record')),
  question_title text not null check (length(question_title) between 1 and 1000),
  answer         text not null default '' check (length(answer) <= 20000),
  updated_at     timestamptz not null default now(),
  unique (track_id, kind, question_title)
);

-- 11) 합격 사례: 원본 PDF(비공개 저장소) + 뽑은 문장. 원문은 바깥에 두지 않는다(D-23). 보기 = 진단지를 볼 수 있는 사람, 관리 = 입시 관리.
--     outcome '' = 기존 요약(옛 자료). category 는 28종(옛 분류 5종 포함) — 목록은 서버 상수가 정한다.
create table if not exists admission.exemplar_files (
  id             bigint generated always as identity primary key,
  workspace_id   text not null references core.workspaces(id) on update cascade,
  outcome        text not null check (outcome in ('sci_doc', 'sci_final', 'gifted_doc', 'gifted_final')),
  display_name   text not null default '' check (length(display_name) <= 200),   -- 보관 이름(관리자만 봄, 로그에는 번호만)
  school_name    text not null default '' check (length(school_name) <= 60),
  storage_bucket text not null default 'admission' check (storage_bucket ~ '^[a-z][a-z0-9_-]{1,40}$'),
  storage_path   text not null check (length(storage_path) between 1 and 300),
  file_size      bigint not null default 0 check (file_size >= 0),
  sha256         text not null default '' check (sha256 = '' or sha256 ~ '^[0-9a-f]{64}$'),
  parsed_text    text,
  parse_status   text not null default '' check (parse_status in ('', 'parsing', 'done', 'failed')),
  status         text not null default 'active' check (status in ('active', 'archived')),
  legacy_key     text unique,
  created_by     text not null default '',
  created_at     timestamptz not null default now(),
  unique (storage_bucket, storage_path)
);

create table if not exists admission.exemplars (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  file_id      bigint references admission.exemplar_files(id) on delete set null,
  category     text not null check (category ~ '^[a-z][a-z_]{1,39}$'),
  kind         text not null check (kind in ('name', 'text')),
  outcome      text not null default '' check (outcome in ('', 'sci_doc', 'sci_final', 'gifted_doc', 'gifted_final')),
  content      text not null check (length(content) between 1 and 5000),
  ver          int  not null default 1,
  legacy_key   text unique,
  created_by   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists exemplars_cat_idx on admission.exemplars(workspace_id, category, created_at desc);

-- 12) 입학요강·기출 자료(작업공간 칸 — 외고와 한 표, 카드 '중복 정리' 20)
create table if not exists admission.materials (
  id             bigint generated always as identity primary key,
  workspace_id   text not null references core.workspaces(id) on update cascade,
  kind           text not null check (kind in ('guide', 'exam')),
  school_name    text not null default '' check (length(school_name) <= 60),
  file_name      text not null check (length(file_name) between 1 and 200),
  storage_bucket text not null default 'admission' check (storage_bucket ~ '^[a-z][a-z0-9_-]{1,40}$'),
  storage_path   text not null check (length(storage_path) between 1 and 300),
  file_size      bigint not null default 0 check (file_size >= 0),
  status         text not null default 'active' check (status in ('active', 'archived')),
  legacy_key     text unique,
  created_by     text not null default '',
  created_at     timestamptz not null default now(),
  unique (storage_bucket, storage_path)
);
create index if not exists materials_ws_idx on admission.materials(workspace_id, kind, school_name, created_at desc);

-- 13) AI 지시문(버전 이력): 저장하면 새 버전 한 줄(직전 버전 보관 = 되돌리기). 지금 쓰는 것 = 가장 큰 버전.
--     6단계(생기부 진단·과학고)·7단계(외고)·8단계(온라인 진단)가 같은 표를 쓴다. 키·모델은 core.settings(새로 만들지 않음).
create table if not exists ai.prompts (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  area         text not null check (area ~ '^[a-z][a-z0-9_]{1,29}$'),
  key          text not null check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  version      int  not null check (version >= 1),
  content      text not null check (length(content) <= 100000),
  note         text not null default '' check (length(note) <= 200),
  created_by   text not null default '',
  created_at   timestamptz not null default now(),
  unique (workspace_id, area, key, version)
);

-- 권한(기존 표와 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음 ---------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles','targets','record_files','diagnoses','essay_schools','essay_questions','essay_question_details',
                           'essays','essay_feedback','ai_results','annotations','interviews','interview_answers',
                           'exemplar_files','exemplars','materials'] loop
    execute format('alter table admission.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'admission' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on admission.%I for all to whub_app using (true) with check (true)', t);
    end if;
  end loop;
  alter table ai.prompts enable row level security;
  if not exists (select 1 from pg_policies where schemaname = 'ai' and tablename = 'prompts' and policyname = 'whub_app_all') then
    create policy whub_app_all on ai.prompts for all to whub_app using (true) with check (true);
  end if;
end $$;
grant usage on schema admission to whub_app;
grant select, insert, update, delete on all tables in schema admission to whub_app;
grant usage, select on all sequences in schema admission to whub_app;
grant execute on function admission.essays_no_update() to whub_app;
grant usage on schema ai to whub_app;
grant select, insert, update, delete on all tables in schema ai to whub_app;
grant usage, select on all sequences in schema ai to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema admission from anon, authenticated';
    execute 'revoke all on all tables in schema admission from anon, authenticated';
    execute 'revoke all on all sequences in schema admission from anon, authenticated';
    execute 'revoke all on function admission.essays_no_update() from anon, authenticated, public';
    execute 'revoke all on schema ai from anon, authenticated';
    execute 'revoke all on all tables in schema ai from anon, authenticated';
    execute 'revoke all on all sequences in schema ai from anon, authenticated';
  end if;
end $$;
