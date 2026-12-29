// 주차가 든 날 — 수업 날로 센다. 같은 주차 이름이 멀리 떨어진 두 수업에 적혀 있으면 처음 날 ~ 끝 날(from ~ to)이 그 사이의 다른 주를 모두 덮어
//   오늘이 엉뚱한 주로 잡혔다(총괄 지시 12-29). 수업 날 사이가 7일을 넘으면 토막을 나눠 그 사이는 그 주로 보지 않는다. 한 주 안의 수업이면 from ~ to 와 같다.
//   화면 쪽 같은 셈: web/src/areas/class/week_state.ts weekSpans
interface W { days: string[] }
const GAP = 7 * 864e5;
/** 이른 날부터 놓인 수업 날 → 이어진 토막 [처음, 끝] */
export function spansOf(days: string[]): [string, string][] {
  const out: [string, string][] = [];
  for (const d of days) {
    const last = out.at(-1);
    if (last && Date.parse(d) - Date.parse(last[1]) <= GAP) last[1] = d;
    else out.push([d, d]);
  }
  return out;
}
/** 그 날이 든 주(없으면 undefined) */
export const weekOn = <T extends W>(ws: T[], d: string): T | undefined => ws.find((w) => spansOf(w.days).some(([a, b]) => a <= d && d <= b));
/** 그 날 뒤에 처음 시작하는 주(없으면 undefined). 같은 날이면 앞 주차 */
export function weekNext<T extends W>(ws: T[], d: string): T | undefined {
  const at = (w: T) => spansOf(w.days).find(([a]) => a > d)?.[0] ?? "";
  return ws.filter(at).sort((x, y) => at(x).localeCompare(at(y)))[0];
}
/** 그 날이나 그 뒤에 수업이 처음 있는 주(없으면 undefined). 같은 날이면 앞 주차 */
export function weekFrom<T extends W>(ws: T[], d: string): T | undefined {
  const at = (w: T) => w.days.find((x) => x >= d) ?? "";
  return ws.filter(at).sort((x, y) => at(x).localeCompare(at(y)))[0];
}
