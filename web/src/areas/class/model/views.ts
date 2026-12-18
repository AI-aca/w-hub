// 실전특강 다시 짜기 — 시간표(간략·상세)·진도 화면 상태(짜임 문서 2·9절 · 부록 A4·A5): 머리 글 · 칸 글 · 달 고르기 · 진도 칸 열쇠와 저장 요청. 순수 함수.
import type { Req } from "./cells.ts";
import type { BriefPeriod, BriefRow, DetailRow, PlanCell, PlanGrid, TimetableBrief, TimetableDetail } from "./types.ts";

export const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const hm = (t: string) => t.slice(0, 5);

// ── 시간표 간략
/** 기간 머리: '1~4주차 · 휴강 2' / '5주차' / 주차 없는 기간은 '10-04 주부터' */
export function periodTitle(p: BriefPeriod): string {
  const [a, b] = p.weeks;
  const span = a == null ? `${p.from.slice(5)} 주부터` : b == null || a === b ? `${a}주차` : `${a}~${b}주차`;
  return p.holidays ? `${span} · 휴강 ${p.holidays}` : span;
}
export const slotText = (r: Pick<BriefRow, "dow" | "start_t" | "end_t">): string => `${DOW[r.dow]} ${hm(r.start_t)}~${hm(r.end_t)}`;
/** 반 칸: '대수 · 강사' / 과목만 / 빈 칸 */
export const briefCell = (c: { subject: string | null; staff: string | null }): string => [c.subject, c.staff].filter(Boolean).join(" · ");
/** 머리 띠 '할 일': 시험 n회 · 휴강 n일 · 강사 빈 칸 n */
export function todoText(t: TimetableBrief["todo"]): string[] {
  const out: string[] = [];
  if (t.exams.length) out.push(`시험 ${t.exams.map((e) => `${e.round_no}회 ${e.on_date.slice(5)}`).join(", ")}`);
  if (t.holidays.length) out.push(`휴강 ${t.holidays.length}일`);
  if (t.no_staff) out.push(`강사 빈 칸 ${t.no_staff}`);
  return out;
}

// ── 시간표 상세
/** 달 고르기 목록(YYYY-MM, 차례대로) */
export const months = (d: TimetableDetail): string[] => [...new Set(d.rows.map((r) => r.on_date.slice(0, 7)))].sort();
/** 그 달을 고르기 전 기본: 오늘이 든 달, 없으면 오늘 뒤 첫 달, 없으면 마지막 달 */
export function monthFor(list: string[], today: string): string | null {
  const m = today.slice(0, 7);
  return list.includes(m) ? m : list.find((x) => x > m) ?? list.at(-1) ?? null;
}
/** 줄 머리: '10-04 (일) 18:00~20:00 · 6주차' + 시험·휴강 표 */
export function detailHead(r: DetailRow): string {
  const tags = [r.week?.label, r.exam ? `${r.exam.round_no}회 시험` : "", r.kind === "holiday" ? `휴강${r.note ? ` · ${r.note}` : ""}` : ""].filter(Boolean);
  return `${r.on_date.slice(5)} (${DOW[r.dow]}) ${hm(r.start_t)}~${hm(r.end_t)}${tags.length ? ` · ${tags.join(" · ")}` : ""}`;
}
/** 반 칸 글: '대수 3차 · 강사' (휴강 줄은 빈 칸) */
export function detailCell(d: TimetableDetail, r: DetailRow, classId: number): string {
  const c = r.cells.find((x) => x.class_id === classId);
  if (!c || r.kind === "holiday") return "";
  const sub = c.subject_id == null ? "" : `${d.subjects.find((s) => s.id === c.subject_id)?.name ?? ""}${c.nth != null ? ` ${c.nth}차` : ""}`;
  const stf = c.staff_id == null ? "" : d.staff.find((s) => s.id === c.staff_id)?.name ?? "";
  return [sub, stf].filter(Boolean).join(" · ");
}

// ── 진도
/** 진도 칸 열쇠: 주차 · 반 · 과목 · 칸(content 진도 글 / important 중요) */
export type PlanField = "content" | "important";
export const planKey = (weekId: number, classId: number, subjectId: number, f: PlanField): string => `${weekId}|${classId}|${subjectId}|${f}`;
/** 열 하나의 반·과목: 견주기는 열 = 반(과목은 고른 것), 내 반은 열 = 과목(반은 고른 것) */
export function colPair(g: PlanGrid, col: PlanGrid["cols"][number], sel: { class_id?: number; subject_id?: number }): { class_id: number; subject_id: number } {
  return g.view === "compare" ? { class_id: col.class_id!, subject_id: sel.subject_id! } : { class_id: sel.class_id!, subject_id: col.subject_id! };
}
export function planCell(g: PlanGrid, weekId: number, p: { class_id: number; subject_id: number }): PlanCell | null {
  return g.cells.find((c) => c.week_id === weekId && c.class_id === p.class_id && c.subject_id === p.subject_id) ?? null;
}
/** 장부 두 개에 넣을 칸들(글 · 중요). 줄이 없는 칸은 빈 글·중요 아님, ver 0 */
export function planEntries(g: PlanGrid, sel: { class_id?: number; subject_id?: number }) {
  const text: [string, string, number][] = [], imp: [string, boolean, number][] = [];
  for (const w of g.weeks) for (const col of g.cols) {
    const p = colPair(g, col, sel), c = planCell(g, w.id, p);
    text.push([planKey(w.id, p.class_id, p.subject_id, "content"), c?.text ?? "", c?.ver ?? 0]);
    imp.push([planKey(w.id, p.class_id, p.subject_id, "important"), c?.important ?? false, c?.ver ?? 0]);
  }
  return { text, imp };
}
/** 장부 요청 → currSave 보낼 값(칸 방식) */
export function planBody<V extends string | boolean>(q: Req<V>) {
  const [w, c, s, f] = q.key.split("|");
  return { week_id: Number(w), class_id: Number(c), subject_id: Number(s), field: f as PlanField, value: q.value, from: q.from };
}
/** 진도 글 길이(서버 1000자) */
export const planTextOk = (v: string): string => (v.length > 1000 ? "진도는 1000자까지입니다." : "");
/** 머리 칩 '중요 n칸' */
export const importantCount = (g: PlanGrid): number => g.cells.filter((c) => c.important).length;
/** 이번 주 줄 차례(없으면 -1) */
export const nowRow = (g: PlanGrid): number => g.weeks.findIndex((w) => w.now);
