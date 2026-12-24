// 영재학교·과학고 입시 — AI 문장 보기 규칙(원본 생기부분석 화면 viewResult 의 pub). 순수 계산(DB 없음).
// 보기 규칙(52번 4-2, 카드 P-1·D-12): 학부모용 = '(+N점)'·'(연결 항목 N번)' 지움 · 선생님용 = '(+N점)'만 지움 · 관리자용 = 그대로.
// 진단지(6-4)와 학생 화면 결과 요약(6-3 admDiagGet)이 같이 쓴다. 정규식은 원본 화면 코드를 글자 그대로 옮겼다(tests/server/admission_report_test.ts 가 원본과 비교).

export type Mode = "parent" | "teacher" | "admin";
export const MODES: Mode[] = ["parent", "teacher", "admin"];

/** AI 문장 거르기(원본 pub): 관리자 = 그대로, 교사 = '(+N점)'·'(최대 +N점)' 지움, 학부모 = 거기에 '(연결 항목 N·M번)'·'항목 N' 도 지움 */
export function pub(t: unknown, mode: Mode): string {
  const adm = mode === "admin", par = mode === "parent";
  const x = adm ? String(t ?? "") : String(t ?? "").replace(/\s*[(（\[]?\s*(?:최대\s*)?[+＋]\s*\d+(?:\.\d+)?\s*점\s*[)）\]]?/g, "").trim();
  return par ? x.replace(/\s*[(（\[]?\s*(?:연결\s*)?항목\s*\d+(?:\s*[·,~、및과와]\s*\d+)*\s*번?\s*[)）\]]?/g, "").trim() : x;
}
