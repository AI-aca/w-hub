-- W-HUB 0031: 8단계 작업공간 B 온라인 진단 8-A — 문제은행(bank 묶음) · 진단 칸(assess 에 더하기) · 진단 학급 목록·학급 평균 · 코멘트.
-- 원본 대조표: docs/인수인계/55_8단계_온라인진단_원본대조표.md 7-3 · 66번 4-1. 설계: 8단계 설계서 4-2(8-A).
-- 더하기만 한다(새 묶음·새 표·새 칸). 있는 표·자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 영역(scores_diag·bank)은 0001 이 꺼진 채(ready = false)로 이미 만들었다. 여기서 켜지 않는다(켜기는 원장님 승인 뒤 따로).

create schema if not exists bank;

-- 1) 시험지(원본 설정 categories 한 건 = 시험지 폴더 하나). 시험지 하나 = 진단 시험(assess.assessments kind 'diag') 하나(응시 기록이 계속 쌓이는 원본 방식).
--    classification: 'A' 레벨 테스트지 · 'B' 그 밖(원본 폴더 이름 앞 글자). time_limit_min: 권장 시간(분, 0 = 무제한). target_grade: 권장 학년 글자.
--    deleted_at: 지운 시험지(목록에서 숨김, 되살리기 가능 — 원본 '백업' 폴더). legacy_id: 원본 시험지 id(다시 옮겨도 같은 줄).
create table if not exists bank.papers (
  id             bigint generated always as identity primary key,
  workspace_id   text not null references core.workspaces(id) on update cascade,
  assessment_id  bigint unique references assess.assessments(id),
  name           text not null check (length(btrim(name)) between 1 and 80),
  classification text not null default 'A' check (classification in ('A', 'B')),
  target_grade   text not null default '' check (length(target_grade) <= 20),
  time_limit_min int  not null default 0 check (time_limit_min between 0 and 600),
  sort           int  not null default 0,
  legacy_id      text check (legacy_id is null or length(legacy_id) between 1 and 80),
  deleted_at     timestamptz,
  deleted_by     text not null default '',
  ver            int  not null default 1 check (ver >= 1),
  created_by     text not null default '',
  updated_by     text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, workspace_id)
);
create unique index if not exists papers_legacy_idx on bank.papers(workspace_id, legacy_id) where legacy_id is not null;
create unique index if not exists papers_name_live_idx on bank.papers(workspace_id, btrim(name)) where deleted_at is null;

-- 2) 그림·소리 파일(비공개 저장소 bank-media 의 파일 한 개 = 한 줄). 화면에는 서버가 짧은 시간 유효 주소로만 내준다.
--    kind: image 문항·묶음 그림 · audio 묶음 듣기 · brand 옛 로고·배너 보관(화면 머리는 core.brand_assets).
--    paper_id: 올린 시험지(시험지 복사본은 같은 파일 줄을 함께 가리킨다 — 파일을 두 번 두지 않음). sha256·bytes: 올린 뒤 서버가 잰 값.
create table if not exists bank.media (
  id              bigint generated always as identity primary key,
  workspace_id    text not null references core.workspaces(id) on update cascade,
  paper_id        bigint,
  kind            text not null check (kind in ('image', 'audio', 'brand')),
  storage_path    text not null unique check (length(storage_path) between 5 and 300),
  mime            text not null check (length(mime) between 3 and 60),
  bytes           bigint not null check (bytes between 1 and 104857600),
  sha256          text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  file_name       text not null default '' check (length(file_name) <= 200),
  legacy_drive_id text check (legacy_drive_id is null or length(legacy_drive_id) between 1 and 120),
  legacy_url      text check (legacy_url is null or length(legacy_url) <= 500),
  created_by      text not null default '',
  created_at      timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (paper_id, workspace_id) references bank.papers(id, workspace_id)
);
create index if not exists media_paper_idx on bank.media(paper_id);
create unique index if not exists media_legacy_idx on bank.media(workspace_id, legacy_drive_id) where legacy_drive_id is not null;

-- 3) 묶음(원본 Bundles 8열): 세트번호(legacy_id) · 질문 내용(title) · 지문(body_html) · 이미지 · 연결문항번호 원문(linked_nos) · 오디오 · 최대재생횟수.
--    문항은 questions.bundle_id 로 묶음을 가리킨다(정규화). linked_nos 는 원문 보관 + 저장할 때 서버가 실제 번호로 다시 씀(원본 saveRegGroup 과 같음).
create table if not exists bank.bundles (
  id             bigint generated always as identity primary key,
  paper_id       bigint not null references bank.papers(id) on delete cascade,
  legacy_id      text check (legacy_id is null or length(legacy_id) between 1 and 80),
  title          text not null default '' check (length(title) <= 2000),
  body_html      text not null default '' check (length(body_html) <= 100000),
  image_media_id bigint references bank.media(id),
  audio_media_id bigint references bank.media(id),
  audio_max_play smallint not null default 1 check (audio_max_play between 0 and 20),
  linked_nos     text not null default '' check (length(linked_nos) <= 500),
  sort           int  not null default 0,
  ver            int  not null default 1 check (ver >= 1),
  created_by     text not null default '',
  updated_by     text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, paper_id)
);
create unique index if not exists bundles_legacy_idx on bank.bundles(paper_id, legacy_id) where legacy_id is not null;

-- 4) 문항(원본 Questions 14열). 영역 5개·유형 2개·난이도 5개는 원본 화면의 고정 목록(SECTIONS · 유형 · 난이도) 그대로.
--    no: 시험지 안 문항 번호(1부터 빈틈 없이 — 순서 바꾸기·삭제 때 서버가 다시 매김, 원본 updateQuestionNumbers). 같은 번호 둘을 막되 다시 매기는 동안은 미룸(deferrable).
--    score: 배점(원본은 정수, W-HUB 는 0.5 단위까지 — 4단계 점수 칸과 같은 numeric(6,1)). choices: 보기 배열(원본 J열 JSON). answer: 정답 글자(쉼표로 여럿).
--    label_type: 보기 번호 모양(number ①②③ · alpha ⓐⓑⓒ). legacy_row: 원본 시트 행 번호.
create table if not exists bank.questions (
  id             bigint generated always as identity primary key,
  paper_id       bigint not null references bank.papers(id) on delete cascade,
  no             int  not null check (no between 1 and 999),
  section        text not null check (section in ('Grammar', 'Writing', 'Reading', 'Listening', 'Vocabulary')),
  sub_type       text not null default '' check (length(sub_type) <= 60),
  qtype          text not null default '객관형' check (qtype in ('객관형', '주관형')),
  difficulty     text not null default '중' check (difficulty in ('최상', '상', '중', '하', '기초')),
  score          numeric(6,1) not null default 1 check (score between 0 and 1000),
  title_html     text not null default '' check (length(title_html) <= 20000),
  passage_html   text not null default '' check (length(passage_html) <= 100000),
  image_media_id bigint references bank.media(id),
  choices        jsonb not null default '[]'::jsonb check (jsonb_typeof(choices) = 'array'),
  answer         text not null default '' check (length(answer) <= 2000),
  model_answer   text not null default '' check (length(model_answer) <= 10000),
  bundle_id      bigint,
  label_type     text not null default 'number' check (label_type in ('number', 'alpha')),
  legacy_row     int check (legacy_row is null or legacy_row >= 1),
  ver            int  not null default 1 check (ver >= 1),
  created_by     text not null default '',
  updated_by     text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (bundle_id, paper_id) references bank.bundles(id, paper_id)
);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'questions_paper_no_key' and conrelid = 'bank.questions'::regclass) then
    alter table bank.questions add constraint questions_paper_no_key unique (paper_id, no) deferrable initially deferred;
  end if;
end $$;
create index if not exists questions_bundle_idx on bank.questions(bundle_id) where bundle_id is not null;

-- 5) 문제은행 설정(작업공간마다 한 줄): 고유명사 바꾸기(주관형 채점의 영↔한 음역 짝 — 원본 PN_MAP 은 코드에 박힘, W-HUB 는 고칠 수 있게) ·
--    세부영역 고르기 목록(원본 SUB_TYPE_MAP — 자유 글자 저장, 목록은 도움말). 줄이 없으면 서버가 원본 기본값을 쓴다.
create table if not exists bank.settings (
  workspace_id  text primary key references core.workspaces(id) on update cascade,
  proper_nouns  jsonb not null default '[]'::jsonb check (jsonb_typeof(proper_nouns) = 'array'),
  sub_types     jsonb not null default '{}'::jsonb check (jsonb_typeof(sub_types) = 'object'),
  ver           int  not null default 1 check (ver >= 1),
  updated_by    text not null default '',
  updated_at    timestamptz not null default now()
);

-- 6) assess 에 진단 칸 더하기(0012·0014 의 표에 칸만 — 있는 칸·자료는 그대로)
--    items: 시험 시점의 문항(문제은행 문항이 바뀌어도 지난 응시는 그대로). bank_question_id = 어느 문제은행 문항에서 왔는지(문항을 지우면 비움).
alter table assess.items add column if not exists bank_question_id bigint references bank.questions(id) on delete set null;
alter table assess.items add column if not exists difficulty text not null default '';
--    attempts: 등록학급 글자(진단 학급 이름 — 이름을 바꿔도 지난 응시 글자는 그대로) · 응시일 · 총점·만점 · 영역 5·난이도 5 점수/만점(원본 값 보존) ·
--    채점 상태('' 해당 없음 · ungraded 채점 전 · graded 채점함(확정 전) · confirmed 확정) · 원본 시트 행 번호(학급 추천 옛 길의 '먼저 나온 학급' 차례).
alter table assess.attempts add column if not exists class_name      text not null default '';
alter table assess.attempts add column if not exists test_date       date;
alter table assess.attempts add column if not exists total_score     numeric(8,1);
alter table assess.attempts add column if not exists max_score       numeric(8,1);
alter table assess.attempts add column if not exists score_breakdown jsonb;
alter table assess.attempts add column if not exists grade_status    text not null default '';
alter table assess.attempts add column if not exists legacy_row      int;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'attempts_diag_check' and conrelid = 'assess.attempts'::regclass) then
    alter table assess.attempts add constraint attempts_diag_check check (
      length(class_name) <= 60 and grade_status in ('', 'ungraded', 'graded', 'confirmed')
      and (legacy_row is null or legacy_row >= 1)
      and (score_breakdown is null or jsonb_typeof(score_breakdown) = 'object')
      and (total_score is null or total_score >= 0) and (max_score is null or max_score >= 0));
  end if;
end $$;
--    item_scores: 학생 답 · 맞음 여부 · AI 채점 여부 · AI 실패 표시 · 채점 풀이(피드백)
alter table assess.item_scores add column if not exists answer    text;
alter table assess.item_scores add column if not exists correct   boolean;
alter table assess.item_scores add column if not exists ai_graded boolean not null default false;
alter table assess.item_scores add column if not exists ai_failed boolean not null default false;
alter table assess.item_scores add column if not exists feedback  text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'item_scores_diag_check' and conrelid = 'assess.item_scores'::regclass) then
    alter table assess.item_scores add constraint item_scores_diag_check check ((answer is null or length(answer) <= 10000) and length(feedback) <= 5000);
  end if;
end $$;

-- 7) 응시 코멘트(원본 학생DB 30~32열): overall 종합 · section 영역(영역 이름) · note 기타사항. source: ai · teacher · legacy(옮겨 온 것)
create table if not exists assess.attempt_comments (
  id          bigint generated always as identity primary key,
  attempt_id  bigint not null references assess.attempts(id) on delete cascade,
  kind        text not null check (kind in ('overall', 'section', 'note')),
  section     text not null default '' check (section in ('', 'Grammar', 'Writing', 'Reading', 'Listening', 'Vocabulary')),
  body        text not null default '' check (length(body) <= 10000),
  source      text not null default 'teacher' check (source in ('ai', 'teacher', 'legacy')),
  model       text not null default '' check (length(model) <= 60),
  ver         int  not null default 1 check (ver >= 1),
  updated_by  text not null default '',
  updated_at  timestamptz not null default now(),
  constraint attempt_comments_kind_section check ((kind = 'section') = (section <> '')),
  unique (attempt_id, kind, section)
);

-- 8) 진단 학급 목록(원본 설정 classes — 학년별 등록 순서가 학급 추천의 동점 순서). 입시 학급 칸(admission.profiles.class_group)과 잇지 않는다(설계서 2-2).
--    grade: 학년 글자(원본 normalizeGrade 로 맞춘 꼴 — '학년'·빈칸 없음). name: 학급 이름(앞뒤 빈칸 없음). sort: 그 학년 안 순서(작을수록 앞).
--    is_below: 미달반(원본은 이름에 '미달'이 든 학급 — W-HUB 는 칸, 옮길 때 원본 규칙으로 채움). deleted_at: 목록에서 뺀 학급(되살리기 가능).
create table if not exists assess.diag_classes (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  grade        text not null check (length(grade) between 1 and 10 and grade !~ '\s' and grade !~ '학년'),
  name         text not null check (length(name) between 1 and 40 and name = btrim(name)),
  sort         int  not null default 0,
  is_below     boolean not null default false,
  deleted_at   timestamptz,
  ver          int  not null default 1 check (ver >= 1),
  created_by   text not null default '',
  updated_by   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists diag_classes_live_idx on assess.diag_classes(workspace_id, grade, name) where deleted_at is null;
create index if not exists diag_classes_grade_idx on assess.diag_classes(workspace_id, grade, sort);

-- 9) 학급 평균 설정(원본 학급 평균 시트 8열, 시험지와 무관한 전역 값). total 은 영역 합과 따로 저장하는 값(원본 12-13 판: 직접 입력, 0·음수도 시트 값 그대로).
--    total 빈 값(null) = 원본 시트의 빈 칸(학급 추천 옛 길에서 '설정 없음'으로 봄). 목록에서 뺀 학급의 줄도 지우지 않는다(계산에서만 뺌).
create table if not exists assess.diag_class_avg (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  grade        text not null check (length(grade) between 1 and 10),
  class_name   text not null check (length(class_name) between 1 and 40),
  listening    numeric(7,1) not null default 0,
  reading      numeric(7,1) not null default 0,
  writing      numeric(7,1) not null default 0,
  vocab        numeric(7,1) not null default 0,
  grammar      numeric(7,1) not null default 0,
  total        numeric(7,1),
  ver          int  not null default 1 check (ver >= 1),
  updated_by   text not null default '',
  updated_at   timestamptz not null default now(),
  unique (workspace_id, grade, class_name)
);

-- 권한(0012·0024 와 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음
do $$
declare t text;
begin
  foreach t in array array['papers', 'media', 'bundles', 'questions', 'settings'] loop
    execute format('alter table bank.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'bank' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on bank.%I for all to whub_app using (true) with check (true)', t);
    end if;
  end loop;
  foreach t in array array['attempt_comments', 'diag_classes', 'diag_class_avg'] loop
    execute format('alter table assess.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'assess' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on assess.%I for all to whub_app using (true) with check (true)', t);
    end if;
  end loop;
end $$;
grant usage on schema bank to whub_app;
grant select, insert, update, delete on all tables in schema bank to whub_app;
grant usage, select on all sequences in schema bank to whub_app;
grant select, insert, update, delete on assess.attempt_comments, assess.diag_classes, assess.diag_class_avg to whub_app;
grant usage, select on all sequences in schema assess to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema bank from anon, authenticated';
    execute 'revoke all on all tables in schema bank from anon, authenticated';
    execute 'revoke all on all sequences in schema bank from anon, authenticated';
    execute 'revoke all on assess.attempt_comments, assess.diag_classes, assess.diag_class_avg from anon, authenticated';
    execute 'revoke all on all sequences in schema assess from anon, authenticated';
  end if;
end $$;
