// 일일보고 › 기간 셈(조건 줄 ◀ ▶ · 주 = 월~일 · 달 넘김). 다른 것을 불러오지 않는 순수 함수만 — 단위 시험(tests/e2e/daily_period.spec.ts)이 브라우저 없이 바로 부른다.
// 날짜는 늘 'YYYY-MM-DD' 글자(한국 날짜). 셈은 UTC 로 해 시간대·서머타임 때문에 하루 밀리지 않게.

export type Scr = "day" | "week" | "month";

/** n 일 뒤(앞) */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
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
