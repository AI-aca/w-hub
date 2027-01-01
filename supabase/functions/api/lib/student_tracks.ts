// 학생 구분(작업공간 A) 계산 — 이 파일 한 곳에서만 한다(57번 2절, 작업 카드 4 2-1).
// 학생 탭·(4-B) 모의고사 학생 고르기·(6단계) 입시 목록이 모두 이것을 부른다. 화면은 계산하지 않고 결과만 받는다.
//   영재학교·과학고 = people.student_tracks 등록(track 'sci', status 'active') — 저장하는 구분은 이것 하나.
//                   화면 구분은 그 등록 줄의 입시 관리 표시(admission.profiles.work_manage, 0025 · 항목 116)로 둘로 나눠 보인다:
//                   입시 관리(켬 — 생기부 + 자소서·면접·합불·링크) · 생기부 진단만(끔). 생기부는 입시 등록 학생 모두의 것(lib/admission_work.ts).
//                   등록 줄이 여러 해면 해마다 따로(한 학생이 해에 따라 다른 구분일 수 있음). sci(등록 여부)는 모의고사 응시자 고르기가 그대로 쓴다.
//   실전특강      = 수업 반 등록(class.enrollments). '지금' 구분은 쓰는 중인 과정에 수강 중 · 휴회(원장님 01-01), 연도별 구분은 그 해에 다닌 반 등록
//                   — 조건은 아래 specialFrom·specialNow·specialYear 한 곳에만 적는다(검수 L-a)
//   내신          = 성적 화면이 처음 여는 학년도(올해 성적 줄이 있으면 올해, 없으면 줄이 있는 가장 최근 해 — lib/naesin_year.ts, 총괄 결정 01-01)에 내신 성적(assess kind 'naesin' 응시 줄, 삭제 표시 줄 빼고)이 있음 — 5단계 자료 전에는 0명
//                   삭제 표시 칸(deleted_at)은 0014 가 만든다. 서버가 0014 보다 먼저 나가도 학생 탭이 멈추지 않게 칸이 있을 때만 그 조건을 붙인다(5-A 검수 M-1, 5-B).
// 보존용 응시 기록(assess.attempts.student_id 가 빈 줄)은 명부 학생이 아니므로 어떤 구분에도 들어가지 않는다.
// 지금 구분이 하나도 없는 학생 = 지난 학년도 등(처음 화면에 안 보이고 찾을 때만 보임). 따로 상태값을 두지 않는다.
import type { Tx } from "./db.ts";
import { naesinReady } from "./naesin_rows.ts";
import { ADM_WS_SET, trackOfWs } from "./admission_scope.ts";
import { WORK_KO } from "./admission_work.ts";
import { MOCK_YEAR_MONTH } from "./year_pick.ts";
import { naesinYearOf } from "./naesin_year.ts";
import { classTextCol, ready0060 } from "./class_sci.ts";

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
  /** 실전특강이 모두 휴회(지금 수강 중인 과정이 하나도 없음) — special 도 참 */
  paused: boolean;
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
 *   specialNow : 그중 '지금' = 쓰는 중인 과정에 수강 중 · 휴회(그만둔 학생은 아님 — 실전특강의 반 명단과 같은 줄, 원장님 01-01)
 *   specialYear: 반 등록 한 줄이 들어가는 해(M-1). 반 등록 줄에는 날짜가 없으므로(0004) 실제로 다닌 근거로 정한다:
 *                ① 그 과정에서 그 학생의 수업 기록(class.records: 출석·과제 등, 결석만 있어도)이 있는 회차 날짜의 해
 *                ② 지금(수강 중 · 휴회)이면 '처음 알려진 해'부터 올해(한국 시간)까지 모든 해(확인 검수 N-1: 새해가 되어도 지난해에 남음)
 *                ③ ①이 없고 지금도 아니면(기록 없이 빠짐·닫은 과정) '처음 알려진 해' 하나
 *                '처음 알려진 해' = 등록 줄을 마지막으로 바꾼 때(updated_at)와 반 화면 '수강생 저장' 변경 기록(core.audit_log)의
 *                가장 이른 때 중 이른 쪽의 해(N-2: 나중에 줄을 고쳐도 해가 뒤로 옮겨 가는 것을 줄임). 남는 틀림은 설계 60번 2절.
 *                과정 전체 기간(학기 날짜)은 쓰지 않는다: 과정을 여러 해 다시 쓰면 빠진 학생이 해마다 들어가기 때문.
 */
const specialFrom = (tx: Tx, ws: string) => tx`class.enrollments e join class.courses c on c.id = e.course_id and c.workspace_id = ${ws}`;
const specialNow = (tx: Tx) => tx`(e.status <> 'left' and c.active)`;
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

/** 학생별 구분. ids 를 주면 그 학생들만, null 이면 작업공간 전체. centers = 보는 사람의 센터(내신 학년도를 성적 화면과 같게 고르려고, null = 전체). 구분을 쓰지 않는 작업공간이면 빈 Map. */
export async function tracksOf(tx: Tx, ws: string, ids: string[] | null, centers: number[] | null = null): Promise<Map<string, Tracks>> {
  const out = new Map<string, Tracks>();
  if (!usesTracks(ws)) return out;
  const live = (await naesinReady(tx)) ? tx`and a.deleted_at is null` : tx``, naeYear = await naesinYearOf(tx, ws, centers);
  const rows = await tx`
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
      exists (select 1 from ${specialFrom(tx, ws)} where e.student_id = s.id and ${specialNow(tx)} and e.status = 'active') as studying,
      exists (select 1 from assess.attempts a join assess.assessments x on x.id = a.assessment_id
              where a.student_id = s.id and x.kind = 'naesin' and x.status = 'active' and x.workspace_id = ${ws}
                and x.school_year = ${naeYear} ${live}) as naesin
    from people.students s
    where s.workspace_id = ${ws} and (${ids === null} or s.id = any(${ids ?? []}::uuid[]))`;
  for (const r of rows) {
    const sci = (r.sci_years as number[]).map(Number), done = (r.done_years as number[]).map(Number);
    out.set(r.id, { sci: sci.length > 0, manage: r.manage === true, record: r.record === true, special: r.special === true, paused: r.special === true && r.studying !== true, naesin: r.naesin === true, sci_years: sci, done_years: done });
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
export async function trackDetailOf(tx: Tx, ws: string, id: string, centers: number[] | null = null) {
  if (!usesTracks(ws)) return null;
  const t = (await tracksOf(tx, ws, [id], centers)).get(id);
  // 등록 줄마다 입시 관리 표시(work_manage)와 입시 칸 번호(profile_ver — 입시 화면 admProfileSave 로 바꿀 때 씀)
  const sci_regs = await tx`select t.id::int as id, t.school_year, t.status, t.memo, t.ver, t.updated_at, t.updated_by, coalesce(u.name, '') as updated_by_name,
                                   coalesce(p.work_manage, true) as work_manage, coalesce(p.ver, 0) as profile_ver
                            from people.student_tracks t left join core.users u on u.email = t.updated_by left join admission.profiles p on p.track_id = t.id
                            where t.student_id = ${id} and t.track = 'sci' order by t.school_year desc`;
  const r60 = await ready0060(tx);
  const special_courses = await tx`select c.name, ${classTextCol(tx, r60)} as class_name, e.status, ${specialNow(tx)} as now,
                                          array_agg(distinct sy.y order by sy.y) as years
                                   from ${specialFrom(tx, ws)} left join class.classes k on k.id = e.class_id ${specialYear(tx, ws)}
                                   where e.student_id = ${id}
                                   group by c.id, c.name, c.sort, c.active, k.name, e.status${r60 ? tx`, c.split_sci, e.class_id, e.sci_class_id` : tx``}
                                   order by ${specialNow(tx)} desc, c.sort, c.name`;
  const years = (await yearsOf(tx, ws, [id])).get(id) ?? {};
  return { list: trackList(t), ...(t?.paused ? { paused: true } : {}), sci_regs, special_courses, naesin: t?.naesin ?? false, years };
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
 *   실전특강 반 등록(수강 중·빠짐 모두, 닫은 과정도) → specialYear(실제 수업 기록의 해 · 지금 수강 중 · 휴회면 처음 알려진 해~올해 · 둘 다 없으면 처음 알려진 해), 구분 special
 *   내신 성적(삭제 표시 줄 빼고) → 그 학년도(학교 학년도 N = N년 3월 ~ 다음 해 2월), 구분 naesin
 *   모의고사 → 입시 학년도 S 의 시험은 S−2년 9월 ~ S−1년 7월에 본다(원장님 12-30, 8월은 새 학년도 쪽 — 총괄 12-30). 시행일이 8~12월(lib/year_pick.ts MOCK_YEAR_MONTH 부터)이면 그 해와 다음 해, 1~7월이면 그 해, 시행일이 없으면 S−2·S−1 년. 구분은 붙지 않음(57번 3절)
 *   그 밖의 시험 → 시행일이 있으면 그 해, 없으면 학년도 그대로. 구분은 붙지 않음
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
        case when x.date is not null then extract(year from x.date)::int + case when x.kind = 'mock' and extract(month from x.date) >= ${MOCK_YEAR_MONTH}::int then 1 else 0 end when x.kind = 'mock' then x.school_year - 1 else x.school_year end,
        case when x.kind = 'naesin' then 'naesin' else '' end
        from assess.attempts a join assess.assessments x on x.id = a.assessment_id join people.students s on s.id = a.student_id
        where x.status = 'active' and x.workspace_id = ${ws} and ${pick} ${live}),
    -- 같은 줄(학생 · 해 · 구분)을 먼저 하나로 — 내신 줄은 학생마다 한 해에 여러 번(시험 × 과목)이라 그대로 두면 응시 줄 전부를 정렬한다
    -- 해 펼치기는 많아야 두 해라 고정 두 줄(k = 0, 1)에서 고름(열 값 generate_series 는 플래너가 1000줄로 잡음)
    one as (select distinct sid, lo, hi, k from src)
    select sid::text as id, lo + d.n as y, coalesce(array_agg(distinct k) filter (where k <> ''), '{}') as ks
    from one cross join (values (0), (1)) as d(n)
    where lo + d.n <= hi
    group by sid, lo + d.n`;
  const out = new Map<string, Record<string, Track[]>>();
  for (const r of rows) {
    const m = out.get(r.id) ?? {};
    m[String(r.y)] = usesTracks(ws) ? TRACKS.filter((k) => (r.ks as string[]).includes(k)) : [];
    out.set(r.id, m);
  }
  return out;
}
