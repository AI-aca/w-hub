-- 0015: 성적 › 내신, 분석 영역 열기 (원장님 승인 2026-12-06, 항목 45 "연다")
--   옛 내신 자료(문항 분석 337 시험·성적 3,681 줄)를 넣은 뒤 연다.
--   메뉴는 그 영역 권한이 있는 사람에게만 보인다. 표·칸은 바꾸지 않는다.
--   scores_mock 은 실서버에서 이미 열려 있다(4단계 배포 때). 새로 만드는 DB 도 같은 상태가 되게 여기에 같이 적는다.
update core.workspace_areas set ready = true
 where (workspace_id, area) in (
   ('weiz', 'scores_naesin'), ('weiz', 'analysis'), ('weiz', 'scores_mock'),
   ('yonsei', 'scores_naesin'), ('yonsei', 'analysis')
 );
