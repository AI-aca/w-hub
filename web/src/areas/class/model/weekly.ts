// 실전특강 다시 짜기 — 주간 기록 화면 상태(짜임 문서 1절 · 부록 A1~A3): 칸 값 검사 · 칸 열쇠 · 저장 요청 · 줄 잠금/흐림 · 입력 현황 표. 순수 함수.
//   칸 값 검사는 서버(areas/weekly/actions.ts clean · week.ts reviewSave)와 같은 규칙 — 틀린 값은 보내지 않고 그 자리에서 까닭을 보인다.
import type { Req } from "./cells.ts";
import type { ReviewReq } from "./calls.ts";
import type { ItemGrid, ItemRow, RecField, RecValue, ReviewGrid, ReviewState, SheetRow, StatusCell, WeekSheet, WeekStatus } from "./types.ts";

/** act_g(A·B·C 등급, 짜임 문서 D1) 칸 이름 — 화면 기준(docs/화면_기준.md 금지 낱말)에 걸리지 않는 이름을 총괄 결정 전까지 한 곳에만 둔다 */
export const ACT_LABEL = "발표 등급";
export const REC_LABEL: Record<RecField, string> = { att: "출결", book: "교재 미지참", beh: "태도 지적", nt: "노트 미흡", hw: "과제", act_g: ACT_LABEL };
export const REC_FIELDS: RecField[] = ["att", "book", "beh", "hw", "act_g", "nt"];

export type Parsed<V> = { value: V } | { msg: string };

/** 칸에 넣은 글 → 보낼 값. 빈 칸은 null(출석·지참·지적 없음) */
export function parseRec(f: RecField, raw: string | boolean | null): Parsed<RecValue> {
  if (f === "book") return { value: raw === true || raw === "1" ? true : raw === false || raw === "0" ? false : null }; // 체크 칸: 켬 = 미지참
  const s = String(raw ?? "").trim();
  if (s === "") return { value: null };
  if (f === "att") {
    const v = ({ 출: "출석", 지: "지각", 결: "결석" } as Record<string, string>)[s] ?? s;
    return ["출석", "지각", "결석"].includes(v) ? { value: v } : { msg: "출결은 출석·지각·결석 중 하나입니다." };
  }
  if (f === "hw" || f === "act_g") {
    const v = s.toUpperCase(), ok = f === "hw" ? ["A", "B", "C", "D"] : ["A", "B", "C"];
    return ok.includes(v) ? { value: v } : { msg: f === "hw" ? "과제는 A~D 입니다." : `${ACT_LABEL}은 A~C 입니다.` };
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return { msg: "0 이상의 숫자를 넣으세요." };
  if (f === "beh" && n > 1) return { msg: "태도 지적은 한 주 한 과목 1회까지입니다(0 또는 1)." };
  if (!Number.isInteger(n) || n > 50) return { msg: "횟수는 0~50 입니다." };
  return { value: n };
}

export interface ReviewVal { score: number | null; state: ReviewState }
/** 복습 테스트 칸 글 → 값. 숫자 = 점수(0~100, 소수 한 자리), '미응시'·'미' = 미응시, '빼기'·'-' = 셈에서 뺌, 빈 칸 = 점수 없음 */
export function parseReview(raw: string): Parsed<ReviewVal> {
  const s = raw.trim();
  if (s === "") return { value: { score: null, state: "응시" } };
  if (s === "미응시" || s === "미") return { value: { score: null, state: "미응시" } };
  if (s === "빼기" || s === "-") return { value: { score: null, state: "빼기" } };
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 100) return { msg: "점수는 0~100 입니다." };
  return { value: { score: Math.round(n * 10) / 10, state: "응시" } };
}
export const reviewText = (v: ReviewVal): string => (v.state === "응시" ? (v.score == null ? "" : String(v.score)) : v.state);

// ── 이번 주(A1)
export const recKey = (studentId: string, f: RecField): string => `${studentId}|${f}`;
const splitKey = (k: string) => { const i = k.lastIndexOf("|"); return [k.slice(0, i), k.slice(i + 1)] as const; };

/** 장부(CellBook)에 넣을 칸들 */
export function sheetEntries(sh: WeekSheet): [string, RecValue, number][] {
  return sh.rows.flatMap((r) => REC_FIELDS.map((f) => [recKey(r.student.id, f), r[f], r.ver] as [string, RecValue, number]));
}
/** 장부 요청 → recordSave 보낼 값. 그 주 수업 칸이 없으면 null */
export function recordBody(sh: WeekSheet, q: Req<RecValue>) {
  if (!sh.cell) return null;
  const [student_id, field] = splitKey(q.key);
  return { session_id: sh.cell.session_id, class_id: sh.cell.class_id, student_id, field: field as RecField, value: q.value, from: q.from };
}

export interface RowLook { lock: "" | "read_only" | "no_class" | "moved_out"; dim: boolean; tag: string }
/** 줄 모양: 잠금 까닭 · 흐림(휴회 · 다른 반으로 옮긴 학생) · 이름 옆 짧은 표 */
export function rowLook(sh: WeekSheet, r: SheetRow): RowLook {
  const lock = !sh.cell ? "no_class" : !sh.can_edit ? "read_only" : !r.member ? "moved_out" : "";
  const tag = !r.member ? "다른 반" : r.paused ? "휴회" : r.from_week != null ? `${r.from_week}주차부터` : "";
  return { lock, dim: r.paused || !r.member, tag };
}
/** 줄 차례: 이 반 학생(이름순) 먼저, 그 뒤 옮겨 간 학생(기록만 남은 줄) */
export function sheetRows(sh: WeekSheet): SheetRow[] {
  const by = (a: SheetRow, b: SheetRow) => a.student.name.localeCompare(b.student.name, "ko") || a.student.name_no - b.student.name_no;
  return [...sh.rows.filter((r) => r.member).sort(by), ...sh.rows.filter((r) => !r.member).sort(by)];
}
/** 이번 주 머리 칩 '이번 주 n/m명' */
export const fillText = (sh: WeekSheet): string => `이번 주 ${sh.fill.done}/${sh.fill.total}명`;

// ── 항목별(A2)
export const itemKey = (studentId: string, sessionId: number): string => `${studentId}|${sessionId}`;
export function itemEntries(g: ItemGrid): [string, RecValue, number][] {
  return g.rows.flatMap((r) => g.cols.flatMap((c, i) => (c.session_id == null ? [] : [[itemKey(r.student.id, c.session_id), r.values[i], r.vers[i]] as [string, RecValue, number]])));
}
/** 칸 잠금: 그 주 이 반 이 과목 수업 없음 · 그 주엔 이 반이 아님. 흐림: 휴회 */
export function itemLook(g: ItemGrid, r: ItemRow, i: number): { lock: "" | "no_class" | "not_member"; dim: boolean } {
  return { lock: g.cols[i].session_id == null ? "no_class" : !r.member[i] ? "not_member" : "", dim: r.paused[i] };
}
export function itemBody(g: ItemGrid, classId: number, q: Req<RecValue>) {
  const [student_id, sid] = splitKey(q.key);
  return { session_id: Number(sid), class_id: classId, student_id, field: g.item as RecField, value: q.value, from: q.from };
}

// ── 복습 테스트
export const reviewKey = (studentId: string, no: number): string => `${studentId}|${no}`;
export function reviewEntries(g: ReviewGrid): [string, ReviewVal, number][] {
  return g.rows.flatMap((r) => g.cols.map((c, i) => [reviewKey(r.student.id, c.no), { score: r.values[i], state: r.states[i] }, r.vers[i]] as [string, ReviewVal, number]));
}
/** 이번 주 장부: 그 수업 칸이 본 날인 차수만 온다(없는 학생은 빈 값) */
export function sheetReviewEntries(sh: WeekSheet): [string, ReviewVal, number][] {
  return sh.review.flatMap((x) => sh.rows.map((r) => {
    const c = x.rows.find((y) => y.student_id === r.student.id);
    return [reviewKey(r.student.id, x.no), { score: c?.score ?? null, state: c?.state ?? "응시" }, c?.ver ?? 0] as [string, ReviewVal, number];
  }));
}
export function reviewBody(sel: { term_id: number; subject_id: number; class_id?: number; session_id?: number | null }, q: Req<ReviewVal>): ReviewReq {
  const [student_id, no] = splitKey(q.key);
  return { ...sel, student_id, no: Number(no), score: q.value.score, state: q.value.state, from: { score: q.from.score, state: q.from.state } };
}

// ── 입력 현황(A3)
export interface StatusCol { class_id: number; subject_id: number; staff_id: string | null; mine: boolean }
/** 줄 = 주차, 칸 = 반 × 과목. 칸 값 'n/m', 그 주 수업이 없으면 null. mineOnly = 내 칸만 */
export function statusTable(st: WeekStatus, mineOnly: boolean) {
  const cols: StatusCol[] = st.cols.map((c) => ({ ...c, mine: st.me_staff != null && c.staff_id === st.me_staff })).filter((c) => !mineOnly || c.mine);
  const at = new Map<string, StatusCell[]>();
  for (const c of st.cells) { const k = `${c.week_id}:${c.class_id}:${c.subject_id}`; at.set(k, [...(at.get(k) ?? []), c]); }
  const rows = st.weeks.map((w) => ({ week: w, cells: cols.map((c) => {
    const xs = at.get(`${w.id}:${c.class_id}:${c.subject_id}`);
    if (!xs) return null;
    const done = xs.reduce((s, x) => s + x.done, 0), total = xs.reduce((s, x) => s + x.total, 0);
    return { done, total, text: `${done}/${total}`, full: done >= total, session_id: xs[0].session_id };
  }) }));
  return { cols, rows };
}
/** 반·과목 고르기 단추 옆 '이번 주 n/m' — 열쇠 'class_id:subject_id' */
export function weekChips(st: WeekStatus, weekId: number): Map<string, string> {
  const out = new Map<string, { d: number; t: number }>();
  for (const c of st.cells.filter((x) => x.week_id === weekId)) {
    const k = `${c.class_id}:${c.subject_id}`, o = out.get(k) ?? { d: 0, t: 0 };
    out.set(k, { d: o.d + c.done, t: o.t + c.total });
  }
  return new Map([...out].map(([k, v]) => [k, `${v.d}/${v.t}`]));
}
/** 내가 맡은 반·과목(기본 고르기용, pick.ts fixPick 의 mine) */
export const mineOf = (st: WeekStatus) => st.cols.filter((c) => st.me_staff != null && c.staff_id === st.me_staff).map((c) => ({ class_id: c.class_id, subject_id: c.subject_id }));
