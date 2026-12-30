// 학년 셈은 이 한 곳(사이트 어디서나 같은 학년): 학년은 3월 1일에 오른다(한국 시간). 1~2월은 앞 해의 학년 그대로.
//   명부 칸은 '중1 입학 연도'(entry_year)라 학년 = 학년 해 − 입학 연도 + 1(중1 = 1).
//   내신 입력은 고른 시험의 학년도를 학년 해로 쓴다(scores/naesin — 이미 학년도 기준이라 이 함수의 '지금' 대신 그 해를 넘긴다).

import { kstMonth, kstYear } from "./kst.ts";

/** 지금 학년이 걸린 해: 3월 1일부터 그 해, 1~2월은 한 해 앞(한국 시간) */
export function gradeYear(d = new Date()): number {
  const y = kstYear(d), m = kstMonth(d);
  return m >= 3 ? y : y - 1;
}
/** 중1 입학 연도 → 학년 글자(초1~초6·중1~중3·고1~고3·졸업). 모르면 "" */
export function gradeOf(entry: number | null | undefined, year = gradeYear()): string {
  if (entry == null) return "";
  const n = year - entry + 1; // 중1 = 1
  if (n <= 0) return n > -6 ? `초${n + 6}` : "";
  if (n <= 3) return `중${n}`;
  return n <= 6 ? `고${n - 3}` : "졸업";
}
/** 다음 입시의 학년도 = 달력 연도 + 1(한국 시간). 3월이 아니라 1월 1일에 넘어간다: 26년 9~12월 = 2027, 27년 1월부터 = 2028.
 *  학생 · 명단을 몰라 학년도를 정할 수 없을 때의 처음 값은 모두 이것 하나로 */
export const nextAdmYear = (d = new Date()): number => kstYear(d) + 1;
/** 학생 학년으로 정한 입시 학년도 처음 값(항목 117 2절 표 30): 중1 입학 연도 + 3(중3 = 다음 학년도 입시).
 *  이미 중3 을 지났으면(고 · 졸업) 학년 해의 다음 학년도 · 학년을 모르면 달력으로(nextAdmYear) */
export function admYearOf(entryYear: number | null | undefined, d = new Date()): string {
  if (entryYear == null) return String(nextAdmYear(d));
  return String(Math.max(entryYear + 3, gradeYear(d) + 1));
}
