// 수업 날짜가 붙은 복습 테스트 점수(class.review_scores.session_id)를 그 수업의 '테스트' 칸 하나로 읽고 쓴다(원장님 답 12-31).
//   복습 테스트로도 세는 학기(test_mode review)에서만. 그 칸을 고치면 records.test 가 아니라 그 복습 점수를 고친다 — 같은 시험이 두 번 평균에 들어가지 않게.
import type { Tx } from "./db.ts";
import { log } from "./audit.ts";

type Cell = { session_id: number; class_id: number; term_id: number };
/** score = 저장된 점수 그대로(전에 '빼기' · '미응시'로 둔 점수도 — 화면이 '평균에서 뺌'을 함께 보인다, lib/week_score.ts leftOut) */
export interface Mark { student_id: string; no: number; /** 본 날의 반 */ class_id: number | null; score: number | null; state: string; ver: number }
/** 이 수업 칸(회차 × 반의 과목)에 붙은 복습 점수: 학생 → 한 줄(한 수업에 둘이면 앞 차수). sid 를 주면 그 학생만, lock = 고치기 전에 잠금 */
export async function marksOn(tx: Tx, c: Cell, sid: string | null = null, lock = false): Promise<Map<string, Mark>> {
  const rows = await tx`select v.student_id::text as student_id, v.no::int as no, v.class_id::int as class_id, v.score::float as score, v.state, v.ver::int as ver from class.review_scores v
    where v.term_id = ${c.term_id} and v.session_id = ${c.session_id} ${sid ? tx`and v.student_id = ${sid}` : tx``}
      and v.subject_id = (select subject_id from class.session_cells where session_id = ${c.session_id} and class_id = ${c.class_id})
    order by v.student_id, v.no ${lock ? tx`for update` : tx``}` as unknown as Mark[];
  const out = new Map<string, Mark>();
  for (const r of rows) if (!out.has(r.student_id)) out.set(r.student_id, r);
  return out;
}
/** 그 복습 점수를 고친다. 평균에서 뺀 칸에 다른 점수가 오면 응시로(reviewSave 와 같음 — 같은 점수면 뺀 채로), 비어 있던 칸에 빈 값이 오면 그대로.
 *  keep = 되돌리기: 뺀 점수를 비운 것을 되돌리면 뺀 채로 돌아온다(표시는 비운 줄에 남아 있음) */
export async function putMark(tx: Tx, ws: string, email: string, c: Cell, m: Mark, score: number | null, keep = false): Promise<number> {
  if (score == null && m.score == null) return m.ver;
  const [r] = await tx`update class.review_scores set score = ${score}, state = case when not ${keep && m.score == null} and ${score}::numeric is distinct from score and ${score}::numeric is not null then '응시' else state end,
      ver = ver + 1, updated_at = now(), updated_by = ${email}
    where term_id = ${c.term_id} and student_id = ${m.student_id} and no = ${m.no} and session_id = ${c.session_id}
      and subject_id = (select subject_id from class.session_cells where session_id = ${c.session_id} and class_id = ${c.class_id}) returning ver::int as ver`;
  await log(tx, email, "복습 테스트 저장", { term: c.term_id, no: m.no, student: m.student_id }, ws, "scores_weekly");
  return r.ver as number;
}
