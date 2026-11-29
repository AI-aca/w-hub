-- W-HUB 0012: 4단계 4-A — 학생 구분·센터 종류·시험 표(assess) 뼈대
--   기준: docs/인수인계/57_구분_기준.md, 작업 카드 docs/tasks/4_모의고사.md 2절.
--   추가만 한다(새 칸·새 표·새 트리거·새 색인). 기존 칸·자료는 바꾸지 않는다. 두 번 실행해도 결과가 같다.

-- 1) 센터 종류: 'current' = 지금 운영(평소 화면에 보임), 'past' = 과거 자료용(옛 모의고사를 볼 때만).
--    지금 있는 센터(와이즈만 5곳·연세국제 1곳)는 기본값 'current' 그대로. 과거 자료용 센터는 4-D 옮기기가 넣는다.
--    기존 active(사용 중/숨김)와는 다른 뜻이다. 과거 자료용은 '숨긴 센터'가 아니다.
alter table org.centers add column if not exists kind text not null default 'current';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'centers_kind_check' and conrelid = 'org.centers'::regclass) then
    alter table org.centers add constraint centers_kind_check check (kind in ('current', 'past'));
  end if;
end $$;

-- 학생 명부의 센터는 지금 운영 센터만(서버도 같은 검사를 한다). 센터를 바꾸지 않는 저장은 막지 않는다.
create or replace function people.check_student_center_current() returns trigger language plpgsql as $$
begin
  if new.center_id is not null and (tg_op = 'INSERT' or new.center_id is distinct from old.center_id) and exists (
    select 1 from org.centers c where c.id = new.center_id and c.kind <> 'current') then
    raise exception '과거 자료용 센터에는 학생을 둘 수 없습니다.';
  end if;
  return new;
end $$;
drop trigger if exists students_center_current on people.students;
create trigger students_center_current before insert or update of center_id on people.students
  for each row execute function people.check_student_center_current();

-- 2) 학생 구분 중 '저장하는' 것 하나: 영재학교·과학고 입시 관리 대상 등록.
--    실전특강(수강 등록)·내신(내신 성적)은 저장하지 않고 서버 lib/student_tracks.ts 가 계산한다.
--    끝냄(done) = 그 학년도 입시가 끝남. 지우지 않는다. 와이즈만 학생만 받는다(서버 검사).
create table if not exists people.student_tracks (
  id          bigint generated always as identity primary key,
  student_id  uuid not null references people.students(id) on delete cascade,
  track       text not null check (track in ('sci')),
  school_year int  not null check (school_year between 2000 and 2100),
  status      text not null default 'active' check (status in ('active', 'done')),
  memo        text not null default '' check (length(memo) <= 500),
  ver         int  not null default 1,
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  updated_at  timestamptz not null default now(),
  updated_by  text not null default '',
  unique (student_id, track, school_year)
);
create index if not exists student_tracks_track_idx on people.student_tracks(track, status, student_id);

-- 3) 시험·응시·점수(assess). 4-A 는 표만 만든다(화면·서버 기능은 4-B 부터).
--    kind: 모의(mock). 내신(naesin)·실전특강 테스트(weekly)·온라인 진단(diag)은 뒤 단계가 같은 표에 칸을 더해 쓴다(계획서 4-4).
create schema if not exists assess;

create table if not exists assess.assessments (
  id               bigint generated always as identity primary key,
  workspace_id     text not null references core.workspaces(id) on update cascade,
  kind             text not null check (kind in ('mock', 'naesin', 'weekly', 'diag')),
  school_year      int  not null check (school_year between 2000 and 2100),
  round            int  check (round is null or round between 1 and 99),         -- 모의: 차수
  title            text not null default '' check (length(title) <= 120),
  date             date,                                                          -- 시행일(Q-08). 옛 자료는 빈칸
  config           jsonb not null default '{}'::jsonb,                            -- 모의: {conv:{math,sci}, memo, areas:{math[],sci[]}}
  in_mock_total    boolean not null default true,                                 -- Q-09: 형성평가 = false(모의 종합·실전특강 연결 대상 아님)
  class_session_id bigint unique references class.sessions(id) on delete set null, -- Q-01: 실전특강 '모의' 회차 연결(한 회차에 시험 하나)
  legacy_ref       text check (legacy_ref is null or length(legacy_ref) between 1 and 80), -- 옛 자료 id(다시 돌릴 때 같은 줄 찾기)
  status           text not null default 'active' check (status in ('active', 'deleted')), -- 삭제는 표시만(D-07)
  ver              int  not null default 1,
  created_at       timestamptz not null default now(),
  created_by       text not null default '',
  updated_at       timestamptz not null default now(),
  updated_by       text not null default '',
  check (kind <> 'mock' or round is not null)
);
-- 모의는 (작업공간, 학년도, 차수)가 하나(원본도 학년도+차수가 유일). 다른 종류는 뒤 단계가 자기 유일 키를 더한다.
create unique index if not exists assessments_mock_round_idx on assess.assessments(workspace_id, school_year, round)
  where kind = 'mock' and status = 'active';
create unique index if not exists assessments_legacy_idx on assess.assessments(workspace_id, kind, legacy_ref)
  where legacy_ref is not null;

-- 과목(모의: math·sci). rev = 과목별 변경 번호(원본 revs.math/sci, 51번 4-3)
create table if not exists assess.sections (
  id            bigint generated always as identity primary key,
  assessment_id bigint not null references assess.assessments(id) on delete cascade,
  key           text not null check (key ~ '^[a-z][a-z0-9_]{0,19}$'),
  name          text not null default '' check (length(name) <= 30),
  sort          int  not null default 0,
  rev           int  not null default 0,
  unique (assessment_id, key),
  unique (id, assessment_id)
);

-- 문항: 번호('1','1-1')·영역·만점(0.5 단위 있음). 과목은 같은 시험의 것만(두 칸 외래 키)
create table if not exists assess.items (
  id            bigint generated always as identity primary key,
  assessment_id bigint not null,
  section_id    bigint not null,
  no            text not null check (length(no) between 1 and 20),
  area          text not null default '' check (length(area) <= 30),
  max           numeric(6,1) not null check (max >= 0),
  sort          int  not null default 0,
  foreign key (section_id, assessment_id) references assess.sections(id, assessment_id) on delete cascade
);
create index if not exists items_assessment_idx on assess.items(assessment_id, section_id, sort);

-- 응시 줄. student_id 가 빈 줄 = 성적 보존용 기록(다른 센터의 과거 응시자, 57번 3절) — 명부 학생이 아니고 어떤 구분에도 들어가지 않는다.
--   보존용 기록은 taker_name(옛 이름 글자, 개인정보) + center_id + legacy_ref 로 다시 찾는다.
--   kind = 시험 종류(트리거가 assessments.kind 를 복사, 손으로 넣지 않음). 모의만의 규칙(한 시험에 학생 한 줄·보존용 기록 이름 필수·
--   학년 글자)은 kind = 'mock' 에만 건다. 내신(한 시험에 과목별 여러 줄)·진단(명부 밖 재응시·자유 학년 글자)은 뒤 단계가 자기 규칙을 더한다.
create table if not exists assess.attempts (
  id            bigint generated always as identity primary key,
  assessment_id bigint not null references assess.assessments(id) on delete cascade,
  kind          text not null default '',
  center_id     bigint references org.centers(id),
  student_id    uuid references people.students(id),
  taker_name    text not null default '' check (length(taker_name) <= 40),
  grade_at      text check (grade_at is null or length(grade_at) <= 20),         -- 그 시점 학년(모의: 초6·중1·중2·중3)
  status        text not null default '' check (length(status) <= 20),
  memo          text not null default '' check (length(memo) <= 500),
  legacy_ref    text check (legacy_ref is null or length(legacy_ref) between 1 and 80),
  ver           int  not null default 1,
  created_at    timestamptz not null default now(),
  created_by    text not null default '',
  updated_at    timestamptz not null default now(),
  updated_by    text not null default '',
  constraint attempts_mock_taker_check check (kind <> 'mock' or student_id is not null or length(taker_name) between 1 and 40),
  constraint attempts_mock_grade_check check (kind <> 'mock' or grade_at is null or grade_at in ('초6', '중1', '중2', '중3'))
);
create unique index if not exists attempts_mock_student_idx on assess.attempts(assessment_id, student_id)
  where kind = 'mock' and student_id is not null;
create unique index if not exists attempts_mock_keep_idx on assess.attempts(assessment_id, coalesce(center_id, 0), taker_name)
  where kind = 'mock' and student_id is null;
create index if not exists attempts_student_lookup_idx on assess.attempts(student_id) where student_id is not null;

-- 응시 줄: 시험 종류를 복사하고, 학생·센터는 시험과 같은 작업공간 것만
create or replace function assess.check_attempt_scope() returns trigger language plpgsql as $$
declare ws text; k text;
begin
  select a.workspace_id, a.kind into ws, k from assess.assessments a where a.id = new.assessment_id;
  new.kind := k;
  if new.center_id is not null and not exists (select 1 from org.centers c where c.id = new.center_id and c.workspace_id = ws) then
    raise exception '다른 작업공간의 센터는 지정할 수 없습니다.';
  end if;
  if new.student_id is not null and not exists (select 1 from people.students s where s.id = new.student_id and s.workspace_id = ws) then
    raise exception '다른 작업공간의 학생은 지정할 수 없습니다.';
  end if;
  return new;
end $$;
drop trigger if exists attempts_scope on assess.attempts;
create trigger attempts_scope before insert or update on assess.attempts
  for each row execute function assess.check_attempt_scope();

-- 문항 점수: 모의는 값이 있는 칸만 행(빈칸 = 행 없음, 0점 = 행 있음 0). score 가 빈 행은 뒤 단계(진단의 채점 전 답)용.
create table if not exists assess.item_scores (
  attempt_id bigint not null references assess.attempts(id) on delete cascade,
  item_id    bigint not null references assess.items(id) on delete cascade,
  score      numeric(6,1) check (score is null or score >= 0),
  ver        int  not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  primary key (attempt_id, item_id)
);
create index if not exists item_scores_item_idx on assess.item_scores(item_id);

-- 칸 단위 변경 기록(Q-06): 누가·언제·칸·이전→이후. 되돌리기에 쓴다.
create table if not exists assess.attempt_log (
  id            bigint generated always as identity primary key,
  assessment_id bigint not null references assess.assessments(id) on delete cascade,
  attempt_id    bigint references assess.attempts(id) on delete set null,
  item_id       bigint references assess.items(id) on delete set null,
  field         text not null default '' check (length(field) <= 40),
  before        jsonb,
  after         jsonb,
  at            timestamptz not null default now(),
  email         text not null default ''
);
create index if not exists attempt_log_idx on assess.attempt_log(assessment_id, at desc);

-- 커트라인 줄(이름 자유). grp = 3-2 C 커트라인 그룹 번호와 잇기(Q-10, 빈 값 = 잇지 않음)
create table if not exists assess.cutoffs (
  id            bigint generated always as identity primary key,
  assessment_id bigint not null references assess.assessments(id) on delete cascade,
  name          text not null default '' check (length(name) <= 60),
  math          numeric,
  sci           numeric,
  total         numeric,
  sort          int not null default 0,
  grp           smallint check (grp is null or grp between 0 and 3)
);
create index if not exists cutoffs_assessment_idx on assess.cutoffs(assessment_id, sort);

-- 권한(기존 표와 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음 ---------------------------
do $$
declare t text;
begin
  foreach t in array array['student_tracks'] loop
    execute format('alter table people.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'people' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on people.%I for all to whub_app using (true) with check (true)', t);
    end if;
  end loop;
  foreach t in array array['assessments','sections','items','attempts','item_scores','attempt_log','cutoffs'] loop
    execute format('alter table assess.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'assess' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on assess.%I for all to whub_app using (true) with check (true)', t);
    end if;
  end loop;
end $$;
grant select, insert, update, delete on people.student_tracks to whub_app;
grant usage, select on all sequences in schema people to whub_app;
grant execute on function people.check_student_center_current() to whub_app;
grant usage on schema assess to whub_app;
grant select, insert, update, delete on all tables in schema assess to whub_app;
grant usage, select on all sequences in schema assess to whub_app;
grant execute on function assess.check_attempt_scope() to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on people.student_tracks from anon, authenticated';
    execute 'revoke all on schema assess from anon, authenticated';
    execute 'revoke all on all tables in schema assess from anon, authenticated';
  end if;
end $$;
