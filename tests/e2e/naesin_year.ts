// 화면 시험이 쓰는 '올해' 한 곳(한국 시간). 시험은 해를 스스로 세지 않고 여기서 화면과 같은 규칙의 해를 골라 받는다.
//   해가 넘어가는 달이 화면마다 달라서(1월 · 3월 · 8월), 시험이 달력 해로 자료를 만들면 어느 달에는 화면이 다른 해를 연다(2027-01-01 에 한꺼번에 짐).
//   막는 검사: node tools/test-year-check.mjs
const k = new Date(Date.now() + 9 * 3600_000), y = k.getUTCFullYear(), m = k.getUTCMonth() + 1;
/** 달력 해(1월에 넘어감) — 자료의 날짜가 달력 날짜일 때와, 학년을 모를 때의 입시 학년도(calYear + 1, web shared/core/grade.ts nextAdmYear) */
export const calYear = y;
/** 내신 · 기출의 '올해' = 학교 학년도(3월에 넘어감 — 서버 lib/naesin_calc.ts thisSchoolYear 와 같은 규칙을 시험이 따로 셈) */
export const naesinYear = y - (m < 3 ? 1 : 0);
/** 학년이 걸린 해(3월에 오름 — web shared/core/grade.ts gradeYear). 중3 의 입시 학년도 = gradeYear + 1, 중2 = + 2 */
export const gradeYear = naesinYear;
/** 모의고사 학년도(8월에 넘어감 — 서버 lib/year_pick.ts mockSchoolYear) */
export const mockYear = y + (m >= 8 ? 2 : 1);
