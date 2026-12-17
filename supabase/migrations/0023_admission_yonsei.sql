-- W-HUB 0023: 7단계 외고·국제고 입시(작업공간 B) 자리 — PR 7-A-1. 설계: 7단계 준비 조사 3-1.
-- 더하기만 한다(새 칸·새 표·허용 값 넓히기). 있는 자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 작업공간 B 의 입시 영역 켜기(core.workspace_areas.ready)는 건드리지 않는다(원장님 승인 뒤 따로).
--
-- 1) 허용 값 넓히기 2건: 'sci' 만 받던 칸에 외고 값을 더한다. 이미 넓혀져 있으면 아무것도 하지 않는다(다시 실행 안전).
--    지금 있는 줄은 모두 옛 값('sci'·'record')이라 새 제약에도 그대로 맞는다.
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'people.student_tracks'::regclass and conname = 'student_tracks_track_check'
                 and pg_get_constraintdef(oid) like '%foreign%') then
    alter table people.student_tracks drop constraint if exists student_tracks_track_check;
    alter table people.student_tracks add constraint student_tracks_track_check check (track in ('sci', 'foreign'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'admission.diagnoses'::regclass and conname = 'diagnoses_engine_check'
                 and pg_get_constraintdef(oid) like '%foreign%') then
    alter table admission.diagnoses drop constraint if exists diagnoses_engine_check;
    alter table admission.diagnoses add constraint diagnoses_engine_check check (engine in ('record', 'sci', 'foreign'));
  end if;
end $$;

-- 2) 외고 160점 채점(engine 'foreign')의 목록 표시·정렬 칸. total 은 기존 칸(160점 - 출결 감점).
--    tb_string = 동점자 8칸(3-2 국·사 → … → 2-1 국·사)을 '-' 로 이은 글자(실제 성적만, 없으면 '미정'). alert = 🚨(영어 채운 뒤 B 이하 · 국·사 실제 B 이하).
alter table admission.diagnoses add column if not exists tb_string text not null default '' check (length(tb_string) <= 100);
alter table admission.diagnoses add column if not exists alert boolean not null default false;

-- 3) 외고 학급(반) 글자. 빈 값 = 학급 미정. 담당 선생님은 기존 teacher_name 칸을 같이 쓴다.
alter table admission.profiles add column if not exists class_group text not null default '' check (length(class_group) <= 20);

-- 4) 공통과제: 작업공간 × 학년도마다 과제 묶음(label = '과제1' …). 학생 답은 그 해 입시 등록 줄(track_id)에 붙는다.
--    학생 답 표에 학년도 칸을 두지 않는다: 등록 줄이 곧 학생 × 학년도다(같은 정보를 두 곳에 두지 않음, 0015 원칙).
create table if not exists admission.assignments (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  school_year  int  not null check (school_year between 2000 and 2100),
  label        text not null check (length(label) between 1 and 40),
  content      text not null default '' check (length(content) <= 5000),
  sort         int  not null default 0,
  ver          int  not null default 1 check (ver >= 1),
  created_by   text not null default '',
  updated_by   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  legacy_key   text unique,
  unique (workspace_id, school_year, label)
);

create table if not exists admission.assignment_answers (
  id         bigint generated always as identity primary key,
  track_id   bigint not null references people.student_tracks(id) on delete restrict,
  label      text not null check (length(label) between 1 and 40),
  answer     text not null default '' check (length(answer) <= 20000),
  ver        int  not null default 1 check (ver >= 1),
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  legacy_key text unique,
  unique (track_id, label)
);

-- 5) 공통면접질문: 학년도 × 지원학교('전체' = 모든 학교 공통). 학교별 '전체 공통 빼기' 표시는 따로 한 줄.
create table if not exists admission.common_interview_questions (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  school_year  int  not null check (school_year between 2000 and 2100),
  school_name  text not null check (length(school_name) between 1 and 60),
  sort_order   int  not null default 0,
  question     text not null check (length(question) between 1 and 2000),
  created_by   text not null default '',
  created_at   timestamptz not null default now(),
  legacy_key   text unique
);
create index if not exists common_interview_questions_key_idx on admission.common_interview_questions(workspace_id, school_year, school_name, sort_order);

create table if not exists admission.common_interview_flags (
  id             bigint generated always as identity primary key,
  workspace_id   text not null references core.workspaces(id) on update cascade,
  school_year    int  not null check (school_year between 2000 and 2100),
  school_name    text not null check (length(school_name) between 1 and 60),
  exclude_common boolean not null default false,
  ver            int  not null default 1 check (ver >= 1),
  updated_by     text not null default '',
  updated_at     timestamptz not null default now(),
  unique (workspace_id, school_year, school_name)
);

-- 6) 모의면접 일정: 날짜(구분·시작·끝·칸 길이 20/30분·휴식 칸·면접관) → 칸(시간 × 면접관 = 학생 한 명, 1차/2차) · 학교별 실제 면접일 글자.
--    시각은 'HH:MM' 글자(원본과 같음). 칸에도 작업공간을 두고 (날짜, 작업공간) 짝으로 이어 다른 작업공간 날짜에 칸이 붙지 못하게 한다.
--    날짜를 지우면 칸도 지워진다(원본과 같음). 학생 든 칸이 사라지는 날짜 수정·삭제 거절은 서버가 한다. 학생은 지울 수 없음(restrict).
create table if not exists admission.mock_interview_days (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  school_year  int  not null check (school_year between 2000 and 2100),
  day_date     date not null,
  category     text not null default '' check (length(category) <= 20),
  start_time   text not null check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time     text not null check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  slot_minutes int  not null default 20 check (slot_minutes in (20, 30)),
  breaks       text[] not null default '{}' check (cardinality(breaks) <= 60),
  interviewers text[] not null default '{}' check (cardinality(interviewers) <= 20),
  ver          int  not null default 1 check (ver >= 1),
  created_by   text not null default '',
  updated_by   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  legacy_key   text unique,
  check (start_time < end_time),
  unique (id, workspace_id)
);
create index if not exists mock_interview_days_year_idx on admission.mock_interview_days(workspace_id, school_year, day_date);

create table if not exists admission.mock_interview_slots (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  day_id       bigint not null,
  slot_time    text not null check (slot_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  interviewer  text not null check (length(interviewer) between 1 and 40),
  student_id   uuid not null references people.students(id) on delete restrict,
  round        int  not null default 1 check (round in (1, 2)),
  ver          int  not null default 1 check (ver >= 1),
  created_by   text not null default '',
  updated_by   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  legacy_key   text unique,
  foreign key (day_id, workspace_id) references admission.mock_interview_days(id, workspace_id) on delete cascade,
  unique (day_id, slot_time, interviewer)
);
create index if not exists mock_interview_slots_student_idx on admission.mock_interview_slots(student_id);

create table if not exists admission.mock_interview_schools (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  school_year  int  not null check (school_year between 2000 and 2100),
  school_name  text not null check (length(school_name) between 1 and 60),
  actual_date  text not null default '' check (length(actual_date) <= 40),
  ver          int  not null default 1 check (ver >= 1),
  updated_by   text not null default '',
  updated_at   timestamptz not null default now(),
  unique (workspace_id, school_year, school_name)
);

-- 권한(0015·0022 와 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음
do $$
declare t text;
begin
  foreach t in array array['assignments','assignment_answers','common_interview_questions','common_interview_flags',
                           'mock_interview_days','mock_interview_slots','mock_interview_schools'] loop
    execute format('alter table admission.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'admission' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on admission.%I for all to whub_app using (true) with check (true)', t);
    end if;
    execute format('grant select, insert, update, delete on admission.%I to whub_app', t);
    execute format('grant usage, select on sequence admission.%I to whub_app', t || '_id_seq');
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on admission.%I from anon, authenticated', t);
      execute format('revoke all on sequence admission.%I from anon, authenticated', t || '_id_seq');
    end if;
  end loop;
end $$;
