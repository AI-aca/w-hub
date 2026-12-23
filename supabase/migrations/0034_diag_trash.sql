-- W-HUB 0034: 8단계 작업공간 B 온라인 진단 — 문항·묶음 되살리기 · 학생 기록 비우기(되살리기 가능). 대조서 S-18 · 문항·묶음 되살리기.
-- 서버: supabase/functions/api/areas/bank/trash.ts · lib/bank_trash.ts.
-- 더하기만 한다(새 표·새 칸). 앞선 표(0033 까지)·자료를 고치거나 지우지 않는다(다시 붙이는 제약은 이 파일이 만든 bank.trash 의 것). 두 번 실행해도 같다.
-- 잠금 기다림 한도 5초(0036 과 같음 — 응시 중인 표가 바쁠 때 뒤 요청이 줄줄이 기다리지 않게, 검수 Rv285 3). 한도에 걸려 멈추면 조용할 때 다시 넣는다(두 번 넣어도 같음).
set lock_timeout = '5s';

-- 1) 되살리기 상자: 지운 문항·묶음은 지우기 직전 줄 그대로(data.row)와 이어져 있던 것(문항 = 그 문항을 가리키던 시험 문항 items, 묶음 = 묶였던 문항)을 남긴다.
--    시험지 비우기(kind clear)는 그때 지운 묶음·문항 전부를 한 줄에 남긴다.
--    학생 기록 비우기(kind records)는 그때 지운 표시를 한 응시 줄·숨긴 입장 코드·폐기한 코드 번호를 남긴다(응시 줄은 지우지 않고 deleted_at 표시만).
--    응시 기록 여럿 삭제(kind attempts)는 한 번에 지운 응시 줄을 시험지마다 한 줄에 남긴다(묶음). 응시 줄의 deleted_batch 가 그 줄을 가리킨다(아래 3).
--    restored_at: 되살린 때(한 번만 되살린다).
create table if not exists bank.trash (
  id           bigint generated always as identity primary key,
  workspace_id text not null references core.workspaces(id) on update cascade,
  paper_id     bigint not null references bank.papers(id) on delete cascade,
  kind         text not null constraint trash_kind_check check (kind in ('question', 'bundle', 'clear', 'records', 'attempts')),
  label        text not null default '' check (length(label) <= 200),
  data         jsonb not null,
  deleted_by   text not null default '',
  deleted_at   timestamptz not null default now(),
  restored_at  timestamptz,
  restored_by  text not null default ''
);
create index if not exists trash_paper_idx on bank.trash(paper_id, deleted_at desc);
-- kind 제약을 늘 위 다섯으로 맞춘다: 앞선 판의 0034(kind 에 attempts 가 없던 것)를 이미 넣은 개발·시험 DB 에서도 표가 있어 위 create 가 건너뛰므로
--   제약만 지우고 다시 붙인다(한 블록 · 두 번 넣어도 같음 · 들어 있는 다섯 종류 줄은 그대로 통과 — 검수 Rv282 2).
--   이미 다섯 종류(attempts 가 든) 제약이면 건드리지 않는다 — 다시 붙이면 표 전체를 독점 잠금으로 다시 검사한다.
--   붙일 때도 잠금을 5초 넘게 기다리면 멈춘다(이 파일 맨 위 lock_timeout).
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'bank.trash'::regclass and conname = 'trash_kind_check'
                 and convalidated and pg_get_constraintdef(oid) like '%attempts%') then
    alter table bank.trash drop constraint if exists trash_kind_check;
    alter table bank.trash add constraint trash_kind_check check (kind in ('question', 'bundle', 'clear', 'records', 'attempts'));
  end if;
end $$;

-- 2) 입장 코드: 학생 기록을 비우면 그 시험지의 코드를 응시 관리 목록에서 숨긴다(되살리면 다시 보임)
alter table assess.diag_sessions add column if not exists cleared_at timestamptz;

-- 3) 응시 줄 → 함께 지운 묶음(bank.trash 의 records·attempts 줄). 하나만 지웠거나 지운 표시가 없으면 null.
--    묶음 줄이 사라지면(시험지 줄 삭제 등) 묶음 표지만 비운다 — 응시 줄은 그대로.
alter table assess.attempts add column if not exists deleted_batch bigint references bank.trash(id) on delete set null;
create index if not exists attempts_deleted_batch_idx on assess.attempts(deleted_batch) where deleted_batch is not null;

-- 권한(0031·0032 와 같게): RLS 켬, 서버 함수 역할(whub_app)만, 공개 키(anon·authenticated)는 없음
do $$ begin
  alter table bank.trash enable row level security;
  if not exists (select 1 from pg_policies where schemaname = 'bank' and tablename = 'trash' and policyname = 'whub_app_all') then
    create policy whub_app_all on bank.trash for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on bank.trash to whub_app;
grant usage, select on all sequences in schema bank to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on bank.trash from anon, authenticated';
    execute 'revoke all on all sequences in schema bank from anon, authenticated';
  end if;
end $$;

reset lock_timeout;
