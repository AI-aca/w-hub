// 문제은행 되살리기 상자(bank.trash, 0034): 문항·묶음을 지우기 직전에 줄 그대로 남기고(toTrash*), 되살릴 때 같은 번호(id)로 다시 넣는다(restore*).
//   문항: 그 문항을 가리키던 시험 문항(assess.items.bank_question_id — 지우면 빈 값이 됨)을 다시 잇는다 · 원래 번호 자리에 끼우고 뒤 번호를 민다.
//   묶음: 묶였던 문항 가운데 아직 있고 다른 묶음에 들지 않은 문항을 다시 묶는다.
//   이어 있던 그림·묶음이 그사이 없어졌으면 그 칸만 비운다(되살리기 자체는 된다).
import type { Tx } from "./db.ts";
import { relink, renumber } from "./bank_data.ts";
import { richPlain } from "./rich_text.ts";

type Row = Record<string, unknown>;
const short = (s: unknown, n = 60) => { const t = richPlain(s); return t.length > n ? t.slice(0, n) + "…" : t; };

/** 문항을 지우기 직전에 */
export async function toTrashQuestion(tx: Tx, ws: string, paperId: number, id: number, by: string): Promise<void> {
  const [row] = await tx`select to_jsonb(q) as j from bank.questions q where id = ${id}`;
  const items = (await tx`select id::int as id from assess.items where bank_question_id = ${id}`).map((r) => r.id as number);
  const q = row.j as Row;
  await tx`insert into bank.trash (workspace_id, paper_id, kind, label, data, deleted_by)
    values (${ws}, ${paperId}, 'question', ${`${q.no}번 · ${short(q.title_html) || "질문 없음"}`}, ${tx.json({ row: q, items } as never)}, ${by})`;
}
/** 묶음을 지우기 직전에(묶였던 문항 번호도) */
export async function toTrashBundle(tx: Tx, ws: string, paperId: number, id: number, by: string): Promise<void> {
  const [row] = await tx`select to_jsonb(b) as j from bank.bundles b where id = ${id}`;
  const qids = (await tx`select id::int as id from bank.questions where bundle_id = ${id} order by no`).map((r) => r.id as number);
  const b = row.j as Row;
  await tx`insert into bank.trash (workspace_id, paper_id, kind, label, data, deleted_by)
    values (${ws}, ${paperId}, 'bundle', ${`묶음 · ${short(b.title) || short(b.body_html, 40) || "비어 있음"}${b.linked_nos ? ` (${b.linked_nos}번)` : ""}`}, ${tx.json({ row: b, questions: qids } as never)}, ${by})`;
}

/** 이 시험지에 아직 있는 그림·소리만(없어졌으면 빈 값) */
async function mediaOr(tx: Tx, ws: string, v: unknown): Promise<number | null> {
  if (v == null) return null;
  return (await tx`select 1 from bank.media where id = ${Number(v)} and workspace_id = ${ws}`).length ? Number(v) : null;
}

/** 문항 되살리기: 같은 id · 원래 번호 자리(문항 수보다 크면 맨 뒤) */
export async function restoreQuestion(tx: Tx, ws: string, paperId: number, data: { row: Row; items: number[] }, by: string): Promise<number> {
  const r = { ...data.row };
  const id = Number(r.id);
  if ((await tx`select 1 from bank.questions where id = ${id}`).length) return id; // 이미 있음(두 번 되살리기를 막는 줄 잠금 뒤라 오지 않음)
  if (r.bundle_id != null && !(await tx`select 1 from bank.bundles where id = ${Number(r.bundle_id)} and paper_id = ${paperId}`).length) r.bundle_id = null;
  r.image_media_id = await mediaOr(tx, ws, r.image_media_id);
  const [n] = await tx`select count(*)::int as n from bank.questions where paper_id = ${paperId}`;
  const at = Math.min(Math.max(1, Number(r.no) || n.n + 1), n.n + 1);
  r.no = n.n + 1; r.ver = Number(r.ver ?? 1) + 1; r.updated_by = by; r.updated_at = new Date().toISOString();
  await tx`insert into bank.questions overriding system value select * from jsonb_populate_record(null::bank.questions, ${tx.json(r as never)})`;
  const order = (await tx`select id::int as id from bank.questions where paper_id = ${paperId} and id <> ${id} order by no, id`).map((x) => x.id as number);
  order.splice(at - 1, 0, id);
  await renumber(tx, paperId, order);
  if (data.items?.length) await tx`update assess.items set bank_question_id = ${id} where id = any(${data.items}::bigint[]) and bank_question_id is null`;
  await relink(tx, paperId);
  return id;
}

/** 묶음 되살리기: 같은 id · 묶였던 문항 가운데 지금 묶음이 없는 문항만 다시 묶음 */
export async function restoreBundle(tx: Tx, ws: string, paperId: number, data: { row: Row; questions: number[] }, by: string): Promise<number> {
  const r = { ...data.row };
  const id = Number(r.id);
  if ((await tx`select 1 from bank.bundles where id = ${id}`).length) return id;
  r.image_media_id = await mediaOr(tx, ws, r.image_media_id);
  r.audio_media_id = await mediaOr(tx, ws, r.audio_media_id);
  const [s] = await tx`select coalesce(max(sort), -1)::int + 1 as n from bank.bundles where paper_id = ${paperId}`;
  r.sort = s.n; r.ver = Number(r.ver ?? 1) + 1; r.updated_by = by; r.updated_at = new Date().toISOString(); r.linked_nos = "";
  await tx`insert into bank.bundles overriding system value select * from jsonb_populate_record(null::bank.bundles, ${tx.json(r as never)})`;
  if (data.questions?.length) {
    await tx`update bank.questions set bundle_id = ${id}, ver = ver + 1, updated_by = ${by}, updated_at = now()
      where paper_id = ${paperId} and id = any(${data.questions}::bigint[]) and bundle_id is null`;
  }
  await relink(tx, paperId);
  return id;
}

/** 시험지 비우기 직전에: 묶음 전부 · 문항 전부(번호 차례, 가리키던 시험 문항과 함께)를 한 줄로 */
export async function toTrashClear(tx: Tx, ws: string, paperId: number, by: string): Promise<void> {
  const bundles = (await tx`select to_jsonb(b) as j from bank.bundles b where paper_id = ${paperId} order by sort, id`).map((r) => r.j);
  const questions = (await tx`select to_jsonb(q) as j, coalesce((select array_agg(i.id::int order by i.id) from assess.items i where i.bank_question_id = q.id), '{}') as items
    from bank.questions q where paper_id = ${paperId} order by no, id`).map((r) => ({ row: r.j, items: r.items }));
  if (!bundles.length && !questions.length) return;
  await tx`insert into bank.trash (workspace_id, paper_id, kind, label, data, deleted_by)
    values (${ws}, ${paperId}, 'clear', ${`시험지 비우기 · 문항 ${questions.length}개 · 묶음 ${bundles.length}개`}, ${tx.json({ bundles, questions } as never)}, ${by})`;
}
/** 비우기 되살리기: 묶음을 먼저, 문항은 지금 문항 뒤에 원래 차례대로. 그사이 같은 번호(id)로 다시 생긴 것은 건너뜀. 되살린 문항 수 */
export async function restoreClear(tx: Tx, ws: string, paperId: number, data: { bundles: Row[]; questions: { row: Row; items: number[] }[] }, by: string): Promise<number> {
  for (const b of data.bundles ?? []) await restoreBundle(tx, ws, paperId, { row: b, questions: [] }, by);
  let n = 0;
  for (const q of data.questions ?? []) {
    const r: Row = { ...q.row, no: 999 }; // 맨 뒤에(원래 차례대로 이어 붙음)
    if ((await tx`select 1 from bank.questions where id = ${Number(r.id)}`).length) continue;
    await restoreQuestion(tx, ws, paperId, { row: r, items: q.items }, by);
    n++;
  }
  return n;
}
