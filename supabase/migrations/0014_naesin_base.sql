-- W-HUB 0014: 5단계 5-A — 내신 성적(assess kind 'naesin')·문항 분석(exam_analysis) 표 뼈대
--   기준: docs/인수인계/57_구분_기준.md, 대조표 53_5단계_내신분석_원본대조표.md(§7), 결정 등록부 56번 2-3(Q-01·Q-03·Q-14·Q-16),
--         작업 카드 docs/tasks/5_내신분석.md(5-A 2절).
--   추가만 한다(새 칸·새 표·새 스키마·새 함수·새 트리거·새 색인). 기존 칸·자료는 바꾸지 않는다. 두 번 실행해도 결과가 같다.
--   scores_naesin·analysis 영역은 켜지 않는다(core.workspace_areas.ready 그대로 false — 켜는 것은 원장님 승인 뒤).
--   뒤 묶음(5-B 입력 · 5-C 결과 · 5-D 문항 분석 · 5-E 옛 자료 옮기기)은 이 구조에 칸을 더하지 않고 그대로 쓰는 것을 목표로 잡았다.

-- 1) 센터: 학원 표시 이름(옛 regions.center_name, 리포트·우수자 이미지 머리말). 빈칸 = 센터 이름을 그대로 씀.
alter table org.centers add column if not exists display_name text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'centers_display_name_check' and conrelid = 'org.centers'::regclass) then
    alter table org.centers add constraint centers_display_name_check check (length(display_name) <= 60);
  end if;
end $$;

-- 2) 내신 시험 한 단위(Q-01 확정) = 센터 × 학년도 × 학기 × 중간/기말 × 과목. 학교·학년은 응시 줄의 칸이다(원본 한 표 방식).
--    모의 칸(round·config·class_session_id·in_mock_total)은 내신에서 쓰지 않는다.
alter table assess.assessments add column if not exists center_id bigint references org.centers(id);
alter table assess.assessments add column if not exists semester  smallint;
alter table assess.assessments add column if not exists period    text;
alter table assess.assessments add column if not exists subject   text;
alter table assess.assessments add column if not exists rev       int not null default 0;   -- 시험별 변경 번호(원본 results_rev, C-12)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'assessments_naesin_check' and conrelid = 'assess.assessments'::regclass) then
    alter table assess.assessments add constraint assessments_naesin_check check (
      kind <> 'naesin' or (center_id is not null and semester in (1, 2) and period in ('중간', '기말')
                           and subject is not null and length(subject) between 1 and 20));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'assessments_semester_check' and conrelid = 'assess.assessments'::regclass) then
    alter table assess.assessments add constraint assessments_semester_check check (semester is null or semester in (1, 2));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'assessments_period_check' and conrelid = 'assess.assessments'::regclass) then
    alter table assess.assessments add constraint assessments_period_check check (period is null or period in ('중간', '기말'));
  end if;
end $$;
create unique index if not exists assessments_naesin_unit_idx
  on assess.assessments(workspace_id, center_id, school_year, semester, period, subject)
  where kind = 'naesin' and status = 'active';

-- 내신 시험의 센터는 같은 작업공간의 지금 운영 센터만(과거 자료용 센터는 옛 모의고사 전용, 57번 4절).
create or replace function assess.check_naesin_assessment() returns trigger language plpgsql as $$
begin
  if new.kind = 'naesin' and not exists (
      select 1 from org.centers c where c.id = new.center_id and c.workspace_id = new.workspace_id and c.kind = 'current') then
    raise exception '내신 시험의 센터는 같은 작업공간의 지금 운영 센터만 지정할 수 있습니다.';
  end if;
  return new;
end $$;
drop trigger if exists assessments_naesin_check on assess.assessments;
create trigger assessments_naesin_check before insert or update of kind, center_id, workspace_id on assess.assessments
  for each row execute function assess.check_naesin_assessment();

-- 3) 내신 응시 줄(학생 한 줄 = 학교·학년·이름·점수·…). 원본 naesin.results 의 칸(53번 §7).
--    점수는 0~100, 소수 첫째 자리까지(C-01). 상태는 정상·미응시·특강신청·휴회·기타(빈칸 = 정상, C-03).
--    삭제는 표시만(deleted_at, 변경 기록에서 되살림, C-13). 입력자 = 로그인 계정(created_by·updated_by, D-02),
--    옛 입력자 글자는 만든 사람 legacy_created_by · 고친 사람 legacy_updated_by 에 글자로만(Q-04, 옛 줄 created_by·updated_by — 둘이 다른 옛 줄이 있음).
--    옛 줄 id 는 0012 의 legacy_ref.
alter table assess.attempts add column if not exists school_id      bigint references org.schools(id);   -- 지우면 막힘(F-06: 기록 있는 학교 삭제 금지)
alter table assess.attempts add column if not exists school_name_at text not null default '';            -- 옮길 때·입력할 때의 학교 이름 글자(보존)
alter table assess.attempts add column if not exists detail_subject text not null default '';            -- 고등 상세 과목(원본 유일 키의 일부)
alter table assess.attempts add column if not exists score          numeric;
alter table assess.attempts add column if not exists achievement    text not null default '';            -- 성취도(A~E, 사람이 적는 글자, Q-05)
alter table assess.attempts add column if not exists rank_grade     text not null default '';            -- 등급(사람이 적는 글자, 계산하지 않음 Q-05)
alter table assess.attempts add column if not exists teacher_name   text not null default '';            -- 담당자 글자(강사 명부 연결은 5-E 에서 확인)
alter table assess.attempts add column if not exists taker_no       smallint not null default 0;         -- 명부 밖 보존용 줄의 이름 번호(원본 name_no)
alter table assess.attempts add column if not exists source         text not null default '';            -- ''(화면 입력) · 'legacy'(옛 자료) · 'import'
alter table assess.attempts add column if not exists legacy_created_by text not null default '';
alter table assess.attempts add column if not exists legacy_updated_by text not null default '';
alter table assess.attempts add column if not exists deleted_at     timestamptz;
alter table assess.attempts add column if not exists deleted_by     text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'attempts_extra_len_check' and conrelid = 'assess.attempts'::regclass) then
    alter table assess.attempts add constraint attempts_extra_len_check check (
      length(school_name_at) <= 40 and length(detail_subject) <= 20 and length(achievement) <= 10 and length(rank_grade) <= 10
      and length(teacher_name) <= 40 and length(source) <= 20 and length(legacy_created_by) <= 40 and length(legacy_updated_by) <= 40 and length(deleted_by) <= 200
      and taker_no between 0 and 99);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'attempts_naesin_check' and conrelid = 'assess.attempts'::regclass) then
    alter table assess.attempts add constraint attempts_naesin_check check (
      kind <> 'naesin' or (
        school_id is not null
        and grade_at in ('중1', '중2', '중3', '고1', '고2', '고3')
        and status in ('', '정상', '미응시', '특강신청', '휴회', '기타')
        and (score is null or (score >= 0 and score <= 100 and score = round(score, 1)))
        and (student_id is not null or length(taker_name) between 1 and 40)));
  end if;
end $$;
-- 원본 유일 키(센터·학년도·학기·시험·과목·상세 과목·학교·학년·이름·번호, 삭제 안 된 줄)와 같은 효과
create unique index if not exists attempts_naesin_student_idx
  on assess.attempts(assessment_id, school_id, grade_at, detail_subject, student_id)
  where kind = 'naesin' and student_id is not null and deleted_at is null;
create unique index if not exists attempts_naesin_keep_idx
  on assess.attempts(assessment_id, school_id, grade_at, detail_subject, taker_name, taker_no)
  where kind = 'naesin' and student_id is null and deleted_at is null;
create index if not exists attempts_naesin_list_idx on assess.attempts(assessment_id, updated_at) where kind = 'naesin';
create index if not exists attempts_school_idx on assess.attempts(school_id) where school_id is not null;

-- 내신 응시 줄: 센터는 시험의 센터, 학교는 그 센터의 학교, 학년의 학교급은 학교의 학교급과 같아야 한다(서버도 같은 검사).
--   0012 의 assess.check_attempt_scope(작업공간·kind 복사)가 먼저 돈다(트리거 이름 순서: attempts_scope < attempts_z_naesin).
create or replace function assess.check_naesin_attempt() returns trigger language plpgsql as $$
declare cid bigint; lv text;
begin
  if new.kind <> 'naesin' then return new; end if;
  select a.center_id into cid from assess.assessments a where a.id = new.assessment_id;
  if new.center_id is distinct from cid then
    raise exception '내신 응시 줄의 센터는 시험의 센터와 같아야 합니다.';
  end if;
  select s.level into lv from org.schools s where s.id = new.school_id and s.center_id = cid;
  if lv is null then raise exception '이 센터의 학교가 아닙니다.'; end if;
  if left(new.grade_at, 1) <> lv then raise exception '학년의 학교급이 학교와 다릅니다.'; end if;
  return new;
end $$;
drop trigger if exists attempts_z_naesin on assess.attempts;
create trigger attempts_z_naesin before insert or update on assess.attempts
  for each row execute function assess.check_naesin_attempt();

-- 4) 변경 기록(0012 attempt_log)에 동작 이름·옛 입력자 글자(옛 기록 7건, Q-12)
alter table assess.attempt_log add column if not exists action    text not null default '';   -- 내신: add·edit·delete·restore·undo(옛 기록의 동작 글자 '수정'·'되돌리기' 등을 잇는 규칙은 5-E 대조표)
alter table assess.attempt_log add column if not exists legacy_by text not null default '';   -- 옛 기록의 입력자 글자(옛 results_log 는 by_name 하나)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'attempt_log_extra_check' and conrelid = 'assess.attempt_log'::regclass) then
    alter table assess.attempt_log add constraint attempt_log_extra_check check (length(action) <= 20 and length(legacy_by) <= 40);
  end if;
end $$;

-- 5) 문항 분석(exam_analysis) — 5-D 가 화면·서버를, 5-E 가 옛 자료를 채운다. 과목은 내신 성적(scores_naesin)도 같이 쓴다.
create schema if not exists exam_analysis;

-- 과목: 센터마다(원본 subjects). layout basic = 수학·과학(단원·난이도), english = 영어(출처·유형·변형). 이름·형식은 만든 뒤 바꾸지 않는다(원본 B-37).
create table if not exists exam_analysis.subjects (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  center_id    bigint not null references org.centers(id),
  name         text not null check (length(name) between 1 and 20),
  layout       text not null check (layout in ('basic', 'english')),
  sort         int  not null default 0,
  active       boolean not null default true,
  unique (center_id, name)
);

-- 선택 목록: 작업공간 하나(Q-14 확정, 6센터가 같은 204줄). 종류 = 형태·출처·유형·난이도·단원·변형
create table if not exists exam_analysis.codes (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  kind         text not null check (kind in ('form', 'source', 'qtype', 'difficulty', 'unit', 'variant')),
  subject      text not null check (length(subject) between 1 and 20),
  level        text not null check (level in ('중', '고')),
  name         text not null check (length(name) between 1 and 60),
  sort         int  not null default 0,
  unique (workspace_id, kind, subject, level, name)
);

-- 문항 분석 시험 하나 = 학교 × 학년도 × 과목 × 학년 × 학기 × 중간/기말(센터는 학교가 정함, 원본 §3-1)
--   작성자(author)는 코멘트 작성자 글자, 마지막 저장자는 로그인 계정(updated_by, D-02). ver = 저장 표시(동시 저장 검사).
create table if not exists exam_analysis.papers (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  school_id    bigint not null references org.schools(id),
  school_year  int  not null check (school_year between 2000 and 2100),
  subject      text not null check (length(subject) between 1 and 20),
  grade        smallint not null check (grade between 1 and 3),
  semester     smallint not null check (semester in (1, 2)),
  period       text not null check (period in ('중간', '기말')),
  author       text not null default '' check (length(author) <= 40),
  comment      text not null default '' check (length(comment) <= 10000),
  memo         text not null default '' check (length(memo) <= 2000),
  legacy_by    text not null default '' check (length(legacy_by) <= 40),   -- 옛 저장자 글자(Q-04, 옛 exams 는 updated_by 하나뿐)
  legacy_ref   text check (legacy_ref is null or length(legacy_ref) between 1 and 80),
  ver          int  not null default 1,
  created_at   timestamptz not null default now(),
  created_by   text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   text not null default '',
  unique (school_id, school_year, subject, grade, semester, period)
);
create unique index if not exists papers_legacy_idx on exam_analysis.papers(workspace_id, legacy_ref) where legacy_ref is not null;
create index if not exists papers_list_idx on exam_analysis.papers(workspace_id, school_year, subject);

-- 문항: 번호는 겹칠 수 있다(옛 시험 7개, Q-15). 순서(seq)가 하나. 칸 길이는 원본 서버 한도(내용·비고 2,000자).
create table if not exists exam_analysis.paper_questions (
  id         bigint generated always as identity primary key,
  paper_id   bigint not null references exam_analysis.papers(id) on delete cascade,
  seq        int  not null check (seq between 1 and 200),
  no         text not null default '' check (length(no) <= 20),
  form       text not null default '' check (length(form) <= 60),
  source     text not null default '' check (length(source) <= 60),
  qtype      text not null default '' check (length(qtype) <= 60),
  unit       text not null default '' check (length(unit) <= 100),
  difficulty text not null default '' check (length(difficulty) <= 60),
  variant    text not null default '' check (length(variant) <= 60),
  content    text not null default '' check (length(content) <= 2000),
  note       text not null default '' check (length(note) <= 2000),
  unique (paper_id, seq)
);

-- 직전 저장본: 시험당 1개(원본 exam_backups, Q-12). 시험을 지우면 시험 열쇠(학교·학년도·과목·학년·학기·시험)로 남긴다.
create table if not exists exam_analysis.paper_backups (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  school_id    bigint not null references org.schools(id),
  school_year  int  not null,
  subject      text not null,
  grade        smallint not null,
  semester     smallint not null,
  period       text not null,
  data         jsonb not null,           -- {author, comment, memo, questions[], saved_at, saved_by}
  backup_at    timestamptz not null default now(),
  backup_by    text not null default '',
  unique (school_id, school_year, subject, grade, semester, period)
);

-- 문항 분석 표의 작업공간 맞춤(검수 L-4): 과목의 센터, 시험·직전 저장본의 학교는 그 줄의 작업공간 것만(서버 검사와 별도로 DB 가 막는다).
create or replace function exam_analysis.check_workspace() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'subjects' then
    if not exists (select 1 from org.centers c where c.id = new.center_id and c.workspace_id = new.workspace_id) then
      raise exception '다른 작업공간의 센터에는 과목을 둘 수 없습니다.';
    end if;
  elsif not exists (select 1 from org.schools s where s.id = new.school_id and s.workspace_id = new.workspace_id) then
    raise exception '다른 작업공간의 학교는 지정할 수 없습니다.';
  end if;
  return new;
end $$;
drop trigger if exists subjects_workspace on exam_analysis.subjects;
create trigger subjects_workspace before insert or update of workspace_id, center_id on exam_analysis.subjects
  for each row execute function exam_analysis.check_workspace();
drop trigger if exists papers_workspace on exam_analysis.papers;
create trigger papers_workspace before insert or update of workspace_id, school_id on exam_analysis.papers
  for each row execute function exam_analysis.check_workspace();
drop trigger if exists paper_backups_workspace on exam_analysis.paper_backups;
create trigger paper_backups_workspace before insert or update of workspace_id, school_id on exam_analysis.paper_backups
  for each row execute function exam_analysis.check_workspace();
-- 학교의 작업공간·센터를 바꾸면 이미 이어진 문항 분석·내신 줄과 어긋나므로, 기록이 있는 학교는 작업공간을 바꾸지 못한다.
create or replace function org.check_school_workspace() returns trigger language plpgsql as $$
begin
  if new.workspace_id is distinct from old.workspace_id and (
       exists (select 1 from exam_analysis.papers p where p.school_id = old.id)
       or exists (select 1 from exam_analysis.paper_backups b where b.school_id = old.id)
       or exists (select 1 from assess.attempts a where a.school_id = old.id)) then
    raise exception '기록이 있는 학교는 작업공간을 바꿀 수 없습니다.';
  end if;
  return new;
end $$;
drop trigger if exists schools_workspace_fixed on org.schools;
create trigger schools_workspace_fixed before update of workspace_id on org.schools
  for each row execute function org.check_school_workspace();

-- 권한(기존 표와 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음 ---------------------------
do $$
declare t text;
begin
  foreach t in array array['subjects','codes','papers','paper_questions','paper_backups'] loop
    execute format('alter table exam_analysis.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'exam_analysis' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on exam_analysis.%I for all to whub_app using (true) with check (true)', t);
    end if;
  end loop;
end $$;
grant usage on schema exam_analysis to whub_app;
grant select, insert, update, delete on all tables in schema exam_analysis to whub_app;
grant usage, select on all sequences in schema exam_analysis to whub_app;
grant execute on function assess.check_naesin_assessment() to whub_app;
grant execute on function assess.check_naesin_attempt() to whub_app;
grant execute on function exam_analysis.check_workspace() to whub_app;
grant execute on function org.check_school_workspace() to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema exam_analysis from anon, authenticated';
    execute 'revoke all on all tables in schema exam_analysis from anon, authenticated';
  end if;
end $$;
