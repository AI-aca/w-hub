-- W-HUB 0048: 평가 점수 셈의 고정값도 과정 · 학기마다 정할 수 있게(원장님 12-27 "각 실전특강의 학년도와 차시마다 주간기록의 반영 비율이나 점수 계산법이 달라질 수 있으니").
--   points = { abs 결석 1주 감점, late 지각 1주 감점, book 교재 미지참 1주 감점, beh 태도 지적 1회 감점, act 발표 1회 가점 }.
--   빈 값({})이거나 칸이 없으면 지금 고정값(결석 5 · 지각 2 · 교재 5 · 태도 3 · 발표 5)으로 셈한다 — 넣은 직후 셈이 바뀌는 학기 없음.
-- 더하기만 한다(두 표에 칸 하나씩). 있는 자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 되돌리기(서버 함수를 이 칸을 읽지 않는 판으로 먼저 되돌린 뒤. 따로 정한 감점 · 가점은 없어지고 모두 고정값으로 돌아간다):
--   alter table class.rules drop column if exists points; alter table class.term_rules drop column if exists points;

set lock_timeout = '5s';

alter table class.rules add column if not exists points jsonb not null default '{}'::jsonb;
alter table class.term_rules add column if not exists points jsonb not null default '{}'::jsonb;
