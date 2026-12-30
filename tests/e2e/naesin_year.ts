// 내신 · 기출의 '올해' = 학교 학년도(한국 시간, 3월에 넘어감 — 서버 lib/naesin_calc.ts thisSchoolYear 와 같은 규칙을 시험이 따로 셈).
//   화면이 처음 고르는 학년도에 기대는 시험은 달력 연도 대신 이 값으로 자료를 만든다: 달력 연도로 만들면 1 · 2월에 화면은 전 해를 여는데 자료는 새 해라 어긋난다.
const k = new Date(Date.now() + 9 * 3600_000);
export const naesinYear = k.getUTCFullYear() - (k.getUTCMonth() + 1 < 3 ? 1 : 0);
