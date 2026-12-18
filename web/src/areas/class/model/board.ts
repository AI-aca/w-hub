// 실전특강 다시 짜기 — 반편성 화면 상태(짜임 문서 5·6절 · 부록 A6): 날짜별 반 · 반 옮기기 창 값 검사 · 휴회/복귀 창 값 검사 · 새학기 반 나누기. 순수 함수.
//   검사는 서버(areas/class/board.ts classMove·classPause·nextPlace)와 같은 규칙·같은 글 — 창에서 먼저 막고, 서버는 그대로 다시 본다.
//   날짜별 반은 서버 lib/class_on.ts classOn·pausedOn 과 같은 셈(반 바뀜 줄 = 입반·승급·하락·기타·새학기, 휴회·복귀 줄은 휴회 여부만).
import type { MoveReq, NextReq, PauseReq } from "./calls.ts";
import type { BoardClass, BoardNext, BoardNow, BoardRow, Move } from "./types.ts";

const PAUSE = new Set(["휴회", "복귀"]);
const byDate = (a: Move, b: Move) => a.on_date.localeCompare(b.on_date) || a.id - b.id;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const okDate = (d: string) => YMD.test(d) && new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d;

/** 그날의 반(서버 classOn 과 같음). row.class_id = 반편성 표를 받은 날(보통 오늘)의 반 */
export function classAt(row: Pick<BoardRow, "class_id" | "status" | "moves">, date: string): number | null {
  if (row.status === "left") return null;
  const cm = row.moves.filter((m) => !PAUSE.has(m.kind)).sort(byDate);
  if (!cm.length) return row.class_id;
  let cur: number | null = cm[0].from_class;
  for (const m of cm) { if (m.on_date > date) break; cur = m.to_class; }
  return cur;
}
/** 그날 휴회인가(서버 pausedOn 과 같음) */
export function pausedAt(row: Pick<BoardRow, "status" | "moves">, date: string): boolean {
  const pm = row.moves.filter((m) => PAUSE.has(m.kind)).sort(byDate);
  if (!pm.length) return row.status === "paused";
  let p = false;
  for (const m of pm) { if (m.on_date > date) break; p = m.kind === "휴회"; }
  return p;
}

export interface MoveForm { to_class: number | null; on_date: string; kind: string; note: string }
export interface Checked<R> { req: R | null; errors: { field: string; msg: string }[]; from: number | null }

/** 반 옮기기 창. 오류가 하나라도 있으면 req = null. from = 그날의 지금 반(창에 '가반 → 나반'으로 보임) */
export function checkMove(board: BoardNow, courseId: number, row: BoardRow, f: MoveForm): Checked<MoveReq> {
  const errors: { field: string; msg: string }[] = [];
  const bad = (field: string, msg: string) => errors.push({ field, msg });
  const on = f.on_date.trim();
  if (!okDate(on)) bad("on_date", "날짜를 고르세요.");
  if (!["승급", "하락", "기타"].includes(f.kind)) bad("kind", "종류는 승급·하락·기타 중 하나입니다.");
  if (f.note.length > 300) bad("note", "메모는 300자까지입니다.");
  if (row.status === "left") bad("student", "그만둔 학생은 옮길 수 없습니다. 먼저 다시 수강으로 바꾸세요.");
  const to = f.to_class;
  if (to == null) bad("to_class", "옮길 반을 고르세요.");
  const from = okDate(on) ? classAt(row, on) : null;
  if (okDate(on) && row.status !== "left") {
    const later = row.moves.filter((m) => !PAUSE.has(m.kind) && m.on_date > on).sort(byDate);
    if (later.length) bad("on_date", `이 학생은 ${later[0].on_date}에 반이 바뀐 기록이 있습니다. 그 뒤 날짜로 옮기거나 그 기록을 먼저 지우세요.`);
    if (to != null && from === to) bad("to_class", "이미 그 반입니다.");
  }
  const k = board.classes.find((c) => c.id === to);
  if (to != null && !k) bad("to_class", "이 과정의 반이 아닙니다.");
  if (k && !k.active) bad("to_class", "숨긴 반으로는 옮길 수 없습니다.");
  if (k && k.cap != null && okDate(on)) {
    const n = board.rows.filter((r) => r.student.id !== row.student.id && r.status !== "left" && classAt(r, on) === k.id).length;
    if (n >= k.cap) bad("to_class", `${k.name} 정원(${k.cap}명)이 찼습니다.`);
  }
  const req = errors.length ? null : { course_id: courseId, student_id: row.student.id, to_class: to!, on_date: on, kind: f.kind as MoveReq["kind"], note: f.note, from_ver: row.ver };
  return { req, errors, from };
}

/** 휴회·복귀 창 */
export function checkPause(courseId: number, row: BoardRow, f: { paused: boolean; on_date: string; note: string }): Checked<PauseReq> {
  const errors: { field: string; msg: string }[] = [];
  const on = f.on_date.trim();
  if (!okDate(on)) errors.push({ field: "on_date", msg: "날짜를 고르세요." });
  if (f.note.length > 300) errors.push({ field: "note", msg: "메모는 300자까지입니다." });
  if (row.status === "left") errors.push({ field: "student", msg: "그만둔 학생입니다." });
  else if (okDate(on) && pausedAt(row, on) === f.paused) errors.push({ field: "on_date", msg: f.paused ? "그날 이미 휴회입니다." : "그날 휴회가 아닙니다." });
  const req = errors.length ? null : { course_id: courseId, student_id: row.student.id, paused: f.paused, on_date: on, note: f.note, from_ver: row.ver };
  return { req, errors, from: okDate(on) ? classAt(row, on) : null };
}

/** 반 칸 머리 'W1 · 12명 / 정원 20'과 넘침 */
export function classHead(c: Pick<BoardClass, "name" | "cap" | "count">): { text: string; over: boolean } {
  return { text: `${c.name} · ${c.count}명${c.cap != null ? ` / 정원 ${c.cap}` : ""}`, over: c.cap != null && c.count > c.cap };
}
/** 반 칸마다 학생(그날 기준, 그만둠 뺌). 반 없는 학생은 열쇠 0 */
export function byClass(board: BoardNow, date: string): Map<number, BoardRow[]> {
  const out = new Map<number, BoardRow[]>(board.classes.map((c) => [c.id, []]));
  for (const r of board.rows.filter((x) => x.status !== "left")) {
    const k = classAt(r, date) ?? 0;
    out.set(k, [...(out.get(k) ?? []), r]);
  }
  return out;
}
/** 반 이력 한 줄 글: '2026-10-04 승급 가반 → 나반 · 메모 (이름)' */
export function moveText(m: Move, nameOf: (id: number | null) => string): string {
  const what = PAUSE.has(m.kind) ? m.kind : `${m.kind} ${nameOf(m.from_class) || "없음"} → ${nameOf(m.to_class) || "없음"}`;
  return `${m.on_date} ${what}${m.note ? ` · ${m.note}` : ""}${m.by ? ` (${m.by})` : ""}`;
}

// ── 새학기 반 나누기
/** 처음 배정(받은 next_class) — 화면은 이 표를 고쳐 가며 nextCheck 로 본다 */
export const nextStart = (b: BoardNext): Map<string, number | null> => new Map(b.rows.map((r) => [r.student.id, r.next_class]));

/** 지금 배정(want)으로: 반마다 인원(다른 과정에서 이미 그 반인 학생 포함) · 정원 넘침 · 바뀐 학생 · 보낼 요청(지문 from 은 서버 nextPlace 와 같은 셈) */
export function nextCheck(b: BoardNext, want: Map<string, number | null>, ids: { course_id: number; next_course_id: number; next_term_id: number | null }) {
  const was = new Map(b.rows.map((r) => [r.student.id, r.next_class]));
  const changed = b.rows.map((r) => r.student.id).filter((s) => want.has(s) && want.get(s) !== was.get(s));
  const counts = new Map(b.target.classes.map((c) => {
    const before = b.rows.filter((r) => r.next_class === c.id).length, after = b.rows.filter((r) => (want.has(r.student.id) ? want.get(r.student.id) : r.next_class) === c.id).length;
    return [c.id, c.count - before + after];
  }));
  const over = b.target.classes.filter((c) => c.cap != null && counts.get(c.id)! > c.cap).map((c) => ({ id: c.id, msg: `${c.name} 정원(${c.cap}명)을 넘습니다(${counts.get(c.id)}명).` }));
  const unknown = [...want.keys()].filter((s) => !was.has(s));
  const rows = changed.map((s) => ({ student_id: s, class_id: want.get(s) ?? null }));
  const from = JSON.stringify([...changed].sort().map((s) => [s, was.get(s) ?? null]));
  const errors = [...over.map((o) => o.msg), ...(unknown.length ? ["이 과정의 수강생이 아닌 학생이 있습니다."] : [])];
  const req: NextReq | null = errors.length || !rows.length ? null : { ...ids, rows, from };
  return { counts, over, changed, errors, req };
}
