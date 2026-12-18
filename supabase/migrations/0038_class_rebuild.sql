-- 0038 실전특강 다시 짜기(서버 바탕). 화면 짜임 문서 '실전특강' 8절 자료 전부 — 추가만 한다(지우기·옛 값 바꾸기 없음, 다시 돌려도 같음).
--   기준 = 원장님 실제 기록표(총괄 결정 D1~D10). 옛 칸(records.act 횟수·records.test·records.mock·sessions.mock·class.mock_max)은
--   지우지 않고 새 계산이 읽지 않는다(실서버 실전특강 기록 0건 — 항목 168 조사 3절).
--   1) 시험: eval_rounds · eval_parts · eval_scores (수업과 떼어 낸 '시험', 항목 168 8-3 + rank_basis·state)
--   2) 주간 기록: records.act_g(적극성 등급) · review_scores(복습 테스트) · sessions.week_id(시간표 ↔ 진도 같은 주차)
--   3) 반·반 이동·휴회: enrollments.status 'paused' · class_moves · classes.cap · classes.rank_grp
--   4) 규칙: rules.review_n, 새 과정 기본 비율(기록표)·노트 감점 0 — 이미 있는 줄은 바꾸지 않는다
--   잠금 기다림 한도: 칸 더하기는 표 독점 잠금을 잡는다 — 운영 중 요청과 겹치면 5초 넘게 기다리지 않고 실패(다시 돌리면 됨).

set lock_timeout = '5s';

-- 1) 시험 ---------------------------------------------------------------
-- 시험 회차: 학기마다 번호 고정(커트라인 class.cutlines.round = no 로 붙는다 — 시간표를 바꿔도 밀리지 않음).
-- rank_basis: 회차 석차 기준 인원 course = 특강 학생만(기본) · all = 응시자 전체(특강 밖 응시자 포함, D11)
create table if not exists class.eval_rounds (
  id         bigint generated always as identity primary key,
  term_id    bigint not null references class.terms(id) on delete cascade,
  no         int  not null check (no between 1 and 99),
  name       text not null default '' check (length(name) <= 30),
  on_date    date not null,
  rank_basis text not null default 'course' check (rank_basis in ('course', 'all')),
  ver        int  not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  unique (term_id, no)
);
create index if not exists eval_rounds_term_date on class.eval_rounds (term_id, on_date);

-- 시험 칸: 수학(총점 한 칸) · 물리 · 화학 · 생명 · 지구 … 칸마다 만점, 날짜(비면 회차 날짜). subject_id 는 과목에 매일 때만(수학 총점은 null)
create table if not exists class.eval_parts (
  id         bigint generated always as identity primary key,
  round_id   bigint not null references class.eval_rounds(id) on delete cascade,
  label      text not null check (length(label) between 1 and 20),
  category   text not null check (category in ('수학', '과학')),
  subject_id bigint references class.subjects(id) on delete set null,
  max_score  numeric(6,1) not null check (max_score > 0 and max_score <= 1000),
  on_date    date,
  sort       int  not null default 0,
  unique (round_id, label)
);
create index if not exists eval_parts_round on class.eval_parts (round_id, sort, id);

-- 시험 점수: 학생 × 칸. state 응시·미응시·빼기(빼기 = 그 회를 셈에서 뺌, D6). class_id = 그 시험 날의 반(특강 밖 응시자는 null)
create table if not exists class.eval_scores (
  part_id    bigint not null references class.eval_parts(id) on delete cascade,
  student_id uuid   not null references people.students(id) on delete cascade,
  score      numeric(6,1) check (score is null or score >= 0),
  state      text   not null default '응시' check (state in ('응시', '미응시', '빼기')),
  class_id   bigint references class.classes(id) on delete set null,
  ver        int    not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text   not null default '',
  primary key (part_id, student_id)
);
create index if not exists eval_scores_student on class.eval_scores (student_id);

-- 2) 주간 기록 -----------------------------------------------------------
-- 적극성 등급(D1): A·B·C. 옛 발표 횟수 records.act 는 두되 새 계산이 읽지 않는다. 태도 지적 beh 는 서버가 0/1 만 받는다(DB 검사는 그대로)
alter table class.records add column if not exists act_g text check (act_g in ('A', 'B', 'C'));

-- 복습 테스트(D2): 학기 × 과목 × 학생 × 차수(1..review_n). 빼기 = 그 차수를 평균에서 뺌(기록표 '2차만 반영')
create table if not exists class.review_scores (
  term_id    bigint not null references class.terms(id) on delete cascade,
  subject_id bigint not null references class.subjects(id) on delete cascade,
  student_id uuid   not null references people.students(id) on delete cascade,
  no         int    not null check (no between 1 and 20),
  score      numeric(5,1) check (score is null or (score >= 0 and score <= 100)),
  state      text   not null default '응시' check (state in ('응시', '미응시', '빼기')),
  class_id   bigint references class.classes(id) on delete set null,
  session_id bigint references class.sessions(id) on delete set null,
  ver        int    not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text   not null default '',
  primary key (term_id, subject_id, student_id, no)
);
create index if not exists review_scores_student on class.review_scores (student_id);

-- 시간표 수업 ↔ 진도 주차(같은 주차 표). 학기 주차 = class.weeks 의 '수학' 줄(실서버 진도 주차는 수학 12줄뿐, 과학 0줄 — 2026-12-18 읽기 조회).
-- 수업의 주차 이름과 같은 이름의 수학 주차 줄에 잇는다(비어 있는 칸만 채움 — 다시 돌려도 같음).
alter table class.sessions add column if not exists week_id bigint references class.weeks(id) on delete set null;
create index if not exists sessions_week on class.sessions (week_id);
update class.sessions s set week_id = w.id
  from class.weeks w
 where s.week_id is null and s.week_label <> '' and w.term_id = s.term_id and w.category = '수학' and w.label = s.week_label;

-- 3) 반·반 이동·휴회 -------------------------------------------------------
-- 휴회(paused): 값을 넓히기만 한다. 되돌리기 = 휴회 학생을 active 로 돌린 뒤 검사 되돌림
alter table class.enrollments drop constraint if exists enrollments_status_check;
alter table class.enrollments add constraint enrollments_status_check check (status in ('active', 'left', 'paused'));

-- 반 이력: enrollments.class_id 는 늘 '지금 반'. 이 표가 날짜별 반(classOn)을 정한다
create table if not exists class.class_moves (
  id         bigint generated always as identity primary key,
  course_id  bigint not null references class.courses(id) on delete cascade,
  student_id uuid   not null references people.students(id) on delete cascade,
  on_date    date   not null,
  from_class bigint references class.classes(id) on delete set null,
  to_class   bigint references class.classes(id) on delete set null,
  kind       text   not null check (kind in ('입반', '승급', '하락', '기타', '휴회', '복귀', '새학기')),
  note       text   not null default '' check (length(note) <= 300),
  ver        int    not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text   not null default ''
);
create index if not exists class_moves_student on class.class_moves (course_id, student_id, on_date, id);

-- 정원·합친 석차 묶음(같은 글이면 한 묶음, 비면 반 혼자)
alter table class.classes add column if not exists cap int check (cap is null or cap between 1 and 200);
alter table class.classes add column if not exists rank_grp text not null default '' check (length(rank_grp) <= 20);

-- 4) 규칙 -----------------------------------------------------------------
-- 복습 테스트 횟수(D2). 새 과정 기본 비율 = 기록표(D7), 노트 감점 0. 이미 있는 줄은 바꾸지 않는다
alter table class.rules add column if not exists review_n int not null default 2 check (review_n between 1 and 20);
alter table class.rules alter column weights set default '{"att":5,"book":5,"beh":10,"hw":15,"act":5,"test":25,"mock":35}'::jsonb;
alter table class.rules alter column note_penalty set default 0;

-- 권한 ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['eval_rounds', 'eval_parts', 'eval_scores', 'review_scores', 'class_moves'] loop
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
    execute 'revoke all on class.eval_rounds, class.eval_parts, class.eval_scores, class.review_scores, class.class_moves from anon, authenticated';
  end if;
end $$;
