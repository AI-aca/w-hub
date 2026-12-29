-- W-HUB 0052: 실전특강 모의고사를 학년도로 자동으로 넣기 · 고른 범위로 만드는 학생 리포트(원장님 12-29, 총괄 결정 12-29).
--   1) class.courses.school_year: 과정의 학년도(비면 과정 이름 앞 네 자리로 찾음 — class.course_year).
--   2) class.course_mocks: 과정 × 모의고사마다 많아야 한 줄. included = '평가 · 리포트에 넣기' 체크칸. 줄이 없으면 넣은 것으로 본다(앞으로 새로 생기는 시험 = 체크됨).
--   3) class.course_mock_skips: 학생마다 [이 회차 빼기]. 전에는 학기에 이은 줄(term_mocks)에 붙어 있어 저절로 들어온 시험에는 적을 곳이 없었다.
--   4) class.term_rounds(보기): 학기 평가에 들어가는 회차 = 체크된 그 학년도 시험 가운데 그 학기가 끝나는 날까지 본 것(1회부터 누적) + 전에 그 학기에 넣어 둔 시험.
--      no = 전에 그 학기에 넣어 둔 번호 → 없으면 학년도 회차 번호. id = 전에 넣은 줄 번호 그대로, 저절로 들어온 시험은 1000만 + 시험 번호.
--   5) class.report_sets: 고른 범위로 만든 학생 리포트. 번호(no)는 총평 · 실행 계획 · 발송 기록의 k 와 같은 번호다.
--   6) reports · report_plans · sends 의 k 한도를 0~9 에서 0~9999 로 넓힌다.
-- 더하기와 한도 넓히기만 한다. class.term_mocks · class.mock_skips 를 비롯해 있던 줄은 고치거나 지우지 않는다.
-- 처음 채우기는 학년도가 비어 있는 과정에만 한다: 전에 학기에 넣은 시험 = 체크, 그 밖에 지금 있는 그 학년도 시험 = 체크 안 함(지금 평가 값이 달라지지 않게).
--   학년도가 채워진 과정은 다시 실행해도 건드리지 않는다.
-- 되돌리기(서버 함수를 이 표를 읽지 않는 판으로 먼저 되돌린 뒤. 체크칸 · 새로 적은 [이 회차 빼기] · 만든 리포트의 범위가 없어진다):
--   drop view if exists class.term_rounds; drop function if exists class.course_year(bigint);
--   drop table if exists class.report_sets, class.course_mock_skips, class.course_mocks; alter table class.courses drop column if exists school_year;
--   k 한도를 0~9 로 되돌리는 것은 class.reports · report_plans · sends 에 k > 9 인 줄이 하나도 없을 때만 한다(있으면 그대로 둔다 — 넓은 한도는 옛 서버에도 해가 없다).

set lock_timeout = '5s';

alter table class.courses add column if not exists school_year int check (school_year between 2000 and 2100);

create table if not exists class.course_mocks (
  course_id     bigint not null references class.courses(id) on delete cascade,
  assessment_id bigint not null references assess.assessments(id) on delete cascade,
  included      boolean not null default true,
  no            int    check (no between 1 and 99),             -- 과정에서 따로 부르는 회차 번호(비면 term_rounds 규칙)
  on_date       date,                                           -- 모의고사에 날짜가 없을 때 쓰는 시험 날
  review_on     date,                                           -- 손으로 정한 해설 날
  rank_basis    text   not null default 'course' check (rank_basis in ('course', 'all')),
  ver           int    not null default 1,
  updated_at    timestamptz not null default now(),
  updated_by    text   not null default '',
  primary key (course_id, assessment_id)
);
create index if not exists course_mocks_assessment on class.course_mocks (assessment_id);

create table if not exists class.course_mock_skips (
  course_id     bigint not null references class.courses(id) on delete cascade,
  assessment_id bigint not null references assess.assessments(id) on delete cascade,
  student_id    uuid   not null references people.students(id) on delete cascade,
  updated_at    timestamptz not null default now(),
  updated_by    text   not null default '',
  primary key (course_id, assessment_id, student_id)
);
create index if not exists course_mock_skips_student on class.course_mock_skips (student_id);

create table if not exists class.report_sets (
  term_id      bigint not null references class.terms(id) on delete cascade,   -- 끝 주가 있는 학기
  no           int    not null check (no between 1 and 9999),
  name         text   not null check (char_length(name) between 1 and 30),
  mocks_only   boolean not null default false,                                 -- 수업 기록 없이 모의고사만
  from_term_id bigint references class.terms(id) on delete set null,           -- 시작 주가 있는 학기
  from_on      date,
  to_on        date,
  mock_ids     bigint[] not null default '{}',
  target       text   not null default 'all' check (target in ('all', 'class', 'student')),
  class_ids    bigint[] not null default '{}',
  student_ids  uuid[] not null default '{}',
  ver          int    not null default 1,
  created_at   timestamptz not null default now(),
  created_by   text   not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   text   not null default '',
  primary key (term_id, no),
  check (mocks_only or (from_on is not null and to_on is not null and from_on <= to_on)),
  check (target <> 'class' or cardinality(class_ids) > 0),
  check (target <> 'student' or cardinality(student_ids) > 0)
);

-- 총평 · 실행 계획 · 발송 기록의 번호 한도 0~9 → 0~9999(파일을 모두 다시 돌리면 0042 가 0~9 한도를 되살리므로, 넓힌 한도가 있어도 좁은 한도는 늘 걷는다)
do $$ declare t text; c text; begin
  foreach t in array array['reports', 'report_plans', 'sends'] loop
    for c in select conname from pg_constraint where conrelid = ('class.' || t)::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ '\mk >= 0\M.*\mk <= 9\M' loop
      execute format('alter table class.%I drop constraint %I', t, c);
    end loop;
    if not exists (select 1 from pg_constraint where conrelid = ('class.' || t)::regclass and conname = t || '_k_wide') then
      execute format('alter table class.%I add constraint %I check (k between 0 and 9999)', t, t || '_k_wide');
    end if;
  end loop;
end $$;

-- 과정의 학년도: 정한 값 → 학기에 넣어 둔 모의고사의 학년도(섞여 있으면 가장 많은 것) → 과정 이름 앞 네 자리
create or replace function class.course_year(p_course bigint) returns int language sql stable set search_path = '' as $$
  select coalesce(c.school_year,
    (select a.school_year from class.term_mocks m join class.terms t on t.id = m.term_id
       join assess.assessments a on a.id = m.assessment_id and a.kind = 'mock' and a.status = 'active'
      where t.course_id = c.id group by a.school_year order by count(distinct a.id) desc, a.school_year desc limit 1),
    substring(c.name from '^\s*(20[0-9]{2})(?![0-9])')::int)
  from class.courses c where c.id = p_course
$$;

-- 처음 채우기(학년도가 비어 있는 과정만)
insert into class.course_mocks (course_id, assessment_id, included, on_date, review_on, rank_basis, updated_at, updated_by)
select c.id, a.id, l.assessment_id is not null, l.on_date, l.review_on, coalesce(l.rank_basis, 'course'), coalesce(l.updated_at, now()), coalesce(l.updated_by, '')
  from class.courses c join assess.assessments a on a.workspace_id = c.workspace_id and a.kind = 'mock'
  left join lateral (select m.assessment_id, m.on_date, m.review_on, m.rank_basis, m.updated_at, m.updated_by from class.term_mocks m join class.terms t on t.id = m.term_id
                      where t.course_id = c.id and m.assessment_id = a.id order by t.starts_on nulls last, t.id limit 1) l on true
 where c.school_year is null and (l.assessment_id is not null or a.school_year = class.course_year(c.id))
on conflict (course_id, assessment_id) do nothing;

insert into class.course_mock_skips (course_id, assessment_id, student_id, updated_at, updated_by)
select distinct on (t.course_id, m.assessment_id, s.student_id) t.course_id, m.assessment_id, s.student_id, s.updated_at, s.updated_by
  from class.mock_skips s join class.term_mocks m on m.id = s.mock_id join class.terms t on t.id = m.term_id join class.courses c on c.id = t.course_id
 where c.school_year is null order by t.course_id, m.assessment_id, s.student_id, s.updated_at
on conflict do nothing;

update class.courses set school_year = class.course_year(id) where school_year is null and class.course_year(id) between 2000 and 2100;

-- 학기 평가에 들어가는 회차
create or replace view class.term_rounds with (security_invoker = true) as
with cand as (
  select t.id as term_id, a.id as assessment_id, coalesce(l.id, 10000000 + a.id) as id, coalesce(cm.no, l.no, a.round) as want, (cm.no is null and l.no is null) as auto,
         coalesce(a.date, cm.on_date, l.on_date) as date, coalesce(cm.on_date, l.on_date) as on_date, case when cm.course_id is null then l.review_on else cm.review_on end as review_on,
         coalesce(cm.rank_basis, l.rank_basis, 'course') as rank_basis, coalesce(cm.ver, 0) as ver
    from class.terms t join class.courses c on c.id = t.course_id
    join assess.assessments a on a.workspace_id = c.workspace_id and a.kind = 'mock' and a.status = 'active'
    left join class.course_mocks cm on cm.course_id = c.id and cm.assessment_id = a.id
    left join class.term_mocks l on l.term_id = t.id and l.assessment_id = a.id
   where coalesce(cm.included, true)
     and (l.id is not null or ((cm.included or a.school_year = (select class.course_year(t.course_id))
            or exists (select 1 from class.term_mocks m2 join class.terms t2 on t2.id = m2.term_id where t2.course_id = c.id and m2.assessment_id = a.id))
          and coalesce(a.date, cm.on_date) <= coalesce(t.ends_on, 'infinity'::date)))
), one as (
  -- 같은 번호가 둘이면 손으로 정한 번호가 먼저, 나머지는 맨 뒤 번호로
  select cand.*, row_number() over (partition by term_id, want order by auto, assessment_id) as dup, max(want) over (partition by term_id) as top from cand
)
select term_id, id, assessment_id, on_date, review_on, rank_basis, ver,
       (case when dup = 1 then want else top + row_number() over (partition by term_id, dup = 1 order by date, assessment_id) end)::int as no
  from one;

-- 권한: class 의 다른 표와 같은 규칙(서버 역할만)
do $$ declare t text; begin
  foreach t in array array['course_mocks', 'course_mock_skips', 'report_sets'] loop
    execute format('alter table class.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'class' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on class.%I for all to whub_app using (true) with check (true)', t);
    end if;
    execute format('grant select, insert, update, delete on class.%I to whub_app', t);
  end loop;
  grant select on class.term_rounds to whub_app;
  revoke all on function class.course_year(bigint) from public;
  grant execute on function class.course_year(bigint) to whub_app;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on class.course_mocks, class.course_mock_skips, class.report_sets, class.term_rounds from anon, authenticated';
    execute 'revoke all on function class.course_year(bigint) from anon, authenticated';
  end if;
end $$;
