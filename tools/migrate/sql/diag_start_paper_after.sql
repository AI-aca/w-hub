-- 0065(온라인 진단: 시작할 때의 시험지로 채점) 넣은 뒤 확인 — 읽기만 하는 문장 하나. 우리 함수 · 보기를 부르지 않고, 학생 이름 · 번호 · 메일은 나오지 않는다(개수 · 합만)
--   새 표는 읽지 않는다(읽기 전용 자리에는 새 표를 읽을 권한이 없을 수 있음) — 표가 생겼는지는 DB 의 목록표로 본다.
--   0 이 '못 읽음'이면 나머지 수는 버리고 다른 자리로 돌린다. 1 ~ 3 과 13 ~ 17 은 '이래야 함'과 같아야 한다. 4 ~ 11 은 넣기 전(diag_start_paper_before.sql)에 적어 둔 같은 번호와 같아야 한다.
--   서버 함수를 내기 전에 돌린다. 서버 함수가 나간 뒤에는 학생이 시험을 시작할 때마다 3 이 늘어난다(바른 것).
with it as (select i.max, to_jsonb(i) as j from assess.items i),
at as (select a.* from assess.attempts a where a.kind = 'diag'),
tb as (select c.oid, c.relname, c.relrowsecurity from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'assess'),
sn as (select * from tb where relname = 'snaps')
select 0 as "번호", '이 자리가 줄을 읽을 수 있는가(줄 잠금에 막히면 아래 수가 모두 0 으로 나와 믿을 수 없음)' as "보는 것", (select case when exists (select 1 from it) and exists (select 1 from at) then '읽음' else '못 읽음' end) as "값", '읽음' as "이래야 함"
union all select 1, '새 표 assess.snaps 의 칸 수', (select count(*) from pg_catalog.pg_attribute x join sn on sn.oid = x.attrelid where x.attnum > 0 and not x.attisdropped)::text, '7'
union all select 2, 'assess.items 의 새 칸 수', (select count(*) from pg_catalog.pg_attribute x join tb on tb.oid = x.attrelid where tb.relname = 'items' and x.attname in ('snap_id', 'bundle_snap_id') and not x.attisdropped)::text, '2'
union all select 3, '새 칸에 값이 든 문항(있던 줄은 안 바뀜)', (select count(*) from it where j ->> 'snap_id' is not null or j ->> 'bundle_snap_id' is not null)::text, '0'
union all select 4, '시험 문항 수(모든 시험)', (select count(*) from it)::text, '넣기 전과 같음'
union all select 5, '시험 문항 배점 합', (select coalesce(sum(max), 0) from it)::text, '넣기 전과 같음'
union all select 6, '진단 응시 수(삭제한 것도)', (select count(*) from at)::text, '넣기 전과 같음'
union all select 7, '진단 응시 점수 합', (select coalesce(sum(total_score), 0) from at)::text, '넣기 전과 같음'
union all select 8, '진단 응시 만점 합', (select coalesce(sum(max_score), 0) from at)::text, '넣기 전과 같음'
union all select 9, '제출한 진단 응시 수', (select count(*) from at where status = 'submitted')::text, '넣기 전과 같음'
union all select 10, '채점을 확정한 진단 응시 수', (select count(*) from at where grade_status = 'confirmed')::text, '넣기 전과 같음'
union all select 11, '진단 응시 고친 횟수 합', (select coalesce(sum(ver), 0) from at)::text, '넣기 전과 같음'
union all select 13, '찾기를 빠르게 하는 색인 둘', (select count(*) from tb where relname in ('items_snap_idx', 'items_bundle_snap_idx'))::text, '2'
union all select 14, '새 표의 줄 잠금(RLS)이 켜짐', (select count(*) from sn where relrowsecurity)::text, '1'
union all select 15, '서버가 새 표를 읽고 더할 수 있음', (select count(*) from sn join pg_catalog.pg_roles r on r.rolname = 'whub_app' where has_table_privilege(r.oid, sn.oid, 'select') and has_table_privilege(r.oid, sn.oid, 'insert'))::text, '1'
union all select 16, '서버도 새 표의 있는 줄은 못 고치고 못 지움', (select count(*) from sn join pg_catalog.pg_roles r on r.rolname = 'whub_app' where not has_table_privilege(r.oid, sn.oid, 'update') and not has_table_privilege(r.oid, sn.oid, 'delete'))::text, '1'
union all select 17, '화면에서 바로 읽을 수 있는 자리(anon · authenticated)', (select count(*) from sn join pg_catalog.pg_roles r on r.rolname in ('anon', 'authenticated') where has_table_privilege(r.oid, sn.oid, 'select') or has_table_privilege(r.oid, sn.oid, 'insert'))::text, '0'
order by 1;
