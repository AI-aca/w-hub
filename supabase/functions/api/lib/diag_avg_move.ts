// 진단 학급의 이름을 고치면 그 학년 · 그 학급의 평균 줄(assess.diag_class_avg — 학급을 이름 글자로 들고 있음)도 새 이름으로 옮긴다.
//   옮기지 않으면 새 이름에는 평균이 없어 성적표의 학급 추천 · 학급 평균 비교가 다른 학급으로 틀어진다(총괄 결정 01-01).
//   새 이름에 전에 넣어 둔 평균이 있으면(이번에 함께 옮겨 가는 줄은 빼고) 덮어쓰지 않고 두 줄 다 그대로 둔다 — 화면이 저장 전에 두 평균을 보이고 묻는다.
//   지난 응시에 적힌 학급 이름은 고치지 않는다.
import type { Tx } from "./db.ts";

export interface AvgVal { listening: number; reading: number; writing: number; vocab: number; grammar: number; total: number | null }
interface AvgRow extends AvgVal { id: number; class_name: string }
export interface Rename { from: string; to: string }
/** 새 이름에 있던 평균(kept)을 그대로 쓰고 지금 평균(now)은 옮기지 않는 학급 */
export interface AvgClash extends Rename { now: AvgVal; kept: AvgVal }

const val = ({ listening, reading, writing, vocab, grammar, total }: AvgRow): AvgVal => ({ listening, reading, writing, vocab, grammar, total });

/** 옮길 줄과 옮기지 못하는 줄. 이름을 맞바꾸거나(A↔B) 이어 바꾸는(A→B→C) 저장은 함께 옮기고, 막힌 줄이 그대로 남아 막히는 줄도 따라 막는다 */
export function planAvgMove(rows: AvgRow[], renames: Rename[]): { move: { id: number; to: string }[]; clash: AvgClash[] } {
  const at = new Map(rows.map((r) => [r.class_name, r]));
  let go = renames.filter((x) => at.has(x.from));
  const clash: AvgClash[] = [];
  for (let more = true; more;) {
    const leaves = new Set(go.map((x) => x.from)), held = go.filter((x) => at.has(x.to) && !leaves.has(x.to));
    more = held.length > 0;
    for (const x of held) clash.push({ ...x, now: val(at.get(x.from)!), kept: val(at.get(x.to)!) });
    go = go.filter((x) => !held.includes(x));
  }
  return { move: go.map((x) => ({ id: at.get(x.from)!.id, to: x.to })), clash };
}
/** 학년의 평균 줄을 잠그고 읽는다(학급 평균 저장과 같은 자물쇠) */
export async function avgRows(tx: Tx, ws: string, grade: string): Promise<AvgRow[]> {
  await tx`select pg_advisory_xact_lock(hashtext(${`diag:avg:${ws}:${grade}`}))`;
  return (await tx`select id::int as id, class_name, listening::float8 as listening, reading::float8 as reading, writing::float8 as writing, vocab::float8 as vocab,
    grammar::float8 as grammar, total::float8 as total from assess.diag_class_avg where workspace_id = ${ws} and grade = ${grade} order by class_name`) as unknown as AvgRow[];
}
/** 맞바꾸기가 같은 이름 막기에 걸리지 않게 잠시 임시 이름으로 둔 뒤 제 이름을 준다 */
export async function moveAvg(tx: Tx, move: { id: number; to: string }[], email: string): Promise<void> {
  for (const m of move) await tx`update assess.diag_class_avg set class_name = ${`~${m.id}`} where id = ${m.id}`;
  for (const m of move) await tx`update assess.diag_class_avg set class_name = ${m.to}, ver = ver + 1, updated_by = ${email}, updated_at = now() where id = ${m.id}`;
}
