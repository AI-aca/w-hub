-- W-HUB 0047: 평가·경보 기준을 학기마다 따로 두는 표(원장님 "실전특강의 학년도와 차시마다 주간기록의 반영 비율이나 점수 계산법이 달라질 수 있으니").
--   class.term_rules: 학기마다 많아야 한 줄. 줄이 있는 학기는 이 줄로, 없는 학기는 지금처럼 과정 기준(class.rules, 그것도 없으면 서버 기본값)으로 셈한다.
--   칸은 class.rules 와 같은 뜻. 과목별 기본 만점(mock_default)은 어느 셈에도 쓰이지 않아 과정에만 둔다.
-- 더하기만 한다(새 표 하나, 줄 없음 → 셈이 바뀌는 학기 없음). 있는 자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 되돌리기(서버 함수를 이 표를 읽지 않는 판으로 먼저 되돌린 뒤. 학기마다 따로 정한 기준은 없어지고 모든 학기가 과정 기준으로 돌아간다):
--   drop table if exists class.term_rules;

set lock_timeout = '5s';

create table if not exists class.term_rules (
  term_id      bigint primary key references class.terms(id) on delete cascade,
  weights      jsonb not null,
  cat_weights  jsonb not null,
  hw_scale     jsonb not null,
  note_penalty numeric(4,1) not null,
  alert        jsonb not null,
  review_n     int  not null check (review_n between 1 and 20),
  mock_mode    text not null check (mock_mode in ('avg', 'subject')),
  act_mode     text not null check (act_mode in ('grade', 'count')),
  test_mode    text not null check (test_mode in ('review', 'week')),
  updated_at   timestamptz not null default now(),
  updated_by   text not null default ''
);

-- 권한: class 의 다른 표와 같은 규칙(서버 역할만)
alter table class.term_rules enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'class' and tablename = 'term_rules' and policyname = 'whub_app_all') then
    create policy whub_app_all on class.term_rules for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on class.term_rules to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on class.term_rules from anon, authenticated';
  end if;
end $$;
