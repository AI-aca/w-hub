// 삭제한(감춘) 학생 리포트(원장님 12-30, 0058 class.report_sets.deleted_at). 입력 권한의 [삭제]는 감추기만 하고 글은 남는다. 관리 권한이 되살리거나 정말 삭제한다(areas/weekly/report_trash.ts).
// 감춘 리포트의 글은 어느 화면에도 새지 않아야 한다: 목록 · 열기는 lib/report_range.ts setsOf 가 거르고, 번호(k)로 글을 바로 읽는 곳은 여기 hiddenKs 로 거른다.
import { logChanges } from "./class_change.ts";
import type { Tx } from "./db.ts";
import { type Gone, goneOf } from "./report_gone.ts";
import { foldedNos } from "./report_merge.ts";

/** 감춘 리포트의 번호(학기 · k). 합칠 때 안 보이게 남긴 글의 번호까지 */
export async function hiddenKs(tx: Tx, termIds: number[]): Promise<{ term_id: number; k: number }[]> {
  if (!termIds.length) return [];
  const rows = await tx`select s.term_id::int as term_id, s.no::int as no, c.workspace_id as ws from class.report_sets s join class.terms t on t.id = s.term_id join class.courses c on c.id = t.course_id
    where s.term_id = any(${termIds}::bigint[]) and s.deleted_at is not null order by s.term_id, s.no`;
  const out: { term_id: number; k: number }[] = [];
  for (const r of rows) for (const k of [r.no as number, ...(await foldedNos(tx, r.ws as string, r.term_id as number, r.no as number))]) out.push({ term_id: r.term_id as number, k });
  return out;
}

/** 정말 삭제한 리포트의 번호(학기 · k, 합칠 때 안 보이게 남긴 글의 번호까지). 줄은 없어졌으므로 바뀐 내역에서 찾는다 — 번호는 다시 쓰지 않는다(0053) */
export async function purgedKs(tx: Tx, termIds: number[]): Promise<{ term_id: number; k: number }[]> {
  if (!termIds.length) return [];
  const rows = await tx`select distinct term_id::int as term_id, ref_id::int as no, workspace_id as ws from class.change_log where term_id = any(${termIds}::bigint[]) and target = 'report' and field = 'purge'`;
  const out: { term_id: number; k: number }[] = [];
  for (const r of rows) for (const k of [r.no as number, ...(await foldedNos(tx, r.ws as string, r.term_id as number, r.no as number))]) out.push({ term_id: r.term_id as number, k });
  return out;
}

/** 정말 삭제하면 없어지는 글(합칠 때 안 보이게 남긴 글까지). 줄을 먼저 잡는다 */
export async function goneAll(tx: Tx, ws: string, term: number, no: number): Promise<{ ks: number[]; gone: Gone[] }> {
  await tx`select 1 from class.report_sets where term_id = ${term} and no = ${no} for update`;
  const ks = [no, ...(await foldedNos(tx, ws, term, no))];
  return { ks, gone: await goneOf(tx, term, no, ks) };
}

/** 정말 삭제: 글 전체를 바뀐 내역에 학생마다 남기고 지운다. 발송 기록은 남긴다 */
export async function purgeSet(tx: Tx, ws: string, email: string, t: { id: number; course_id: number }, s: { no: number; name: string }, x: { ks: number[]; gone: Gone[] }): Promise<void> {
  const at = { course_id: t.course_id, term_id: t.id, target: "report", kind: "delete", ref_id: s.no, after: null, label: s.name } as const;
  await logChanges(tx, ws, email, [...x.gone.map((g) => ({ ...at, field: "all", student_id: g.student_id, before: g.text })), { ...at, field: "purge", before: s.name }]);
  await tx`delete from class.reports where term_id = ${t.id} and k = any(${x.ks}::int[])`;
  await tx`delete from class.report_plans where term_id = ${t.id} and k = any(${x.ks}::int[])`;
  await tx`delete from class.report_sets where term_id = ${t.id} and no = ${s.no} and deleted_at is not null`;
}

/** 학기를 지울 때 그 학기의 감춘 리포트를 먼저 정말 삭제한다(그냥 두면 글이 바뀐 내역에도 남지 않고 함께 지워진다) */
export async function purgeTerm(tx: Tx, ws: string, email: string, t: { id: number; course_id: number }): Promise<void> {
  for (const s of await tx`select no::int as no, name from class.report_sets where term_id = ${t.id} and deleted_at is not null order by no`) {
    await purgeSet(tx, ws, email, t, { no: s.no as number, name: s.name as string }, await goneAll(tx, ws, t.id, s.no as number));
  }
}

/** 되살릴 때 쓸 이름: 겹치지 않으면 그대로, 겹치면 뒤에 (되살림), 그것도 있으면 (되살림 2) …. 이름은 30자까지 */
export function backName(name: string, taken: (n: string) => boolean): string {
  let out = name;
  for (let i = 1; taken(out); i++) { const tail = i === 1 ? " (되살림)" : ` (되살림 ${i})`; out = name.slice(0, 30 - tail.length).trimEnd() + tail; }
  return out;
}
