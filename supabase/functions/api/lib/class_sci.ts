// 실전특강 수학 반 · 과학 반 따로 두기(0060, 짜임 문서 13절). 지금 반(enrollments.class_id) = 수학 반 = 대표 반, 과학 반(sci_class_id)은 비면 지금 반을 따른다.
//   여기 = 켜는 칸 읽기 · 글 표기. 그날의 과학 반은 lib/class_on.ts, 과학 반을 바꾸는 길은 lib/class_sci_move.ts.
//   켜는 칸이 꺼진 과정은 이 값들을 읽지 않는다 — 셈도 응답도 0060 전과 같다.
import type { Tx } from "./db.ts";
import type { Row } from "./weekly_eval.ts";

/** 반 이력의 구분(class.class_moves.track): 비면 지금 반(수학 반)의 이력 */
export const SCI = "과학";
/** 과학 반 칸이 빈 것을 글로(바뀐 내역) */
export const SAME_AS_MATH = "수학 반과 같음";

let has0060 = false;
/** 0060 칸이 있는 DB 인가 — 서버가 0060 보다 먼저 나가도 지금 화면이 멈추지 않게(lib/class_move.ts ready0038 과 같은 방식). 있다는 답만 기억한다 */
export async function ready0060(tx: Tx): Promise<boolean> {
  if (!has0060) has0060 = (await tx`select exists (select 1 from pg_attribute where attrelid = to_regclass('class.class_moves') and attname = 'track' and not attisdropped) as ok`)[0].ok === true;
  return has0060;
}
/** 이 과정이 수학 반과 과학 반을 따로 두는가 */
export async function splitOn(tx: Tx, courseId: number): Promise<boolean> {
  return (await ready0060(tx)) && (await tx`select split_sci from class.courses where id = ${courseId}`)[0]?.split_sci === true;
}
/** 과학 과목 번호(과학 반을 보는 과목). 켜지 않은 과정은 빈 묶음 — 모든 과목이 지금 반을 본다 */
export async function sciSubjects(tx: Tx, courseId: number): Promise<Set<number>> {
  return new Set(!(await splitOn(tx, courseId)) ? [] : (await tx`select id::int as id from class.subjects where course_id = ${courseId} and category = '과학'`).map((r) => r.id as number));
}
/** 이 칸이 과학 과목인가(과학 반으로 볼 칸 — 0060, 켜지 않은 과정은 늘 거짓) */
export async function sciCell(tx: Tx, c: { session_id: number; class_id: number; course_id: number }): Promise<boolean> {
  const ids = await sciSubjects(tx, c.course_id);
  return ids.size > 0 && ids.has((await tx`select subject_id::int as s from class.session_cells where session_id = ${c.session_id} and class_id = ${c.class_id}`)[0]?.s as number);
}

/** 글로 적는 반 이름: 과학 반이 다를 때만 '수학 W1 · 과학 W2' */
export const classText = (math: string, sci: string | null | undefined): string => (sci && sci !== math ? `수학 ${math} · 과학 ${sci}` : math);
/** 위와 같은 글을 읽기 문장 안에서(표 이름 줄임 c = class.courses · e = class.enrollments · k = 지금 반). ok = ready0060 결과(조각은 await 하면 바로 실행되므로 동기로 만든다) */
export const classTextCol = (tx: Tx, ok: boolean) => ok
  ? tx`coalesce(case when c.split_sci and e.sci_class_id <> e.class_id then '수학 ' || k.name || ' · 과학 ' || (select z.name from class.classes z where z.id = e.sci_class_id) end, k.name, '')`
  : tx`coalesce(k.name, '')`;

/** 이 시험(들) 응시자의 지금 반(mockTrend 의 classes 와 같은 글)을 한 값으로 줄인 것: 다른 분이 반을 옮기거나 반 이름을 바꾼 것을 종합성적(5초)과 성적 추이의 반 탭(10초)이 안다 */
export async function examClassSum(tx: Tx, ws: string, exams: number | number[]): Promise<string> {
  const ok = await ready0060(tx);
  const [r] = await tx`select md5(coalesce(string_agg(t.v, '|' order by t.v), '')) as v from (
    select distinct e.student_id::text || ':' || ${classTextCol(tx, ok)} as v from assess.attempts a join class.enrollments e on e.student_id = a.student_id and e.status = 'active'
      join class.courses c on c.id = e.course_id and c.active and c.workspace_id = ${ws} join class.classes k on k.id = e.class_id where a.assessment_id = any(${[exams].flat()}::bigint[])) t`;
  return r.v as string;
}

/** 반 하나의 평가(areas/weekly/dashboard.ts evalData)에 과학 반이 다른 학생이 있을 때만 붙는 자료 */
export interface SciSplit { /** 학생 → 견줄 과목 반 평균 */ subs: Map<string, Record<number, number | null>>; /** 과학 과목 → 이 반이 과학 반인 학생 */ lists: Map<number, Row[]>; /** 학생 → 글에 함께 적을 과학 반 */ marks: Map<string, { sci_class_id?: number }> }
/** 이 반에서 그 과목을 듣는 학생(과목에서 낮은 3명): 과학 과목은 이 반이 과학 반인 학생끼리 */
export const subListOf = (d: { list: Row[]; split?: SciSplit }, sub: number): Row[] => d.split?.lists.get(sub) ?? d.list;
/** 이 학생이 견줄 반 통계: 과학 과목의 반 평균만 그 학생의 과학 반 것 */
export const stOf = <S extends { sub: Record<number, number | null> }>(d: { st: S; split?: SciSplit }, sid: string): S => { const sub = d.split?.subs.get(sid); return sub ? { ...d.st, sub } : d.st; };
/** 과학 반이 다른 학생에게만 싣는 칸 */
export const sciMarkOf = (d: { split?: SciSplit }, sid: string): { sci_class_id?: number } => d.split?.marks.get(sid) ?? {};
