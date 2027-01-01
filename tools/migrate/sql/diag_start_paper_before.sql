-- 0065(온라인 진단: 시작할 때의 시험지로 채점) 넣기 전 확인 — 읽기만 하는 문장 하나. 우리 함수 · 보기를 부르지 않고, 학생 이름 · 번호 · 메일은 나오지 않는다(개수 · 합 · 시험지 이름 · 날짜만)
--   0 이 '못 읽음'이면 나머지 수는 버리고 다른 자리로 돌린다. 1 ~ 3 은 '이래야 함'과 같아야 넣는다. 0065 는 빈 표 하나와 빈 칸 둘을 더하기만 하므로 값이 달라지는 줄은 0 이다(3).
--   4 ~ 11 은 적어 두었다가 넣은 뒤(diag_start_paper_after.sql)의 같은 번호와 견준다. 그사이 학생이 내거나 선생님이 채점하면 그만큼 달라진다.
--   12 는 지금 풀고 있는 응시(시험지마다 한 줄, 없으면 안 나옴). 이 응시는 서버 함수가 나간 뒤에도 전처럼 지금 문제은행의 문항으로 채점된다.
with it as (select i.max, to_jsonb(i) as j from assess.items i),
at as (select a.* from assess.attempts a where a.kind = 'diag')
select 0 as "번호", '이 자리가 줄을 읽을 수 있는가(줄 잠금에 막히면 아래 수가 모두 0 으로 나와 믿을 수 없음)' as "보는 것", (select case when exists (select 1 from it) and exists (select 1 from at) then '읽음' else '못 읽음' end) as "값", '읽음' as "이래야 함"
union all select 1, '새 표 assess.snaps 가 이미 있는가', (select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'assess' and c.relname = 'snaps')::text, '0'
union all select 2, 'assess.items 에 새 칸 둘이 이미 있는가', (select count(*) from pg_catalog.pg_attribute x join pg_catalog.pg_class c on c.oid = x.attrelid join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'assess' and c.relname = 'items' and x.attname in ('snap_id', 'bundle_snap_id') and not x.attisdropped)::text, '0'
union all select 3, '이 변경으로 값이 달라지는 줄(새 칸에 이미 값이 든 문항)', (select count(*) from it where j ->> 'snap_id' is not null or j ->> 'bundle_snap_id' is not null)::text, '0'
union all select 4, '시험 문항 수(모든 시험)', (select count(*) from it)::text, '적어 둠'
union all select 5, '시험 문항 배점 합', (select coalesce(sum(max), 0) from it)::text, '적어 둠'
union all select 6, '진단 응시 수(삭제한 것도)', (select count(*) from at)::text, '적어 둠'
union all select 7, '진단 응시 점수 합', (select coalesce(sum(total_score), 0) from at)::text, '적어 둠'
union all select 8, '진단 응시 만점 합', (select coalesce(sum(max_score), 0) from at)::text, '적어 둠'
union all select 9, '제출한 진단 응시 수', (select count(*) from at where status = 'submitted')::text, '적어 둠'
union all select 10, '채점을 확정한 진단 응시 수', (select count(*) from at where grade_status = 'confirmed')::text, '적어 둠'
union all select 11, '진단 응시 고친 횟수 합', (select coalesce(sum(ver), 0) from at)::text, '적어 둠'
union all select 12, '지금 풀고 있는 응시: ' || p.name || ' (가장 늦은 시작 ' || coalesce(to_char(max(at.started_at) at time zone 'Asia/Seoul', 'YYYY-MM-DD'), '-') || ')', count(*)::text, '0 이면 좋음(이 줄이 없음)'
  from at join bank.papers p on p.assessment_id = at.assessment_id where at.status = 'in_progress' and at.deleted_at is null group by p.id, p.name
order by 1, 2;
