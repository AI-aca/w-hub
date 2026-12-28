// 일일보고서 › 설정 (관리): 설정 보기·저장 · 기준값(시작 기준값·학생수 보정) 저장·지우기 · 달 마감·마감 풀기.
// 기준값 = 그 날 '끝'의 정규·특강·별도 학생수. 가장 이른 것이 시작 기준값이고 지울 수 없다(지우면 그 앞뒤 모든 날 학생수가 빈다 — 날짜·숫자는 고칠 수 있음).
// 기준값도 마감한 달 안 날짜면 넣거나 고치거나 지울 수 없다(그 달 숫자가 바뀌므로). 그 날보다 뒤에 마감한 달이 있어도 같다(chainOpen) — 다만 까닭(메모)만 고치는 것은 된다. 앞날 기준값은 받지 않는다.
// 기준값끼리 엇갈리지 않게(같은 날 둘·시작 기준값 지우기) 작업공간마다 기준값 잠금을 먼저, 그다음 달 잠금(lib/daily_data.ts openFor).
// 마감·마감 풀기는 그 달 잠금을 혼자 잡는다 — 그 달에 쓰는 중인 거래가 끝난 뒤에 마감되고, 마감된 뒤 쓰기는 모두 거절.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, numIn } from "../../lib/util.ts";
import { AREA, chainOpen, changeLog, dayIn, lockMonth, monthIn, monthKo, notFuture, openFor, settingsOf, textIn, todayKst } from "../../lib/daily_data.ts";
import { josa } from "../../lib/josa.ts";

const N3 = ["regular", "special", "separate"] as const;
const countIn = (v: unknown, what: string): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 0 || n > 9999) fail(`${what} 학생수는 0부터 9999까지 정수로 넣으세요.`);
  return n;
};
const KO3 = { regular: "정규", special: "특강", separate: "별도" };
const lockBases = (tx: Tx, ws: string) => tx`select pg_advisory_xact_lock(hashtext(${"daily:base:" + ws}))`;

async function baselines(tx: Tx, ws: string) {
  const rows = await tx`select b.id::int as id, b.day::text as day, b.regular, b.special, b.separate, b.memo, b.ver, b.updated_at, coalesce(u.name, '') as updated_by_name
                        from daily.baselines b left join core.users u on u.email = b.updated_by where b.workspace_id = ${ws} order by b.day`;
  return rows.map((r, i) => ({ ...r, total: r.regular + r.special + r.separate, first: i === 0 }));
}
async function closedMonths(tx: Tx, ws: string) {
  return await tx`select c.month::text as month, c.closed_at, coalesce(u.name, '') as closed_by_name
                  from daily.month_close c left join core.users u on u.email = c.closed_by where c.workspace_id = ${ws} order by c.month desc`;
}
async function settingsOut(tx: Tx, ws: string) {
  return { ok: true, settings: await settingsOf(tx, ws), baselines: await baselines(tx, ws), closed: await closedMonths(tx, ws), today: todayKst() };
}

function methodsIn(v: unknown): string[] {
  if (!Array.isArray(v)) fail("비용 구분 목록이 올바르지 않습니다.");
  const out: string[] = [];
  for (const x of v as unknown[]) {
    const s = textIn(x, 20, "비용 구분 이름", true);
    if (!s) continue;
    if (out.includes(s)) fail(`비용 구분 ${josa(`'${s}'`, "이")} 두 번 있습니다.`);
    out.push(s);
  }
  if (!out.length) fail("비용 구분을 하나 이상 넣으세요.");
  if (out.length > 20) fail("비용 구분은 20개까지입니다.");
  return out;
}

export default [
  /** 설정 화면: 설정 · 기준값 목록(first = 시작 기준값) · 마감한 달 목록 */
  defineAction({
    name: "dailySettingsGet", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws }) => await settingsOut(tx, ws),
  }),

  /** 설정 저장: { ver, diag_fee?, expense_methods?, type_help? } (보낸 것만 바꿈) → 설정 화면 · 그사이 바뀜 { ok, conflict: true, settings } */
  defineAction({
    name: "dailySettingsSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const s = await settingsOf(tx, ws, true);
      if (Number(body.ver) !== s.ver) return { ok: true, conflict: true, settings: s };
      const next = { ...s };
      if ("diag_fee" in body) {
        const n = typeof body.diag_fee === "number" ? body.diag_fee : typeof body.diag_fee === "string" && /^\s*[\d,]+\s*$/.test(body.diag_fee) ? Number(body.diag_fee.replace(/[,\s]/g, "")) : NaN;
        if (!Number.isInteger(n) || n < 0 || n > 1_000_000) fail("진단비 기본 금액은 0원부터 1,000,000원까지입니다.");
        next.diag_fee = n;
      }
      if ("expense_methods" in body) next.expense_methods = methodsIn(body.expense_methods);
      if ("type_help" in body) next.type_help = textIn(body.type_help, 1000, "유형 안내 글");
      const changed = (["diag_fee", "expense_methods", "type_help"] as const).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(s[k]));
      if (!changed.length) return { ...(await settingsOut(tx, ws)), same: true };
      if (s.ver === 0) {
        const ins = await tx`insert into daily.settings (workspace_id, diag_fee, expense_methods, type_help, updated_by)
                             values (${ws}, ${next.diag_fee}, ${next.expense_methods}, ${next.type_help}, ${me.email}) on conflict (workspace_id) do nothing returning ver`;
        if (!ins.length) return { ok: true, conflict: true, settings: await settingsOf(tx, ws) };
      } else {
        await tx`update daily.settings set diag_fee = ${next.diag_fee}, expense_methods = ${next.expense_methods}, type_help = ${next.type_help},
                 ver = ver + 1, updated_at = now(), updated_by = ${me.email} where workspace_id = ${ws}`;
      }
      for (const k of changed) await changeLog(tx, ws, me.email, "settings", null, null, k, "edit", s[k], next[k]);
      await log(tx, me.email, "일일보고서 설정", { fields: changed }, ws, AREA);
      return await settingsOut(tx, ws);
    },
  }),

  /** 기준값 저장(시작 기준값·학생수 보정): 새로 { day, regular, special, separate, memo } · 고침 { id, ver, 같은 칸 } → 설정 화면 · 그사이 바뀜 { ok, conflict: true, ... } */
  defineAction({
    name: "dailyBaselineSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const day = dayIn(body.day, "기준값 날짜");
      notFuture(day, "기준값 날짜");
      const v = { day, regular: countIn(body.regular, KO3.regular), special: countIn(body.special, KO3.special), separate: countIn(body.separate, KO3.separate), memo: textIn(body.memo ?? "", 200, "까닭") };
      await lockBases(tx, ws);
      if (body.id == null || body.id === "") {
        await openFor(tx, ws, day);
        await chainOpen(tx, ws, day);
        const [r] = await tx`insert into daily.baselines (workspace_id, day, regular, special, separate, memo, created_by, updated_by)
                             values (${ws}, ${day}, ${v.regular}, ${v.special}, ${v.separate}, ${v.memo}, ${me.email}, ${me.email})
                             on conflict (workspace_id, day) do nothing returning id::int as id`;
        if (!r) fail(`${day} 기준값이 이미 있습니다. 목록에서 그 줄을 고치세요.`, 409, "exists");
        await changeLog(tx, ws, me.email, "baseline", r.id, day, "", "add", null, v);
        await log(tx, me.email, "일일보고서 기준값 넣기", { id: r.id }, ws, AREA);
        return { ...(await settingsOut(tx, ws)), id: r.id };
      }
      const id = numIn(body.id, "기준값 번호");
      const [o] = await tx`select id::int as id, day::text as day, regular, special, separate, memo, ver from daily.baselines where id = ${id} and workspace_id = ${ws}`;
      if (!o) fail("없는 기준값입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
      if (Number(body.ver) !== o.ver) return { ...(await settingsOut(tx, ws)), conflict: true };
      await openFor(tx, ws, o.day, day);
      if (day !== o.day && (await tx`select 1 from daily.baselines where workspace_id = ${ws} and day = ${day}`).length) fail(`${day} 기준값이 이미 있습니다. 목록에서 그 줄을 고치세요.`, 409, "exists");
      const changed = (["day", ...N3, "memo"] as const).filter((k) => v[k] !== o[k]);
      if (!changed.length) return { ...(await settingsOut(tx, ws)), same: true };
      if (changed.some((k) => k !== "memo")) await chainOpen(tx, ws, o.day < day ? o.day : day); // 까닭만 고치면 숫자가 그대로
      await tx`update daily.baselines set day = ${day}, regular = ${v.regular}, special = ${v.special}, separate = ${v.separate}, memo = ${v.memo},
               ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${id}`;
      for (const k of changed) await changeLog(tx, ws, me.email, "baseline", id, day, k, "edit", o[k], v[k]);
      await log(tx, me.email, "일일보고서 기준값 고침", { id, fields: changed }, ws, AREA);
      return await settingsOut(tx, ws);
    },
  }),

  /** 기준값 지우기(학생수 보정만 — 시작 기준값은 거절): { id, ver } */
  defineAction({
    name: "dailyBaselineDelete", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const id = numIn(body.id, "기준값 번호");
      await lockBases(tx, ws);
      const [o] = await tx`select id::int as id, day::text as day, regular, special, separate, memo, ver from daily.baselines where id = ${id} and workspace_id = ${ws}`;
      if (!o) fail("없는 기준값입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
      if (Number(body.ver) !== o.ver) return { ...(await settingsOut(tx, ws)), conflict: true };
      const [f] = await tx`select id::int as id from daily.baselines where workspace_id = ${ws} order by day limit 1`;
      if (f.id === id) fail("시작 기준값은 삭제할 수 없습니다(삭제하면 모든 날의 학생수가 빕니다). 날짜나 숫자를 고치세요.", 409, "first_baseline");
      await openFor(tx, ws, o.day);
      await chainOpen(tx, ws, o.day);
      await tx`delete from daily.baselines where id = ${id}`;
      await changeLog(tx, ws, me.email, "baseline", id, o.day, "", "delete", o, null);
      await log(tx, me.email, "일일보고서 기준값 지우기", { id }, ws, AREA);
      return await settingsOut(tx, ws);
    },
  }),

  /** 달 마감: { month: 'YYYY-MM' } → 설정 화면. 아직 오지 않은 달은 거절 */
  defineAction({
    name: "dailyMonthClose", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const m = monthIn(body.month);
      if (m > todayKst().slice(0, 8) + "01") fail(`${monthKo(m)}은 아직 오지 않은 달입니다.`);
      await lockMonth(tx, ws, m, "excl");
      const r = await tx`insert into daily.month_close (workspace_id, month, closed_by) values (${ws}, ${m}, ${me.email}) on conflict do nothing returning month`;
      if (!r.length) fail(`${monthKo(m)}은 이미 마감한 달입니다.`, 409, "already");
      await changeLog(tx, ws, me.email, "close", null, m, "", "close", null, { month: m });
      await log(tx, me.email, "일일보고서 달 마감", { month: m }, ws, AREA);
      return await settingsOut(tx, ws);
    },
  }),

  /** 마감 풀기: { month } → 설정 화면 */
  defineAction({
    name: "dailyMonthOpen", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const m = monthIn(body.month);
      await lockMonth(tx, ws, m, "excl");
      const r = await tx`delete from daily.month_close where workspace_id = ${ws} and month = ${m} returning month`;
      if (!r.length) fail(`${monthKo(m)}은 마감하지 않은 달입니다.`, 409, "not_closed");
      await changeLog(tx, ws, me.email, "close", null, m, "", "open", { month: m }, null);
      await log(tx, me.email, "일일보고서 마감 풀기", { month: m }, ws, AREA);
      return await settingsOut(tx, ws);
    },
  }),
];
