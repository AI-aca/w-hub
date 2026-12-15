-- W-HUB 0028: 저장이 조용히 어긋나는 곳 막기(항목 128 — 옛 운영 사이트에서 있었던 사고와 같은 원리를 새 사이트에서 찾아 막음).
--   사고 원리: 저장 응답을 화면이 받지 못하면(회선 바뀜·시간 넘김) 화면은 같은 저장을 다시 보낸다. 서버는 이미 넣었는데 또 넣으면
--   '한 줄이어야 하는 것'이 둘이 된다. 이 파일은 그런 줄이 둘이 되지 못하게 DB 가 막는 열쇠만 더한다.
--
--   1) 일일보고서 새 줄·새 비용 줄의 '보낸 화면 열쇠'(client_key): 화면이 새 줄마다 무작위 글자를 하나 정해 보낸다.
--      다시 보내도(같은 열쇠) 서버는 새 줄을 넣지 않고 처음 넣은 줄을 돌려준다(areas/daily/entries.ts · expenses.ts).
--      작업공간 안에서 같은 열쇠는 한 줄만. 옛 줄은 열쇠가 없다(null — 막지 않음).
--   2) 강사 계정 연결(org.staff.email): 한 계정은 한 강사에만(서버 staffSave 가 이미 먼저 찾아 막지만 두 분이 같은 순간에 저장하면 둘 다 통과했다).
--      '내 반·과목'을 찾는 읽기(email 로 limit 1)가 아무 줄이나 집지 않게.
--   3) 생기부 진단 한 작업에 진단 한 줄(admission.diagnoses.job_id): 서버가 잠그고 먼저 찾지만 DB 도 막는다.
--   4) 다시 보내기 열쇠 표(core.resends): 일일보고 밖의 '새로 만드는' 저장(조치 기록·업무 일정·시간대·회차·모의면접 날짜·첨삭·외고 채점 등)이
--      같은 방식으로 막도록 열쇠와 만든 번호를 한곳에 남긴다(supabase/functions/api/lib/resend.ts). 작업공간·동작·열쇠마다 한 줄.
--
-- 더하기만 한다(새 칸·새 유일 인덱스). 지우거나 합치는 문장은 넣지 않는다. 두 번 실행해도 같다.
-- 이미 겹친 줄이 있으면 이 파일은 실패한다(아무것도 바꾸지 않고 멈춤). 겹친 줄은 사람이 보고 정리한 뒤 다시 돌린다.
--   미리 세는 읽기 전용 SQL 은 보고서(항목 128)에 있다.

do $$
declare n int;
begin
  select count(*) into n from (select workspace_id, email from org.staff where email is not null group by 1, 2 having count(*) > 1) d;
  if n > 0 then raise exception '0028: 같은 계정이 연결된 강사 묶음이 %개 있습니다. 정리한 뒤 다시 돌리세요.', n; end if;
  select count(*) into n from (select job_id from admission.diagnoses where job_id is not null group by 1 having count(*) > 1) d;
  if n > 0 then raise exception '0028: 진단이 둘 이상인 작업이 %개 있습니다. 정리한 뒤 다시 돌리세요.', n; end if;
end $$;

alter table daily.entries add column if not exists client_key text;
alter table daily.expenses add column if not exists client_key text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'entries_client_key_len' and conrelid = 'daily.entries'::regclass) then
    alter table daily.entries add constraint entries_client_key_len check (client_key is null or length(client_key) between 8 and 60);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_client_key_len' and conrelid = 'daily.expenses'::regclass) then
    alter table daily.expenses add constraint expenses_client_key_len check (client_key is null or length(client_key) between 8 and 60);
  end if;
end $$;
create unique index if not exists entries_client_key_uq on daily.entries(workspace_id, client_key) where client_key is not null;
create unique index if not exists expenses_client_key_uq on daily.expenses(workspace_id, client_key) where client_key is not null;

create unique index if not exists staff_email_uq on org.staff(workspace_id, email) where email is not null;
create unique index if not exists diagnoses_job_uq on admission.diagnoses(job_id) where job_id is not null;

create table if not exists core.resends (
  workspace_id text not null references core.workspaces(id) on delete cascade,
  action       text not null check (length(action) between 1 and 60),
  client_key   text not null check (length(client_key) between 8 and 60),
  ref          text not null check (length(ref) between 1 and 80),   -- 처음 만든 것의 번호(동작마다 뜻이 다름)
  created_by   text,
  created_at   timestamptz not null default now(),
  primary key (workspace_id, action, client_key)
);
alter table core.resends enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'core' and tablename = 'resends' and policyname = 'whub_app_all') then
    create policy whub_app_all on core.resends for all to whub_app using (true) with check (true);
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on core.resends from anon, authenticated';
  end if;
end $$;
grant select, insert, update, delete on core.resends to whub_app;
