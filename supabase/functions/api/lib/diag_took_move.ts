// 진단 학급의 이름을 고칠 때, 옛 이름으로 적힌 응시의 배정 반(assess.attempts.class_name — 학급을 이름 글자로 들고 있음)을 새 이름으로 함께 바꾼다.
//   저절로 바꾸지 않는다: 저장 전에 몇 건인지 알리고, 화면이 [함께 바꾸기]를 고른 때만(총괄 결정 01-02). 바꾸지 않으면 그 응시의 성적표에는 옛 이름이 나간다.
//   그 작업공간 · 그 학년의 남은 진단 응시만. 삭제한 응시는 세지도 바꾸지도 않는다.
//   아직 쓰지 않은 입장 코드(시작 전 · 기한 안)에 적힌 학급도 함께 — 그 코드로 시작하면 코드에 적힌 학급이 응시의 배정 반이 된다. 이미 쓴 코드는 응시 쪽에서 바뀌므로 두고, 못 쓰게 한 코드 · 기한이 지난 코드는 시작할 수 없어 둔다.
//   잠금 차례는 lib/diag_locks.ts: 입장 코드 줄(6) → 응시 줄(9).
import type { Tx } from "./db.ts";
import { log } from "./audit.ts";
import { normGrade } from "./diag_calc.ts";
import { DIAG } from "./diag_data.ts";
import { notStarted } from "./diag_exam.ts";
import type { Rename } from "./diag_avg_move.ts";
import { sha256 } from "./util.ts";

export interface Took extends Rename { ids: number[]; codes: number[] }

/** 옛 이름으로 적힌 응시(ids)나 아직 쓰지 않은 입장 코드(codes)가 있는 이름 바꾸기만(없으면 빈 목록). 세고 바꾸는 사이에 다른 분이 고치거나 학생이 그 코드로 시작하지 못하게 잠근다.
 *  코드를 먼저 잠그므로, 막 시작한 학생의 코드는 빠지고 그 응시가 뒤에서 세어진다 */
export async function tookRows(tx: Tx, ws: string, grade: string, renames: Rename[]): Promise<Took[]> {
  if (!renames.length) return [];
  const from = renames.map((r) => r.from);
  const codes = await tx`select id::int as id, grade, class_name from assess.diag_sessions where workspace_id = ${ws} and class_name = any(${from}::text[]) and ${notStarted(tx)} order by id for update`;
  const rows = await tx`select a.id::int as id, a.grade_at, a.class_name from assess.attempts a join assess.assessments s on s.id = a.assessment_id
    where s.workspace_id = ${ws} and s.kind = 'diag' and a.kind = 'diag' and a.deleted_at is null and a.class_name = any(${from}::text[]) order by a.id for update of a`;
  const of = (xs: { [k: string]: unknown }[], key: string, name: string) => xs.filter((x) => x.class_name === name && normGrade(x[key] as string | null) === grade).map((x) => x.id as number);
  return renames.map((r) => ({ ...r, ids: of(rows, "grade_at", r.from), codes: of(codes, "grade", r.from) })).filter((r) => r.ids.length || r.codes.length);
}
/** 화면이 본 것(이름 · 응시 · 입장 코드)의 지문: 묻는 사이 늘거나 줄면 달라져 다시 묻는다 */
export const tookSig = async (took: Took[]): Promise<string> => (await sha256(JSON.stringify(took))).slice(0, 16);

/** 한 문장으로 바꾼다(이름을 맞바꿔도 섞이지 않음). 바뀐 내역은 이름마다 한 줄 — 어느 응시인지 남겨 되돌릴 수 있게 */
export async function moveTook(tx: Tx, ws: string, grade: string, took: Took[], email: string): Promise<void> {
  const all = (k: "ids" | "codes") => [took.flatMap((t) => t[k]), took.flatMap((t) => t[k].map(() => t.to))] as const, [ids, to] = all("ids"), [codes, codeTo] = all("codes");
  await tx`update assess.diag_sessions s set class_name = x.to_name, ver = s.ver + 1, updated_at = now() from unnest(${codes}::bigint[], ${codeTo}::text[]) as x(id, to_name) where s.id = x.id`;
  await tx`update assess.attempts a set class_name = x.to_name, ver = a.ver + 1, updated_by = ${email}, updated_at = now()
    from unnest(${ids}::bigint[], ${to}::text[]) as x(id, to_name) where a.id = x.id`;
  for (const t of took) {
    const d = { grade, from: t.from, to: t.to };
    if (t.ids.length) await log(tx, email, "진단 응시의 배정 반 함께 바꿈", { ...d, count: t.ids.length, attempt_id: t.ids }, ws, DIAG);
    if (t.codes.length) await log(tx, email, "진단 입장 코드의 학급 함께 바꿈", { ...d, count: t.codes.length, id: t.codes }, ws, DIAG);
  }
}
