// 일일보고 › 주별·월별 보고의 자료와 기간 셈.
// 서버: dailyWeek(그 날이 든 주, 월~일) · dailyMonth(그 날이 든 달) — 숫자는 서버가 lib/daily_calc.ts 로 셈하고 화면은 그대로 보인다.
// 세 화면(일별·주별·월별)은 같은 날짜(D.day, 주소 ?d=)를 이어 쓴다: 주별은 그 날이 든 주, 월별은 그 날이 든 달.
import { api } from "../../shared/core/api";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { addDays, type Counts, type EntryOut, type ExpOut, type Report } from "./state";

export type Scr = "day" | "week" | "month";
export type Group = "all" | "in" | "out" | "diag" | "pre";
export const GROUP_TABS: [Group, string][] = [["all", "전체"], ["in", "신규·재등록"], ["out", "퇴원·휴원"], ["diag", "진단"], ["pre", "가등록"]];

/** 기간 보고(주·달): 하루 보고와 같은 칸 + 수강료 가감액 */
export interface RangeReport extends Report { from: string; to: string; feeIn: Counts; feeOut: Counts; feeNet: Counts; hasRecords: boolean }
/** 주·달 표의 하루 한 줄(서버 dayRow) */
export interface DayRow {
  day: string; weekday: number; weekday_ko: string; prev: Counts | null; inc: Counts; dec: Counts; change: Counts; cur: Counts | null; adjust: Counts | null;
  baseline: boolean; diag: number; diag_fee: number; pre: number; expense: number; has_records: boolean;
}
interface Start { start: string | null; needs_start: boolean; before_start: boolean }
export interface WeekResp extends Start { day: string; from: string; to: string; today: string; report: RangeReport; days: DayRow[] }
export interface MonthResp extends Start {
  day: string; month: string; from: string; to: string; today: string; report: RangeReport; days: DayRow[];
  rows: EntryOut[]; group_counts: Record<Group, number>; expenses: ExpOut[]; closed: boolean; can: { edit: boolean; admin: boolean };
}

export const R = {
  key: "", err: "", week: null as WeekResp | null, month: null as MonthResp | null,
  /** 월별 '이 달 모든 줄'의 구분 거르기(화면 안 갈래 — 서버는 그 달 줄을 모두 주고 화면이 거른다) */
  group: "all" as Group,
  sort: { sort: "", desc: false },
};
let seq = 0;

/** 주·달 보고 받기. 화면에 들어올 때마다(force) 다시 받아 일별에서 고친 것이 바로 보인다. 늦게 온 응답은 버림 */
export function ensureRange(app: App, scr: "week" | "month", day: string, force: boolean): void {
  const key = `${app.ws}|${scr}|${day}`;
  if (!force && R.key === key) return;
  R.key = key;
  void loadRange(app, scr, day);
}
export async function loadRange(app: App, scr: "week" | "month", day: string): Promise<void> {
  const my = ++seq;
  R.err = "";
  try {
    if (scr === "week") { const r = await api<WeekResp>("dailyWeek", { day }); if (my === seq) R.week = r; }
    else { const r = await api<MonthResp>("dailyMonth", { day }); if (my === seq) R.month = r; }
  } catch (e) {
    if (my === seq) R.err = errMsg(e);
  } finally {
    if (my === seq) app.redraw();
  }
}
/** 지금 보는 날짜에 맞는 자료만(다른 주·달의 옛 응답은 '불러오는 중') */
export const weekOf = (day: string): WeekResp | null => (R.week && R.week.from <= day && day <= R.week.to ? R.week : null);
export const monthOf = (day: string): MonthResp | null => (R.month && R.month.from <= day && day <= R.month.to ? R.month : null);

// ---- 기간 셈(조건 줄 ◀ ▶) ----
const ymdOf = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
/** 그 날이 든 주의 월요일 */
export function monday(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(day, -((wd + 6) % 7));
}
/** 한 달 앞뒤(같은 날, 그 달에 없으면 말일) */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return ymdOf(y, m + n, Math.min(d, last));
}
export const monthStart = (day: string): string => `${day.slice(0, 7)}-01`;
/** ◀ ▶ 한 칸: 일 = 하루, 주 = 7일, 달 = 한 달 */
export function shift(scr: Scr, day: string, dir: 1 | -1): string {
  return scr === "day" ? addDays(day, dir) : scr === "week" ? addDays(day, 7 * dir) : addMonths(day, dir);
}
/** 다음 칸(다음 날·주·달)의 첫날이 오늘보다 뒤면 ▶ 를 끈다 */
export function nextOpen(scr: Scr, day: string, today: string): boolean {
  const n = shift(scr, day, 1);
  const first = scr === "day" ? n : scr === "week" ? monday(n) : monthStart(n);
  return first <= today;
}
/** ▶ 로 갈 날: 오늘을 넘으면 오늘(이번 주·이번 달은 오늘까지만 있음) */
export const nextDay = (scr: Scr, day: string, today: string): string => { const n = shift(scr, day, 1); return n > today ? today : n; };
export const STEP_KO: Record<Scr, [string, string]> = { day: ["앞 날", "다음 날"], week: ["앞 주", "다음 주"], month: ["앞 달", "다음 달"] };
