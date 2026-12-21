-- 0042 실전특강 학생 리포트 · 진도·계획 · 보고·요청(총괄 짜임 승인 12-20). 추가만 한다(지우기·옛 값 바꾸기 없음, 다시 돌려도 같음).
--   1) class.report_periods: 리포트 기간(0 = 11월 진단, 1~9)마다 묶는 모의고사. 줄이 없으면 서버가 지금처럼 3회씩으로 셈.
--   2) class.reports.k 검사 1~9 → 0~9(11월 진단 = 0). 지금 값은 그대로.
--   3) class.report_plans: 리포트 실행 계획(학생 × 기간마다 최대 3줄 — 제목 · 학원 · 가정 · 목표).
--   4) class.sends: 발송 기록 하나(리포트 · 학부모 안내장 — kind 로 가름. 같은 일을 두 표로 두지 않음, 총괄 12-20).
--   5) class.syllabus: 수업 계획서(학기 × 과목, 글 칸 넷).
--   6) class.letter_texts: 학부모 안내장의 손글 칸(과정마다, 처음 값 비움 — 기관 이름이 든 글은 코드에 두지 않음).
--   7) class.incidents: 특이사항. 8) class.requests · class.request_replies: 요청·건의와 답글.
--   값 꼴(총괄 12-20): 사람이 고르는 분류(kind)는 한글(class.followups.kind 와 같게), 상태 · 정도는 영문 코드(level normal · urgent, status open · review · done).
-- 되돌리는 법(서버 함수를 이 migration 전 판으로 되돌린 뒤):
--   drop table if exists class.request_replies, class.requests, class.incidents, class.letter_texts, class.syllabus, class.sends, class.report_plans, class.report_periods;
--   delete from class.reports where k = 0; 다음 reports_k_check 를 (k between 1 and 9) 로 다시 만든다.
-- 잠금 기다림 한도: class.reports 검사를 바꿀 때 표 잠금을 잡는다 — 운영 중 요청과 겹치면 5초 넘게 기다리지 않고 실패(다시 돌리면 됨).

set lock_timeout = '5s';

-- 1) 리포트 기간 -------------------------------------------------------------------
create table if not exists class.report_periods (
  term_id    bigint not null references class.terms(id) on delete cascade,
  no         int    not null check (no between 0 and 9),
  name       text   not null check (length(name) between 1 and 30),
  mock_ids   bigint[] not null default '{}', -- 고른 모의고사 시험 번호(assess.assessments.id). 1~9 = 이 학기에 이은 시험(class.term_mocks), 0 = 학기에 잇지 않은 시험(11월 진단)
  ver        int    not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text   not null default '',
  primary key (term_id, no)
);

-- 2) 리포트 총평의 기간 번호를 0(11월 진단)까지 ------------------------------------
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'class.reports'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%k >= 1%';
  if c is not null then
    execute format('alter table class.reports drop constraint %I', c);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'class.reports'::regclass and conname = 'reports_k_range') then
    alter table class.reports add constraint reports_k_range check (k between 0 and 9);
  end if;
end $$;

-- 3) 실행 계획 ---------------------------------------------------------------------
create table if not exists class.report_plans (
  term_id    bigint not null references class.terms(id) on delete cascade,
  student_id uuid   not null references people.students(id) on delete cascade,
  k          int    not null check (k between 0 and 9),
  line       int    not null check (line between 1 and 3),
  title      text   not null default '' check (length(title) <= 40),
  academy    text   not null default '' check (length(academy) <= 300),
  home       text   not null default '' check (length(home) <= 300),
  goal       text   not null default '' check (length(goal) <= 120),
  ver        int    not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text   not null default '',
  primary key (term_id, student_id, k, line)
);

-- 4) 발송 기록(리포트 · 안내장) ---------------------------------------------------
create table if not exists class.sends (
  term_id    bigint not null references class.terms(id) on delete cascade,
  student_id uuid   not null references people.students(id) on delete cascade,
  kind       text   not null check (kind in ('report', 'letter')),
  k          int    not null default 0 check (k between 0 and 9),
  sent_on    date,
  sent_by    text   not null default '',
  note       text   not null default '' check (length(note) <= 200),
  ver        int    not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text   not null default '',
  primary key (term_id, student_id, kind, k),
  check (kind <> 'letter' or k = 0)
);

-- 5) 수업 계획서 -------------------------------------------------------------------
create table if not exists class.syllabus (
  term_id    bigint not null references class.terms(id) on delete cascade,
  subject_id bigint not null references class.subjects(id) on delete cascade,
  goal       text   not null default '' check (length(goal) <= 140),
  content    text   not null default '' check (length(content) <= 260),
  diff       text   not null default '' check (length(diff) <= 260),
  summary    text   not null default '' check (length(summary) <= 160),
  ver        int    not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text   not null default '',
  primary key (term_id, subject_id)
);

-- 6) 학부모 안내장 손글 칸 --------------------------------------------------------
create table if not exists class.letter_texts (
  course_id  bigint not null references class.courses(id) on delete cascade,
  part       text   not null check (part in ('overview', 'rules', 'notice')),
  body       text   not null default '' check (length(body) <= 3000),
  ver        int    not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text   not null default '',
  primary key (course_id, part)
);

-- 7) 특이사항 ----------------------------------------------------------------------
create table if not exists class.incidents (
  id         bigint generated always as identity primary key,
  course_id  bigint not null references class.courses(id) on delete cascade,
  on_date    date   not null,
  kind       text   not null check (kind in ('학생 생활', '건강·안전', '수업 운영', '학부모 연락', '기타')),
  level      text   not null default 'normal' check (level in ('normal', 'urgent')),
  class_id   bigint references class.classes(id) on delete set null,
  student_id uuid   references people.students(id) on delete set null,
  body       text   not null check (length(body) between 1 and 2000),
  created_by text   not null default '',
  created_at timestamptz not null default now(),
  checked_by text,
  checked_at timestamptz,
  ver        int    not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text   not null default ''
);
create index if not exists incidents_course_date on class.incidents (course_id, on_date desc);

-- 8) 요청·건의와 답글 --------------------------------------------------------------
create table if not exists class.requests (
  id         bigint generated always as identity primary key,
  course_id  bigint not null references class.courses(id) on delete cascade,
  on_date    date   not null,
  kind       text   not null check (kind in ('수업 자료', '운영', '물품', '기타')),
  title      text   not null check (length(title) between 1 and 80),
  body       text   not null default '' check (length(body) <= 2000),
  status     text   not null default 'open' check (status in ('open', 'review', 'done')),
  created_by text   not null default '',
  created_at timestamptz not null default now(),
  ver        int    not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text   not null default ''
);
create index if not exists requests_course_date on class.requests (course_id, on_date desc);
create table if not exists class.request_replies (
  id         bigint generated always as identity primary key,
  request_id bigint not null references class.requests(id) on delete cascade,
  body       text   not null check (length(body) between 1 and 1000),
  created_by text   not null default '',
  created_at timestamptz not null default now()
);

-- 권한(0038 과 같은 꼴) -------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['report_periods', 'report_plans', 'sends', 'syllabus', 'letter_texts', 'incidents', 'requests', 'request_replies'] loop
    execute format('alter table class.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'class' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on class.%I for all to whub_app using (true) with check (true)', t);
    end if;
    execute format('grant select, insert, update, delete on class.%I to whub_app', t);
  end loop;
end $$;
grant usage, select on all sequences in schema class to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on class.report_periods, class.report_plans, class.sends, class.syllabus, class.letter_texts, class.incidents, class.requests, class.request_replies from anon, authenticated';
  end if;
end $$;
