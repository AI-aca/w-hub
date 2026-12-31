// 모의고사 응시자를 새로 넣을 때의 학년 = 시험 본 날의 학교 학년(원장님 결정 2026-12-30). 학교 학년은 3월 1일에 오른다 — 학년도 주기(9월 ~ 다음 해 7월)와는 따로.
//   명부의 중1 입학 연도와 시행일로만 셈한다. 둘 가운데 하나라도 없으면 빈칸(앞 차수에 적힌 학년이나 오늘 날짜로 추측하지 않음). 화면의 공용 학년 셈(web/src/shared/core/grade.ts)과 같은 규칙.

/** entry = 중1 입학 연도 · day = 시행일 'YYYY-MM-DD'. 모의고사 학년(초6 ~ 중3) 밖이거나 모르면 null */
export function gradeOnDay(entry: number | null | undefined, day: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(day ?? "");
  if (entry == null || !m) return null;
  const n = Number(m[1]) - (Number(m[2]) < 3 ? 1 : 0) - entry + 1; // 중1 = 1
  return n === 0 ? "초6" : n >= 1 && n <= 3 ? `중${n}` : null;
}
