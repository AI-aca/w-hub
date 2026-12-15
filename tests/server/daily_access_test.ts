// 일일보고서 서버 동작 전부(21개) × 계정 표 — 화면을 거치지 않고 직접 부른다(품질 기준 C1·C2).
//   권한(총괄 결정 2026-12-14): 보기 = 열람 이상 · 줄·비용·가등록 = 입력 이상 · 설정·기준값·마감 = 관리.
//   막혀야 하는 계정: 로그인 없음(401) · 영역 권한 없음(같은 작업공간 학생 명부 열람만, 403) · 작업공간 A 관리자(이 작업공간으로 403, 자기 작업공간으로 403 — 영역 없음)
//                    · 열람(입력·관리 동작 403) · 입력(관리 동작 403).
//   막힌 호출 하나마다 앞뒤로 daily 표 6개의 지문(md5)을 견줘 아무것도 바뀌지 않았음을 본다.
//   영역이 꺼져 있으면(ready = false) 관리자도 모든 동작이 403 area_closed, 원장은 됨(lib/registry.ts — 다른 영역과 같은 규칙).
// 요청마다 쓸 대상(줄·가등록·기준값·달)은 부르기 직전에 SQL 로 새로 만든다(앞 호출의 결과에 기대지 않게).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { call, closeAll, type J, opts, row, setupAccounts, sql, T, W, WS } from "./daily_world.ts";

type Need = "viewer" | "editor" | "admin";
interface Spec { name: string; need: Need; body: () => J | Promise<J> }
let n = 0;
const uniq = () => ++n;
const entry = async (o: J = {}) => (await sql`insert into daily.entries ${sql({ workspace_id: WS, day: "2025-06-02", kind: "in", sub: "new", course: "regular", student_name: `가상권한${uniq()}`, ...o } as Record<string, string>)} returning id::int as id, ver`)[0];
const expense = async (o: J = {}) => (await sql`insert into daily.expenses ${sql({ workspace_id: WS, day: "2025-06-02", method: "법인카드", amount: 1000, ...o } as unknown as Record<string, string>)} returning id::int as id, ver`)[0];
/** 겹치지 않는 날(2024년부터 하루씩) — 기준값 넣기·지우기용 */
const dayN = () => new Date(Date.UTC(2024, 0, 1 + uniq())).toISOString().slice(0, 10);
const monthN = () => { const k = uniq(); return `${2010 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}`; };

const SPECS: Spec[] = [
  { name: "dailyDay", need: "viewer", body: () => ({ day: "2025-06-02" }) },
  { name: "dailyWeek", need: "viewer", body: () => ({ day: "2025-06-02" }) },
  { name: "dailyMonth", need: "viewer", body: () => ({ day: "2025-06-02", group: "in" }) },
  { name: "dailyLog", need: "viewer", body: () => ({ month: "2025-06" }) },
  { name: "dailyHelp", need: "editor", body: () => ({ q: "가상" }) },
  { name: "dailyEntrySave", need: "editor", body: () => ({ day: "2025-06-02", values: row("new", "regular", `가상권한${uniq()}`) }) },
  { name: "dailyEntryPaste", need: "editor", body: () => ({ day: "2025-06-02", rows: [row("quit", "special", `가상권한${uniq()}`)] }) },
  { name: "dailyEntryDelete", need: "editor", body: async () => await entry() },
  { name: "dailyEntryRestore", need: "editor", body: async () => await entry({ deleted_at: new Date() }) },
  { name: "dailyExpenseSave", need: "editor", body: () => ({ day: "2025-06-02", values: { method: "법인카드", amount: 2000 } }) },
  { name: "dailyExpenseDelete", need: "editor", body: async () => await expense() },
  { name: "dailyExpenseRestore", need: "editor", body: async () => await expense({ deleted_at: new Date() }) },
  { name: "dailyPreConvert", need: "editor", body: async () => ({ ...(await entry({ kind: "pre", sub: null })), day: "2025-06-03" }) },
  { name: "dailyPreClose", need: "editor", body: async () => await entry({ kind: "pre", sub: null }) },
  { name: "dailyPreReopen", need: "editor", body: async () => await entry({ kind: "pre", sub: null, pre_closed: true }) },
  { name: "dailySettingsGet", need: "admin", body: () => ({}) },
  { name: "dailySettingsSave", need: "admin", body: async () => ({ ver: (await sql`select coalesce(max(ver), 0)::int as v from daily.settings where workspace_id = ${WS}`)[0].v, type_help: `가상 안내 ${uniq()}` }) },
  { name: "dailyBaselineSave", need: "admin", body: () => ({ day: dayN(), regular: 1, special: 1, separate: 1 }) },
  { name: "dailyBaselineDelete", need: "admin", body: async () => {
    return (await sql`insert into daily.baselines (workspace_id, day, regular, special, separate) values (${WS}, ${dayN()}, 1, 1, 1) returning id::int as id, ver`)[0];
  } },
  { name: "dailyMonthClose", need: "admin", body: () => ({ month: monthN() }) },
  { name: "dailyMonthOpen", need: "admin", body: async () => {
    const m = monthN();
    await sql`insert into daily.month_close (workspace_id, month) values (${WS}, ${m + "-01"}) on conflict do nothing`;
    return { month: m };
  } },
];
const RANK = { viewer: 1, editor: 2, admin: 3 };

/** 계정(열): 부를 때 토큰·작업공간, 그 동작이 막혀야 하는지 */
interface Col { id: string; label: string; who: string | null; ws: string; deny: (s: Spec) => boolean; status: number[] }
const COLS: Col[] = [
  { id: "none", label: "로그인 없음", who: null, ws: WS, deny: () => true, status: [401] },
  { id: "noarea", label: "영역 권한 없음", who: "noarea", ws: WS, deny: () => true, status: [403] },
  { id: "wzB", label: "작업공간 A 관리자→B", who: "wz", ws: WS, deny: () => true, status: [403] },
  { id: "wzA", label: "작업공간 A 관리자→A", who: "wz", ws: "weiz", deny: () => true, status: [403] },
  { id: "vw", label: "열람", who: "vw", ws: WS, deny: (s) => RANK[s.need] > 1, status: [403] },
  { id: "ed", label: "입력", who: "ed", ws: WS, deny: (s) => RANK[s.need] > 2, status: [403] },
  { id: "ad", label: "관리", who: "ad", ws: WS, deny: () => false, status: [] },
];
const cell: Record<string, Record<string, string>> = {};
const put = (a: string, c: string, v: string) => { (cell[a] ??= {})[c] = v; };

async function snapshot(): Promise<string> {
  const out: string[] = [];
  for (const t of ["entries", "expenses", "baselines", "month_close", "settings", "change_log"]) {
    const [{ h }] = await sql`select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from ${sql("daily." + t)} x`;
    out.push(`${t}=${h}`);
  }
  return out.join(" ");
}
const callAs = (c: Col, s: Spec, b: J) => (c.who ? W(c.who, s.name, b, c.ws) : call({ action: s.name, ws: c.ws, ...b }));

Deno.test({ name: "준비: 계정 7종, 시작 기준값", ...opts, fn: async () => {
  await setupAccounts();
  await sql`insert into daily.baselines (workspace_id, day, regular, special, separate) values (${WS}, '2020-01-01', 10, 1, 1)`;
  ok(T.ad && T.wz && T.noarea);
}});

Deno.test({ name: "서버 동작 목록이 표와 같음(새 동작이 생기면 이 표에 넣어야 통과)", ...opts, fn: async () => {
  const names: string[] = [];
  for await (const f of Deno.readDir(new URL("../../supabase/functions/api/areas/daily/", import.meta.url))) {
    const src = await Deno.readTextFile(new URL(`../../supabase/functions/api/areas/daily/${f.name}`, import.meta.url));
    for (const m of src.matchAll(/name: "(\w+)", who: \{ area: AREA, need: "(\w+)" \}/g)) {
      names.push(m[1]);
      deepStrictEqual(SPECS.find((s) => s.name === m[1])?.need, m[2], `${m[1]} 단계`);
    }
  }
  deepStrictEqual(names.sort(), SPECS.map((s) => s.name).sort());
  deepStrictEqual(SPECS.length, 21);
}});

Deno.test({ name: "막혀야 하는 호출: 모두 401/403 이고 앞뒤로 daily 표가 그대로", ...opts, fn: async () => {
  const bad: string[] = [];
  for (const s of SPECS) for (const c of COLS) {
    if (!c.deny(s)) continue;
    const b = await s.body();
    const before = await snapshot();
    const r = await callAs(c, s, b);
    put(s.name, c.id, `${r.status}${r.json.code ? " " + r.json.code : ""}`);
    if (!c.status.includes(r.status)) bad.push(`${s.name} × ${c.label}: ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
    if (await snapshot() !== before) bad.push(`${s.name} × ${c.label}: 막혔는데 DB 가 바뀜`);
  }
  deepStrictEqual(bad, []);
}});

Deno.test({ name: "열린 호출: 열람은 보기, 입력은 보기+입력, 관리는 모두 200", ...opts, fn: async () => {
  const bad: string[] = [];
  for (const s of SPECS) for (const c of COLS) {
    if (c.deny(s)) continue;
    const r = await callAs(c, s, await s.body());
    put(s.name, c.id, `${r.status}${r.json.conflict ? " 충돌" : ""}`);
    if (r.status !== 200 || r.json.conflict || (r.json.errors ?? []).length) bad.push(`${s.name} × ${c.label}: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
  }
  deepStrictEqual(bad, []);
}});

Deno.test({ name: "영역이 꺼져 있으면: 관리자도 모든 동작 403 area_closed(DB 그대로), 원장은 됨", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = false where workspace_id = ${WS} and area = 'daily'`;
  const bad: string[] = [];
  for (const s of SPECS) {
    const b = await s.body();
    const before = await snapshot();
    const r = await W("ad", s.name, b);
    put(s.name, "off", `${r.status} ${r.json.code ?? ""}`);
    if (r.status !== 403 || r.json.code !== "area_closed") bad.push(`${s.name}: ${r.status} ${r.json.code}`);
    if (await snapshot() !== before) bad.push(`${s.name}: 꺼진 영역인데 DB 가 바뀜`);
    const o = await W("owner", s.name, await s.body());
    put(s.name, "owner", `${o.status}`);
    if (o.status !== 200 || o.json.conflict) bad.push(`${s.name} × 원장(꺼짐): ${o.status} ${JSON.stringify(o.json).slice(0, 160)}`);
  }
  await sql`update core.workspace_areas set ready = true where workspace_id = ${WS} and area = 'daily'`;
  deepStrictEqual(bad, []);
}});

Deno.test({ name: "동작 × 계정 표 출력", ...opts, fn: () => {
  const cols = [...COLS.map((c) => [c.id, c.label]), ["off", "관리(영역 꺼짐)"], ["owner", "원장(영역 꺼짐)"]];
  const lines = [`| 동작 | 단계 | ${cols.map((c) => c[1]).join(" | ")} |`, `|${"---|".repeat(cols.length + 2)}`,
    ...SPECS.map((s) => `| ${s.name} | ${s.need} | ${cols.map((c) => cell[s.name]?.[c[0]] ?? "-").join(" | ")} |`)];
  console.log(`[동작×계정]\n${lines.join("\n")}`);
  ok(SPECS.every((s) => cols.every((c) => cell[s.name]?.[c[0]])), "빈 칸 없음");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await closeAll(); } });
