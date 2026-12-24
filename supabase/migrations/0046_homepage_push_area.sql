-- W-HUB 0046: [홈페이지로 보내기]만 따로 주는 권한 줄(원장님 12-24 '별도 권한자만 할 수 있게').
--   core.workspace_areas 에 한 줄: 작업공간 A 의 homepage_push. 관리 › 계정·권한에 한 줄로 나오고, 계정마다 켜고 끈다.
--   메뉴가 아니다(web shared/core/menu.ts 의 어느 메뉴도 이 영역을 가리키지 않음). ready = true 는 권한을 준 계정이 바로 쓸 수 있게 하는 값이다.
--   처음에는 원장 계정만 보낼 수 있다: 있는 계정에 권한(core.memberships)을 자동으로 주지 않는다. 내신 · 분석 영역의 관리 권한도 이제 보내기를 주지 않는다.
-- 더하기만 한다(새 줄 하나). 있는 자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 되돌리기(서버 함수를 이 권한을 보지 않는 판으로 먼저 되돌린 뒤. 이 권한을 준 기록 core.memberships 줄도 외래 키로 함께 없어진다):
--   delete from core.workspace_areas where workspace_id = 'weiz' and area = 'homepage_push';

set lock_timeout = '5s';

insert into core.workspace_areas (workspace_id, area, name, sort, ready, uses_centers)
values ('weiz', 'homepage_push', '홈페이지 보내기', 9, true, true)
on conflict (workspace_id, area) do nothing;
