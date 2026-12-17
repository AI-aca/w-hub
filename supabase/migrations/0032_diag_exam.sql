-- W-HUB 0032: 8단계 작업공간 B 온라인 진단 8-B — 고정 PC 응시 격리(입장 코드·응시 세션) · 응시 시간·듣기 기록 칸 · 응시 기록 지우기 표시.
-- 설계: 8단계 설계서 4-3(8-B) · 3-3(고정 PC 응시 화면). 순수 규칙: supabase/functions/api/lib/diag_exam_rules.ts.
-- 더하기만 한다(새 표·새 칸). 있는 표·자료를 고치거나 지우지 않는다. 두 번 실행해도 같다. 영역(scores_diag·bank)은 켜지 않는다.

-- 1) 응시 세션(선생님이 발급한 1회용 입장 코드 한 건 = 한 줄). 코드·세션 토큰은 sha256 지문만 둔다(글자 그대로는 DB 에 없음).
--    status: open(발급됨, 아직 시작 전) · active(시작함 — 코드 소진, 세션 토큰으로만 계속) · locked(제출함) · revoked(폐기 — 오입력 5회·선생님)
--    fails: 이 코드로 들어오며 이름이 틀린 횟수(5회면 폐기). taker_name·grade·class_name: 발급 때 선생님이 적은 응시자(학생은 고치지 못함).
--    time_limit_min: 발급 때 시험지 시간(null = 제한 없음). attempt_id: 시작하면 생기는 응시 줄(세션 1건 = 응시 1건).
create table if not exists assess.diag_sessions (
  id              bigint generated always as identity primary key,
  workspace_id    text not null references core.workspaces(id) on update cascade,
  paper_id        bigint not null references bank.papers(id),
  attempt_id      bigint unique references assess.attempts(id) on delete set null,
  code_hash       text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  session_hash    text unique check (session_hash is null or session_hash ~ '^[0-9a-f]{64}$'),
  status          text not null default 'open' check (status in ('open', 'active', 'locked', 'revoked')),
  fails           int  not null default 0 check (fails between 0 and 100),
  taker_name      text not null check (length(btrim(taker_name)) between 1 and 40),
  grade           text not null default '' check (length(grade) <= 10),
  class_name      text not null default '' check (length(class_name) <= 40),
  time_limit_min  int  check (time_limit_min is null or time_limit_min between 1 and 600),
  code_expires_at timestamptz not null,
  started_at      timestamptz,
  submitted_at    timestamptz,
  revoked_at      timestamptz,
  revoked_by      text not null default '',
  ver             int  not null default 1 check (ver >= 1),
  created_by      text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint diag_sessions_active_check check (status <> 'active' or (session_hash is not null and started_at is not null)),
  constraint diag_sessions_locked_check check (status <> 'locked' or submitted_at is not null)
);
create index if not exists diag_sessions_ws_idx on assess.diag_sessions(workspace_id, created_at desc);

-- 2) 같은 곳(접속 주소의 지문)에서 잇단 입장 코드 오입력(코드가 없는 값이라 코드별로 셀 수 없는 경우). 5회면 15분 막음.
--    place_hash: sha256(접속 주소) — 주소 글자는 두지 않는다. 선생님 로그인 실패 표(core.login_fails)와 따로 둔다(같은 학원 주소의 선생님 로그인을 막지 않게).
create table if not exists assess.diag_entry_fails (
  place_hash text primary key check (place_hash ~ '^[0-9a-f]{64}$'),
  count      int  not null default 0 check (count >= 0),
  since      timestamptz not null default now()
);

-- 3) attempts 에 응시 칸 더하기: 시작·제출 시각(서버 시각) · 그때의 제한 시간 · 시간 넘겨 제출 · 듣기 재생 기록({묶음 번호: 횟수}) · 지운 표시
alter table assess.attempts add column if not exists started_at     timestamptz;
alter table assess.attempts add column if not exists submitted_at   timestamptz;
alter table assess.attempts add column if not exists time_limit_min int;
alter table assess.attempts add column if not exists is_overtime    boolean not null default false;
alter table assess.attempts add column if not exists audio_plays    jsonb not null default '{}'::jsonb;
alter table assess.attempts add column if not exists deleted_at     timestamptz;
alter table assess.attempts add column if not exists deleted_by     text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'attempts_exam_check' and conrelid = 'assess.attempts'::regclass) then
    alter table assess.attempts add constraint attempts_exam_check check (
      (time_limit_min is null or time_limit_min between 1 and 600) and jsonb_typeof(audio_plays) = 'object' and length(deleted_by) <= 200);
  end if;
end $$;
create index if not exists attempts_diag_list_idx on assess.attempts(assessment_id, submitted_at desc) where kind = 'diag';

-- 권한(0031 과 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음
do $$
declare t text;
begin
  foreach t in array array['diag_sessions', 'diag_entry_fails'] loop
    execute format('alter table assess.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'assess' and tablename = t and policyname = 'whub_app_all') then
      execute format('create policy whub_app_all on assess.%I for all to whub_app using (true) with check (true)', t);
    end if;
  end loop;
end $$;
grant select, insert, update, delete on assess.diag_sessions, assess.diag_entry_fails to whub_app;
grant usage, select on all sequences in schema assess to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on assess.diag_sessions, assess.diag_entry_fails from anon, authenticated';
    execute 'revoke all on all sequences in schema assess from anon, authenticated';
  end if;
end $$;
