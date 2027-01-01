// 시험지 복사의 '학생 기록 복사'(대조서 S-17 — 원본 COPY_EXAM 이 학생 시트까지 복사하던 것).
//   옛 시험지의 진단 시험(assess) 아래 문항 줄 · 응시 줄(지운 표시가 없는 것) · 문항 점수 · 코멘트를 새 시험지의 진단 시험으로 복사한다.
//   문항 줄의 문제은행 문항(bank_question_id)은 같이 복사한 새 문항으로 바꾸고, 문항을 복사하지 않았으면 비운다.
//   시작할 때의 시험지(assess.snaps)는 내용 그대로 새 시험으로 복사한다(문제은행 번호도 옛것 — 그때 본 문항이라는 표시).
//   입장 코드(diag_sessions)와 칸 변경 기록은 복사하지 않는다(코드는 한 번 쓰는 것, 기록은 옛 시험의 것).
//   칸 목록은 DB 에서 읽는다(뒤에 칸이 더해져도 빠뜨리지 않게). 줄은 jsonb 로 읽어 번호만 바꾼 뒤 jsonb_populate_record 로 넣는다.
import type { Tx } from "./db.ts";

type Row = Record<string, unknown>;
const cache = new Map<string, string[]>();
/** 손으로 넣는 칸(번호 칸·자동 칸 빼고) */
async function colsOf(tx: Tx, table: string): Promise<string[]> {
  if (!cache.has(table)) {
    const rows = await tx`select column_name from information_schema.columns
      where table_schema = 'assess' and table_name = ${table} and is_identity = 'NO' and is_generated = 'NEVER' order by ordinal_position`;
    cache.set(table, rows.map((r) => r.column_name as string));
  }
  return cache.get(table)!;
}

/** 옛 진단 시험 → 새 진단 시험. qmap: 옛 문제은행 문항 번호 → 새 번호(문항을 복사하지 않았으면 빈 지도). 돌려주는 값 = 복사한 응시 수 */
export async function copyRecords(tx: Tx, fromA: number, toA: number, qmap: Map<number, number>, by: string): Promise<number> {
  const atts = (await tx`select to_jsonb(a) as j from assess.attempts a where assessment_id = ${fromA} and deleted_at is null order by id`).map((r) => r.j as Row);
  if (!atts.length) return 0;
  const secs = new Map<number, number>();
  for (const s of await tx`select id::int as id, key, name, sort, rev from assess.sections where assessment_id = ${fromA} order by id`) {
    const [n] = await tx`insert into assess.sections (assessment_id, key, name, sort, rev) values (${toA}, ${s.key}, ${s.name}, ${s.sort}, ${s.rev})
      on conflict (assessment_id, key) do update set name = excluded.name returning id::int as id`;
    secs.set(s.id as number, n.id as number);
  }
  const snaps = new Map<number, number>();
  for (const s of await tx`with made as (insert into assess.snaps (assessment_id, kind, src_id, hash, body) select ${toA}, kind, src_id, hash, body from assess.snaps where assessment_id = ${fromA}
      on conflict (assessment_id, kind, src_id, hash) do nothing returning id, kind, src_id, hash)
    select o.id::int as was, m.id::int as now from assess.snaps o join made m using (kind, src_id, hash) where o.assessment_id = ${fromA}`) snaps.set(s.was as number, s.now as number);
  const snapOf = (v: unknown) => (v == null ? null : snaps.get(Number(v)) ?? null);
  const ic = await colsOf(tx, "items"), ac = await colsOf(tx, "attempts");
  const items = new Map<number, number>();
  for (const r of await tx`select to_jsonb(i) as j from assess.items i where assessment_id = ${fromA} order by id`) {
    const it = r.j as Row;
    const qid = it.bank_question_id == null ? null : qmap.get(Number(it.bank_question_id)) ?? null;
    const v = { ...it, assessment_id: toA, section_id: secs.get(Number(it.section_id)), bank_question_id: qid, snap_id: snapOf(it.snap_id), bundle_snap_id: snapOf(it.bundle_snap_id) };
    const [n] = await tx`insert into assess.items (${tx(ic)}) select ${tx(ic)} from jsonb_populate_record(null::assess.items, ${tx.json(v as never)}) returning id::int as id`;
    items.set(Number(it.id), n.id as number);
  }
  const amap = new Map<number, number>();
  const now = new Date().toISOString();
  for (const a of atts) {
    const v = { ...a, assessment_id: toA, ver: 1, created_by: by, updated_by: by, created_at: now, updated_at: now };
    const [n] = await tx`insert into assess.attempts (${tx(ac)}) select ${tx(ac)} from jsonb_populate_record(null::assess.attempts, ${tx.json(v as never)}) returning id::int as id`;
    amap.set(Number(a.id), n.id as number);
  }
  const ids = [...amap.keys()];
  const sc = await colsOf(tx, "item_scores");
  const scores = (await tx`select to_jsonb(s) as j from assess.item_scores s where attempt_id = any(${ids}::bigint[])`)
    .map((r) => r.j as Row).filter((s) => items.has(Number(s.item_id)))
    .map((s) => ({ ...s, attempt_id: amap.get(Number(s.attempt_id)), item_id: items.get(Number(s.item_id)) }));
  for (let i = 0; i < scores.length; i += 2000) {
    await tx`insert into assess.item_scores (${tx(sc)}) select ${tx(sc)} from jsonb_populate_recordset(null::assess.item_scores, ${tx.json(scores.slice(i, i + 2000) as never)})`;
  }
  const cc = await colsOf(tx, "attempt_comments");
  const comments = (await tx`select to_jsonb(c) as j from assess.attempt_comments c where attempt_id = any(${ids}::bigint[])`)
    .map((r) => ({ ...(r.j as Row), attempt_id: amap.get(Number((r.j as Row).attempt_id)) }));
  if (comments.length) await tx`insert into assess.attempt_comments (${tx(cc)}) select ${tx(cc)} from jsonb_populate_recordset(null::assess.attempt_comments, ${tx.json(comments as never)})`;
  return atts.length;
}
