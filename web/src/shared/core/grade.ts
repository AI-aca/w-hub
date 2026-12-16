// 학년 셈은 이 한 곳(사이트 어디서나 같은 학년): 학년은 3월 1일에 오른다(한국 시간). 1~2월은 앞 해의 학년 그대로.
//   명부 칸은 '중1 입학 연도'(entry_year)라 학년 = 학년 해 − 입학 연도 + 1(중1 = 1).
//   내신 입력은 고른 시험의 학년도를 학년 해로 쓴다(scores/naesin — 이미 학년도 기준이라 이 함수의 '지금' 대신 그 해를 넘긴다).

/** 지금 학년이 걸린 해: 3월 1일부터 그 해, 1~2월은 한 해 앞(한국 시간) */
export function gradeYear(d = new Date()): number {
  const p = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(d);
  const y = Number(p.find((x) => x.type === "year")?.value), m = Number(p.find((x) => x.type === "month")?.value);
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
