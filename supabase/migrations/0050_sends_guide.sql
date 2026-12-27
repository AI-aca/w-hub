-- W-HUB 0050: 발송 기록의 안내 문구 칸(원장님 12-28).
--   class.sends.guide: 학생마다 학부모께 보낼 글. 비어 있는 것이 기본. 메모(note)와 따로 둔다.
-- 더하기만 한다(새 칸 하나, 있는 줄은 모두 빈 글). 있는 자료를 고치거나 지우지 않는다. 두 번 실행해도 같다.
-- 권한 · RLS: class.sends 의 지금 규칙 그대로(0042 — 표 단위 권한이라 새 칸도 같은 규칙을 따른다).
-- 되돌리기(서버 함수를 이 칸을 읽지 않는 판으로 먼저 되돌린 뒤. 쓴 안내 문구는 없어진다):
--   alter table class.sends drop column if exists guide;

set lock_timeout = '5s';

alter table class.sends add column if not exists guide text not null default '' check (length(guide) <= 1000);
