// 화면이 처음 고르는 연도·학년도 한 규칙(총괄 결정 12-23 — 1월 1일에 새 해로 넘어가 빈 화면이 되던 것).
//   '올해'(now)는 부르는 곳이 정한다: 모의고사는 아래 mockSchoolYear, 내신·기출은 lib/naesin_calc.ts thisSchoolYear.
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

/** 모의고사 학년도가 넘어가는 달. N학년도 모의고사는 N−2년 9월 ~ N−1년 7월에 본다(원장님 2026-12-30).
 *  8월은 말씀에 없어 새 학년도 쪽으로 둔다(총괄 2026-12-30). 바꾸려면 여기 한 곳만 — 화면 · 홈 카드 · 학생 목록의 연도(lib/student_tracks.ts yearsOf)가 이 값을 쓴다 */
export const MOCK_YEAR_MONTH = 8;
/** 지금 모의고사 학년도(한국 시간): 8~12월 = 그 해 + 2, 1~7월 = 그 해 + 1. 예: 2026-09 ~ 2027-07 = 2028학년도.
 *  모의고사만 쓴다 — 내신(학교 학년도) · 입시 화면의 첫 학년도(자료로 정함) · 학년 진급(3월)은 다른 규칙이다 */
export function mockSchoolYear(now: Date = new Date()): number {
  const k = new Date(now.getTime() + 9 * 3600_000);
  return k.getUTCFullYear() + (k.getUTCMonth() + 1 >= MOCK_YEAR_MONTH ? 2 : 1);
}
