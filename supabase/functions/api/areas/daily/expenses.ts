// 일일보고서 › 비용 지출: 저장(새 줄·칸 고침) · 지우기 · 되살리기 (입력 이상).
// 구분은 설정의 비용 구분 목록 안에서만 고른다. 목록에서 뺀 구분이 붙은 옛 줄은 구분을 그대로 두면 다른 칸을 고칠 수 있다.
// 마감한 달·앞날은 거절. 고칠 때 보던 값(from)을 칸마다 견줌(없으면 ver) — 같은 칸이 그사이 바뀌었으면 쓰지 않고 { conflict: true, row }(entries.ts 와 같은 모양).
// 공용 감사 기록에는 줄 번호·칸 이름만(금액·내용은 daily.change_log 에만).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, numIn } from "../../lib/util.ts";
import { AREA, amountIn, cellDiff, changeLog, clientKeyIn, dayIn, expenseOne, keyedRows, MAX_EXPENSE, notFuture, openFor, settingsOf, textIn } from "../../lib/daily_data.ts";

const FIELDS = ["day", "method", "amount", "note"] as const;
type F = typeof FIELDS[number];
interface Vals { day: string; method: string; amount: number; note: string }

function fieldOf(f: F, v: unknown, methods: string[], old?: string): string | number {
  if (f === "day") return dayIn(v);
  if (f === "note") return textIn(v, 200, "내용");
  if (f === "amount") {
    const n = amountIn(v, MAX_EXPENSE, "비용 금액");
    if (n == null || n < 1) fail("비용 금액을 1원 이상 넣으세요.");
    return n!;
  }
  const m = typeof v === "string" ? v.trim() : "";
  if (!m) fail("비용 구분을 고르세요.");
  if (!methods.includes(m) && m !== old) fail(`비용 구분은 설정의 목록(${methods.join("·")}) 가운데에서 고르세요.`);
  return m;
}
async function lockExpense(tx: Tx, ws: string, id: number) {
  const [r] = await tx`select id::int as id, day::text as day, method, amount, note, ver, deleted_at is not null as deleted
                       from daily.expenses where id = ${id} and workspace_id = ${ws} for update`;
  if (!r) fail("없는 비용 줄입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return r;
}
async function dayOf(tx: Tx, ws: string, id: number): Promise<string> {
  const [r] = await tx`select day::text as day from daily.expenses where id = ${id} and workspace_id = ${ws}`;
  if (!r) fail("없는 비용 줄입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return r.day;
}
const valsOf = (r: Record<string, unknown>): Vals => ({ day: r.day as string, method: r.method as string, amount: r.amount as number, note: r.note as string });

export default [
  /** 비용 저장. 새 줄: { day, values: { method, amount, note } } · 고침: { id, ver, values: { 바꿀 칸만 }, from: { 화면이 보던 모든 칸 } } → { ok, row } · 그사이 바뀜 { ok, conflict: true, row } */
  defineAction({
    name: "dailyExpenseSave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      if (!body.values || typeof body.values !== "object" || Array.isArray(body.values)) fail("넣은 값이 올바르지 않습니다.");
      const src = body.values as Record<string, unknown>;
      for (const k of Object.keys(src)) if (!(FIELDS as readonly string[]).includes(k)) fail(`모르는 칸입니다: ${k.slice(0, 20)}`);
      const methods = (await settingsOf(tx, ws)).expense_methods;
      if (body.id == null || body.id === "") {
        // 다시 보내기: 같은 열쇠로 넣은 비용 줄이 있으면 새로 넣지 않고 그 줄을 돌려준다(entries.ts 와 같음, 0028)
        const ck = clientKeyIn(body.client_key);
        if (ck) {
          const [had] = await keyedRows(tx, "expenses", ws, ck, [ck]);
          if (had) return { ok: true, row: await expenseOne(tx, ws, had), again: true };
        }
        const day = dayIn(body.day);
        notFuture(day);
        const v: Vals = { day, method: fieldOf("method", src.method, methods) as string, amount: fieldOf("amount", src.amount, methods) as number, note: fieldOf("note", src.note ?? "", methods) as string };
        await openFor(tx, ws, day);
        const [r] = await tx`insert into daily.expenses (workspace_id, day, method, amount, note, sort, created_by, updated_by, client_key)
                             values (${ws}, ${day}, ${v.method}, ${v.amount}, ${v.note},
                                     (select coalesce(max(sort), 0) + 1 from daily.expenses where workspace_id = ${ws} and day = ${day}), ${me.email}, ${me.email}, ${ck})
                             returning id::int as id`;
        await changeLog(tx, ws, me.email, "expense", r.id, day, "", "add", null, v);
        await log(tx, me.email, "일일보고서 비용 넣기", { id: r.id }, ws, AREA);
        return { ok: true, row: await expenseOne(tx, ws, r.id) };
      }
      const id = numIn(body.id, "비용 줄 번호");
      const oldDay = await dayOf(tx, ws, id);
      const newDay = "day" in src ? dayIn(src.day) : oldDay;
      if (newDay !== oldDay) notFuture(newDay);
      await openFor(tx, ws, oldDay, newDay);
      const r = await lockExpense(tx, ws, id);
      const cur = valsOf(r), keys = Object.keys(src) as F[], stale = Number(body.ver) !== r.ver;
      // 목록에서 뺀 구분은 화면이 보던 값일 때 그대로 둘 수 있다 → 칸을 읽을 때 지금 값과 같으면 통과
      const patch = Object.fromEntries(keys.map((k) => [k, fieldOf(k, src[k], methods, cur.method)])) as Partial<Vals>;
      const d = cellDiff<Vals>(FIELDS, cur, body.from, patch);
      if (r.day !== oldDay || (!d ? stale : (r.deleted && stale) || d.theirs.has("day") || [...d.mine].some((k) => d.theirs.has(k)))) {
        // 응답을 못 받은 고침을 다시 보냄(항목 128 L1): 보낸 칸이 모두 이미 지금 값과 같으면 충돌이 아니라 같음
        if (!r.deleted && keys.length && keys.every((k) => patch[k] === cur[k])) return { ok: true, row: await expenseOne(tx, ws, id), same: true };
        return { ok: true, conflict: true, row: await expenseOne(tx, ws, id) };
      }
      if (r.deleted) fail("삭제한 비용 줄입니다. 되살린 뒤 고치세요.", 409, "deleted");
      const before = cur;
      const v: Vals = { ...before, ...patch };
      const changed = FIELDS.filter((f) => v[f] !== before[f]);
      if (!changed.length) return { ok: true, row: await expenseOne(tx, ws, id), same: true };
      await tx`update daily.expenses set day = ${v.day}, method = ${v.method}, amount = ${v.amount}, note = ${v.note},
               ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${id}`;
      for (const f of changed) await changeLog(tx, ws, me.email, "expense", id, v.day, f, "edit", before[f], v[f]);
      await log(tx, me.email, "일일보고서 비용 고침", { id, fields: changed }, ws, AREA);
      return { ok: true, row: await expenseOne(tx, ws, id) };
    },
  }),

  /** 비용 지우기(표시만): { id, ver } · 아직 답을 못 받은 새 줄은 { client_key }(entries.ts 와 같음) */
  defineAction({
    name: "dailyExpenseDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const ck = body.id == null ? clientKeyIn(body.client_key) : null;
      const had = ck ? (await keyedRows(tx, "expenses", ws, ck, [ck]))[0] : undefined;
      if (ck && had == null) return { ok: true, same: true, row: null };
      const id = had ?? numIn(body.id, "비용 줄 번호");
      const day = await dayOf(tx, ws, id);
      await openFor(tx, ws, day);
      const r = await lockExpense(tx, ws, id);
      if (had != null && r.deleted) return { ok: true, row: await expenseOne(tx, ws, id), same: true };
      if (r.day !== day || (had == null ? Number(body.ver) : 1) !== r.ver) return { ok: true, conflict: true, row: await expenseOne(tx, ws, id) };
      if (r.deleted) return { ok: true, row: await expenseOne(tx, ws, id), same: true };
      await tx`update daily.expenses set deleted_at = now(), ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${id}`;
      await changeLog(tx, ws, me.email, "expense", id, day, "", "delete", valsOf(r), null);
      await log(tx, me.email, "일일보고서 비용 지우기", { id }, ws, AREA);
      return { ok: true, row: await expenseOne(tx, ws, id) };
    },
  }),

  /** 지운 비용 되살리기: { id, ver } */
  defineAction({
    name: "dailyExpenseRestore", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const id = numIn(body.id, "비용 줄 번호");
      const day = await dayOf(tx, ws, id);
      await openFor(tx, ws, day);
      const r = await lockExpense(tx, ws, id);
      if (r.day !== day || Number(body.ver) !== r.ver) return { ok: true, conflict: true, row: await expenseOne(tx, ws, id) };
      if (!r.deleted) return { ok: true, row: await expenseOne(tx, ws, id), same: true };
      await tx`update daily.expenses set deleted_at = null, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${id}`;
      await changeLog(tx, ws, me.email, "expense", id, day, "", "restore", null, valsOf(r));
      await log(tx, me.email, "일일보고서 비용 되살리기", { id }, ws, AREA);
      return { ok: true, row: await expenseOne(tx, ws, id) };
    },
  }),
];
