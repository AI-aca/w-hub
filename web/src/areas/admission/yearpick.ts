// 입시 학년도 첫 값(검수 Rv162 ⑤): 첫 화면은 '관리 중 전체'가 아니라 지금 학년도.
// 지금 학년도 = 결과가 다 정해지지 않은 학년도 가운데 가장 이른 해(입시 관리 학생만 셈 — 생기부 진단만 학생은 합불을 적지 않음), 없으면 자료가 있는 가장 최근 해.
// 사람이 고른 값(관리 중 전체·다른 해 포함)은 사람·작업공간마다 브라우저에 기억해 다음에 그대로 연다(저장이 안 되는 브라우저여도 화면은 정상).
import type { App } from "../../shell/app";
import { foTarget, isFo } from "./fowords";
import { yearOpen } from "./sciwords";
import { L, type Row } from "./state";
import { isManage, refOff } from "./work";

const key = (app: App) => `whub.admission.year.${app.me.user.email}.${app.ws}`;
/** 그 학년도에 결과가 정해지지 않은 줄(관리 중 · A 는 입시 관리 학생만 · B 는 합불을 적지 않는 참고용 학생 빼고). 판정은 '합불 미입력' 알약 · 홈 할 일과 같은 함수(lib admission_sci — '대기'는 아직 안 정함) */
const unsettled = (app: App, r: Row) => r.track_status === "active" && (isFo(app.ws) ? !refOff(r) : isManage(r)) && yearOpen(r, foTarget(r.target_school), isFo(app.ws));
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
let yearWs = ""; // 첫 학년도를 정한 작업공간
/** 첫 학년도(그릴 때마다 맨 먼저): 주소의 y 가 있으면 목록을 받기 전부터 그 해, 없으면 목록이 온 뒤 defaultYear 를 작업공간마다 한 번(틀65) */
export function firstYear(app: App, y: string | undefined): void {
  if (y !== undefined ? L.data && yearWs === app.ws : !L.data || yearWs === app.ws) return;
  yearWs = app.ws; L.year = y === undefined ? defaultYear(app, L.data!.rows) : y === "all" ? "" : y;
}
