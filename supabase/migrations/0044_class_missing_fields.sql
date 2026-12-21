-- W-HUB 0044: 실전특강에서 지금 사이트에 있는데 빠진 것 가운데 DB 칸이 필요한 것(항목 175).
--   1) class.enrollments.homeroom_staff_id: 학생마다 정한 담임 선생님(교사별 담임학생 화면 · 담임 돌려 맡기). 반 담임(class.classes.homeroom_staff_id)과 따로.
--      선생님을 명부에서 지우면 비움(on delete set null).
--   2) class.enrollments.prev_class: 지난 반(예: 지난 과정의 반 이름). 글자 그대로 적어 두는 칸 — 지난 과정이 W-HUB 에 없어도 쓸 수 있게.
--   3) org.staff.title: 강사 직함(예: 팀장). 관리 › 기관 › 강사에서 보이고 고침.
--   4) class.letter_texts.part: 손글 칸 종류에 plan_diff(계획 개요의 '작년과 달라지는 점') · tt_rules(시간표 요약의 운영 원칙 글)를 더함(넓히기만).
-- 더하기만 한다(새 칸 · 검사 넓히기). 있는 자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 권한 · RLS: 세 표 모두 지금 규칙 그대로(표 단위 권한이라 새 칸도 같은 규칙을 따른다 — 0004 · 0002 · 0042).
-- 되돌리기(서버 함수를 이 칸을 읽지 않는 판으로 먼저 되돌린 뒤):
--   alter table class.enrollments drop column if exists homeroom_staff_id;
--   alter table class.enrollments drop column if exists prev_class;
--   alter table org.staff drop column if exists title;
--   (plan_diff · tt_rules 줄이 있으면 지운 뒤) alter table class.letter_texts drop constraint if exists letter_texts_part_check;
--   alter table class.letter_texts add constraint letter_texts_part_check check (part in ('overview', 'rules', 'notice'));

set lock_timeout = '5s';

-- 1) 학생 담임
alter table class.enrollments add column if not exists homeroom_staff_id uuid null references org.staff(id) on delete set null;
create index if not exists enrollments_homeroom_idx on class.enrollments(homeroom_staff_id) where homeroom_staff_id is not null;

-- 2) 지난 반
alter table class.enrollments add column if not exists prev_class text not null default '' check (length(prev_class) <= 20);

-- 3) 강사 직함
alter table org.staff add column if not exists title text not null default '' check (length(title) <= 20);

-- 4) 손글 칸 종류 넓히기(0042 의 이름 없는 검사 = letter_texts_part_check). 지우고 넓혀 다시 — 있는 줄은 모두 새 검사를 지난다
alter table class.letter_texts drop constraint if exists letter_texts_part_check;
alter table class.letter_texts add constraint letter_texts_part_check check (part in ('overview', 'rules', 'notice', 'plan_diff', 'tt_rules'));
