// '기록이 있는 학생'의 기준은 여기 하나(총괄 결정 01-01: 석차에 드는 학생과 빈칸에 기본값을 채우는 학생이 같아야 한다).
//   과제 기본값(lib/week_default.ts)과 기록 수 · 석차(lib/weekly_eval.ts)가 같이 쓴다. DB 를 읽지 않는 순수 함수만 둔다.
//   넣었다가 모두 비운 빈 줄은 기록이 아니다. 모의고사는 여기서 보지 않는다(평가가 본 회로 따로 센다).

/** 주간 기록 줄에 값이 하나라도 있는가 */
export const FILLED = (r: object): boolean => ["att", "book", "beh", "nt", "hw", "act", "act_g", "test", "mock"].some((k) => (r as Record<string, unknown>)[k] != null);
/** 복습 테스트 칸에 값이 있는가(점수, 또는 응시가 아닌 표시) — 복습만 넣은 학생도 '입력'으로 센다(총괄 12-22: 복습만 넣으면 '0/2명 입력'으로 보였음) */
export const REV_FILLED = (v: { score?: unknown; state?: unknown }): boolean => v.score != null || (v.state != null && v.state !== "응시");
/** 옮겨 온 횟수에 하나라도 있는가 */
export const CAR_FILLED = (x: { abs: number; late: number; book: number; beh: number }): boolean => !!(x.abs || x.late || x.book || x.beh);
type Rv = { student_id: unknown; score?: unknown; state?: unknown }; type Cr = { student_id: string; abs: number; late: number; book: number; beh: number };
/** 주간 기록 줄이 없어도 기록이 있는 학생: 옮겨 온 횟수, 그리고 복습 테스트로 세는 학기(test_mode review)의 복습 점수.
 *  수업마다의 테스트로 세는 학기(week)는 복습 점수를 셈에 넣지 않아 그것만으로는 석차에 들지 않는다 */
export const otherHas = (testMode: string, reviews: readonly Rv[], carried: readonly Cr[]): Set<string> =>
  new Set([...(testMode === "week" ? [] : reviews).filter(REV_FILLED).map((x) => x.student_id as string), ...carried.filter(CAR_FILLED).map((x) => x.student_id)]);
