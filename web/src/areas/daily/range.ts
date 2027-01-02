// 일일보고 › 주별·월별 보고의 자료와 기간 셈.
// 서버: dailyWeek(그 날이 든 주, 월~일) · dailyMonth(그 날이 든 달) — 숫자는 서버가 lib/daily_calc.ts 로 셈하고 화면은 그대로 보인다.
// 세 화면(일별·주별·월별)은 같은 날짜(D.day, 주소 ?d=)를 이어 쓴다: 주별은 그 날이 든 주, 월별은 그 날이 든 달.
import { api } from "../../shared/core/api";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import type { Counts, EntryOut, ExpOut, Report } from "./state";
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
export interface WeekResp extends Start { day: string; from: string; to: string; today: string; report: RangeReport; days: DayRow[]; reopened_months: string[] }
export interface MonthResp extends Start {
  day: string; month: string; from: string; to: string; today: string; report: RangeReport; days: DayRow[];
  rows: EntryOut[]; group_counts: Record<Group, number>; expenses: ExpOut[]; closed: boolean; later_closed: string[]; reopened: boolean; reopened_months: string[]; can: { edit: boolean; admin: boolean };
}

export const R = {
  /** 받은 자료의 작업공간 — 작업공간을 바꾸면 앞 작업공간의 숫자를 곧바로 비운다(새 응답이 오기 전에도 보이지 않게) */
  ws: "", key: "", err: "", week: null as WeekResp | null, month: null as MonthResp | null,
  /** 월별 '이 달 모든 줄'의 구분 거르기(화면 안 갈래 — 서버는 그 달 줄을 모두 주고 화면이 거른다) */
  group: "all" as Group,
  sort: { sort: "", desc: false },
};
let seq = 0;
/** 가장 나중에 시작한 받기 */
let latest: Promise<void> = Promise.resolve();
/** 받는 중이면 끝날 때까지(그사이 또 받기 시작하면 그것까지) */
export async function rangeReady(): Promise<void> {
  for (let p: Promise<void> | null = null; p !== latest;) { p = latest; await p; }
}

/** 주·달 보고 받기. 화면에 들어올 때마다(force) 다시 받아 일별에서 고친 것이 바로 보인다. 늦게 온 응답은 버림 */
export function ensureRange(app: App, scr: "week" | "month", day: string, force: boolean): void {
  if (R.ws !== app.ws) { R.ws = app.ws; R.week = null; R.month = null; R.err = ""; R.key = ""; seq++; }
  const key = `${app.ws}|${scr}|${day}`;
  if (!force && R.key === key) return;
  R.key = key;
  void loadRange(app, scr, day);
}
export const loadRange = (app: App, scr: "week" | "month", day: string): Promise<void> => (latest = fetchRange(app, scr, day));
async function fetchRange(app: App, scr: "week" | "month", day: string): Promise<void> {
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
/** 일별에서 친 값의 저장이 끝나기 전에 주별 · 월별로 옮겨 왔으면, 저장이 끝난 뒤 지금 보는 보고를 다시 받는다(옛 값이 남지 않게) */
export function rangeAgain(app: App, day: string): void {
  const [scr] = app.route.parts;
  if (app.route.menu === "daily" && R.ws === app.ws && day && (scr === "week" || scr === "month")) void loadRange(app, scr, day);
}
/** 지금 보는 작업공간·날짜에 맞는 자료만(다른 작업공간·주·달의 옛 응답은 '불러오는 중') */
export const weekOf = (ws: string, day: string): WeekResp | null => (R.ws === ws && R.week && R.week.from <= day && day <= R.week.to ? R.week : null);
export const monthOf = (ws: string, day: string): MonthResp | null => (R.ws === ws && R.month && R.month.from <= day && day <= R.month.to ? R.month : null);

// 기간 셈(조건 줄 ◀ ▶)은 period.ts(순수 함수, 단위 시험 있음)
export { addMonths, monday, monthStart, nextDay, nextOpen, type Scr, shift, STEP_KO } from "./period";
