// 학생 구분(작업공간 A) 계산 — 이 파일 한 곳에서만 한다(57번 2절, 작업 카드 4 2-1).
// 학생 탭·(4-B) 모의고사 학생 고르기·(6단계) 입시 목록이 모두 이것을 부른다. 화면은 계산하지 않고 결과만 받는다.
//   영재학교·과학고 = people.student_tracks 등록(track 'sci', status 'active') — 저장하는 구분은 이것 하나.
//                   화면 구분은 그 등록 줄의 입시 관리 표시(admission.profiles.work_manage, 0025 · 항목 116)로 둘로 나눠 보인다:
//                   입시 관리(켬 — 생기부 + 자소서·면접·합불·링크) · 생기부 분석만(끔). 생기부는 입시 등록 학생 모두의 것(lib/admission_work.ts).
//                   등록 줄이 여러 해면 해마다 따로(한 학생이 해에 따라 다른 구분일 수 있음). sci(등록 여부)는 모의고사 응시자 고르기가 그대로 쓴다.
//   실전특강      = 수업 반 등록(class.enrollments). '지금' 구분은 쓰는 중인 과정에 수강 중, 연도별 구분은 그 해에 다닌 반 등록
//                   — 조건은 아래 specialFrom·specialNow·specialYear 한 곳에만 적는다(검수 L-a)
//   내신          = 지금 학년도(1월 기준, 한국 시간)에 내신 성적(assess kind 'naesin' 응시 줄, 삭제 표시 줄 빼고)이 있음 — 5단계 자료 전에는 0명
//                   삭제 표시 칸(deleted_at)은 0014 가 만든다. 서버가 0014 보다 먼저 나가도 학생 탭이 멈추지 않게 칸이 있을 때만 그 조건을 붙인다(5-A 검수 M-1, 5-B).
// 보존용 응시 기록(assess.attempts.student_id 가 빈 줄)은 명부 학생이 아니므로 어떤 구분에도 들어가지 않는다.
// 지금 구분이 하나도 없는 학생 = 지난 학년도 등(처음 화면에 안 보이고 찾을 때만 보임). 따로 상태값을 두지 않는다.
import type { Tx } from "./db.ts";
import { naesinReady } from "./naesin_rows.ts";
import { ADM_WS_SET, trackOfWs } from "./admission_scope.ts";
import { WORK_KO } from "./admission_work.ts";

/** 학생 구분을 쓰는 작업공간(작업공간 A). 작업공간 B는 구분(실전특강·내신)이 없고 입시 등록(외고·국제고, track 'foreign')만 있다(7단계, admRegsOf). */
export const TRACK_WS = "weiz";
export const TRACKS = ["manage", "record", "special", "naesin"] as const;
export type Track = typeof TRACKS[number];
export const TRACK_KO: Record<Track, string> = { manage: WORK_KO.manage, record: WORK_KO.record, special: "실전특강", naesin: "내신" };
/** 영재학교·과학고 입시 등록 이름(변경 기록·입시 등록 칸) */
export const SCI_KO = "영재학교·과학고";

export interface Tracks {
  /** sci = 관리 중 영재학교·과학고 등록이 있음(모의고사 응시자 고르기). manage·record = 화면 구분(그 등록 줄의 입시 관리 켬/끔) */
  sci: boolean; manage: boolean; record: boolean; special: boolean; naesin: boolean;
  /** 영재학교·과학고 등록 학년도: 관리 중 / 끝냄 */
  sci_years: number[]; done_years: number[];
}

export const usesTracks = (ws: string): boolean => ws === TRACK_WS;
export const trackList = (t: Tracks | undefined): Track[] => (t ? TRACKS.filter((k) => t[k]) : []);
export const isTrack = (v: unknown): v is Track => (TRACKS as readonly string[]).includes(String(v));

/**
 * 실전특강 = 수업 반 등록(class.enrollments e × class.courses c). 이 조건은 아래 세 가지로 이 한 곳에만 적는다(PR #32 검수 M-3) —
 * 지금 구분(tracksOf)·학년도(yearsOf)·학생 상세(trackDetailOf)가 모두 이것을 쓴다. 반이 비어 있어도 포함.
 *   specialFrom: 이 작업공간의 반 등록 줄(수강 중·빠짐, 닫은 과정 모두)
 *   specialNow : 그중 '지금' = 쓰는 중인 과정에 수강 중
 *   specialYear: 반 등록 한 줄이 들어가는 해(M-1). 반 등록 줄에는 날짜가 없으므로(0004) 실제로 다닌 근거로 정한다:
 *                ① 그 과정에서 그 학생의 수업 기록(class.records: 출석·과제 등, 결석만 있어도)이 있는 회차 날짜의 해
 *                ② 지금 수강 중이면 '처음 알려진 해'부터 올해(한국 시간)까지 모든 해(확인 검수 N-1: 새해가 되어도 지난해에 남음)
 *                ③ ①이 없고 지금도 아니면(기록 없이 빠짐·닫은 과정) '처음 알려진 해' 하나
 *                '처음 알려진 해' = 등록 줄을 마지막으로 바꾼 때(updated_at)와 반 화면 '수강생 저장' 변경 기록(core.audit_log)의
 *                가장 이른 때 중 이른 쪽의 해(N-2: 나중에 줄을 고쳐도 해가 뒤로 옮겨 가는 것을 줄임). 남는 틀림은 설계 60번 2절.
 *                과정 전체 기간(학기 날짜)은 쓰지 않는다: 과정을 여러 해 다시 쓰면 빠진 학생이 해마다 들어가기 때문.
 */
const specialFrom = (tx: Tx, ws: string) => tx`class.enrollments e join class.courses c on c.id = e.course_id and c.workspace_id = ${ws}`;
const specialNow = (tx: Tx) => tx`(e.status = 'active' and c.active)`;
const specialYear = (tx: Tx, ws: string) => tx`
  left join (select a.detail->>'course_id' as cid, a.detail->>'student_id' as sid, min(a.at) as at from core.audit_log a
              where a.workspace_id = ${ws} and a.area = 'class' and a.action = '수강생 저장' group by 1, 2) au
         on au.cid = e.course_id::text and au.sid = e.student_id::text
  cross join lateral (select array(select distinct extract(year from x.on_date)::int from class.records r
                                     join class.sessions x on x.id = r.session_id join class.terms t on t.id = x.term_id
                                    where r.student_id = e.student_id and t.course_id = e.course_id) as ys,
                             extract(year from least(e.updated_at, au.at) at time zone 'Asia/Seoul')::int as y0,
                             extract(year from now() at time zone 'Asia/Seoul')::int as yn) rc
  cross join lateral unnest(case when ${specialNow(tx)} then rc.ys || array(select generate_series(least(rc.y0, rc.yn), rc.yn))
                                 when cardinality(rc.ys) > 0 then rc.ys
                                 else array[rc.y0] end) as sy(y)`;

/** 학생별 구분. ids 를 주면 그 학생들만, null 이면 작업공간 전체. 구분을 쓰지 않는 작업공간이면 빈 Map. */
export async function tracksOf(tx: Tx, ws: string, ids: string[] | null): Promise<Map<string, Tracks>> {
  const out = new Map<string, Tracks>();
  if (!usesTracks(ws)) return out;
  const live = (await naesinReady(tx)) ? tx`and a.deleted_at is null` : tx``;
  const rows = await tx`
    with yr as (select extract(year from now() at time zone 'Asia/Seoul')::int as y)
    select s.id::text as id,
      coalesce((select array_agg(t.school_year order by t.school_year) from people.student_tracks t
                where t.student_id = s.id and t.track = 'sci' and t.status = 'active'), '{}') as sci_years,
      coalesce((select array_agg(t.school_year order by t.school_year) from people.student_tracks t
                where t.student_id = s.id and t.track = 'sci' and t.status = 'done'), '{}') as done_years,
      exists (select 1 from people.student_tracks t left join admission.profiles p on p.track_id = t.id
              where t.student_id = s.id and t.track = 'sci' and t.status = 'active' and coalesce(p.work_manage, true)) as manage,
      exists (select 1 from people.student_tracks t join admission.profiles p on p.track_id = t.id
              where t.student_id = s.id and t.track = 'sci' and t.status = 'active' and not p.work_manage) as record,
      exists (select 1 from ${specialFrom(tx, ws)} where e.student_id = s.id and ${specialNow(tx)}) as special,
      exists (select 1 from assess.attempts a join assess.assessments x on x.id = a.assessment_id, yr
              where a.student_id = s.id and x.kind = 'naesin' and x.status = 'active' and x.workspace_id = ${ws}
                and x.school_year = yr.y ${live}) as naesin
    from people.students s
    where s.workspace_id = ${ws} and (${ids === null} or s.id = any(${ids ?? []}::uuid[]))`;
  for (const r of rows) {
    const sci = (r.sci_years as number[]).map(Number), done = (r.done_years as number[]).map(Number);
    out.set(r.id, { sci: sci.length > 0, manage: r.manage === true, record: r.record === true, special: r.special === true, naesin: r.naesin === true, sci_years: sci, done_years: done });
  }
  return out;
}

/** 구분별 학생 수(겹치면 각각 셈) + 구분 없음 + 전체 */
export function countTracks(ids: string[], map: Map<string, Tracks>): Record<Track | "none" | "all", number> {
  const c = { manage: 0, record: 0, special: 0, naesin: 0, none: 0, all: ids.length };
  for (const id of ids) {
    const l = trackList(map.get(id));
    for (const k of l) c[k]++;
    if (!l.length) c.none++;
  }
  return c;
}

/**
 * 학생 한 명의 구분과 근거(학생 상세). list·naesin = 지금 구분(모의고사 응시자 고르기와 같은 기준, API 호환용).
 * 학생 화면은 목록과 같게 years(연도별 구분)로 보인다(검수 M-3). 실전특강 근거 = 반 등록 줄 전부(지금 수강 중 여부·들어가는 해와 함께).
 */
export async function trackDetailOf(tx: Tx, ws: string, id: string) {
  if (!usesTracks(ws)) return null;
  const t = (await tracksOf(tx, ws, [id])).get(id);
  // 등록 줄마다 입시 관리 표시(work_manage)와 입시 칸 번호(profile_ver — 입시 화면 admProfileSave 로 바꿀 때 씀)
  const sci_regs = await tx`select t.id::int as id, t.school_year, t.status, t.memo, t.ver, t.updated_at, t.updated_by, coalesce(u.name, '') as updated_by_name,
                                   coalesce(p.work_manage, true) as work_manage, coalesce(p.ver, 0) as profile_ver
                            from people.student_tracks t left join core.users u on u.email = t.updated_by left join admission.profiles p on p.track_id = t.id
                            where t.student_id = ${id} and t.track = 'sci' order by t.school_year desc`;
  const special_courses = await tx`select c.name, coalesce(k.name, '') as class_name, e.status, ${specialNow(tx)} as now,
                                          array_agg(distinct sy.y order by sy.y) as years
                                   from ${specialFrom(tx, ws)} left join class.classes k on k.id = e.class_id ${specialYear(tx, ws)}
                                   where e.student_id = ${id}
                                   group by c.id, c.name, c.sort, c.active, k.name, e.status
                                   order by ${specialNow(tx)} desc, c.sort, c.name`;
  const years = (await yearsOf(tx, ws, [id])).get(id) ?? {};
  return { list: trackList(t), sci_regs, special_courses, naesin: t?.naesin ?? false, years };
}

/** 입시 등록 줄(그 작업공간 입시 구분 — A 'sci', B 'foreign'). 학생 상세의 입시 등록 칸. 입시가 없는 작업공간이면 null */
export async function admRegsOf(tx: Tx, ws: string, id: string) {
  if (!ADM_WS_SET.has(ws)) return null;
  return await tx`select t.id::int as id, t.school_year, t.status, t.memo, t.ver, t.updated_at, t.updated_by, coalesce(u.name, '') as updated_by_name
                  from people.student_tracks t left join core.users u on u.email = t.updated_by
                  where t.student_id = ${id} and t.track = ${trackOfWs(ws)} order by t.school_year desc`;
}
/** 입시 등록을 쓰는 작업공간인지(A·B) */
export const usesAdmTrack = (ws: string): boolean => ADM_WS_SET.has(ws);
/** 입시 등록 구분의 이름(변경 기록) */
export const admTrackKo = (ws: string): string => (trackOfWs(ws) === "foreign" ? "외고·국제고" : SCI_KO);

/**
 * 학생이 속한 연도(학생 탭 '연도' 고르기, 두 작업공간 같음). 저장하지 않고 이미 있는 자료에서 계산한다(설계 docs/인수인계/60).
 *   연도 = 1~12월(1월 기준, 57번 5절 4·R-7) — 그 해에 학원 자료(수업·성적·입시 관리)가 있으면 그 해 학생.
 *   화면에서는 'N년'으로 쓰고, '학년도'는 입시 학년도(예: 입시 2028학년도)에만 쓴다(검수 M-2).
 *   영재학교·과학고 등록(입시 학년도 S, 관리 중·끝냄 모두) → S−2·S−1 년(입시를 준비하고 치르는 두 해), 구분 = 그 등록 줄의 입시 관리 켬 → manage, 끔 → record(0025)
 *     작업공간 B 의 외고·국제고 등록(track 'foreign')도 같은 두 해로 센다(구분은 붙지 않음, 검수 M-1)
 *   실전특강 반 등록(수강 중·빠짐 모두, 닫은 과정도) → specialYear(실제 수업 기록의 해 · 지금 수강 중이면 처음 알려진 해~올해 · 둘 다 없으면 처음 알려진 해), 구분 special
 *   내신 성적(삭제 표시 줄 빼고) → 그 학년도(내신 학년도는 1월 기준 달력 연도), 구분 naesin
 *   모의고사 등 다른 시험 → 시행일이 있으면 그 해, 없으면 모의고사는 입시 학년도 S 의 S−2·S−1 년, 그 밖은 학년도 그대로. 구분은 붙지 않음(57번 3절)
 * 결과: 학생 id → { "2026": ["special", "naesin"], "2025": [] } (빈 목록 = 그 해 자료는 있으나 구분 없음). 자료가 하나도 없으면 빈 객체(= '연도 없음').
 * 구분을 쓰지 않는 작업공간(작업공간 B)은 해만 주고 구분은 늘 빈 목록(검수 L-5).
 */
export async function yearsOf(tx: Tx, ws: string, ids: string[] | null): Promise<Map<string, Record<string, Track[]>>> {
  const live = (await naesinReady(tx)) ? tx`and (a.kind <> 'naesin' or a.deleted_at is null)` : tx``;
  const pick = tx`s.workspace_id = ${ws} and (${ids === null} or s.id = any(${ids ?? []}::uuid[]))`;
  const rows = await tx`
    with src as (
      select t.student_id as sid, t.school_year - 2 as lo, t.school_year - 1 as hi,
             case when t.track <> 'sci' then '' when coalesce(p.work_manage, true) then 'manage' else 'record' end as k
        from people.student_tracks t join people.students s on s.id = t.student_id left join admission.profiles p on p.track_id = t.id
        where t.track in ('sci', 'foreign') and ${pick}
      union all
      select e.student_id, sy.y, sy.y, 'special'
        from ${specialFrom(tx, ws)} join people.students s on s.id = e.student_id ${specialYear(tx, ws)} where ${pick}
      union all
      select a.student_id,
        case when x.date is not null then extract(year from x.date)::int when x.kind = 'mock' then x.school_year - 2 else x.school_year end,
        case when x.date is not null then extract(year from x.date)::int when x.kind = 'mock' then x.school_year - 1 else x.school_year end,
        case when x.kind = 'naesin' then 'naesin' else '' end
        from assess.attempts a join assess.assessments x on x.id = a.assessment_id join people.students s on s.id = a.student_id
        where x.status = 'active' and x.workspace_id = ${ws} and ${pick} ${live})
    select sid::text as id, g.y, coalesce(array_agg(distinct k) filter (where k <> ''), '{}') as ks
    from src cross join lateral generate_series(src.lo, src.hi) as g(y)
    group by sid, g.y`;
  const out = new Map<string, Record<string, Track[]>>();
  for (const r of rows) {
    const m = out.get(r.id) ?? {};
    m[String(r.y)] = usesTracks(ws) ? TRACKS.filter((k) => (r.ks as string[]).includes(k)) : [];
    out.set(r.id, m);
  }
  return out;
}

/** 홈 학생 카드용 경량 SQL 집계(보관 제외 · 센터 범위 · 연도별 distinct 학생 수).
 *  studentRows + yearsOf + studentsCard 와 100% 동일한 숫자를 DB 집계 한 번으로 계산한다.
 *  통계(ANALYZE)가 비어 있어도 중첩 루프(O(N²))가 생기지 않게 반 등록·수업 기록·변경 기록을 UNION ALL + GROUP BY 로 한 번에 묶는다. */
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
      -- 시험 해: 날짜가 있으면 그 해 하나, 모의는 학년도 -2 · -1 두 해, 그 밖은 학년도 하나 — 많아야 두 줄이라 고정 두 줄(k = 0, 1)에서 고름(위와 같은 까닭)
      select a.student_id as sid, b.lo + d.k as y
      from assess.attempts a join assess.assessments x on x.id = a.assessment_id join act s on s.id = a.student_id
      cross join lateral (select
        case when x.date is not null then extract(year from x.date)::int when x.kind = 'mock' then x.school_year - 2 else x.school_year end as lo,
        case when x.date is not null then extract(year from x.date)::int when x.kind = 'mock' then x.school_year - 1 else x.school_year end as hi) b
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
