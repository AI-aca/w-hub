-- 삭제한 학생 리포트를 관리 권한이 되살릴 수 있게 하는 두 칸(원장님 12-30, 0052 · 0053 다음 · 서버 함수보다 먼저).
--   class.report_sets.deleted_at: 삭제한 때. 비어 있으면 보이는 리포트, 값이 있으면 감춘 리포트(총평 · 실행 계획 · 명단은 그대로 남음).
--   class.report_sets.deleted_by: 삭제한 사람의 계정. 감추지 않았으면 빈 글자.
-- 더하기만 한다. 있는 줄의 값은 고치거나 지우지 않는다. 다시 실행해도 같다.
-- 넣기 전 확인(0줄이어야 함 — 아직 칸이 없음):
--   select column_name from information_schema.columns where table_schema = 'class' and table_name = 'report_sets' and column_name in ('deleted_at', 'deleted_by');
--   select count(*) from class.report_sets;   -- 이 수를 적어 둔다
-- 넣은 뒤 확인(두 줄: deleted_at YES · deleted_by NO / 앞에서 적은 수와 같고 hidden 은 0):
--   select column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'class' and table_name = 'report_sets' and column_name in ('deleted_at', 'deleted_by') order by 1;
--   select count(*) as n, count(*) filter (where deleted_at is not null or deleted_by <> '') as hidden from class.report_sets;
-- 되돌리는 차례: 화면 → 서버 함수를 이 칸을 읽지 않는 판으로 먼저 되돌린다(전 서버에서는 감춘 리포트가 목록에 다시 보인다). 두 칸은 남겨 두어도 해가 없다.
--   칸까지 없애려면 감춘 리포트가 하나도 없을 때만 한다(없애면 무엇이 감춘 것이었는지 알 수 없다). 위 hidden 이 0 인지 보고:
--   alter table class.report_sets drop column if exists deleted_at, drop column if exists deleted_by;

set lock_timeout = '5s';

alter table class.report_sets add column if not exists deleted_at timestamptz;
alter table class.report_sets add column if not exists deleted_by text not null default '';
