// 학생 구분(와이즈만) 계산 — 이 파일 한 곳에서만 한다(57번 2절, 작업 카드 4 2-1).
// 학생 탭·(4-B) 모의고사 학생 고르기·(6단계) 입시 목록이 모두 이것을 부른다. 화면은 계산하지 않고 결과만 받는다.
//   영재학교·과학고 = people.student_tracks 등록(track 'sci', status 'active') — 저장하는 구분은 이것 하나
//   실전특강      = 쓰는 중인 과정(class.courses.active)에 수강 중(class.enrollments.status 'active')
//   내신          = 올해 또는 작년 학년도(1월 기준, 한국 시간)에 내신 성적(assess kind 'naesin' 응시 줄, 삭제 표시 줄 빼고)이 있음
//                   (0015 전에는 '올해'만이라 1월 1일에 모두 빠졌다. 작년까지 보면 해가 바뀌어도 그대로이고, 내신을 그만둔 학생은 마지막 성적의 다음 해가 끝나면 저절로 빠진다)
//                   삭제 표시 칸(deleted_at)은 0014 가 만든다. 서버가 0014 보다 먼저 나가도 학생 탭이 멈추지 않게 칸이 있을 때만 그 조건을 붙인다(5-A 검수 M-1, 5-B).
// 보존용 응시 기록(assess.attempts.student_id 가 빈 줄)은 명부 학생이 아니므로 어떤 구분에도 들어가지 않는다.
// 수강 중(people.students.enrolled, 0015)이 아닌 학생은 '지금 구분'이 없다(trackList 가 빈 목록). 근거(등록·수강·성적)는 그대로 계산해 상세에 보인다.
// 지금 구분이 없는 수강 중 학생 = '구분 없음', 수강 안 함 = '수강 안 함'(둘 다 처음 화면에 안 보이고 찾을 때만 보임).
import type { Tx } from "./db.ts";
import { naesinReady } from "./naesin_rows.ts";

/** 학생 구분을 쓰는 작업공간(와이즈만). 연세국제는 7·8단계에서 정한다. */
export const TRACK_WS = "weiz";
export const TRACKS = ["sci", "special", "naesin"] as const;
export type Track = typeof TRACKS[number];
export const TRACK_KO: Record<Track, string> = { sci: "영재학교·과학고", special: "실전특강", naesin: "내신" };

export interface Tracks {
  /** 근거가 있는 구분(수강 중이 아니어도 계산). '지금 구분'은 trackList 로만 꺼낸다 */
  sci: boolean; special: boolean; naesin: boolean;
  /** 수강 중(0015) */
  enrolled: boolean;
  /** 영재학교·과학고 등록 학년도: 관리 중 / 끝냄 */
  sci_years: number[]; done_years: number[];
}

export const usesTracks = (ws: string): boolean => ws === TRACK_WS;

/** 0015 칸(people.students.enrolled)이 있는지. 서버가 0015 보다 먼저 나가도 지금 화면이 멈추지 않게(0014 의 naesinReady 와 같은 방식).
 *  칸이 없으면 모두 '수강 중'으로 본다(0015 의 기본값과 같음). 있다는 답만 기억한다. */
let has0015 = false;
export async function enrolledReady(tx: Tx): Promise<boolean> {
  if (has0015) return true;
  const [r] = await tx`select exists (select 1 from pg_attribute where attrelid = to_regclass('people.students') and attname = 'enrolled' and not attisdropped) as ok`;
  has0015 = r.ok === true;
  return has0015;
}
/** 지금 구분 = 수강 중인 학생의 근거 있는 구분. 수강 안 함이면 빈 목록 */
export const trackList = (t: Tracks | undefined): Track[] => (t?.enrolled ? TRACKS.filter((k) => t[k]) : []);
/** 근거 있는 구분(수강 여부와 상관없이) — 상세에서 수강 안 함 학생의 옛 구분을 보일 때 */
export const basisList = (t: Tracks | undefined): Track[] => (t ? TRACKS.filter((k) => t[k]) : []);
export const isTrack = (v: unknown): v is Track => (TRACKS as readonly string[]).includes(String(v));

/** 실전특강 조건(이 한 곳에만 적는다): 쓰는 중인 과정(c)에 수강 중(e). 반이 비어 있어도 포함. e·c 별칭으로 쓴다. */
const specialCond = (tx: Tx, ws: string) => tx`e.status = 'active' and c.active and c.workspace_id = ${ws}`;

/** 학생별 구분. ids 를 주면 그 학생들만, null 이면 작업공간 전체. 구분을 쓰지 않는 작업공간이면 빈 Map. */
export async function tracksOf(tx: Tx, ws: string, ids: string[] | null): Promise<Map<string, Tracks>> {
  const out = new Map<string, Tracks>();
  if (!usesTracks(ws)) return out;
  const live = (await naesinReady(tx)) ? tx`and a.deleted_at is null` : tx``;
  const en = (await enrolledReady(tx)) ? tx`s.enrolled` : tx`true`;
  const rows = await tx`
    with yr as (select extract(year from now() at time zone 'Asia/Seoul')::int as y)
    select s.id::text as id, ${en} as enrolled,
      coalesce((select array_agg(t.school_year order by t.school_year) from people.student_tracks t
                where t.student_id = s.id and t.track = 'sci' and t.status = 'active'), '{}') as sci_years,
      coalesce((select array_agg(t.school_year order by t.school_year) from people.student_tracks t
                where t.student_id = s.id and t.track = 'sci' and t.status = 'done'), '{}') as done_years,
      exists (select 1 from class.enrollments e join class.courses c on c.id = e.course_id
              where e.student_id = s.id and ${specialCond(tx, ws)}) as special,
      exists (select 1 from assess.attempts a join assess.assessments x on x.id = a.assessment_id, yr
              where a.student_id = s.id and x.kind = 'naesin' and x.status = 'active' and x.workspace_id = ${ws}
                and x.school_year >= yr.y - 1 ${live}) as naesin
    from people.students s
    where s.workspace_id = ${ws} and (${ids === null} or s.id = any(${ids ?? []}::uuid[]))`;
  for (const r of rows) {
    const sci = (r.sci_years as number[]).map(Number), done = (r.done_years as number[]).map(Number);
    out.set(r.id, { sci: sci.length > 0, special: r.special === true, naesin: r.naesin === true, enrolled: r.enrolled !== false, sci_years: sci, done_years: done });
  }
  return out;
}

/** 구분별 학생 수(수강 중만, 겹치면 각각 셈) + 구분 없음(수강 중) + 수강 안 함 + 전체 */
export function countTracks(ids: string[], map: Map<string, Tracks>): Record<Track | "none" | "left" | "all", number> {
  const c = { sci: 0, special: 0, naesin: 0, none: 0, left: 0, all: ids.length };
  for (const id of ids) {
    const t = map.get(id);
    if (t && !t.enrolled) { c.left++; continue; }
    const l = trackList(t);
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
  return { list: trackList(t), basis: basisList(t), enrolled: t?.enrolled ?? true, sci_regs, special_courses, naesin: t?.naesin ?? false };
}
