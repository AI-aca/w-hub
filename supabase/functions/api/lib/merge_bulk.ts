// 같은 학생 확인 › 내신 — 갈래별로 한 번에 확정 · 묶음 되돌리기. 권하는 답은 lib/merge_plan.ts, 한 건을 바꾸는 일은 lib/merge_apply.ts(한 건씩 고를 때와 같은 길).
//   확정: 화면이 보던 갈래(grp)와 지금 다시 계산한 갈래가 같은 건만 바꾼다. 달라졌거나 이미 고른 건은 건너뛰고 개수로 알린다.
//   묶음 번호(batch)를 건마다 payload.decision 에 남긴다 — 새 표·새 칸 없음. 화면이 여러 번에 나눠 보내도 같은 번호를 쓴다.
//   되돌리기: 묶음의 건을 하나씩(savepoint) 되돌리고, 막힌 건은 까닭과 함께 남긴다.
import type { Tx } from "./db.ts";
import { log } from "./audit.ts";
import { Fail } from "./util.ts";
import { loadItems } from "./merge_review.ts";
import { type Grp, plansOf } from "./merge_plan.ts";
import { slipOf } from "./merge_slip.ts";
import { settle, undo } from "./merge_apply.ts";

/** 한 번에 받는 건수(문장·연결 시간 한도 안에서 끝나게). 화면이 이만큼씩 나눠 보낸다 */
export const MAX_BULK = 40;
export interface Pick { id: number; grp: Grp }

export async function confirmMany(tx: Tx, ws: string, picks: Pick[], batch: string, by: string): Promise<{ done: number; created: number; skipped: number }> {
  const want = new Map(picks.map((p) => [p.id, p.grp]));
  // 반 어긋남(slip)은 짝 기록도 함께 끝나므로 짝까지 처음에 잠근다
  const slips = picks.filter((p) => p.grp === "slip").map((p) => p.id);
  const mates = slips.length ? (await loadItems(tx, slips)).flatMap((x) => x.cands.filter((c) => c.kind === "record" && !c.sure).map((c) => Number(c.id.slice(2)))) : [];
  // 잠금 차례는 한 건 고르기와 같게: 확인 목록 줄(번호 차례) → 성적 줄(번호 차례)
  const ids = (await tx`select id::int as id from people.merge_queue where id = any(${[...new Set([...want.keys(), ...mates])]}::bigint[]) and workspace_id = ${ws} and source = 'naesin' and status = 'open' order by id for update`).map((r) => r.id as number);
  const rowsOf = (xs: Awaited<ReturnType<typeof loadItems>>) => new Map(xs.map((x) => [x.id, x.rows.map((r) => r.id).join()]));
  const first = ids.length ? await loadItems(tx, ids) : [], before = rowsOf(first);
  const aids = first.flatMap((x) => x.rows.map((r) => r.id));
  if (aids.length) await tx`select id from assess.attempts where id = any(${aids}::bigint[]) order by id for update`;
  let done = 0, created = 0, rows = 0;
  const queues: number[] = [];
  const now = ids.length ? await loadItems(tx, ids) : [];
  const plans = plansOf(now, slips.length ? await slipOf(tx, ws) : () => false);
  for (const it of now) {
    const p = plans.get(it.id);
    if (!p || p.lead || p.grp !== want.get(it.id) || before.get(it.id) !== it.rows.map((r) => r.id).join()) continue;
    try {
      rows += (await tx.savepoint((sp) => settle(sp as unknown as Tx, ws, it, p.kind, p.to, by, batch))).moved;
    } catch (e) {
      if (!(e instanceof Fail)) throw e;
      continue; // 그사이 바뀌어 할 수 없는 건은 남긴다
    }
    done++; created += p.adds; queues.push(it.id);
  }
  if (done) await log(tx, by, "같은 학생 한 번에 확정", { source: "naesin", batch, queues, rows, created, skipped: picks.length - done }, ws, "students");
  return { done, created, skipped: picks.length - done };
}

/** 묶음 되돌리기 한 번(MAX_BULK 건). 늦게 확정한 건부터, before 보다 작은 번호만. next = 이어서 부를 before(없으면 끝) */
export async function undoMany(tx: Tx, ws: string, batch: string, before: number | null, by: string): Promise<{ undone: number; left: { id: number; name: string; why: string }[]; next: number | null }> {
  const qs = await tx`select id::int as id from people.merge_queue where workspace_id = ${ws} and source = 'naesin' and status = 'done'
                        and payload->'decision'->>'batch' = ${batch} and (${before === null} or id < ${before ?? 0}) order by id desc limit ${MAX_BULK}`;
  let undone = 0;
  const bad: { id: number; why: string }[] = [];
  for (const { id } of qs) {
    try {
      await tx.savepoint((sp) => undo(sp as unknown as Tx, ws, id as number, by));
      undone++;
    } catch (e) {
      if (!(e instanceof Fail)) throw e;
      bad.push({ id: id as number, why: e.message });
    }
  }
  const names = new Map((bad.length ? await loadItems(tx, bad.map((b) => b.id)) : []).map((x) => [x.id, x.no ? `${x.name}${x.no}` : x.name]));
  return { undone, left: bad.map((b) => ({ ...b, name: names.get(b.id) ?? "" })), next: qs.length === MAX_BULK ? qs[qs.length - 1].id as number : null };
}
