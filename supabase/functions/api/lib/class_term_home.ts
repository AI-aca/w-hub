// 실전특강 담임을 학기마다(0058 · 원장님 12-30 "학기마다 강사가 바뀔 수 있다"): 반 담임(class.term_class_homerooms) · 학생별 담임(class.term_student_homerooms).
//   읽기: 그 학기 줄이 있으면 그 선생님(줄은 있고 선생님이 비면 '그 학기는 담임 없음'), 없으면 과정에 적힌 담임(class.classes · class.enrollments 의 homeroom_staff_id) 그대로.
//   쓰기: 화면이 고른 학기를 보내면 그 학기 줄에만. 과정에 적힌 담임은 바꾸거나 지우지 않는다 — 손대지 않은 다른 학기가 계속 그 값을 보인다.
//   학기를 보내지 않거나(옛 화면 · 학기가 없는 과정) 0058 이 아직 없는 DB 면 전처럼 과정의 담임을 읽고 쓴다.
import type { Tx } from "./db.ts";
import { type Change, refName } from "./class_change.ts";

/** 0058 표 둘이 있는가(배포 순서가 어긋나도 지금 화면이 멈추지 않게 — class_homeroom.ts ready0044 와 같은 방법). 한 번 있으면 기억한다 */
let has0058 = false;
export async function ready0058(tx: Tx): Promise<boolean> {
  if (!has0058) has0058 = (await tx`select to_regclass('class.term_class_homerooms') is not null and to_regclass('class.term_student_homerooms') is not null as ok`)[0].ok === true;
  return has0058;
}
/** 담임을 적을 학기. null = 과정의 담임을 읽고 쓴다 */
export const homeTermOf = async (tx: Tx, term: number | undefined): Promise<number | null> => (term != null && await ready0058(tx) ? term : null);

/** 읽기 칸(표 이름 줄임 e = class.enrollments): 그 학기 학생별 담임. ok = ready0058 결과(조각은 await 하면 바로 실행되므로 동기로 만든다) */
export const homeCol = (tx: Tx, ok: boolean, term: number | undefined) => (ok && term != null
  ? tx`(select case when h.term_id is null then e.homeroom_staff_id else h.staff_id end::text from (select 1) one
        left join class.term_student_homerooms h on h.term_id = ${term} and h.student_id = e.student_id)`
  : tx`e.homeroom_staff_id::text`);
/** 읽기 칸(표 이름 줄임 k = class.classes): 그 학기 반 담임 */
export const classHomeCol = (tx: Tx, ok: boolean, term: number) => (ok
  ? tx`(select case when h.term_id is null then k.homeroom_staff_id else h.staff_id end::text from (select 1) one
        left join class.term_class_homerooms h on h.term_id = ${term} and h.class_id = k.id)`
  : tx`k.homeroom_staff_id::text`);

/** 저장하기 앞서 읽기 — 수강 줄을 잠근 뒤에 부른다. base = 과정에 적힌 담임 */
export async function kidHome(tx: Tx, term: number, student: string, base: string | null): Promise<string | null> {
  const [h] = await tx`select staff_id::text as staff_id from class.term_student_homerooms where term_id = ${term} and student_id = ${student}`;
  return h ? (h.staff_id ?? null) as string | null : base;
}
export async function putKidHome(tx: Tx, term: number, student: string, staff: string | null, email: string): Promise<void> {
  await tx`insert into class.term_student_homerooms (term_id, student_id, staff_id, updated_by) values (${term}, ${student}, ${staff}, ${email})
           on conflict (term_id, student_id) do update set staff_id = excluded.staff_id, updated_at = now(), updated_by = excluded.updated_by`;
}
/** 저장하기 앞서 읽기 — 반 줄을 잠근 뒤에 부른다 */
export async function classHome(tx: Tx, term: number, cls: number): Promise<string | null> {
  const [r] = await tx`select ${classHomeCol(tx, true, term)} as staff_id from class.classes k where k.id = ${cls}`;
  return (r?.staff_id ?? null) as string | null;
}
export async function putClassHome(tx: Tx, term: number, cls: number, staff: string | null, email: string): Promise<void> {
  await tx`insert into class.term_class_homerooms (term_id, class_id, staff_id, updated_by) values (${term}, ${cls}, ${staff}, ${email})
           on conflict (term_id, class_id) do update set staff_id = excluded.staff_id, updated_at = now(), updated_by = excluded.updated_by`;
}
/** 반 담임을 고친 기록 한 줄(그때 이름 · 어느 학기인지) */
export async function homeChange(tx: Tx, course: number, cls: number, name: string, h: { term: number; from: string | null; to: string | null }): Promise<Change> {
  const [t] = await tx`select name from class.terms where id = ${h.term}`;
  return { course_id: course, term_id: h.term, target: "class", kind: "edit", field: "homeroom_staff_id", ref_id: cls, label: `${name} · ${String(t?.name ?? "")}`,
    before: await refName(tx, "staff", h.from), after: await refName(tx, "staff", h.to) };
}
