// 일일보고 › 기간 셈(조건 줄 ◀ ▶ · 주 = 월~일 · 달 넘김). 다른 것을 불러오지 않는 순수 함수만 — 단위 시험(tests/e2e/daily_period.spec.ts)이 브라우저 없이 바로 부른다.
// 날짜는 늘 'YYYY-MM-DD' 글자(한국 날짜). 셈은 UTC 로 해 시간대·서머타임 때문에 하루 밀리지 않게.

export type Scr = "day" | "week" | "month";

/** 연도를 글자판으로 치는 중(2 → 0002, 20 → 0020 …)인 날짜 칸의 값: 아직 날짜로 보지 않는다. 그때마다 되돌리면 연도를 칠 수 없다. 치다 말고 칸을 나가면 보던 날로 */
export const halfDay = (v: string): boolean => v !== "" && v < "2000-01-01";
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
export const mko = (m: string): string => `${Number(m.slice(0, 4))}년 ${Number(m.slice(5, 7))}월`;
/** 오늘이 그 달 안이고 말일이 아직 남았으면 그 달 말일과 남은 날 수, 아니면(지난 달 · 오늘이 말일) null */
export function monthLeft(month: string, today: string): { last: string; days: number } | null {
  const last = addDays(addMonths(monthStart(month), 1), -1);
  if (monthStart(today) !== monthStart(month) || today >= last) return null;
  return { last, days: Number(last.slice(8)) - Number(today.slice(8)) };
}
/** 그 달보다 앞이면서 아직 마감하지 않은 달(1일). from = 처음 세기 시작한 날(시작 기준값) — 그 앞 달은 보지 않는다 */
export function openBefore(month: string, closed: string[], from: string): string[] {
  const shut = new Set(closed.map(monthStart)), end = monthStart(month), out: string[] = [];
  for (let m = monthStart(from); m < end; m = addMonths(m, 1)) if (!shut.has(m)) out.push(m);
  return out;
}
/** 마감을 푸는 곳 한마디. admin = 일일보고 관리 권한(마감을 풀 수 있음)이면 '먼저 푸세요', 아니면 관리 권한이 있는 분이 풀어야 한다고(항목 117 A1).
 *  마감 풀기는 위 띠 [관리]가 아니라 일일보고 [월별 보고]·[일일보고 설정]에 있다 */
export const unlockMsg = (what: string, admin: boolean): string => (admin
  ? `[월별 보고]나 [일일보고 설정]에서 ${what}마감을 먼저 푸세요.`
  : `${what}마감을 풀어야 고칠 수 있습니다(일일보고 관리 권한 — [월별 보고]·[일일보고 설정]).`);
/** 뒤에 마감한 달이 있어 학생수를 바꾸는 쓰기를 막을 때의 글. 앞 문장은 서버 lib/daily_data.ts laterMsg 와 같고, 뒤 한마디는 권한에 따라(admin 기본 = 관리 화면에서 부름) */
export const laterMsg = (months: string[], admin = true): string => { const ko = months.map(mko).join("·"); return `${ko}이 마감돼 있어 그 앞 날짜의 학생수는 바꿀 수 없습니다(신규·재등록·퇴원·휴원 줄과 기준값). ${unlockMsg(`${ko} `, admin)}`; };
/** 구분이 학생수의 어느 쪽에 드는지(서버 chainKey): 신규·재등록(옛 in) = 들어옴, 퇴원·휴원(옛 out) = 나감, 진단·가등록 = "" (학생수에 넣지 않음) */
export const sideOf = (t: string): "in" | "out" | "" => (t === "new" || t === "re" || t === "in" ? "in" : t === "quit" || t === "pause" || t === "out" ? "out" : "");
/** 이 날보다 뒤에 마감한 달이 있어 학생수를 바꾸는 쓰기가 막힌 까닭(없으면 "") — 서버 chainOpen */
export const chainWhy = (later: string[] | undefined, admin = true): string => (later?.length ? laterMsg(later, admin) : "");
/** 그 날의 달이 마감이라 아무것도 고칠 수 없는 까닭(서버 openFor). 아니면 "" */
export function monthWhy(day: string, closed: string[], admin = true): string {
  const m = monthStart(day);
  return closed.some((c) => monthStart(c) === m) ? `${mko(m)}은 마감한 달입니다. ${unlockMsg("", admin)}` : "";
}
/** 그 날의 학생수를 바꿀 수 없는 까닭(서버 openFor + chainOpen): 그 날의 달이 마감이거나, 그보다 뒤에 마감한 달이 있음(학생수는 이어 세므로). 바꿀 수 있으면 "" */
export function closedWhy(day: string, closed: string[], admin = true): string {
  const own = monthWhy(day, closed, admin);
  if (own) return own;
  const m = monthStart(day);
  const later = closed.map(monthStart).filter((c) => c > m).sort();
  return later.length ? laterMsg(later, admin) : "";
}
export const STEP_KO: Record<Scr, [string, string]> = { day: ["전날", "다음 날"], week: ["지난주", "다음 주"], month: ["지난달", "다음 달"] };

/** 월별 보고에서 구분을 거른 채 엑셀로 내보냈을 때 알리는 글('all' = 거르지 않음 → 빈 글). 엑셀의 '모든 줄' 시트는 화면의 구분 거르기를 따르지 않는다 */
export const sheetSaid = (group: string): string => (group === "all" ? "" : "엑셀의 ‘모든 줄’ 시트에는 고른 구분과 상관없이 이 달 모든 줄이 들어갑니다.");
