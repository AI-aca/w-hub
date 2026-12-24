// 주차 이름의 숫자(주차 일괄 생성 '몇 주' — 서버 timetable.ts sessionsFromSlots 와 화면 timetable.ts 의 미리 보기가 같이 쓴다)
const NUM = /(\d+)(?=\s*주)/, FIRST = /\d+/;
/** 주차 이름에서 k 주 뒤 이름: '3주차' + 2 → '5주차'. 숫자가 없으면 null */
export function labelAfter(label: string, k: number): string | null {
  const re = NUM.test(label) ? NUM : FIRST.test(label) ? FIRST : null;
  return re ? label.replace(re, (n) => String(Number(n) + k)) : null;
}
/** 날짜 글(YYYY-MM-DD)에 n 일 더하기 */
export const dayAfter = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export const WEEKS_MAX = 20;
export interface WeekPlan { label: string; dates: Record<string, string>; skip: string[] }
/** 여러 주 계획: dates = 요일 → 첫 주 날짜. 휴강(holidays 의 날)은 건너뛴다. 그 주 수업 날이 모두 휴강이면 그 주는 만들지 않고 주차 숫자도 쓰지 않는다
 *  — 다만 휴강 줄에 그 주차 이름을 이미 적어 두었으면(names) 그 숫자는 쓴 것으로 보고 다음 숫자로 넘어간다. */
export function weekPlans(label: string, dates: Record<string, string>, weeks: number, holidays: Map<string, string[]>): WeekPlan[] {
  const out: WeekPlan[] = [];
  let k = 0;
  for (let w = 0; w < weeks; w++) {
    const all = Object.entries(dates).map(([d, on]) => [d, dayAfter(on, 7 * w)] as const);
    const live = all.filter(([, on]) => !holidays.has(on)), skip = all.filter(([, on]) => holidays.has(on)).map(([, on]) => on);
    const name = k ? labelAfter(label, k) ?? label : label;
    if (live.length) { out.push({ label: name, dates: Object.fromEntries(live), skip }); k++; continue; }
    out.push({ label: "", dates: {}, skip });
    if (skip.some((on) => holidays.get(on)!.includes(name))) k++;
  }
  return out;
}
