-- W-HUB 0051: 실전특강 '옮겨 온 횟수' — 날짜를 모르고 횟수만 있는 지난 결석 · 지각 · 교재 미지참 · 저해(원장님 12-28 "날짜 정보가 없다면 횟수만이라도 넣어둬요").
--   class.carried_counts: 학기 × 학생 × 과목마다 많아야 한 줄. 그 학기의 출결 · 교재 · 태도 점수 셈에 더한다(총괄 결정 12-28 — 기록 엑셀의 출결 · 교재 · 태도 점수 식이 이 횟수를 씀).
--   날짜가 없으므로 주간 기록 칸과 주마다 보는 경보에는 넣지 않는다.
--   class.change_log.target 에 'carried' 를 더한다(고친 기록). 앞의 값은 모두 그대로 받는다.
-- 더하기만 한다(새 표 하나 · 검사에 값 하나). 있는 자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 되돌리기(서버 함수를 이 표를 읽지 않는 판으로 먼저 되돌린 뒤. 옮겨 온 횟수가 없어지고 점수가 그만큼 올라간다. 'carried' 로 남은 바뀐 내역은 그대로 두므로 검사는 되돌리지 않는다):
--   drop table if exists class.carried_counts;

set lock_timeout = '5s';

create table if not exists class.carried_counts (
  term_id    bigint not null references class.terms(id) on delete cascade,
  subject_id bigint not null references class.subjects(id) on delete cascade,
  student_id uuid   not null references people.students(id) on delete cascade,
  abs        int    not null default 0 check (abs between 0 and 200),   -- 결석
  late       int    not null default 0 check (late between 0 and 200),  -- 지각
  book       int    not null default 0 check (book between 0 and 200),  -- 교재 미지참
  beh        int    not null default 0 check (beh between 0 and 200),   -- 태도 지적(저해)
  ver        int    not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text   not null default '',
  primary key (term_id, subject_id, student_id)
);
create index if not exists carried_counts_student on class.carried_counts (student_id);
create index if not exists carried_counts_subject on class.carried_counts (subject_id);

alter table class.change_log drop constraint if exists change_log_target_check;
alter table class.change_log add constraint change_log_target_check check (target in ('record', 'slot', 'slot_cell', 'session', 'session_cell', 'week', 'curr', 'roster',
  'course', 'term', 'subject', 'class', 'rules', 'mock_max', 'cut', 'hope', 'report', 'carried'));

-- 권한: class 의 다른 표와 같은 규칙(서버 역할만)
alter table class.carried_counts enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'class' and tablename = 'carried_counts' and policyname = 'whub_app_all') then
    create policy whub_app_all on class.carried_counts for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on class.carried_counts to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on class.carried_counts from anon, authenticated';
  end if;
end $$;
