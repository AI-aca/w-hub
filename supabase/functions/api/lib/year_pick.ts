// 화면이 처음 고르는 연도·학년도 한 규칙(총괄 결정 12-23 — 1월 1일에 새 해로 넘어가 빈 화면이 되던 것).
//   올해 자료가 있으면 올해 → 없으면 자료가 있는 가장 최근 해(올해보다 앞) → 앞 해도 없으면 올해 뒤 가장 가까운 해 → 자료가 없으면 올해.
//   화면(web shared/core/year_pick.ts 가 이 파일을 그대로 씀)과 첫 화면 카드(areas/core/home.ts)가 같이 쓴다.
//   새 자료를 넣는 길(새 시험 만들기 등)은 이 규칙이 아니라 올해가 기본이다(부르는 곳이 정함).
export function pickYear(now: number, years: readonly number[]): number {
  const ys = years.map(Number).filter((y) => Number.isInteger(y) && y > 0);
  if (ys.includes(now)) return now;
  const before = ys.filter((y) => y < now);
  if (before.length) return Math.max(...before);
  const after = ys.filter((y) => y > now);
  return after.length ? Math.min(...after) : now;
}
