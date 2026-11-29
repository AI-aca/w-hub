-- W-HUB 0011: 화면에 보이는 영역 이름 바꾸기(원장님 지시 2026-11-30)
--   주말반 → 실전특강, 입시 → 작업공간별 이름. 내부 키(scores_weekly·admission)와 0001 의 처음 값은 그대로 두고 여기서 고친다.
--   이름만 바꾸는 update 라 두 번 실행해도 결과가 같다.
update core.workspace_areas set name = '성적·실전특강' where workspace_id = 'weiz' and area = 'scores_weekly';
update core.workspace_areas set name = '영재학교·과학고 입시' where workspace_id = 'weiz' and area = 'admission';
update core.workspace_areas set name = '외고·국제고 입시' where workspace_id = 'yonsei' and area = 'admission';
