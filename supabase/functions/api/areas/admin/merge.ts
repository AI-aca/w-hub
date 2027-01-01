// 관리(원장 전용) › 같은 학생 확인(항목 67): 옮겨 오기 때 같은 사람인지 애매해 남긴 확인 목록(내신·모의고사)과, 아직 학생과 이어지지 않은 온라인 진단 응시를 원장님이 고른다.
//   읽기·추천 = lib/merge_review.ts, 고르기·되돌리기 = lib/merge_apply.ts. 온라인 진단은 읽기·고르기·한 번에 잇기 모두 lib/merge_diag.ts. 자동으로 합치지 않는다.
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str } from "../../lib/util.ts";
import { type Item, loadItems, queueCounts, queueIds, SOURCES, type Src } from "../../lib/merge_review.ts";
import { decide, type Kind, undo } from "../../lib/merge_apply.ts";
import { slipOf } from "../../lib/merge_slip.ts";
import { type Plan, plansOf, schoolsToSplit } from "../../lib/merge_plan.ts";
import { confirmMany, MAX_BULK, type Pick, undoMany } from "../../lib/merge_bulk.ts";
import { decideDiag, diagCounts, diagItems, findDiag, hasDiag, linkMany, MAX_LINK, undoDiag } from "../../lib/merge_diag.ts";

async function needWs(tx: Tx, raw: unknown): Promise<string> {
  if (typeof raw !== "string") fail("작업공간 형식이 올바르지 않습니다.");
  const ws = str(raw, 20);
  const [w] = await tx`select id from core.workspaces where id = ${ws}`;
  if (!w) fail("없는 작업공간입니다.");
  return ws;
}
const srcIn = (v: unknown): Src => {
  if (!SOURCES.includes(v as Src)) fail("내신·모의고사·온라인 진단 중에서 고르세요.");
  return v as Src;
};
const idIn = (v: unknown): number => {
  const n = Number(v);
  if (typeof v === "boolean" || !Number.isSafeInteger(n) || n < 1) fail("확인할 건을 고르세요.");
  return n;
};
/** 이 확인 건이 온라인 진단 것인가 */
const isDiag = async (tx: Tx, ws: string, id: number): Promise<boolean> =>
  (await tx`select 1 from people.merge_queue where id = ${id} and workspace_id = ${ws} and source = 'diag'`).length > 0;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const KINDS: readonly Kind[] = ["same", "separate", "split", "later"];
const GRPS = ["over", "gap", "school", "one", "split", "same", "slip"];
const uuidIn = (v: unknown): string => { const s = typeof v === "string" ? v.toLowerCase() : ""; if (!UUID.test(s)) fail("묶음 번호가 올바르지 않습니다."); return s; };

/** 내신: 권하는 답(갈래)과 학교별로 나눌 수 있는지를 붙인다 */
async function withPlans(tx: Tx, ws: string, xs: Item[], done: boolean) {
  const plans = !done && xs.some((x) => x.source === "naesin") ? plansOf(xs, await slipOf(tx, ws)) : new Map<number, Plan>();
  return xs.map((x) => ({ ...x, plan: plans.get(x.id) ?? null, can_split: !done && x.center_ok && !!schoolsToSplit(x) }));
}

export default [
  defineAction({
    name: "mergeList", who: "owner",
    run: async ({ tx, body: b }) => {
      const ws = await needWs(tx, b.ws);
      const diag = b.source === "diag", done = b.done === true;
      const items = diag ? (await diagItems(tx, ws, done)).map(({ attempts, decision, ...x }) => ({ ...x, rows: attempts, decision: decision as Record<string, unknown> | null }))
        : await withPlans(tx, ws, await loadItems(tx, await queueIds(tx, ws, srcIn(b.source ?? "naesin"), done)), done);
      // 화면에 줄 번호는 내지 않는다(개수만). 고른 기록은 무엇을 골랐는지만
      const out = items.map(({ rows: _r, decision, ...x }) => ({
        ...x, rows_n: _r.length,
        decision: decision ? { kind: decision.kind, to: decision.to, rows: Array.isArray(decision.rows) ? decision.rows.length : 0, created: !!decision.created, archived: !!decision.archived,
          // 함께 끝낸 짝 건(sib = 내가 처음 고른 건일 때 짝, by_queue = 짝이 처음 고른 건) — 화면이 두 줄을 구별하고 되돌리기 막힘에서 짝을 빼려고
          sib: Number(decision.sib) || null, by_queue: Number(decision.by_queue) || null,
          to2: ((decision.more as Record<string, unknown> | undefined)?.to as string) ?? null, batch: (decision.batch as string) ?? null } : null,
      }));
      // 끝낸 건의 '고른 학생' 이름(후보 칸에 없을 수 있음 — 새로 만든 학생 등)
      const tos = [...new Set(out.flatMap((x) => [x.decision?.to, x.decision?.to2]).filter(Boolean))] as string[];
      const names = tos.length ? await tx`select id::text as id, name, name_no::int as name_no, status from people.students where id = any(${tos}::uuid[])` : [];
      // 확정 전 안내에 쓰는 지금 명부 학생 수
      const [{ n: roster }] = await tx`select count(*)::int as n from people.students where workspace_id = ${ws} and status = 'active'`;
      // 온라인 진단 숫자는 그 영역이 있는 작업공간에만(없으면 화면이 탭을 그리지 않는다)
      return { ok: true, items: out, counts: { ...await queueCounts(tx, ws), ...(await hasDiag(tx, ws) ? { diag: await diagCounts(tx, ws) } : {}) }, targets: names, roster };
    },
  }),
  defineAction({
    name: "mergeDecide", who: "owner", retry: 2,
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws);
      if (!KINDS.includes(b.kind as Kind)) fail("같은 사람·다른 사람·두 사람으로 나눔·나중에 중에서 고르세요.");
      const kind = b.kind as Kind;
      const to = kind === "same" ? str(b.to, 40) : null;
      // 명부 학생 번호(uuid) 또는 같은 묶음의 다른 확인 건(q:<번호>)
      if (kind === "same" && !/^([0-9a-f-]{36}|q:[0-9]{1,15})$/i.test(to ?? "")) fail("합칠 학생을 고르세요.");
      const id = idIn(b.id), dg = await isDiag(tx, ws, id);
      if (dg && kind === "split") fail("온라인 진단은 두 사람으로 나눌 수 없습니다.");
      // 온라인 진단: 묶음 가운데 고른 응시만(attempts, 없으면 묶음 전체)
      const only = b.attempts == null ? null : [...new Set((Array.isArray(b.attempts) ? b.attempts : []).map(idIn))];
      if (only && (!dg || !only.length)) fail("이을 응시를 고르세요.");
      return { ok: true, ...(dg ? await decideDiag(tx, ws, id, kind as Exclude<Kind, "split">, to, me.email, only) : await decide(tx, ws, id, kind, to, me.email)) };
    },
  }),
  defineAction({
    name: "mergeUndo", who: "owner", retry: 2,
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws);
      const id = idIn(b.id);
      return { ok: true, ...(await isDiag(tx, ws, id) ? await undoDiag(tx, ws, id, me.email) : await undo(tx, ws, id, me.email)) };
    },
  }),
  /** 내신 갈래별로 한 번에 확정: { picks: [{ id, grp }], batch? } → { batch, done, created, skipped }. 나눠 보낼 때는 처음 받은 batch 를 다시 준다 */
  defineAction({
    name: "mergeBulk", who: "owner", retry: 2,
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws);
      if (!Array.isArray(b.picks) || !b.picks.length || b.picks.length > MAX_BULK) fail(`한 번에 1~${MAX_BULK}건을 고르세요.`);
      const picks = (b.picks as Record<string, unknown>[]).map((p) => {
        if (!GRPS.includes(p?.grp as string)) fail("갈래가 올바르지 않습니다.");
        return { id: idIn(p?.id), grp: p.grp } as Pick;
      });
      if (new Set(picks.map((p) => p.id)).size !== picks.length) fail("같은 건이 두 번 들어 있습니다.");
      const batch = b.batch == null || b.batch === "" ? crypto.randomUUID() : uuidIn(b.batch);
      return { ok: true, batch, ...(await confirmMany(tx, ws, picks, batch, me.email)) };
    },
  }),
  /** 한 번에 확정한 묶음 되돌리기: { batch, before? } → { undone, left: [{ id, name, why }], next } */
  defineAction({
    name: "mergeBulkUndo", who: "owner", retry: 2,
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws);
      return { ok: true, ...(await undoMany(tx, ws, uuidIn(b.batch), b.before == null ? null : idIn(b.before), me.email)) };
    },
  }),
  /** 온라인 진단 [후보 찾기] → { added, removed } */
  defineAction({
    name: "mergeDiagFind", who: "owner", retry: 2,
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws);
      if (!(await hasDiag(tx, ws))) fail("온라인 진단이 없는 작업공간입니다.");
      return { ok: true, ...(await findDiag(tx, ws, me.email)) };
    },
  }),
  /** 온라인 진단 한 번에 잇기: { picks: [{ id, to }] } → { linked, rows, skipped } */
  defineAction({
    name: "mergeDiagLink", who: "owner", retry: 2,
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws);
      if (!Array.isArray(b.picks) || !b.picks.length || b.picks.length > MAX_LINK) fail(`한 번에 1~${MAX_LINK}건을 고르세요.`);
      const picks = (b.picks as Record<string, unknown>[]).map((p) => {
        const to = typeof p?.to === "string" ? p.to.toLowerCase() : "";
        if (!UUID.test(to)) fail("이을 학생을 고르세요.");
        return { id: idIn(p?.id), to };
      });
      if (new Set(picks.map((p) => p.id)).size !== picks.length) fail("같은 건이 두 번 들어 있습니다.");
      return { ok: true, ...(await linkMany(tx, ws, picks, me.email)) };
    },
  }),
];
