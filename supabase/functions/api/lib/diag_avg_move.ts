// 진단 학급의 이름을 고치면 그 학년 · 그 학급의 평균 줄(assess.diag_class_avg — 학급을 이름 글자로 들고 있음)을 새 이름으로 복사한다.
//   복사하지 않으면 새 이름에는 평균이 없어 성적표의 학급 추천 · 학급 평균 비교가 다른 학급으로 틀어진다(총괄 결정 01-01).
//   옛 이름의 줄은 남긴다 — 지난 응시에 적힌 학급 이름은 고치지 않으므로, 그 성적표의 학급 평균이 달라지지 않게(추천 · 최저학급은 등록 학급만 봐서 남은 줄을 쓰지 않는다).
//   새 이름에 다른 평균이 이미 있으면(이번에 함께 복사되는 줄은 빼고) 덮어쓰지 않는다 — 화면이 저장 전에 두 평균을 보이고 묻는다.
import type { Tx } from "./db.ts";

export interface AvgVal { listening: number; reading: number; writing: number; vocab: number; grammar: number; total: number | null }
interface AvgRow extends AvgVal { class_name: string }
export interface Rename { from: string; to: string }
/** 새 이름에 있던 평균(kept)을 그대로 쓰고 지금 평균(now)은 옮기지 않는 학급 */
export interface AvgClash extends Rename { now: AvgVal; kept: AvgVal }

const val = ({ listening, reading, writing, vocab, grammar, total }: AvgRow): AvgVal => ({ listening, reading, writing, vocab, grammar, total });

const eq = (a: AvgRow, b: AvgRow): boolean => JSON.stringify(val(a)) === JSON.stringify(val(b));
/** 복사할 줄과 못 하는 줄. 이름을 맞바꾸거나(A↔B) 이어 바꾸는(A→B→C) 저장은 함께 복사하고, 막힌 줄이 그대로 남아 막히는 줄도 따라 막는다 */
export function planAvgMove(rows: AvgRow[], renames: Rename[]): { copy: ({ to: string } & AvgVal)[]; clash: AvgClash[] } {
  const at = new Map(rows.map((r) => [r.class_name, r]));
  let go = renames.filter((x) => at.has(x.from));
  const clash: AvgClash[] = [];
  for (let more = true; more;) {
    const leaves = new Set(go.map((x) => x.from)), held = go.filter((x) => at.has(x.to) && !leaves.has(x.to) && !eq(at.get(x.from)!, at.get(x.to)!));
    more = held.length > 0;
    for (const x of held) clash.push({ ...x, now: val(at.get(x.from)!), kept: val(at.get(x.to)!) });
    go = go.filter((x) => !held.includes(x));
  }
  return { copy: go.map((x) => ({ to: x.to, ...val(at.get(x.from)!) })), clash };
}
/** 학년의 평균 줄을 잠그고 읽는다(학급 평균 저장과 같은 자물쇠) */
export async function avgRows(tx: Tx, ws: string, grade: string): Promise<AvgRow[]> {
  await tx`select pg_advisory_xact_lock(hashtext(${`diag:avg:${ws}:${grade}`}))`;
  return (await tx`select class_name, listening::float8 as listening, reading::float8 as reading, writing::float8 as writing, vocab::float8 as vocab,
    grammar::float8 as grammar, total::float8 as total from assess.diag_class_avg where workspace_id = ${ws} and grade = ${grade} order by class_name`) as unknown as AvgRow[];
}
/** 미리 읽어 둔 값을 새 이름의 줄에 쓴다(맞바꾸기도 차례와 상관없음). 값이 같으면 그대로 */
export async function copyAvg(tx: Tx, ws: string, grade: string, copy: ({ to: string } & AvgVal)[], email: string): Promise<void> {
  for (const c of copy) {
    await tx`insert into assess.diag_class_avg as d (workspace_id, grade, class_name, listening, reading, writing, vocab, grammar, total, updated_by)
      values (${ws}, ${grade}, ${c.to}, ${c.listening}, ${c.reading}, ${c.writing}, ${c.vocab}, ${c.grammar}, ${c.total}, ${email})
      on conflict (workspace_id, grade, class_name) do update set listening = excluded.listening, reading = excluded.reading, writing = excluded.writing, vocab = excluded.vocab,
        grammar = excluded.grammar, total = excluded.total, ver = d.ver + 1, updated_by = excluded.updated_by, updated_at = now()
      where (d.listening, d.reading, d.writing, d.vocab, d.grammar, d.total) is distinct from (excluded.listening, excluded.reading, excluded.writing, excluded.vocab, excluded.grammar, excluded.total)`;
  }
}
