-- W-HUB 0018: 6단계 — 다시 옮기기 '따라잡기'(원장님 결정 12-09: 옛 사이트를 닫지 않으므로 옛 자료를 여러 번 다시 옮긴다).
-- 옮기기 도구(tools/migrate)가 줄마다 '마지막으로 넣은 값의 지문'을 적어 두는 표 하나(추가만, 두 번 돌려도 같음).
--   다시 옮길 때 W-HUB 줄이 이 지문과 같으면 사람이 손대지 않은 것 → 옛 새 값으로 고친다(고침).
--   다르면 사람이 고친 것 → 덮지 않는다(부딪힘). 지문이 있는데 W-HUB 줄이 없으면 사람이 지운 것 → 다시 넣지 않는다.
-- 값(글·이름)은 적지 않는다: 열쇠(옛 번호·칸 이름)와 md5 지문, W-HUB 줄 번호(wid)만.
-- wid = 그 지문이 가리키는 W-HUB 줄 번호(입시 칸·예상질문·학생 답은 등록 줄 번호, 피드백은 피드백 줄 번호, 옛 번호 열쇠로 찾는 줄은 빈 값).
--   되돌리기가 자기가 실제로 지운 줄의 지문만 지우게(사람이 지운 줄·남긴 줄의 지문은 남겨, 되돌린 뒤 다시 넣어도 되살아나지 않게). 화면·서버는 이 표를 읽지 않는다(옮기기 도구만).
create table if not exists core.migration_rows (
  job        text not null check (length(job) between 1 and 40),
  key        text not null check (length(key) between 1 and 200),
  fp         text not null check (fp ~ '^[0-9a-f]{32}$'),
  wid        bigint,
  updated_at timestamptz not null default now(),
  primary key (job, key)
);
alter table core.migration_rows add column if not exists wid bigint;

-- 0001 의 core 표와 같은 권한: 행 보안 켜고 whub_app 만, anon·authenticated 는 막음
alter table core.migration_rows enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'core' and tablename = 'migration_rows' and policyname = 'whub_app_all') then
    create policy whub_app_all on core.migration_rows for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on core.migration_rows to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on core.migration_rows from anon, authenticated';
  end if;
end $$;
