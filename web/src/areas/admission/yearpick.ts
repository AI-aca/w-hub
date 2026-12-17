// 입시 학년도 첫 값(검수 Rv162 ⑤): 첫 화면은 '관리 중 전체'가 아니라 지금 학년도.
// 지금 학년도 = 결과가 다 정해지지 않은 학년도 가운데 가장 이른 해(입시 관리 학생만 셈 — 생기부 분석만 학생은 합불을 적지 않음), 없으면 자료가 있는 가장 최근 해.
// 사람이 고른 값(관리 중 전체·다른 해 포함)은 사람·작업공간마다 브라우저에 기억해 다음에 그대로 연다(저장이 안 되는 브라우저여도 화면은 정상).
import type { App } from "../../shell/app";
import { isFo } from "./fowords";
import type { Row } from "./state";
import { isManage } from "./work";

const key = (app: App) => `whub.admission.year.${app.me.user.email}.${app.ws}`;
/** 결과가 정해진 줄: A = 영재학교 최종 합격 · 과학고 최종 합불 · 과학고 1·2차 불합격 / B = 1차 불합격 · 최종 합불 */
const settled = (r: Row, fo: boolean) => (fo ? r.result_1st === "불" || !!r.result_final
  : r.gifted_final === "합" || !!r.result_final || r.result_1st === "불" || r.result_2nd === "불");

/** 그 학년도에 결과가 정해지지 않은 줄(관리 중 · A 는 입시 관리 학생만) */
const unsettled = (app: App, r: Row) => r.track_status === "active" && (isFo(app.ws) || isManage(r)) && !settled(r, isFo(app.ws));
/** 그 학년도에 결과를 적지 않은 학생 수(조건 줄의 까닭 글) */
export const openCount = (app: App, rows: Row[], y: string): number => rows.filter((r) => String(r.school_year) === y && unsettled(app, r)).length;
/** 자료로 정한 지금 학년도('' = 자료 없음) */
export function autoYear(app: App, rows: Row[]): string {
  const ys = [...new Set(rows.map((r) => r.school_year))].sort((a, b) => a - b);
  const open = ys.find((y) => rows.some((r) => r.school_year === y && unsettled(app, r)));
  return String(open ?? ys.at(-1) ?? "");
}
/** 이 사람이 마지막에 고른 값('' = 관리 중 전체, null = 기억 없음 또는 지금 자료에 없는 해) */
export function savedYear(app: App, rows: Row[]): string | null {
  let v: string | null = null;
  try { v = localStorage.getItem(key(app)); } catch { return null; }
  if (v === "all") return "";
  return v && rows.some((r) => String(r.school_year) === v) ? v : null;
}
export function saveYear(app: App, y: string): void {
  try { localStorage.setItem(key(app), y || "all"); } catch { /* 저장 못 해도 화면은 그대로 */ }
}
/** 주소에 y 가 없을 때의 학년도 = 기억한 값, 없으면 지금 학년도 */
export const defaultYear = (app: App, rows: Row[]): string => savedYear(app, rows) ?? autoYear(app, rows);
