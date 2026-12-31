// 온라인 진단 › 채점 관리의 [다시 채점]: 시험지의 정답을 바로잡은 뒤, 이미 낸 답의 객관식 점수를 지금 정답으로 다시 매긴다.
//   옛 사이트에는 없던 기능이다(옛 사이트는 낼 때의 정답을 답안에 베껴 그 정답으로만 채점). 정답을 고쳐도 틀린 점수가 남는 것을 없애려고 만들었다.
//   누를 때만 돈다. 먼저 바뀌는 응시와 점수(앞 → 뒤)를 보이고(regradePlan), 보인 것과 같을 때만 쓴다(sig).
//   건드리지 않는 것: 선생님이 손으로 고친 점수(updated_by 가 'auto' 가 아님) · AI 가 매긴 점수 · 주관식 · 직접 넣은 점수 · 문제은행 문항과 이어지지 않은 옮겨 온 응시 ·
//     정답이 빈 객관식(그대로 매기면 모두 0점이 된다). 배점은 응시할 때의 것 그대로다.
import type { Tx } from "./db.ts";
import { gradeStep1 } from "./diag_calc.ts";
import { sha256 } from "./util.ts";

/** 바뀌는 응시 한 건: from → to = 총점. items = 바뀌는 문항(지금 번호 차례) */
export interface RegradeRow {
  id: number; taker_name: string; grade: string; class_name: string; grade_status: string; from: number; to: number; max: number;
  items: { item_id: number; no: number; from: number; to: number }[];
}
export interface RegradePlan {
  rows: RegradeRow[];
  /** 문항마다: 지금 정답 · 맞음으로 바뀌는 수 · 틀림으로 바뀌는 수 */
  questions: { no: number; key: string; up: number; down: number }[];
  /** 지금 정답과 다르지만 선생님이 손으로 고쳐 그대로 두는 점수의 수 */
  kept: number;
  /** 정답이 비어 다시 매기지 않는 객관식 번호 */
  nokey: number[];
  sig: string;
}

/** 지금 정답으로 다시 매기면 바뀌는 것. 아무것도 쓰지 않는다 */
export async function regradePlan(tx: Tx, assessmentId: number, paperId: number): Promise<RegradePlan> {
  const qs = await tx`select id::int as id, no::int as no, trim(coalesce(answer, '')) as key from bank.questions where paper_id = ${paperId} and qtype = '객관형' order by no, id`;
  const nokey = qs.filter((q) => !q.key).map((q) => q.no as number), byQ = new Map(qs.filter((q) => q.key).map((q) => [q.id as number, q]));
  const lines = byQ.size ? await tx`select a.id::int as id, a.taker_name, coalesce(a.grade_at, '') as grade, a.class_name, a.grade_status, a.total_score::float8 as total, a.max_score::float8 as full,
      s.item_id::int as item_id, i.bank_question_id::int as q, i.max::float8 as max, s.answer, s.score::float8 as score, s.updated_by = 'auto' as auto
    from assess.attempts a join assess.item_scores s on s.attempt_id = a.id join assess.items i on i.id = s.item_id
    where a.assessment_id = ${assessmentId} and a.kind = 'diag' and a.status = 'submitted' and a.source <> 'manual' and a.deleted_at is null
      and i.bank_question_id = any(${[...byQ.keys()]}::bigint[]) and s.score is not null and not s.ai_graded
    order by a.taker_name, a.id, i.sort, i.id` : [];
  const rows = new Map<number, RegradeRow>(), count = new Map<number, { up: number; down: number }>();
  let kept = 0;
  for (const l of lines) {
    const q = byQ.get(l.q as number)!, was = l.score as number;
    const g = gradeStep1({ qtype: "객관형", answer: q.key as string, student: l.answer as string | null, max: l.max as number });
    const to = g.score ?? 0;
    if (to === was) continue;
    if (!l.auto) { kept++; continue; }
    const r = rows.get(l.id as number) ?? { id: l.id as number, taker_name: l.taker_name as string, grade: l.grade as string, class_name: l.class_name as string,
      grade_status: l.grade_status as string, from: (l.total as number | null) ?? 0, to: (l.total as number | null) ?? 0, max: (l.full as number | null) ?? 0, items: [] };
    r.items.push({ item_id: l.item_id as number, no: q.no as number, from: was, to });
    r.to += to - was;
    rows.set(r.id, r);
    const c = count.get(l.q as number) ?? { up: 0, down: 0 };
    if (to > was) c.up++; else c.down++;
    count.set(l.q as number, c);
  }
  const out = [...rows.values()];
  return {
    rows: out, kept, nokey, questions: qs.filter((q) => count.has(q.id as number)).map((q) => ({ no: q.no as number, key: q.key as string, ...count.get(q.id as number)! })),
    sig: await sha256(JSON.stringify(out.map((r) => [r.id, r.from, r.items.map((i) => [i.item_id, i.from, i.to])]))),
  };
}

/** 계획대로 문항 점수를 쓴다(합계는 부르는 쪽이 resumMany 로). 다시 매긴 점수도 'auto' 로 남겨, 정답을 또 바로잡으면 또 매길 수 있다 */
export async function regradeWrite(tx: Tx, plan: RegradePlan): Promise<void> {
  const v = plan.rows.flatMap((r) => r.items.map((i) => ({ a: r.id, i: i.item_id, s: i.to, c: i.to > 0 })));
  await tx`update assess.item_scores s set score = v.s, correct = v.c, ver = s.ver + 1, updated_at = now(), updated_by = 'auto'
    from jsonb_to_recordset(${tx.json(v as never)}) as v(a bigint, i bigint, s numeric, c boolean) where s.attempt_id = v.a and s.item_id = v.i`;
}
