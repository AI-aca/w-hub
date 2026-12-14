-- W-HUB 0024: 일일보고서(작업공간 B 운영실) 자리 — 조각 D-1. 원본 대조표: docs/인수인계/65_일일보고서_원본대조표.md
-- 더하기만 한다(새 묶음·새 표·영역 한 줄). 있는 표·자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 영역은 꺼진 채(ready = false)로 만든다. 켜기는 원장님 승인 뒤 따로(그 전에는 메뉴에 안 보이고 서버도 원장만 쓴다).
--
-- 학생수(전일·당일)는 저장하지 않는다. 기준값(daily.baselines) + 입력 줄(daily.entries)로 서버 lib/daily_calc.ts 가 볼 때마다 센다
-- (옛 시트는 전일 학생수를 손으로 옮겨 적었다 — 지난 날을 고치면 뒤 날짜를 줄줄이 손으로 고쳐야 했음. 같은 숫자를 두 곳에 두지 않는다).

insert into core.workspace_areas (workspace_id, area, name, sort, ready, uses_centers)
values ('yonsei', 'daily', '일일보고서', 8, false, false)
on conflict (workspace_id, area) do nothing;

create schema if not exists daily;

-- 1) 입력 줄: 하루에 운영실이 넣는 줄 하나 = 학생 한 명의 일 하나.
--    kind(보고 표의 칸): in = 신규 및 재등록 · out = 퇴원 및 휴원 · diag = 진단 · pre = 가등록(등록 예약)
--    sub(고르는 구분 6개 중 넷): new 신규 · re 재등록 · quit 퇴원 · pause 휴원. 진단·가등록은 비움.
--      새로 넣는 줄(legacy_key 없음)은 신규·재등록·퇴원·휴원 중 하나를 반드시 고른다. 옛 시트에서 옮긴 줄은 '신규/재등록'처럼 묶여 있어 비울 수 있다.
--    course: regular 정규 · special 특강 · separate 별도. 진단만 비우고 나머지는 반드시(옛 안내 '진단은 유형 선택하지 말 것'을 DB 가 지킴).
--    student_name: 늘 글자로 받는다(진단·가등록은 아직 등록 전인 사람). student_id: 학생 명부에서 고르면 잇는다(선택) — 같은 작업공간 학생만(아래 검사).
--    amount(원): in·out = 수강료, diag = 진단비(서버가 설정의 기본 금액을 미리 넣고 고칠 수 있음), pre = 없음.
--    pre_id: 가등록을 '등록으로 바꾸기' 한 등록(in) 줄이 그 가등록 줄을 가리킨다. 한 가등록에 살아 있는(지우지 않은) 등록 줄은 하나(아래 부분 unique 인덱스).
--      등록 줄을 지우면(deleted_at) 잇기는 그대로 남지만 세지 않으므로 그 가등록은 다시 '등록 대기'이고 새로 바꿀 수 있다. 지운 등록 줄을 되살릴 때
--      같은 가등록에 살아 있는 등록 줄이 있으면 인덱스가 막는다(PR #131 검수 #1). pre_closed: 가등록 '오지 않음'.
--      이어진 가등록 줄은 지울 수 없다(줄 지우기는 deleted_at 으로만 — 실제 지우기는 잇기를 먼저 풂).
--    deleted_at: 지운 줄(되살리기 가능, 계산에서 뺌). legacy_key: 옛 시트에서 옮긴 줄(파일·탭·행) — 다시 옮겨도 같은 줄.
create table if not exists daily.entries (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  day          date not null check (day between date '2000-01-01' and date '2100-12-31'),
  kind         text not null check (kind in ('in', 'out', 'diag', 'pre')),
  sub          text check (sub in ('new', 're', 'quit', 'pause')),
  course       text check (course in ('regular', 'special', 'separate')),
  student_name text not null check (length(btrim(student_name)) between 1 and 40) constraint entries_name_trim check (student_name = btrim(student_name)),
  student_id   uuid references people.students(id) on delete set null,
  school_name  text not null default '' check (length(school_name) <= 40),
  grade        smallint check (grade between 1 and 6),
  class_name   text not null default '' check (length(class_name) <= 60),
  amount       int check (amount between 0 and 10000000),
  memo         text not null default '' check (length(memo) <= 300),
  pre_id       bigint,
  pre_closed   boolean not null default false,
  sort         int  not null default 0,
  deleted_at   timestamptz,
  ver          int  not null default 1 check (ver >= 1),
  created_by   text not null default '',
  updated_by   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  legacy_key   text unique,
  constraint entries_course_diag check ((kind = 'diag') = (course is null)),
  constraint entries_sub_kind check (sub is null or (kind = 'in' and sub in ('new', 're')) or (kind = 'out' and sub in ('quit', 'pause'))),
  constraint entries_sub_needed check (legacy_key is not null or kind in ('diag', 'pre') or sub is not null),
  constraint entries_pre_amount check (kind <> 'pre' or amount is null),
  constraint entries_pre_link check (pre_id is null or kind = 'in'),
  constraint entries_pre_closed check (not pre_closed or kind = 'pre'),
  unique (id, workspace_id),
  foreign key (pre_id, workspace_id) references daily.entries(id, workspace_id)
);
create index if not exists entries_day_idx on daily.entries(workspace_id, day) where deleted_at is null;
create index if not exists entries_student_idx on daily.entries(student_id) where student_id is not null;
create unique index if not exists entries_pre_live_idx on daily.entries(pre_id) where pre_id is not null and deleted_at is null;
create index if not exists entries_pre_open_idx on daily.entries(workspace_id, day) where kind = 'pre' and deleted_at is null and not pre_closed;

-- 잇기 검사(PR #131 검수 #2·#4·#7 — 서버를 거치지 않은 쓰기도 DB 가 막는다):
--   · 잇는 학생은 같은 작업공간 학생만(학생·작업공간 칸이 바뀔 때도)
--   · 가등록 잇기는 같은 작업공간의, 지우지 않았고 '오지 않음'이 아닌 가등록 줄만(새로 이을 때 · 작업공간을 바꿀 때 · 지운 등록 줄을 되살릴 때)
--   · 살아 있는 등록 줄이 가리키는 가등록 줄은 구분(kind)을 pre 에서 바꿀 수 없고 '오지 않음'으로 둘 수 없다
create or replace function daily.check_entry_links() returns trigger language plpgsql as $$
begin
  if new.student_id is not null and (tg_op = 'INSERT' or new.student_id is distinct from old.student_id or new.workspace_id is distinct from old.workspace_id) and not exists (
    select 1 from people.students s where s.id = new.student_id and s.workspace_id = new.workspace_id) then
    raise exception '다른 작업공간의 학생은 이을 수 없습니다.';
  end if;
  if new.pre_id is not null and new.deleted_at is null and (tg_op = 'INSERT' or new.pre_id is distinct from old.pre_id
      or new.workspace_id is distinct from old.workspace_id or old.deleted_at is not null) and not exists (
    select 1 from daily.entries e where e.id = new.pre_id and e.workspace_id = new.workspace_id and e.kind = 'pre'
      and e.deleted_at is null and not e.pre_closed) then
    raise exception '지우지 않았고 오지 않음이 아닌 가등록 줄만 이을 수 있습니다.';
  end if;
  if tg_op = 'UPDATE' and old.kind = 'pre' and (new.kind <> 'pre' or (new.pre_closed and not old.pre_closed)) and exists (
    select 1 from daily.entries l where l.pre_id = new.id and l.deleted_at is null) then
    raise exception '등록 줄과 이어진 가등록 줄은 구분을 바꾸거나 오지 않음으로 둘 수 없습니다.';
  end if;
  return new;
end $$;
drop trigger if exists entries_links on daily.entries;
create trigger entries_links before insert or update of student_id, pre_id, workspace_id, kind, pre_closed, deleted_at on daily.entries
  for each row execute function daily.check_entry_links();

-- 2) 비용 지출: 하루 줄 목록(구분·금액·내용). 구분 글자는 설정의 목록에서 고른다(서버 검사, 옛 자료는 그대로).
create table if not exists daily.expenses (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  day          date not null check (day between date '2000-01-01' and date '2100-12-31'),
  method       text not null check (length(btrim(method)) between 1 and 20),
  amount       int  not null check (amount between 1 and 100000000),
  note         text not null default '' check (length(note) <= 200),
  sort         int  not null default 0,
  deleted_at   timestamptz,
  ver          int  not null default 1 check (ver >= 1),
  created_by   text not null default '',
  updated_by   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  legacy_key   text unique
);
create index if not exists expenses_day_idx on daily.expenses(workspace_id, day) where deleted_at is null;

-- 3) 기준값: 그 날 '끝'의 유형별 학생수. 가장 이른 것 = 시작 기준값, 뒤의 것 = 학생수 보정(그 날부터 새 기준).
create table if not exists daily.baselines (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  day          date not null check (day between date '2000-01-01' and date '2100-12-31'),
  regular      int  not null check (regular between 0 and 9999),
  special      int  not null check (special between 0 and 9999),
  separate     int  not null check (separate between 0 and 9999),
  memo         text not null default '' check (length(memo) <= 200),
  ver          int  not null default 1 check (ver >= 1),
  created_by   text not null default '',
  updated_by   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  legacy_key   text unique,
  unique (workspace_id, day)
);

-- 4) 달 마감: 마감한 달은 입력자가 고칠 수 없다(관리자는 풀고 고침 — 서버 검사). 풀면 줄을 지운다(되돌릴 수 있음).
create table if not exists daily.month_close (
  workspace_id text not null references core.workspaces(id) on update cascade,
  month        date not null check (month = date_trunc('month', month)::date),
  closed_by    text not null default '',
  closed_at    timestamptz not null default now(),
  primary key (workspace_id, month)
);

-- 5) 설정(작업공간마다 한 줄): 진단비 기본 금액 · 비용 구분 목록 · 유형 안내 글(사람 이름이 들어갈 수 있어 코드에 쓰지 않고 여기에만)
create table if not exists daily.settings (
  workspace_id    text primary key references core.workspaces(id) on update cascade,
  diag_fee        int  not null default 20000 check (diag_fee between 0 and 1000000),
  expense_methods text[] not null default '{법인카드}' check (cardinality(expense_methods) between 1 and 20),
  type_help       text not null default '' check (length(type_help) <= 1000),
  ver             int  not null default 1 check (ver >= 1),
  updated_by      text not null default '',
  updated_at      timestamptz not null default now()
);

-- 6) 바뀐 내역: 누가·언제·무엇(대상·칸)·이전→이후. 0020(class.change_log)과 같은 생각.
--    딸려 지워지지 않게 대상 번호(ref_id)에 외래 키를 걸지 않는다. 외래 키는 작업공간 하나뿐.
--    target: entry 줄 · expense 비용 · baseline 기준값 · close 달 마감 · settings 설정
--    kind: add 생김 · edit 칸 고침 · delete 지움 · restore 되살림 · undo 되돌리기 · close 마감 · open 마감 풀기 · import 옛 자료 옮김
create table if not exists daily.change_log (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  target       text not null check (target in ('entry', 'expense', 'baseline', 'close', 'settings')),
  ref_id       bigint,
  day          date,
  field        text not null default '' check (length(field) <= 30),
  kind         text not null check (kind in ('add', 'edit', 'delete', 'restore', 'undo', 'close', 'open', 'import')),
  before       jsonb,
  after        jsonb,
  email        text not null default '',
  at           timestamptz not null default now()
);
create index if not exists change_log_at_idx on daily.change_log(workspace_id, at desc, id desc);
create index if not exists change_log_ref_idx on daily.change_log(target, ref_id, at desc) where ref_id is not null;

-- 권한(0015·0023 과 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음
do $$
declare t text;
begin
  foreach t in array array['entries', 'expenses', 'baselines', 'month_close', 'settings', 'change_log'] loop
    execute format('alter table daily.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'daily' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on daily.%I for all to whub_app using (true) with check (true)', t);
    end if;
  end loop;
end $$;
grant usage on schema daily to whub_app;
grant select, insert, update, delete on all tables in schema daily to whub_app;
grant usage, select on all sequences in schema daily to whub_app;
grant execute on function daily.check_entry_links() to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema daily from anon, authenticated';
    execute 'revoke all on all tables in schema daily from anon, authenticated';
    execute 'revoke all on all sequences in schema daily from anon, authenticated';
    execute 'revoke all on function daily.check_entry_links() from anon, authenticated, public';
  end if;
end $$;
