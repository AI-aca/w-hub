// 시간표(요일 틀·날짜별 회차)의 바뀐 내역용 사진 찍기와 비교 — 줄 저장(areas/class/timetable.ts)과 칸 저장(areas/class/cells.ts)이 같이 쓴다.
// 칸 값은 그때 이름과 함께 남긴다: 과목·강사 = {id, name}, 메모 = 글. 칸이 생기면 kind add(이후 = 칸 전체), 없어지면 delete(이전 = 칸 전체).
import type { Tx } from "./db.ts";
import { resendOf, sameAsSent } from "./resend.ts";
import { sentGone } from "./class_mine.ts";
import { fail } from "./util.ts";
import { type Change, diffs, mustOwn, refName, same } from "./class_change.ts";
import { splitOn } from "./class_sci.ts";

export type Ref = { id: number | string; name: string } | null;
export interface CellSnap { class_id: number; cls: string; subject_id: Ref; staff_id: Ref; note: string }
export const CELL_FIELDS = ["subject_id", "staff_id", "note"];

/** 요일 틀 한 줄(slot) 또는 회차 한 줄(session)의 반 칸들(반 번호 → 칸) */
export async function cellsSnap(tx: Tx, kind: "slot" | "session", id: number): Promise<Map<number, CellSnap>> {
  const rows = kind === "slot"
    ? await tx`select c.class_id::int as class_id, k.name as cls, c.subject_id::int as sid, b.name as sname, c.staff_id::text as fid, f.name as fname, c.note
               from class.slot_cells c join class.classes k on k.id = c.class_id left join class.subjects b on b.id = c.subject_id
               left join org.staff f on f.id = c.staff_id where c.slot_id = ${id}`
    : await tx`select c.class_id::int as class_id, k.name as cls, c.subject_id::int as sid, b.name as sname, c.staff_id::text as fid, f.name as fname, c.note
               from class.session_cells c join class.classes k on k.id = c.class_id left join class.subjects b on b.id = c.subject_id
               left join org.staff f on f.id = c.staff_id where c.session_id = ${id}`;
  return new Map(rows.map((r) => [r.class_id as number, {
    class_id: r.class_id as number, cls: String(r.cls),
    subject_id: r.sid == null ? null : { id: r.sid as number, name: String(r.sname ?? "") },
    staff_id: r.fid == null ? null : { id: String(r.fid), name: String(r.fname ?? "") }, note: String(r.note ?? ""),
  }]));
}
const whole = (c: CellSnap) => ({ subject: c.subject_id, staff: c.staff_id, note: c.note });

/** 반 칸들의 앞뒤를 비교해 기록 줄로: 생김(add) · 없어짐(delete) · 칸마다 고침(edit). base 의 target 은 slot_cell 또는 session_cell */
export function cellChanges(base: Omit<Change, "field" | "before" | "after" | "kind" | "class_id" | "label">, label: string,
  before: Map<number, CellSnap>, after: Map<number, CellSnap>, kind: "edit" | "undo" = "edit"): Change[] {
  const out: Change[] = [];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(id), b = after.get(id), lab = `${label} ${(b ?? a)!.cls}`.trim();
    if (!a) out.push({ ...base, kind: "add", class_id: id, field: "", before: null, after: whole(b!), label: lab });
    else if (!b) out.push({ ...base, kind: "delete", class_id: id, field: "", before: whole(a), after: null, label: lab });
    else out.push(...diffs({ ...base, kind, class_id: id, label: lab }, a as unknown as Record<string, unknown>, b as unknown as Record<string, unknown>, CELL_FIELDS));
  }
  return out;
}

/** 회차 줄(칸 말고) 사진: 날짜·시간·구분·주차 이름·메모·중요·평가 회차 */
export const SESSION_FIELDS = ["on_date", "start_t", "end_t", "kind", "week_label", "note", "important", "mock"];
/** 새 회차 저장의 다시 보내기(항목 128): 같은 열쇠면 또 만들지 않는다(again). 답을 못 받고 값을 고쳐 보냈으면 앞서 들어간 회차 번호(id)를 돌려줘 그 회차를 고치게 한다 —
 *  그사이 바뀐 회차면 409(sameAsSent). 처음 것이 그사이 지워졌으면 되살리지 않고 알린다(sentGone) */
export async function sentSession(tx: Tx, ws: string, termId: number, body: Record<string, unknown>, by: string) {
  const rs = await resendOf(tx, ws, "sessionSave", body.client_key, by, body.was_keys);
  const [old] = rs.had ? await tx`select id::int as id, ver from class.sessions where id = ${Number(rs.had)} and term_id = ${termId} for update` : [];
  if (old && rs.fix) sameAsSent(old.ver, rs);
  if (!old && rs.had) sentGone(rs, (await tx`select 1 from class.sessions where id = ${Number(rs.had)}`).length);
  return { again: !!old && !rs.fix, id: old ? old.id as number : null, keep: (id: number) => rs.keep(id, old ? Number(old.ver) + 1 : 1) };
}
export async function sessionRow(tx: Tx, id: number): Promise<Record<string, unknown> | null> {
  const [s] = await tx`select on_date::text as on_date, start_t, end_t, kind, week_label, note, important, mock from class.sessions where id = ${id}`;
  return s ?? null;
}
export const sessionLabel = (s: Record<string, unknown> | null) => (s ? `${s.on_date} ${s.start_t ?? ""}`.trim() : "");
export const SLOT_FIELDS = ["weekday", "start_t", "end_t"];
export async function slotRow(tx: Tx, id: number): Promise<Record<string, unknown> | null> {
  const [s] = await tx`select weekday, start_t, end_t from class.slots where id = ${id}`;
  return s ?? null;
}
const WD = ["일", "월", "화", "수", "목", "금", "토"];
export const slotLabel = (s: Record<string, unknown> | null) => (s ? `${WD[Number(s.weekday)] ?? ""} ${s.start_t ?? ""}`.trim() : "");

// ---- 설정(과정·학기·과목·반) 한 항목 — classMeta 와 같은 모양 ----
export type SetupKind = "course" | "term" | "subject" | "class";
export const SETUP_FIELDS: Record<SetupKind, string[]> = {
  course: ["name", "school_year", "split_sci", "sort", "active"], term: ["name", "starts_on", "ends_on", "sort"],
  subject: ["name", "category", "emoji", "sort", "active"], class: ["name", "short", "sort", "active", "homeroom_staff_id", "cap", "rank_grp"],
};
export async function setupRow(tx: Tx, kind: SetupKind, id: number): Promise<Record<string, unknown> | null> {
  const split = kind === "course" && await splitOn(tx, id); // 켠 과정에만 싣는다(꺼진 과정의 줄은 0060 전과 같게)
  const [r] = kind === "course" ? await tx`select id::int as id, name, (to_jsonb(c) ->> 'school_year')::int as school_year, sort, active from class.courses c where id = ${id}`
    : kind === "term" ? await tx`select id::int as id, course_id::int as course_id, name, starts_on::text as starts_on, ends_on::text as ends_on, sort from class.terms where id = ${id}`
    : kind === "subject" ? await tx`select id::int as id, course_id::int as course_id, name, category, emoji, sort, active from class.subjects where id = ${id}`
    : await tx`select id::int as id, course_id::int as course_id, name, short, sort, active, homeroom_staff_id, cap::int as cap, rank_grp from class.classes where id = ${id}`;
  return r ? { ...r, ...(split ? { split_sci: true } : {}) } : null;
}
/** 바뀐 내역용: 담임은 {id, name}(그때 이름) */
export async function setupSnap(tx: Tx, kind: SetupKind, id: number): Promise<Record<string, unknown> | null> {
  const r = await setupRow(tx, kind, id);
  if (r && kind === "class") r.homeroom_staff_id = await refName(tx, "staff", r.homeroom_staff_id);
  return r;
}
/** 수강 중(휴회 포함 — 휴회 학생도 그 반 명단에 남는다) 학생이 있는 반은 숨기지도 지우지도 않는다(학생이 보이지 않는 반에 남지 않게). 먼저 반편성에서 옮긴다. */
export async function noActiveStudents(tx: Tx, id: number): Promise<void> {
  // 과학 반이 이 반인 학생도 센다(0060 — 켠 과정에서만)
  const [k] = await tx`select course_id::int as c from class.classes where id = ${id}`, split = !!k && await splitOn(tx, k.c);
  const [r] = await tx`select count(*)::int as n from class.enrollments where (class_id = ${id}${split ? tx` or sci_class_id = ${id}` : tx``}) and status in ('active', 'paused')`;
  if (r.n > 0) fail(`이 반에 수강 중인 학생 ${r.n}명이 있습니다. 학생·반편성에서 먼저 다른 반으로 옮기세요.`, 400, "class_has_students");
}
/** 과학 반이 다른 학생이 있으면 '따로 둔다'를 끄지 못한다(값이 보이지 않은 채 남지 않게 — 총괄 결정 12-31) */
export async function noSciStudents(tx: Tx, courseId: number): Promise<void> {
  const [r] = await tx`select count(*)::int as n from class.enrollments where course_id = ${courseId} and sci_class_id is not null and status in ('active', 'paused')`;
  if (r.n > 0) fail(`과학 반이 다른 학생 ${r.n}명이 있어 끌 수 없습니다. 학생·반편성에서 과학 반을 먼저 비우세요.`, 400, "sci_students");
}
export { same };

/** 회차의 주 이름이 통째로 바뀌었으면(옛 이름의 회차가 하나도 안 남고, 새 이름을 쓰던 다른 회차도 없음) 그 주를 고른 리포트도 새 이름으로. 이미 있던 다른 주로 옮긴 것은 따라가지 않는다.
 *  changed = 이번에 이름이 바뀐 회차. 주 이름 = 평가와 같은 규칙(weeksOf: 주차 이름, 비었으면 날짜) */
export async function followWeek(tx: Tx, termId: number, was: string, now: string, changed: number[]): Promise<void> {
  if (was === now) return;
  const [x] = await tx`select 1 from class.sessions where term_id = ${termId} and kind = 'class' and (coalesce(nullif(btrim(week_label), ''), on_date::text) = ${was}
    or (coalesce(nullif(btrim(week_label), ''), on_date::text) = ${now} and not (id = any(${changed}::bigint[])))) limit 1`;
  if (x) return;
  await tx`update class.report_sets set from_week = ${now} where from_term_id = ${termId} and from_week = ${was}`;
  await tx`update class.report_sets set to_week = ${now} where term_id = ${termId} and to_week = ${was}`;
}
/** 회차가 드는 주의 이름 */
export const weekKey = (label: unknown, on: unknown): string => String(label ?? "").trim() || String(on ?? "");
/** 저장할 반 칸 하나 */
export type Cell = { class_id: number; subject_id: number | null; staff_id: string | null; note: string };
/** 줄 전체 저장의 담당 강사 확인(칸 저장 cells.ts cellSave 와 같은 규칙): 달라지는 칸은 지금 자기가 맡은 칸이어야 하고, 남에게 넘기지 못한다.
 *  새로 생기는 칸도 막는다(자기 이름을 넣어 맡은 반을 늘리지 못하게). 그대로인 남의 칸은 같이 보내도 된다. 담당 강사가 아니면(teacherScope null) 보지 않는다 */
export function mustOwnCells(staff: string, was: Map<number, CellSnap>, next: Cell[]): void {
  const now = new Map(next.map((c) => [c.class_id, c]));
  for (const id of new Set([...was.keys(), ...now.keys()])) {
    const a = was.get(id) as unknown as Record<string, unknown> | undefined, b = now.get(id) as unknown as Record<string, unknown> | undefined;
    if (a && b && CELL_FIELDS.every((k) => same(a[k], b[k]))) continue;
    mustOwn(was.get(id)?.staff_id?.id === staff && (!b || b.staff_id === staff));
  }
}
