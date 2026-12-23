// 실전특강 평가·경보 기준(areas/weekly/actions.ts rulesGet · rulesSave)이 같이 쓰는 것: 칸 이름(틀린 칸 알림) · 기준을 바꾸면 다시 계산되는 기록 수.
import type { Tx } from "./db.ts";

/** 기준 칸 이름(틀린 칸 알림) — 화면 rules.ts 의 이름과 같게 */
export const RULE_KO: Record<string, string> = { att: "출결", book: "교재", beh: "태도 점수", act: "발표 점수", hw: "과제", test: "위클리테스트", mock: "모의고사",
  drop: "반 평균 대비 위치 하락", gap: "반 평균보다 낮음", rep: "연속 횟수", days: "대응 기한", p: "노트 미흡 감점" };
/** 이 과정에서 평가 계산에 쓰이는 기록(주간 기록 · 복습 테스트)이 있는 학기 수 · 학생 수 */
export async function usedBy(tx: Tx, courseId: number): Promise<{ terms: number; students: number }> {
  const [u] = await tx`select count(distinct x.term_id)::int as terms, count(distinct x.student_id)::int as students from (
      select s.term_id, r.student_id from class.records r join class.sessions s on s.id = r.session_id join class.terms t on t.id = s.term_id where t.course_id = ${courseId}
      union all select v.term_id, v.student_id from class.review_scores v join class.terms t on t.id = v.term_id where t.course_id = ${courseId}) x`;
  return { terms: u?.terms ?? 0, students: u?.students ?? 0 };
}
