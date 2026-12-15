-- W-HUB 0029: 센터별 출력물 로고(항목 117, 총괄 결정 2 — 입시 진단 결과표의 센터별 로고를 지킨다).
--   core.brand_assets(0027)에 센터 칸(center_id)을 더한다. 빈 값 = 작업공간 공통(지금 줄은 모두 공통으로 그대로).
--   한 작업공간 × 자리 × 센터(없음 = 공통)에 한 줄. 센터 줄은 출력물 로고 자리(doc)만 받는다.
--   센터가 그 작업공간의 센터인지는 서버(areas/brand)가 본다.
--
-- 바뀌는 것: 칸 하나 더함 · 확인 규칙 하나 더함 · 유일 인덱스 하나 더함 · 옛 기본 열쇠(workspace_id, slot)를 뺌(같은 자리에 센터 줄을 두려고).
--   옛 기본 열쇠가 막던 것(작업공간 × 자리에 한 줄)은 새 유일 인덱스가 공통 줄에 대해 그대로 막는다.
-- 두 번 실행해도 같다. 표는 작업공간 × 자리 몇 줄뿐이라 잠금은 잠깐이다(그래도 잠금을 5초 넘게 기다리면 멈추고 아무것도 바꾸지 않는다).
--
-- 되돌리는 법(센터 로고를 먼저 지운 뒤, 한 번에):
--   begin;
--   delete from core.brand_assets where center_id is not null;
--   alter table core.brand_assets add constraint brand_assets_pkey primary key (workspace_id, slot);
--   drop index if exists core.brand_assets_ws_slot_center_uq;
--   alter table core.brand_assets drop constraint if exists brand_assets_center_doc;
--   alter table core.brand_assets drop column if exists center_id;
--   commit;
--   (서버 함수도 이 파일 앞의 것으로 되돌린다 — 새 서버는 center_id 칸을 읽는다)

set lock_timeout = '5s';

-- 센터 줄(org.centers)을 DB 에서 직접 지우면 그 센터 로고도 같이 지워지고 변경 기록(core.audit_log)에는 남지 않는다(앱에는 센터를 지우는 기능이 없다).
alter table core.brand_assets add column if not exists center_id bigint references org.centers(id) on delete cascade;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'brand_assets_center_doc' and conrelid = 'core.brand_assets'::regclass) then
    alter table core.brand_assets add constraint brand_assets_center_doc check (center_id is null or slot = 'doc');
  end if;
end $$;
create unique index if not exists brand_assets_ws_slot_center_uq on core.brand_assets (workspace_id, slot, (coalesce(center_id, 0)));
alter table core.brand_assets drop constraint if exists brand_assets_pkey; -- 0027 의 primary key (workspace_id, slot) 가 저절로 받은 이름(표이름_pkey)
-- 확인: 옛 기본 열쇠가 다른 이름으로 남아 있으면(위 drop 이 조용히 넘어감) 센터 줄을 넣을 수 없으므로 오류로 멈춘다(조용히 넘어가 센터 저장이 실패하는 일이 없게)
do $$ begin
  if exists (select 1 from pg_constraint where conrelid = 'core.brand_assets'::regclass and contype = 'p') then
    raise exception '0029: core.brand_assets 에 옛 기본 열쇠가 남아 있습니다 — 이름을 확인하세요';
  end if;
end $$;

reset lock_timeout;
