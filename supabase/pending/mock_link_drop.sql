-- 실전특강 연결(Q-01) 정리 — 문서 61 3절. 번호 없는 '나중에 할 DB 변경'이다(migrations 폴더 밖, 자동으로 실행되지 않음).
-- 언제: PR #39 의 서버 함수가 실서버에 배포된 뒤(그 코드는 이 칸을 읽거나 쓰지 않음), 원장님 승인 뒤. 번호를 붙여 migrations 로 옮기는 것은 총괄.
-- 실행 전 확인(둘 다 0 이어야 함):
--   select count(*) from assess.assessments where class_session_id is not null;
--   select count(*) from assess.cutoffs where grp is not null;
-- 순서: 칸을 읽는 트리거·함수를 먼저 지우고, 칸은 마지막에 지운다(트리거 함수 check_mock_linked 가 class_session_id 를 읽으므로
--   칸을 먼저 지우면 실전특강 평가 점수 저장이 오류가 난다).
-- 지운 뒤에는 0012·0013 을 다시 실행하지 않는다(0013 은 이 칸에 트리거를 다시 건다).
-- tests/server/mock_test.ts 마지막 시험이 이 파일을 그대로 실행하고, 그 뒤에도 성적 › 모의고사·실전특강 평가 저장이 되는지 본다.
begin;
drop trigger if exists records_mock_linked on class.records;
drop trigger if exists mock_max_linked on class.mock_max;
drop function if exists class.check_mock_linked();
drop trigger if exists assessments_link_check on assess.assessments;
drop function if exists assess.check_assessment_link();
alter table assess.assessments drop column if exists class_session_id;
alter table assess.cutoffs drop column if exists grp;
commit;
