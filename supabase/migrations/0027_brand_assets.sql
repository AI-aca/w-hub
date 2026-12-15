-- W-HUB 0027: 로고 자리(항목 117 넷째, 뼈대 13절). 작업공간마다 자리 셋(top 위 띠 · doc 밝은 바탕 큰 로고 · icon 브라우저 탭 그림).
-- 더하기만 한다(새 표 하나). 있는 표·자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
--
-- 로고 파일은 저장소에 넣지 않는다(공개 저장소, 로고에 기관 이름 글자가 있다). 원장님이 관리 › 관리 설정에서 올린다.
-- 비밀 값이 든 core.settings 와 따로 둔다: 로그인 전에도 읽는 길(서버 brandGet)이 비밀 값 표에 닿지 않게.
-- 받는 종류는 PNG·WebP 둘(SVG 는 안에 스크립트가 들어갈 수 있어 받지 않는다). 크기는 자리마다 400KB 까지(서버도 머리 바이트·크기를 다시 본다).
create table if not exists core.brand_assets (
  workspace_id text not null references core.workspaces(id) on update cascade,
  slot         text not null check (slot in ('top', 'doc', 'icon')),
  mime         text not null check (mime in ('image/png', 'image/webp')),
  data         bytea not null check (octet_length(data) between 8 and 409600),
  width        int  not null check (width between 1 and 4000),
  height       int  not null check (height between 1 and 4000),
  updated_at   timestamptz not null default now(),
  updated_by   text not null default '',
  primary key (workspace_id, slot)
);

-- 0001 의 core 표와 같은 권한: 행 보안 켜고 whub_app 만, anon·authenticated 는 막음
alter table core.brand_assets enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'core' and tablename = 'brand_assets' and policyname = 'whub_app_all') then
    create policy whub_app_all on core.brand_assets for all to whub_app using (true) with check (true);
  end if;
end $$;
grant select, insert, update, delete on core.brand_assets to whub_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on core.brand_assets from anon, authenticated';
  end if;
end $$;
