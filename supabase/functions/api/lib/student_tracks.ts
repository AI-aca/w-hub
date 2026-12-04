// 학생 구분(와이즈만) 계산 — 이 파일 한 곳에서만 한다(57번 2절, 작업 카드 4 2-1).
// 학생 탭·(4-B) 모의고사 학생 고르기·(6단계) 입시 목록이 모두 이것을 부른다. 화면은 계산하지 않고 결과만 받는다.
//   영재학교·과학고 = people.student_tracks 등록(track 'sci', status 'active') — 저장하는 구분은 이것 하나
//   실전특강      = 쓰는 중인 과정(class.courses.active)에 수강 중(class.enrollments.status 'active')
//   내신          = 지금 학년도(1월 기준, 한국 시간)에 내신 성적(assess kind 'naesin' 응시 줄, 삭제 표시 줄 빼고)이 있음 — 5단계 자료 전에는 0명
//                   삭제 표시 칸(deleted_at)은 0014 가 만든다. 서버가 0014 보다 먼저 나가도 학생 탭이 멈추지 않게 칸이 있을 때만 그 조건을 붙인다(5-A 검수 M-1, 5-B).
// 보존용 응시 기록(assess.attempts.student_id 가 빈 줄)은 명부 학생이 아니므로 어떤 구분에도 들어가지 않는다.
// 지금 구분이 하나도 없는 학생 = 지난 학년도 등(처음 화면에 안 보이고 찾을 때만 보임). 따로 상태값을 두지 않는다.
import type { Tx } from "./db.ts";
import { naesinReady } from "./naesin_rows.ts";

/** 학생 구분을 쓰는 작업공간(와이즈만). 연세국제는 7·8단계에서 정한다. */
export const TRACK_WS = "weiz";
export const TRACKS = ["sci", "special", "naesin"] as const;
export type Track = typeof TRACKS[number];
export const TRACK_KO: Record<Track, string> = { sci: "영재학교·과학고", special: "실전특강", naesin: "내신" };

export interface Tracks {
  sci: boolean; special: boolean; naesin: boolean;
  /** 영재학교·과학고 등록 학년도: 관리 중 / 끝냄 */
  sci_years: number[]; done_years: number[];
}

export const usesTracks = (ws: string): boolean => ws === TRACK_WS;
export const trackList = (t: Tracks | undefined): Track[] => (t ? TRACKS.filter((k) => t[k]) : []);
export const isTrack = (v: unknown): v is Track => (TRACKS as readonly string[]).includes(String(v));

/** 실전특강 조건(이 한 곳에만 적는다): 쓰는 중인 과정(c)에 수강 중(e). 반이 비어 있어도 포함. e·c 별칭으로 쓴다. */
const specialCond = (tx: Tx, ws: string) => tx`e.status = 'active' and c.active and c.workspace_id = ${ws}`;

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
      exists (select 1 from class.enrollments e join class.courses c on c.id = e.course_id
              where e.student_id = s.id and ${specialCond(tx, ws)}) as special,
      exists (select 1 from assess.attempts a join assess.assessments x on x.id = a.assessment_id, yr
              where a.student_id = s.id and x.kind = 'naesin' and x.status = 'active' and x.workspace_id = ${ws}
                and x.school_year = yr.y ${live}) as naesin
    from people.students s
    where s.workspace_id = ${ws} and (${ids === null} or s.id = any(${ids ?? []}::uuid[]))`;
  for (const r of rows) {
    const sci = (r.sci_years as number[]).map(Number), done = (r.done_years as number[]).map(Number);
    out.set(r.id, { sci: sci.length > 0, special: r.special === true, naesin: r.naesin === true, sci_years: sci, done_years: done });
  }
  return out;
}

/** 구분별 학생 수(겹치면 각각 셈) + 구분 없음 + 전체 */
export function countTracks(ids: string[], map: Map<string, Tracks>): Record<Track | "none" | "all", number> {
  const c = { sci: 0, special: 0, naesin: 0, none: 0, all: ids.length };
  for (const id of ids) {
    const l = trackList(map.get(id));
    for (const k of l) c[k]++;
    if (!l.length) c.none++;
  }
  return c;
}

/** 학생 한 명의 구분과 근거(학생 상세). 실전특강 근거 = 수강 중인 과정·반(specialCond 하나를 tracksOf 와 같이 씀). */
export async function trackDetailOf(tx: Tx, ws: string, id: string) {
  if (!usesTracks(ws)) return null;
  const t = (await tracksOf(tx, ws, [id])).get(id);
  const sci_regs = await tx`select id::int as id, school_year, status, memo, ver, updated_at, updated_by
                            from people.student_tracks where student_id = ${id} and track = 'sci' order by school_year desc`;
  const special_courses = await tx`select c.name, coalesce(k.name, '') as class_name
                                   from class.enrollments e join class.courses c on c.id = e.course_id left join class.classes k on k.id = e.class_id
                                   where e.student_id = ${id} and ${specialCond(tx, ws)}
                                   order by c.sort, c.name`;
  const years = (await yearsOf(tx, ws, [id])).get(id) ?? {};
  return { list: trackList(t), sci_regs, special_courses, naesin: t?.naesin ?? false, years };
}

/**
 * 학생이 속한 학년도(학생 탭 '학년도' 고르기, 두 작업공간 같음). 저장하지 않고 이미 있는 자료에서 계산한다(설계 docs/인수인계/60).
 *   학년도 = 1~12월(1월 기준, 57번 5절 4·R-7) — 그 해에 학원 자료(수업·성적·입시 관리)가 있으면 그 학년도 학생.
 *   영재학교·과학고 등록(입시 학년도 S, 관리 중·끝냄 모두) → S−2·S−1 년(입시를 준비하고 치르는 두 해), 구분 sci
 *   실전특강 반 등록(수강 중·빠짐 모두, 닫은 과정도) → 그 과정의 수업 날짜·학기 날짜가 걸친 해(날짜가 하나도 없으면 과정을 만든 해), 구분 special
 *   내신 성적(삭제 표시 줄 빼고) → 그 학년도(내신 학년도는 1월 기준 달력 연도), 구분 naesin
 *   모의고사 등 다른 시험 → 시행일이 있으면 그 해, 없으면 모의고사는 입시 학년도 S 의 S−2·S−1 년, 그 밖은 학년도 그대로. 구분은 붙지 않음(57번 3절)
 * 결과: 학생 id → { "2026": ["special", "naesin"], "2025": [] } (빈 목록 = 그 해 자료는 있으나 구분 없음). 자료가 하나도 없으면 빈 객체(= '학년도 없음').
 */
export async function yearsOf(tx: Tx, ws: string, ids: string[] | null): Promise<Map<string, Record<string, Track[]>>> {
  const live = (await naesinReady(tx)) ? tx`and (a.kind <> 'naesin' or a.deleted_at is null)` : tx``;
  const pick = tx`s.workspace_id = ${ws} and (${ids === null} or s.id = any(${ids ?? []}::uuid[]))`;
  const rows = await tx`
    with cy as (
      select c.id,
        extract(year from coalesce(least(ss.mn, tt.mn), (c.created_at at time zone 'Asia/Seoul')::date))::int as lo,
        extract(year from coalesce(greatest(ss.mx, tt.mx, ss.mn, tt.mn), (c.created_at at time zone 'Asia/Seoul')::date))::int as hi
      from class.courses c
      left join lateral (select min(x.on_date) as mn, max(x.on_date) as mx from class.sessions x join class.terms t on t.id = x.term_id where t.course_id = c.id) ss on true
      left join lateral (select min(t.starts_on) as mn, max(coalesce(t.ends_on, t.starts_on)) as mx from class.terms t where t.course_id = c.id) tt on true
      where c.workspace_id = ${ws}),
    src as (
      select t.student_id as sid, t.school_year - 2 as lo, t.school_year - 1 as hi, 'sci' as k
        from people.student_tracks t join people.students s on s.id = t.student_id where t.track = 'sci' and ${pick}
      union all
      select e.student_id, cy.lo, least(cy.hi, cy.lo + 9), 'special'
        from class.enrollments e join cy on cy.id = e.course_id join people.students s on s.id = e.student_id where ${pick}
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
    m[String(r.y)] = TRACKS.filter((k) => (r.ks as string[]).includes(k));
    out.set(r.id, m);
  }
  return out;
}
