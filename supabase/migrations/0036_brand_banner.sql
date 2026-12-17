-- W-HUB 0036: 성적표 배너 자리(banner) — 온라인 진단 성적표 인쇄 쪽마다 오른쪽 아래에 붙는 가로로 긴 그림(원본 진단 사이트의 'Report Banner').
--   core.brand_assets(0027)의 자리 확인 규칙(brand_assets_slot_check)을 넓힌다: top · doc · icon 에 banner 를 더한다. 옛 값 셋은 그대로 받는다.
--   배너도 작업공간 공통 한 줄(센터 줄은 0029 의 brand_assets_center_doc 가 doc 만 받으므로 그대로).
--   올리기·바꾸기·삭제 권한은 다른 로고와 같다(서버 areas/brand — 원장만, 변경 기록에 남김).
--
-- 바뀌는 것: 확인 규칙 하나를 지우고 넓혀서 다시 붙임(한 DO 블록 = 한 묶음이라 중간에 규칙이 없는 때가 밖에서 보이지 않는다).
-- 두 번 실행해도 같다. 표는 작업공간 × 자리 몇 줄뿐이라 잠금은 잠깐이다(그래도 잠금을 5초 넘게 기다리면 멈추고 아무것도 바꾸지 않는다).
--
-- 되돌리는 법(배너 줄을 먼저 치운 뒤, 한 번에):
--   begin;
--   delete from core.brand_assets where slot = 'banner';
--   alter table core.brand_assets drop constraint if exists brand_assets_slot_check;
--   alter table core.brand_assets add constraint brand_assets_slot_check check (slot in ('top', 'doc', 'icon'));
--   commit;
--   (서버 함수도 이 파일 앞의 것으로 되돌린다 — 새 서버는 banner 자리를 받는다)

set lock_timeout = '5s';

do $$ begin
  alter table core.brand_assets drop constraint if exists brand_assets_slot_check;
  alter table core.brand_assets add constraint brand_assets_slot_check check (slot in ('top', 'doc', 'icon', 'banner'));
end $$;

reset lock_timeout;
