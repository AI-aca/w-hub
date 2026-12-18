// 관리(원장 전용) › 같은 학생 확인(항목 67): 옮겨 오기 때 같은 사람인지 애매해 남긴 확인 목록(내신·모의고사)을 원장님이 고른다.
//   읽기·추천 = lib/merge_review.ts, 고르기·되돌리기 = lib/merge_apply.ts. 자동으로 합치지 않는다.
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str } from "../../lib/util.ts";
import { loadItems, queueCounts, queueIds, SOURCES, type Src } from "../../lib/merge_review.ts";
import { decide, type Kind, undo } from "../../lib/merge_apply.ts";

async function needWs(tx: Tx, raw: unknown): Promise<string> {
  if (typeof raw !== "string") fail("작업공간 형식이 올바르지 않습니다.");
  const ws = str(raw, 20);
  const [w] = await tx`select id from core.workspaces where id = ${ws}`;
  if (!w) fail("없는 작업공간입니다.");
  return ws;
}
const srcIn = (v: unknown): Src => {
  if (!SOURCES.includes(v as Src)) fail("내신·모의고사 중에서 고르세요.");
  return v as Src;
};
const idIn = (v: unknown): number => {
  const n = Number(v);
  if (typeof v === "boolean" || !Number.isSafeInteger(n) || n < 1) fail("확인할 건을 고르세요.");
  return n;
};
const KINDS: readonly Kind[] = ["same", "separate", "later"];

export default [
  defineAction({
    name: "mergeList", who: "owner",
    run: async ({ tx, body: b }) => {
      const ws = await needWs(tx, b.ws);
      const source = srcIn(b.source ?? "naesin");
      const done = b.done === true;
      const items = await loadItems(tx, await queueIds(tx, ws, source, done));
      // 화면에 줄 번호는 내지 않는다(개수만). 고른 기록은 무엇을 골랐는지만
      const out = items.map(({ rows: _r, decision, ...x }) => ({
        ...x, rows_n: _r.length,
        decision: decision ? { kind: decision.kind, to: decision.to, rows: Array.isArray(decision.rows) ? decision.rows.length : 0, created: !!decision.created, archived: !!decision.archived,
          // 함께 끝낸 짝 건(sib = 내가 처음 고른 건일 때 짝, by_queue = 짝이 처음 고른 건) — 화면이 두 줄을 구별하고 되돌리기 막힘에서 짝을 빼려고
          sib: Number(decision.sib) || null, by_queue: Number(decision.by_queue) || null } : null,
      }));
      // 끝낸 건의 '고른 학생' 이름(후보 칸에 없을 수 있음 — 새로 만든 학생 등)
      const tos = [...new Set(out.map((x) => x.decision?.to).filter(Boolean))] as string[];
      const names = tos.length ? await tx`select id::text as id, name, name_no::int as name_no, status from people.students where id = any(${tos}::uuid[])` : [];
      return { ok: true, items: out, counts: await queueCounts(tx, ws), targets: names };
    },
  }),
  defineAction({
    name: "mergeDecide", who: "owner", retry: 2,
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws);
      if (!KINDS.includes(b.kind as Kind)) fail("같은 사람·다른 사람·나중에 중에서 고르세요.");
      const kind = b.kind as Kind;
      const to = kind === "same" ? str(b.to, 40) : null;
      // 명부 학생 번호(uuid) 또는 같은 묶음의 다른 확인 건(q:<번호>)
      if (kind === "same" && !/^([0-9a-f-]{36}|q:[0-9]{1,15})$/i.test(to ?? "")) fail("합칠 학생을 고르세요.");
      return { ok: true, ...(await decide(tx, ws, idIn(b.id), kind, to, me.email)) };
    },
  }),
  defineAction({
    name: "mergeUndo", who: "owner", retry: 2,
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws);
      return { ok: true, ...(await undo(tx, ws, idIn(b.id), me.email)) };
    },
  }),
];
