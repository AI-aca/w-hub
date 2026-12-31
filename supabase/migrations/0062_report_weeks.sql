-- 만든 학생 리포트에 시작 주 · 끝 주의 이름을 함께 저장하는 두 칸(총괄 결정 12-31, 0052 · 0058 다음 · 서버 함수보다 먼저).
--   날짜(from_on · to_on)만 저장하면, 만든 뒤 그 주에 수업 날을 더하거나 옮겼을 때 그 수업의 기록이 말없이 빠진다. 이름을 저장하고 읽을 때 그 주의 지금 수업 날 전부를 범위로 본다.
--   class.report_sets.from_week: 시작 주의 이름(from_term_id 학기의 주차 이름. 이름이 빈 회차는 평가와 같게 그 날짜 'YYYY-MM-DD').
--   class.report_sets.to_week: 끝 주의 이름(term_id 학기). 둘 다 모의고사만 넣은 리포트에서는 비어 있다.
-- 더하기만 한다. 이름이 비어 있는 줄에만 저장된 날짜가 든 주의 이름을 채운다(삭제한 리포트도). 날짜 · 명단 · 글은 그대로다. 다시 실행해도 같다.
--   그 날이 든 주가 없는 줄은 비워 둔다(화면이 주를 다시 고르게 한다).
-- 넣기 전 확인(0줄이어야 함 — 아직 칸이 없음):
--   select column_name from information_schema.columns where table_schema = 'class' and table_name = 'report_sets' and column_name in ('from_week', 'to_week');
--   select count(*) from class.report_sets;   -- 이 수를 적어 둔다
-- 넣은 뒤 확인(두 줄 / 앞에서 적은 수와 같고, blank 는 그 날이 든 주가 없는 리포트 수):
--   select column_name, data_type, is_nullable from information_schema.columns where table_schema = 'class' and table_name = 'report_sets' and column_name in ('from_week', 'to_week') order by 1;
--   select count(*) as n, count(*) filter (where not mocks_only and (from_week is null or to_week is null)) as blank from class.report_sets;
-- 되돌리는 차례: 서버 함수를 이 칸을 읽지 않는 판으로 먼저 되돌린다(그 판은 전처럼 날짜만 본다). 두 칸은 남겨 두어도 해가 없다. 칸까지 없애려면:
--   alter table class.report_sets drop column if exists from_week, drop column if exists to_week;

set lock_timeout = '5s';

alter table class.report_sets add column if not exists from_week text;
alter table class.report_sets add column if not exists to_week text;

with wk as (
  select term_id, coalesce(nullif(btrim(week_label), ''), on_date::text) as label, min(on_date) as a, max(on_date) as b
    from class.sessions where kind = 'class' group by 1, 2
)
update class.report_sets s set
  from_week = coalesce(s.from_week, (select w.label from wk w where w.term_id = s.from_term_id and s.from_on between w.a and w.b order by w.a, w.label limit 1)),
  to_week   = coalesce(s.to_week,   (select w.label from wk w where w.term_id = s.term_id      and s.to_on   between w.a and w.b order by w.a, w.label limit 1))
 where not s.mocks_only and (s.from_week is null or s.to_week is null);
