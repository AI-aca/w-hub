-- 0041 모의면접 일정의 날짜 구분(항목 170 3단계, 짜임 문서 3·4절). 추가만 한다(지우기·바꾸기 없음 — 다시 돌려도 같음).
--   admission.mock_interview_days.kind: '' = 과학고(작업공간 A) · 외고·국제고(작업공간 B, 지금까지의 모든 줄), 'gifted' = 영재학교(작업공간 A).
--   기존 줄은 기본값 '' 이라 뜻이 바뀌지 않는다(작업공간 B 일정 그대로). 차수 자동·확인 필요는 같은 구분의 날짜 칸끼리만 센다(서버 areas/admission/mock_iv.ts).
--   category(화면이 날짜 옆에 붙이는 자유 글)는 구분에 쓰지 않는다 — 지금 자유 글로 쓰고 있어 섞인다.
--   번호 0041 은 총괄이 정함(0038 실전특강 · 0039 합격 사례 · 0040 실전특강 새학기 예정).
-- 되돌리기: 서버 함수를 이 칸을 읽지 않는 판으로 먼저 되돌린 뒤
--   drop index if exists admission.mock_interview_days_kind_idx;
--   alter table admission.mock_interview_days drop column if exists kind;
--   (작업공간 A 의 영재학교 날짜가 있으면 지우기 전에 백업 — 그 줄들은 칸이 없어지면 과학고 날짜와 섞인다)

set lock_timeout = '5s';

alter table admission.mock_interview_days add column if not exists kind text not null default '' check (kind in ('', 'gifted'));
create index if not exists mock_interview_days_kind_idx on admission.mock_interview_days(workspace_id, school_year, kind, day_date);
