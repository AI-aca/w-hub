// 시험 전용: 학생 연도별 인원을 따로 세는 SQL(home_test.ts 가 학생 목록의 연도 계산과 견줌)
import type { Tx } from "../../supabase/functions/api/lib/db.ts";
import { naesinReady } from "../../supabase/functions/api/lib/naesin_rows.ts";

/** 해마다 학생 수(보관 제외 · 센터 범위 · 연도별 distinct 학생 수)를 DB 집계 한 번으로 — 학생 목록(studentRows + yearsOf)의 연도 계산과 다른 길로 세어 견주는 시험 전용 셈.
 *  전에는 홈 학생 카드가 썼으나, 카드는 전체 인원만 보여 홈은 인원만 센다(areas/core/home.ts studentsCard) */
export async function studentYearCounts(tx: Tx, ws: string, cids: number[] | null): Promise<{ all: number; by: Record<string, number> }> {
  const live = (await naesinReady(tx)) ? tx`and (a.kind <> 'naesin' or a.deleted_at is null)` : tx``;
  const rows = await tx`
    with act as materialized (
      select id from people.students
      where workspace_id = ${ws} and status = 'active'
        and (${cids === null} or center_id = any(${cids ?? []}::bigint[]))
    ),
    enr_summary as (
      select sid, course_id,
             bool_or(is_now) as is_now,
             min(at) as min_at,
             array_agg(distinct y) filter (where y is not null) as ys
      from (
        select e.student_id as sid, e.course_id, true as is_enr, (e.status = 'active' and c.active) as is_now,
               e.updated_at as at, null::int as y
        from class.enrollments e
        join class.courses c on c.id = e.course_id and c.workspace_id = ${ws}
        join act s on s.id = e.student_id
        union all
        select (a.detail->>'student_id')::uuid, (a.detail->>'course_id')::bigint, false, false, a.at, null::int
        from core.audit_log a
        where a.workspace_id = ${ws} and a.area = 'class' and a.action = '수강생 저장'
          and a.detail->>'student_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          and a.detail->>'course_id' ~ '^[0-9]{1,18}$'
        union all
        select r.student_id, t.course_id, false, false, null::timestamptz, extract(year from x.on_date)::int
        from class.records r
        join act s on s.id = r.student_id
        join class.sessions x on x.id = r.session_id
        join class.terms t on t.id = x.term_id
        join class.courses c on c.id = t.course_id and c.workspace_id = ${ws}
      ) u
      group by sid, course_id
      having bool_or(is_enr)
    ),
    src as (
      -- 두 해 펼치기는 generate_series(열, 열) 대신 고정 두 줄((values (1),(2)))로 — 열 값 generate_series 는 플래너가 1000줄로 잡아
      -- 비용이 실제의 수백 배(50만 넘음)가 되고 JIT 컴파일(CI 에서 약 0.6초)이 켜졌다(항목 117 총괄 msg_b70ad17c9cac). 학년도가 비면 y 가 null 이라 아래 'y is not null' 이 뺀다(전과 같음)
      select t.student_id as sid, t.school_year - d.k as y
      from people.student_tracks t join act s on s.id = t.student_id
      cross join (values (1), (2)) as d(k)
      where t.track in ('sci', 'foreign')
      union all
      select es.sid, sy.y
      from enr_summary es
      cross join lateral (
        select coalesce(es.ys, '{}'::int[]) as ys,
               extract(year from es.min_at at time zone 'Asia/Seoul')::int as y0,
               extract(year from now() at time zone 'Asia/Seoul')::int as yn
      ) rc
      cross join lateral unnest(
        case when es.is_now then rc.ys || array(select generate_series(least(rc.y0, rc.yn), rc.yn))
             when cardinality(rc.ys) > 0 then rc.ys
             else array[rc.y0] end
      ) as sy(y)
      union all
      -- 시험 해: 날짜가 있으면 그 해 하나(모의는 8~12월이면 다음 해까지), 날짜 없는 모의는 학년도 -2 · -1 두 해, 그 밖은 학년도 하나 — 많아야 두 줄이라 고정 두 줄(k = 0, 1)에서 고름(위와 같은 까닭)
      select a.student_id as sid, b.lo + d.k as y
      from assess.attempts a join assess.assessments x on x.id = a.assessment_id join act s on s.id = a.student_id
      cross join lateral (select
        case when x.date is not null then extract(year from x.date)::int when x.kind = 'mock' then x.school_year - 2 else x.school_year end as lo,
        case when x.date is not null then extract(year from x.date)::int + case when x.kind = 'mock' and extract(month from x.date) >= 8 then 1 else 0 end when x.kind = 'mock' then x.school_year - 1 else x.school_year end as hi) b
      cross join (values (0), (1)) as d(k)
      where x.status = 'active' and x.workspace_id = ${ws} ${live} and d.k <= b.hi - b.lo
    )
    select null::int as y, count(*)::int as n from act
    union all
    select y, count(distinct sid)::int as n from src where y is not null group by y`;
  let all = 0;
  const by: Record<string, number> = {};
  for (const r of rows) {
    if (r.y == null) all = Number(r.n);
    else by[String(r.y)] = Number(r.n);
  }
  return { all, by };
}
