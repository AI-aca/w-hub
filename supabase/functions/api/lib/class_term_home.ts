// 실전특강 담임을 학기마다(0057 · 원장님 12-30 "학기마다 강사가 바뀔 수 있다"): 반 담임(class.term_class_homerooms) · 학생별 담임(class.term_student_homerooms).
//   읽기: 그 학기에 적은 담임 → 없으면 앞선 학기 가운데 가장 가까운 학기에 적은 담임(이어받음) → 앞 어디에도 없으면 과정에 적힌 담임(class.classes · class.enrollments 의 homeroom_staff_id).
//     뒤 학기의 담임을 앞 학기로 끌어오지 않는다(총괄 결정 12-30). 줄은 있고 선생님이 비면 '담임 없음'으로 적은 것 — 그것도 이어받는다.
//     학기의 앞뒤 = 시작일, 같으면 순서(sort), 그다음 만든 차례. 시작일이 없는 학기는 맨 뒤로 본다(화면 web class/state.ts termBefore 와 같음).
//   쓰기: 화면이 고른 학기를 보내면 그 학기 줄에만. 과정에 적힌 담임은 바꾸거나 지우지 않는다 — 손대지 않은 다른 학기가 계속 그 값을 보인다.
//     그 학기에서 고른 담임은 이어받던 분과 같아도 그 학기 줄로 적는다 — 적지 않으면 나중에 앞 학기를 고칠 때 말없이 따라 바뀐다. 처음 적은 것을 되돌리면 줄을 지워 다시 이어받는다.
//   학기를 보내지 않거나(옛 화면 · 학기가 없는 과정) 0057 이 아직 없는 DB 면 전처럼 과정의 담임을 읽고 쓴다.
import type { Tx } from "./db.ts";
import { type Change, refName } from "./class_change.ts";

/** 0057 표 둘이 있는가(배포 순서가 어긋나도 지금 화면이 멈추지 않게 — class_homeroom.ts ready0044 와 같은 방법). 한 번 있으면 기억한다 */
let has0057 = false;
export async function ready0057(tx: Tx): Promise<boolean> {
  if (!has0057) has0057 = (await tx`select to_regclass('class.term_class_homerooms') is not null and to_regclass('class.term_student_homerooms') is not null as ok`)[0].ok === true;
  return has0057;
}
/** 담임을 적을 학기. null = 과정의 담임을 읽고 쓴다 */
export const homeTermOf = async (tx: Tx, term: number | undefined): Promise<number | null> => (term != null && await ready0057(tx) ? term : null);

const KEY = { c: "term_class_homerooms", s: "term_student_homerooms" } as const;
/** 이 학기에서 보이는 담임: h = 이 학기나 앞선 학기에 적은 줄 가운데 가장 가까운 것, 없으면 base(과정에 적힌 담임). who = 반 · 학생을 고르는 조건 */
const heir = (tx: Tx, k: keyof typeof KEY, term: number | ReturnType<Tx>, who: ReturnType<Tx>, base: ReturnType<Tx>) => tx`nullif(coalesce((
    select coalesce(h.staff_id::text, '') from class.terms nt join class.terms ot on ot.course_id = nt.course_id
      and (coalesce(ot.starts_on, 'infinity'::date), ot.sort, ot.id) <= (coalesce(nt.starts_on, 'infinity'::date), nt.sort, nt.id)
    join ${tx(`class.${KEY[k]}`)} h on h.term_id = ot.id and ${who}
    where nt.id = ${term} order by coalesce(ot.starts_on, 'infinity'::date) desc, ot.sort desc, ot.id desc limit 1), ${base}), '')`;
/** 읽기 칸(표 이름 줄임 e = class.enrollments): 그 학기 학생별 담임. ok = ready0057 결과(조각은 await 하면 바로 실행되므로 동기로 만든다) */
export const homeCol = (tx: Tx, ok: boolean, term: number | undefined) => (ok && term != null
  ? heir(tx, "s", term, tx`h.student_id = e.student_id`, tx`e.homeroom_staff_id::text`) : tx`e.homeroom_staff_id::text`);
/** 읽기 칸(표 이름 줄임 k = class.classes): 그 학기 반 담임 */
export const classHomeCol = (tx: Tx, ok: boolean, term: number) => (ok
  ? heir(tx, "c", term, tx`h.class_id = k.id`, tx`k.homeroom_staff_id::text`) : tx`k.homeroom_staff_id::text`);

/** 저장하기 앞서 읽기 — 수강 줄을 잠근 뒤에 부른다. base = 과정에 적힌 담임 */
export async function kidHome(tx: Tx, term: number, student: string, base: string | null): Promise<string | null> {
  const [r] = await tx`select ${heir(tx, "s", term, tx`h.student_id = ${student}`, tx`${base}::text`)} as staff_id`;
  return (r?.staff_id ?? null) as string | null;
}
export async function putKidHome(tx: Tx, term: number, student: string, staff: string | null, email: string): Promise<void> {
  await tx`insert into class.term_student_homerooms (term_id, student_id, staff_id, updated_by) values (${term}, ${student}, ${staff}, ${email})
           on conflict (term_id, student_id) do update set staff_id = excluded.staff_id, updated_at = now(), updated_by = excluded.updated_by`;
}
/** 이 학기에 담임을 따로 적은 학생 */
export async function ownKids(tx: Tx, term: number, students: string[]): Promise<Set<string>> {
  return new Set((await tx`select student_id::text as id from class.term_student_homerooms where term_id = ${term} and student_id = any(${students}::uuid[])`).map((r) => r.id as string));
}
/** 이 학기에 적은 줄을 지워 다시 이어받게(처음 적은 것을 되돌릴 때) */
export async function dropKidHome(tx: Tx, term: number, student: string): Promise<void> {
  await tx`delete from class.term_student_homerooms where term_id = ${term} and student_id = ${student}`;
}
/** 여러 (학기, 학생)의 지금 담임 — 되돌리기 판정(class_undo.ts). 열쇠 '학기:학생' */
export async function kidHomes(tx: Tx, at: { term: number; student: string }[]): Promise<Map<string, string | null>> {
  if (!at.length || !(await ready0057(tx))) return new Map();
  return new Map((await tx`select u.t::int as t, u.st::text as st, ${heir(tx, "s", tx`u.t`, tx`h.student_id = u.st`, tx`e.homeroom_staff_id::text`)} as staff
    from unnest(${at.map((x) => x.term)}::bigint[], ${at.map((x) => x.student)}::uuid[]) as u(t, st) join class.terms ut on ut.id = u.t
    left join class.enrollments e on e.course_id = ut.course_id and e.student_id = u.st`).map((r) => [`${r.t}:${r.st}`, (r.staff ?? null) as string | null]));
}
/** 읽기 칸: 이 학기에 따로 적지 않아 앞 학기 담임을 이어받는 학생인가(앞 학기가 없으면 아님 — 따라 바뀔 것이 없음). ok = ready0057 결과 */
export const inhCol = (tx: Tx, ok: boolean, term: number | undefined) => (ok && term != null ? tx`(not exists (select 1 from class.term_student_homerooms h where h.term_id = ${term} and h.student_id = e.student_id)
    and exists (select 1 from class.terms nt join class.terms ot on ot.course_id = nt.course_id and (coalesce(ot.starts_on, 'infinity'::date), ot.sort, ot.id) < (coalesce(nt.starts_on, 'infinity'::date), nt.sort, nt.id) where nt.id = ${term}))` : tx`false`);

/** 이 학기에 반 담임을 따로 적었는가 */
export const ownClass = async (tx: Tx, term: number, cls: number): Promise<boolean> => (await tx`select 1 from class.term_class_homerooms where term_id = ${term} and class_id = ${cls}`).length > 0;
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
