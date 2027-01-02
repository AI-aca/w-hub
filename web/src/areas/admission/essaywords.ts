// 자소서 글자 수·문항 제한·'[상세분할]' 표지는 서버와 한 파일(6-2 계산 모듈, supabase/functions/api/lib/admission_essay.ts)을 같이 쓴다. 화면은 여기서 가져다 쓴다.
//   .ts = 서버 시험(admission_essay_test.ts)도 이 파일을 부름
export { charCount, questionLimit, SPLIT_MARK } from "../../../../supabase/functions/api/lib/admission_essay.ts";
/** AI 의견 · 점검을 받으려면 얼마나 써야 하는지(서버 aiTextEnough 와 같은 수 — 시험 admission_essay_test 가 견줌). limit = 문항 제한 글자 수(0 = 제한 없음) */
export const aiNeed = (limit: number, kind: "help" | "checklist"): string => `${limit > 0 ? "제한 글자 수의 60%" : kind === "help" ? "10자" : "1자"} 이상이면 받을 수 있음`;
