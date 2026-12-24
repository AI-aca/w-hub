-- W-HUB 0045: 모의고사 해설 날을 손으로 정하는 칸(원장님 12-24, 옛 사이트 대조 21줄).
--   class.term_mocks.review_on: 이 학기 n회 모의고사의 해설 날. 비어 있으면(기본) 지금처럼 모의고사 날 뒤 첫 수업 날로 보인다.
--   회마다 날짜 하나. 점수 · 석차 셈은 이 칸을 읽지 않는다.
-- 더하기만 한다(새 칸 하나, 있는 줄은 모두 빈 값). 있는 자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 권한 · RLS: class.term_mocks 의 지금 규칙 그대로(0038 — 표 단위 권한이라 새 칸도 같은 규칙을 따른다).
-- 되돌리기(서버 함수를 이 칸을 읽지 않는 판으로 먼저 되돌린 뒤. 손으로 정한 해설 날은 없어진다):
--   alter table class.term_mocks drop column if exists review_on;

set lock_timeout = '5s';

alter table class.term_mocks add column if not exists review_on date;
