// 진단 학급의 이름을 고칠 때, 옛 이름으로 적힌 응시의 배정 반(assess.attempts.class_name — 학급을 이름 글자로 들고 있음)을 새 이름으로 함께 바꾼다.
//   저절로 바꾸지 않는다: 저장 전에 몇 건인지 알리고, 화면이 [함께 바꾸기]를 고른 때만(총괄 결정 01-02). 바꾸지 않으면 그 응시의 성적표에는 옛 이름이 나간다.
//   그 작업공간 · 그 학년의 남은 진단 응시만. 삭제한 응시는 세지도 바꾸지도 않는다.
import type { Tx } from "./db.ts";
import { log } from "./audit.ts";
import { normGrade } from "./diag_calc.ts";
import { DIAG } from "./diag_data.ts";
import type { Rename } from "./diag_avg_move.ts";
import { sha256 } from "./util.ts";

export interface Took extends Rename { ids: number[] }

/** 옛 이름으로 적힌 응시가 있는 이름 바꾸기만(없으면 빈 목록). 세는 동안과 바꾸는 사이에 다른 분이 그 응시를 고치지 못하게 잠근다 */
export async function tookRows(tx: Tx, ws: string, grade: string, renames: Rename[]): Promise<Took[]> {
  if (!renames.length) return [];
  const rows = await tx`select a.id::int as id, a.grade_at, a.class_name from assess.attempts a join assess.assessments s on s.id = a.assessment_id
    where s.workspace_id = ${ws} and s.kind = 'diag' and a.kind = 'diag' and a.deleted_at is null and a.class_name = any(${renames.map((r) => r.from)}::text[]) order by a.id for update of a`;
  const mine = rows.filter((r) => normGrade(r.grade_at as string | null) === grade);
  return renames.map((r) => ({ ...r, ids: mine.filter((x) => x.class_name === r.from).map((x) => x.id as number) })).filter((r) => r.ids.length);
}
/** 화면이 본 것(이름 · 응시)의 지문: 묻는 사이 응시가 늘거나 줄면 달라져 다시 묻는다 */
export const tookSig = async (took: Took[]): Promise<string> => (await sha256(JSON.stringify(took))).slice(0, 16);

/** 한 문장으로 바꾼다(이름을 맞바꿔도 섞이지 않음). 바뀐 내역은 이름마다 한 줄 — 어느 응시인지 남겨 되돌릴 수 있게 */
export async function moveTook(tx: Tx, ws: string, grade: string, took: Took[], email: string): Promise<void> {
  const ids = took.flatMap((t) => t.ids), to = took.flatMap((t) => t.ids.map(() => t.to));
  await tx`update assess.attempts a set class_name = x.to_name, ver = a.ver + 1, updated_by = ${email}, updated_at = now()
    from unnest(${ids}::bigint[], ${to}::text[]) as x(id, to_name) where a.id = x.id`;
  for (const t of took) await log(tx, email, "진단 응시의 배정 반 함께 바꿈", { grade, from: t.from, to: t.to, count: t.ids.length, attempt_id: t.ids }, ws, DIAG);
}
