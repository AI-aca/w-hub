// 실전특강 저장의 답만 잃고 다시 누름(나머지 여덟 곳 — 로컬 Postgres, db_reset 후): 과정 · 학기 · 과목 · 반 더하기 · 반 순서 · 새 학기 반 임시 저장 · 평가·경보 기준 · 그만둠 · 다시 수강 · 반 옮기기 · 휴회.
// 앞 저장이 서버에 들어갔으면 둘이 되지 않고, 내가 한 것을 '다른 분이 바꿨다'고 하지 않는다. 정말 다른 분이 바꿨으면 전처럼 덮지 않는다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
import { watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";

const ok = (v: unknown, m?: string) => deepStrictEqual(!!v, true, m);
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8095);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {}, I: J = {};
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const why = (r: { status: number; json: J }) => [r.status, r.json.code ?? r.json.error?.code];
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10), today = day(0);
const key = () => crypto.randomUUID();
/** 고쳐 다시 보낼 때 화면이 같이 보내는 앞 열쇠 */
const after = (...prev: string[]) => ({ client_key: key(), was_keys: prev });
const names = async (list: string) => ((ok200(await W("owner", "classMeta"))[list] as J[]).filter((x) => list === "courses" || x.course_id === I.c)).map((x) => x.name as string).sort();
const enr = async (sid: string) => (await sql`select class_id::int as class_id, status, ver::int as ver from class.enrollments where course_id = ${I.c} and student_id = ${sid}`)[0];
const moves = async (sid: string) => (await sql`select on_date::text as d, kind, to_class::int as t from class.class_moves where course_id = ${I.c} and student_id = ${sid} order by on_date, id`).map((m) => [m.d, m.kind, m.t]);

Deno.test({ name: "준비: 과정 하나(학기 둘 · 반 둘) · 학생 아홉 · 관리 계정 둘", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`;
  for (const u of ["a1", "a2"]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, name: `가상${u}`, status: "approved", memberships: ["class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "admin" })) }));
    T[u] = await login(`${u}@test.kr`);
  }
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 나머지과정" }));
  I.c = ok200(await W("owner", "classMeta")).courses.find((c: J) => c.name === "가상 나머지과정").id;
  for (const [name, a, b] of [["이번", -60, 20], ["다음", 21, 90]] as [string, number, number][]) ok200(await W("owner", "classSetup", { kind: "term", course_id: I.c, name, starts_on: day(a), ends_on: day(b) }));
  for (const n of ["P반", "Q반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.c, name: n }));
  const m = ok200(await W("owner", "classMeta")), at = (l: string, n: string) => (m[l] as J[]).find((x) => x.course_id === I.c && x.name === n)!.id;
  Object.assign(I, { t1: at("terms", "이번"), t2: at("terms", "다음"), P: at("classes", "P반"), Q: at("classes", "Q반") });
  for (const n of ["가", "나", "다", "라", "마", "바", "사", "아", "자"]) {
    const s = ok200(await W("owner", "studentSave", { name: `가상나머지${n}` }));
    ok200(await W("owner", "rosterAdd", { course_id: I.c, student_ids: [s.id] }));
    if (n !== "바" && n !== "자") ok200(await W("owner", "rosterSave", { course_id: I.c, student_id: s.id, field: "class_id", value: I.P }));
    I[n] = s.id;
  }
}});

Deno.test({ name: "과정 · 학기 · 과목 · 반 더하기: 그대로 다시 = 하나 · 이름을 고쳐 다시 = 앞 것을 고침 · 그사이 다른 분이 고쳤으면 409 · 늦게 온 앞 것은 만들지 않음 · 열쇠가 없으면 전처럼", ...opts, fn: async () => {
  for (const [kind, list, more] of [["course", "courses", {}], ["term", "terms", { starts_on: day(100), ends_on: day(120) }], ["subject", "subjects", { category: "수학" }], ["class", "classes", { short: "가", cap: 12 }]] as [string, string, J][]) {
    const add = (name: string, b: J = {}, u = "a1") => W(u, "classSetup", { kind, ...(kind === "course" ? {} : { course_id: I.c }), name, ...more, ...b }), n0 = (await names(list)).length;
    const k = key(); ok200(await add("가상더함", { client_key: k }));
    eq(why(await add("가상더함")), [400, "bad_request"], `${kind}: 열쇠가 없으면(또 넣은 것) 전처럼 막힘`);
    const again = ok200(await add("가상더함", { client_key: k })); eq([again.again, (await names(list)).length], [true, n0 + 1], `${kind}: 그대로 다시`);
    ok((again[list] as J[]).some((x) => x.name === "가상더함"), "목록을 함께 줌");
    const k2 = key(); ok200(await add("가상더함 고침", { client_key: k2, was_keys: [k] })); eq([(await names(list)).length, (await names(list)).filter((x) => x.startsWith("가상더함"))], [n0 + 1, ["가상더함 고침"]], `${kind}: 고쳐 다시`);
    ok200(await add("가상더함", { client_key: k })); eq((await names(list)).filter((x) => x.startsWith("가상더함")), ["가상더함 고침"], `${kind}: 늦게 온 앞 것`);
    // 두 번째 고침도 같은 줄 · 그 뒤 다른 분이 이름을 바꾸면 덮지 않음
    const k3 = key(); ok200(await add("가상더함 셋", { client_key: k3, was_keys: [k, k2] }));
    const id = (ok200(await W("owner", "classMeta"))[list] as J[]).find((x) => x.name === "가상더함 셋")!.id;
    ok200(await W("a2", "setupCell", { kind, id, field: "name", value: "가상다른분", from: "가상더함 셋" }));
    eq([why(await add("가상더함 넷", after(k, k2, k3))), (await names(list)).filter((x) => /^가상(더함|다른분)/.test(x))], [[409, "conflict"], ["가상다른분"]], `${kind}: 다른 분이 고침`);
    // 남의 열쇠로는 그분 것을 고치지 못함
    ok200(await add("가상더함 남", after(k3), "a2")); eq((await names(list)).length, n0 + 2, `${kind}: 남의 열쇠`);
    if (kind !== "course") for (const x of (ok200(await W("owner", "classMeta"))[list] as J[]).filter((y) => /^가상(더함|다른분)/.test(y.name))) {
      ok200(await W("owner", "classSetup", { kind, course_id: I.c, id: x.id, remove: true }));
    }
  }
  // 지운 것의 열쇠로 다시: 되살리지 않고 알림
  const k = key(), sub = (b: J) => W("a1", "classSetup", { kind: "subject", course_id: I.c, name: "가상지움", category: "과학", ...b }); ok200(await sub({ client_key: k }));
  const id = (ok200(await W("owner", "classMeta")).subjects as J[]).find((x) => x.name === "가상지움")!.id; ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.c, id, remove: true }));
  eq([why(await sub({ client_key: k })), await names("subjects")], [[404, "not_found"], []]);
}});

Deno.test({ name: "반 순서: 그사이 반이 늘었으면 409 conflict(화면이 목록을 다시 받음) · 순서는 그대로", ...opts, fn: async () => {
  const order = async () => (ok200(await W("owner", "classMeta")).classes as J[]).filter((c) => c.course_id === I.c).map((c) => c.name), was = await order();
  ok200(await W("a2", "classSetup", { kind: "class", course_id: I.c, name: "R반", sort: 99 })); const r = (ok200(await W("owner", "classMeta")).classes as J[]).find((c) => c.name === "R반")!.id;
  eq([why(await W("a1", "classOrder", { course_id: I.c, ids: [I.Q, I.P] })), await order()], [[409, "conflict"], [...was, "R반"]]);
  ok200(await W("a1", "classOrder", { course_id: I.c, ids: [I.Q, I.P, r] })); eq(await order(), ["Q반", "P반", "R반"]);
}});

// 순서 · 이름을 통째로 바꾸는 둘: 화면이 보던 것(from)을 같이 보내 지금 것과 견준다
Deno.test({ name: "반 순서 · 주차 이름: 늦게 닿은 첫 저장이 나중 것을 덮지 않음(처음으로 되돌린 뒤에도) · 답만 잃었으면 그대로 다시도 고쳐 다시도 됨 · 다른 분이 바꿨으면 알림 · 옛 화면은 전처럼", ...opts, fn: async () => {
  const bad: string[] = [], [a, b, c] = (await sql`select id::int as id from class.classes where course_id = ${I.c} order by sort, id`).map((r) => r.id as number);
  ok200(await W("owner", "weekSave", { term_id: I.t1, category: "수학", label: "가상주" })); const [{ id: wk }] = await sql`select id::int as id from class.weeks where term_id = ${I.t1} and label = '가상주'`;
  for (const [name, v, save, now] of [
    ["반 순서", [[a, b, c], [a, c, b], [b, a, c], [c, b, a]], (to: unknown, x: J, u: string) => W(u, "classOrder", { course_id: I.c, ids: to, ...x }), async () => (await sql`select id::int as id from class.classes where course_id = ${I.c} order by sort, id`).map((r) => r.id)],
    ["주차 이름", ["가상주", "가상주 보강", "가상주 특강", "가상주 남"], (to: unknown, x: J, u: string) => W(u, "weekSave", { term_id: I.t1, category: "수학", id: wk, label: to, ...x }), async () => (await sql`select label from class.weeks where id = ${wk}`)[0].label],
  ] as [string, unknown[], (to: unknown, x: J, u: string) => Promise<{ status: number; json: J }>, () => Promise<unknown>][]) {
    const [v0, v1, v2, v3] = v, go = (to: unknown, x: J = {}, u = "a1") => save(to, x, u), is = async (want: unknown, what: string) => { const n = await now(); if (JSON.stringify(n) !== JSON.stringify(want)) bad.push(`${name} · ${what}: ${JSON.stringify(n)}`); };
    const set = async (to: unknown) => { ok200(await go(to, {}, "owner")); await is(to, "옛 화면(from · 열쇠 없음)은 전처럼"); };
    await set(v0); const k = key(), late = () => go(v1, { from: v0, client_key: k });
    ok200(await go(v2, { from: v0, ...after(k) })); const r = await late(); await is(v2, "나중 것 뒤에 늦게"); if (r.status !== 409 || r.json.sent_changed !== true) bad.push(`${name}: 늦은 것의 답 ${r.status}`);
    ok200(await go(v0, { from: v2, client_key: key() })); await late(); await is(v0, "처음으로 되돌린 뒤에 늦게");
    await set(v0); const k2 = key(); ok200(await go(v1, { from: v0, client_key: k2 })); const again = ok200(await go(v1, { from: v0, client_key: k2 })); if (again.again !== true) bad.push(`${name}: 그대로 다시`);
    ok200(await go(v2, { from: v0, ...after(k2) })); await is(v2, "답만 잃고 고쳐 다시");
    await set(v3); const o = await go(v1, { from: v2, client_key: key() }); await is(v3, "다른 분이 바꿈"); if (o.status !== 409 || o.json.code !== "conflict" || o.json.sent_changed) bad.push(`${name}: 다른 분이 바꿨을 때의 답 ${o.status}`);
    ok200(await go(v1, { from: v3, client_key: key() })); await is(v1, "지금 것을 보고 다시"); await set(v0);
  }
  ok200(await W("owner", "weekSave", { term_id: I.t1, category: "수학", id: wk, remove: true })); eq(bad, []);
}});

Deno.test({ name: "새 학기 반 임시 저장: 그대로 · 더 고쳐 다시 → 저장 · 그 뒤 다른 분이 바꿨으면 conflict", ...opts, fn: async () => {
  const from = async () => ok200(await W("owner", "classBoard", { term_id: I.t1, view: "next", next_term_id: I.t2 })).from, f0 = await from();
  const put = (rows: [string, number | null][], b: J, u = "a1") => W(u, "nextPlace", { term_id: I.t1, next_term_id: I.t2, from: f0, rows: rows.map(([s, class_id]) => ({ student_id: I[s], class_id })), ...b });
  const plan = async () => Object.fromEntries((await sql`select student_id::text as s, class_id::int as c from class.next_places where term_id = ${I.t2}`).map((x) => [["가", "나", "다"].find((n) => I[n] === x.s), x.c]));
  const k = key(); ok200(await put([["가", I.P], ["나", I.P]], { client_key: k }));
  eq(ok200(await put([["가", I.P], ["나", I.P]], {})).conflict, true, "열쇠가 없으면 전처럼");
  eq([ok200(await put([["가", I.P], ["나", I.P]], { client_key: k })).conflict, await plan()], [undefined, { 가: I.P, 나: I.P }], "그대로 다시");
  // 나를 되돌리고 가를 다른 반으로
  const k2 = key(); eq([ok200(await put([["가", I.Q], ["나", null]], { client_key: k2, was_keys: [k] })).conflict, await plan()], [undefined, { 가: I.Q }], "고쳐 다시");
  ok200(await put([["다", I.P]], { from: await from() }, "a2"));
  eq([ok200(await put([["가", I.P]], after(k, k2))).conflict, await plan()], [true, { 가: I.Q, 다: I.P }], "다른 분이 바꿈");
  eq([ok200(await put([["가", I.Q], ["나", null]], { client_key: k2 })).conflict, await plan()], [true, { 가: I.Q, 다: I.P }], "같은 열쇠여도 그 뒤에 바뀌었으면 알림");
}});

Deno.test({ name: "평가·경보 기준: 그대로 · 더 고쳐 다시 → 저장 · 그 뒤 다른 분이 바꿨으면 409 · 과정과 학기 기준은 따로 봄", ...opts, fn: async () => {
  for (const [scope, other] of [[{}, 9], [{ term_id: I.t1 }, 10]] as [J, number][]) {
    const at = { course_id: I.c, ...scope }, get = async () => ok200(await W("owner", "rulesGet", at)).rules as J, r0 = await get();
    const put = (note_penalty: number, b: J, u = "a1") => W(u, "rulesSave", { ...at, ...r0, note_penalty, from: r0, ...b }), now = async () => Number((await get()).note_penalty);
    const k = key(); ok200(await put(7, { client_key: k }));
    eq(why(await put(8, {})), [409, "conflict"], "열쇠가 없으면 전처럼");
    ok200(await put(7, { client_key: k })); eq(await now(), 7);
    const k2 = key(); ok200(await put(8, { client_key: k2, was_keys: [k] })); eq(await now(), 8, "고쳐 다시");
    ok200(await W("a2", "rulesSave", { ...at, ...r0, note_penalty: other, from: await get() }));
    eq([why(await put(6, after(k, k2))), await now()], [[409, "conflict"], other], "다른 분이 바꿈");
    if (!scope.term_id) I.k = k2;
  }
  // 과정 기준의 열쇠가 학기 기준을 덮는 데 쓰이지 않음
  const r = ok200(await W("owner", "rulesGet", { course_id: I.c, term_id: I.t1 })).rules; eq(why(await W("a1", "rulesSave", { course_id: I.c, term_id: I.t1, ...r, note_penalty: 5, from: { ...r, note_penalty: 1 }, ...after(I.k) })), [409, "conflict"]);
}});

// 늦게 닿은 옛 저장: 첫 저장(k1)이 아직 안 닿은 채 값을 고쳐 다시 저장(k2, 앞 열쇠 k1)한 것이 들어가고, 그 뒤에 k1 이 닿음 → 나중 값을 덮지 않음(검수 01-01)
Deno.test({ name: "새 학기 반 임시 저장: 늦게 닿은 첫 저장이 고쳐 저장한 값을 덮지 않음(반 · 뺀 학생 · 그 뒤 다른 분이 바꾼 때)", ...opts, fn: async () => {
  const from = async () => ok200(await W("owner", "classBoard", { term_id: I.t1, view: "next", next_term_id: I.t2 })).from, f0 = await from();
  const put = (rows: [string, number | null][], b: J, u = "a1") => W(u, "nextPlace", { term_id: I.t1, next_term_id: I.t2, from: f0, rows: rows.map(([s, class_id]) => ({ student_id: I[s], class_id })), ...b });
  const plan = async () => Object.fromEntries((await sql`select student_id::text as s, class_id::int as c from class.next_places where term_id = ${I.t2}`).map((x) => [["가", "나", "다"].find((n) => I[n] === x.s), x.c]));
  const p0 = await plan(); eq(p0, { 가: I.Q, 다: I.P });
  const k1 = key(), k2 = key(), first = () => put([["가", I.P], ["나", I.P]], { client_key: k1 });
  ok200(await put([["가", I.P], ["다", null]], { client_key: k2, was_keys: [k1] })); const f2 = await from();
  const late = ok200(await first()); eq([await plan(), late.again, late.conflict, late.from], [{ 가: I.P }, true, undefined, f2], "옛 값으로 덮이지 않음 · 지금 값을 알림");
  // 그 뒤 다른 분이 바꾼 다음에 닿음
  ok200(await put([["나", I.Q]], { from: f2 }, "a2")); eq([ok200(await first()).conflict, await plan()], [true, { 가: I.P, 나: I.Q }]);
  // 고쳐 저장한 값이 연 때와 같아져도(지문이 from 과 같아도) 늦게 닿은 것은 쓰지 않음
  const f3 = await from(), k3 = key(); ok200(await put([["다", null]], { from: f3, ...after(k3) })); eq(await from(), f3);
  eq([ok200(await put([["다", I.P]], { from: f3, client_key: k3 })).again, await plan()], [true, { 가: I.P, 나: I.Q }]);
}});
Deno.test({ name: "평가·경보 기준: 늦게 닿은 첫 저장이 고쳐 저장한 값을 덮지 않음(과정 · 학기 · 그 뒤 다른 분이 바꾼 때)", ...opts, fn: async () => {
  for (const at of [{ course_id: I.c }, { course_id: I.c, term_id: I.t1 }] as J[]) {
    const get = async () => ok200(await W("owner", "rulesGet", at)).rules as J, r0 = await get(), n0 = Number(r0.note_penalty), now = async () => Number((await get()).note_penalty);
    const put = (note_penalty: number, b: J, u = "a1") => W(u, "rulesSave", { ...at, ...r0, note_penalty, from: r0, ...b }), k1 = key(), first = () => put(n0 + 1, { client_key: k1 });
    ok200(await put(n0 + 2, after(k1)));
    const late = ok200(await first()); eq([await now(), Number(late.rules.note_penalty), late.again], [n0 + 2, n0 + 2, true], "옛 값으로 덮이지 않음 · 지금 값을 알림");
    ok200(await W("a2", "rulesSave", { ...at, ...r0, note_penalty: n0 + 3, from: await get() })); eq([why(await first()), await now()], [[409, "conflict"], n0 + 3]);
    ok200(await W("a2", "rulesSave", { ...at, ...r0, from: await get() })); eq([why(await first()), await now()], [[409, "conflict"], n0], "다른 분이 연 때의 값으로 되돌린 뒤에 닿아도 쓰지 않음");
  }
}});

Deno.test({ name: "그만둠 · 그만둔 날 고치기 · 다시 수강: 답만 잃고 날짜를 고쳐 다시 → 그 날짜 한 줄 · 다른 분이 바꿨으면 conflict", ...opts, fn: async () => {
  const s = I.라, st = (value: string, from: string, status_on: string, b: J = {}, u = "a1") => W(u, "rosterSave", { course_id: I.c, term_id: I.t1, student_id: s, field: "status", value, from, status_on, ...b });
  const k = key(); ok200(await st("left", "active", day(-5), { client_key: k }));
  eq(ok200(await st("left", "active", day(-4))).conflict, true, "열쇠가 없으면 전처럼");
  eq(ok200(await st("left", "active", day(-5), { client_key: k })).left_on, day(-5), "그대로 다시");
  const k2 = key(), b = ok200(await st("left", "active", day(-4), { client_key: k2, was_keys: [k] })); eq([b.conflict, b.left_on, await moves(s)], [undefined, day(-4), [[day(-4), "그만둠", null]]], "날짜를 고쳐 다시");
  // 그만둔 날 고치기(보던 날 = -4) 답을 잃고 또 고침
  const k3 = key(); ok200(await st("left", "left", day(-3), { from_on: day(-4), client_key: k3 })); eq(ok200(await st("left", "left", day(-6), { from_on: day(-4), ...after(k3) })).left_on, day(-6));
  ok200(await st("left", "left", day(-7), { from_on: day(-6) }, "a2"));
  eq([ok200(await st("left", "left", day(-2), { from_on: day(-4), ...after(k3) })).conflict, await moves(s)], [true, [[day(-7), "그만둠", null]]], "다른 분이 고친 날은 덮지 않음");
  // 다시 수강
  const r = key(); ok200(await st("active", "left", day(-3), { client_key: r }));
  eq([ok200(await st("active", "left", day(-3), { client_key: r })).conflict, (await moves(s)).length], [undefined, 2], "그대로 다시");
  const r2 = key(); eq([ok200(await st("active", "left", day(-1), { client_key: r2, was_keys: [r] })).conflict, await moves(s)], [undefined, [[day(-7), "그만둠", null], [day(-1), "입반", I.P]]], "다시 듣는 날을 고쳐 다시");
  eq([why(await st("active", "left", day(-8), after(r, r2))), (await moves(s)).at(-1)![0]], [[400, "move_order"], day(-1)], "그만둔 날보다 앞은 막음");
  eq([ok200(await st("active", "left", day(-2), {}, "a2")).conflict, (await moves(s)).at(-1)![0]], [true, day(-1)], "다른 분이 다른 날로 다시 수강시킨 뒤면 됐다고 하지 않음");
  eq(ok200(await st("active", "left", day(-1), {}, "a2")).conflict, undefined, "같은 날이면 됨");
}});

// 늦게 닿은 첫 저장(검수 01-01): 첫 저장이 안 닿은 채 고쳐 다시 저장한 것(앞 열쇠 = 첫 저장)이 들어가고 그 뒤에 첫 저장이 닿음. 견주는 값(from · from_on)이 우연히 지금과 같아도 쓰지 않는다
const cell = (who: string, field: string, value: unknown, from: unknown, b: J = {}, u = "a1") => W(u, "rosterSave", { course_id: I.c, term_id: I.t1, student_id: I[who], field, value, from, ...b });
const say3 = (j: J) => [j.again, j.conflict, j.left_on];
Deno.test({ name: "그만둔 날 고치기: 처음 날짜로 되돌려 저장한 뒤 늦게 닿은 첫 저장이 그 날짜를 덮지 않음 · 다른 칸만 바뀌었으면 그대로 다시는 됨", ...opts, fn: async () => {
  const st = (status_on: string, from: string, b: J = {}, u = "a1") => cell("사", "status", "left", from, { status_on, ...b }, u), rows = () => moves(I.사);
  ok200(await st(day(-5), "active")); const was = await rows(), k1 = key(), k2 = key(), first = () => st(day(-3), "left", { from_on: day(-5), client_key: k1 });
  eq(ok200(await st(day(-5), "left", { from_on: day(-5), client_key: k2, was_keys: [k1] })).left_on, day(-5));
  const r = ok200(await first()); eq([await rows(), say3(r), !!r.left_text], [was, [true, undefined, day(-5)], true], "처음 날짜 그대로 · 지금 값으로 답");
  ok200(await cell("사", "note", "가상 메모", "", {}, "a2"));
  eq(say3(ok200(await st(day(-5), "left", { from_on: day(-5), client_key: k2 }))), [true, undefined, day(-5)], "메모만 바뀐 뒤 그대로 다시 = 이미 그 값");
  ok200(await cell("사", "note", "가상 메모 둘", "가상 메모", {}, "a2")); eq([ok200(await first()).conflict, await rows()], [true, was], "그 뒤에 바뀐 학생이면 알림");
}});
Deno.test({ name: "그만둠: 늦게 닿은 첫 저장이, 그 뒤 다시 수강한 학생을 그만두게 하지 않음", ...opts, fn: async () => {
  const st = (value: string, from: string, status_on: string, b: J = {}, u = "a1") => cell("아", "status", value, from, { status_on, ...b }, u), k = key();
  ok200(await st("left", "active", day(-4), after(k))); ok200(await st("active", "left", day(-2), {}, "a2")); const was = await moves(I.아);
  const r = ok200(await st("left", "active", today, { client_key: k })); eq([await moves(I.아), (await enr(I.아)).status, r.conflict], [was, "active", true]);
}});
Deno.test({ name: "첫 반: 늦게 닿은 첫 저장이, 그사이 다른 분이 비운 반을 다시 채우지 않음", ...opts, fn: async () => {
  const k = key(); ok200(await cell("자", "class_id", I.P, null, after(k))); ok200(await cell("자", "class_id", null, I.P, {}, "a2")); const was = await moves(I.자);
  const r = ok200(await cell("자", "class_id", I.Q, null, { client_key: k })); eq([(await enr(I.자)).class_id, await moves(I.자), r.conflict], [null, was, true]);
}});

// 있던 줄 고치기는 열쇠가 아니라 보냈던 값(was)으로 내 앞 저장을 알아본다 — 그 값으로 되돌려 저장한 뒤에 가운데 저장이 늦게 닿아도 덮지 않는다
Deno.test({ name: "특이사항 · 요청 · 일정 고치기: 처음 고친 값으로 되돌려 저장한 뒤 늦게 닿은 가운데 저장이 덮지 않음 · 답을 두 번 잃고 더 고친 것은 전처럼 됨", ...opts, fn: async () => {
  const on_date = day(-1), bad: string[] = [];
  for (const [name, act, tab, col, mk] of [
    ["특이사항", "incidentSave", "class.incidents", "body", (v: string) => ({ course_id: I.c, on_date, kind: "기타", level: "normal", class_id: null, student_id: null, body: v })],
    ["요청", "requestSave", "class.requests", "title", (v: string) => ({ course_id: I.c, on_date, kind: "기타", title: v, body: "" })],
    ["일정", "eventSave", "calendar.events", "title", (v: string) => ({ term_id: I.t1, on_date, title: v, note: "", important: false })],
  ] as [string, string, string, string, (v: string) => J][]) {
    const one = async (v: string) => { ok200(await W("a1", act, { ...mk(v), client_key: key() })); const [r] = await sql`select id::int as id, ver::int as ver from ${sql(tab)} where ${sql(col)} = ${v}`; return { id: r.id as number, ver: r.ver as number }; };
    const now = async (id: number) => { const [r] = await sql`select ${sql(col)} as v, ver::int as ver from ${sql(tab)} where id = ${id}`; return [r.v, r.ver]; };
    const save = (at: J, v: string, was: string[] = []) => W("a1", act, { ...mk(v), ...at, ...(was.length ? { was: was.map(mk) } : {}) });
    const at = await one(`${name} 처음`); // 화면은 처음 판(1)만 안다
    ok200(await save(at, "하나")); ok200(await save(at, "하나", ["하나", "둘"])); // 하나 = 들어갔지만 답을 잃음, 둘 = 안 닿음, 다시 하나로 되돌려 저장
    const late = await save(at, "둘", ["하나"]); if ((await now(at.id))[0] !== "하나" || late.status !== 409) bad.push(`${name}: 지금 ${(await now(at.id))[0]} · 답 ${late.status}`);
    const b = await one(`${name} 둘째`); ok200(await save(b, "가")); ok200(await save(b, "가", ["가"])); ok200(await save(b, "나", ["가", "가"])); ok200(await save(b, "가", ["가", "가", "나"])); ok200(await save(b, "다", ["가", "가", "나", "가"])); eq((await now(b.id))[0], "다", `${name}: 잇달아 잃고 더 고침`);
    for (const n of [0, 1, 2, 3]) eq((await save(b, "나", ["가", "가", "나", "가"].slice(0, n))).status, 409, `${name}: 앞서 보낸 ${n}번째가 늦게`); eq((await now(b.id))[0], "다");
  }
  eq(bad, []);
}});
// 새로 넣은 것을 그 뒤에 지웠으면, 늦게 닿은 저장이 지운 것을 되살리지 않는다
Deno.test({ name: "일정 · 주차 · 조치 기록 · 학기 · 과목 · 반 추가: 지운 뒤 늦게 닿은 저장이 되살리지 않고 알림(404) · 새 열쇠면 들어감", ...opts, fn: async () => {
  const bad: string[] = [], on_date = day(-1), setup = (kind: string, b: J = {}) => (v: string): J => ({ kind, course_id: I.c, name: v, ...b });
  for (const [name, act, tab, col, mk, del, u] of [
    ["일정", "eventSave", "calendar.events", "title", (v) => ({ term_id: I.t1, on_date, title: v }), (id) => ["eventSave", { term_id: I.t1, id, remove: true }], "a1"],
    ["주차", "weekSave", "class.weeks", "label", (v) => ({ term_id: I.t1, category: "수학", label: v }), (id) => ["weekSave", { term_id: I.t1, category: "수학", id, remove: true }], "a1"],
    ["조치 기록", "followupSave", "class.followups", "body", (v) => ({ term_id: I.t1, student_id: I.가, subject_id: null, staff_id: null, on_date, kind: "보충수업", body: v }), (id) => ["followupDelete", { id }], "a1"],
    ["학기", "classSetup", "class.terms", "name", setup("term"), (id) => ["classSetup", { kind: "term", course_id: I.c, id, remove: true }], "owner"],
    ["과목", "classSetup", "class.subjects", "name", setup("subject", { category: "기타" }), (id) => ["classSetup", { kind: "subject", course_id: I.c, id, remove: true }], "owner"],
    ["반", "classSetup", "class.classes", "name", setup("class"), (id) => ["classSetup", { kind: "class", course_id: I.c, id, remove: true }], "owner"],
  ] as [string, string, string, string, (v: string) => J, (id: number) => [string, J], string][]) {
    const ids = async (...v: string[]) => (await sql`select id::int as id from ${sql(tab)} where ${sql(col)} = any(${v}) order by id`).map((r) => r.id as number);
    const A = `${name} 가상하나`, B = `${name} 가상둘`, k = key();
    ok200(await W(u, act, { ...mk(A), client_key: k })); const [id] = await ids(A); ok200(await W(u, ...del(id))); eq(await ids(A), [], `${name}: 지움`);
    const same = await W(u, act, { ...mk(A), client_key: k }), n1 = (await ids(A)).length, more = await W(u, act, { ...mk(B), ...after(k) }), n2 = (await ids(B)).length;
    for (const [what, r, n] of [["그대로 늦게", same, n1], ["고친 것 늦게", more, n2]] as const) if (n || r.status !== 404 || r.json.sent_changed !== true) bad.push(`${name} ${what}: 되살아남 ${n} · 답 ${r.status}`);
    ok200(await W(u, act, { ...mk(`${name} 가상셋`), client_key: key() })); eq((await ids(`${name} 가상셋`)).length, 1, `${name}: 새 열쇠면 들어감`);
  }
  eq(bad, []);
}});

// 시간표: 시간대 · 회차 고치기와 추가도 위와 같음
Deno.test({ name: "시간대 · 회차 고치기: 처음 고친 값으로 되돌려 저장한 뒤 늦게 닿은 가운데 저장이 덮지 않음 · 답을 잇달아 잃고 더 고친 것은 전처럼 됨", ...opts, fn: async () => {
  const bad: string[] = [], T = (v: string) => ({ start_t: "10:00", end_t: v });
  for (const [name, act, tab, mk] of [
    ["시간대", "slotSave", "class.slots", (v: string) => ({ term_id: I.t1, weekday: 2, ...T(v) })],
    ["회차", "sessionSave", "class.sessions", (v: string) => ({ term_id: I.t1, on_date: day(3), ...T(v), kind: "class", week_label: "", note: "", important: false, mock: false })],
  ] as [string, string, string, (v: string) => J][]) {
    const top = async () => (await sql`select id::int as id, ver::int as ver, end_t::text as v from ${sql(tab)} where term_id = ${I.t1} order by id desc limit 1`)[0];
    const now = async (id: number) => (await sql`select end_t::text as v from ${sql(tab)} where id = ${id}`)[0].v.slice(0, 5);
    const one = async () => { ok200(await W("a1", act, { ...mk("11:00"), cells: [], client_key: key() })); const x = await top(); return { id: x.id as number, ver: x.ver as number }; };
    const save = (o: J, v: string, was: string[] = []) => W("a1", act, { ...mk(v), ...o, rename_week: false, ...(was.length ? { was: was.map(mk) } : {}) });
    const a = await one(); ok200(await save(a, "11:10")); ok200(await save(a, "11:10", ["11:10", "11:20"]));
    const late = await save(a, "11:20", ["11:10"]); if (await now(a.id) !== "11:10" || late.status !== 409) bad.push(`${name}: 지금 ${await now(a.id)} · 답 ${late.status}`);
    const b = await one(), sends = ["11:10", "11:10", "11:20", "11:10", "11:30"]; for (const [n, v] of sends.entries()) ok200(await save(b, v, sends.slice(0, n)));
    eq(await now(b.id), "11:30", `${name}: 잇달아 잃고 더 고침`);
    for (const n of [0, 1, 2, 3]) { const r = await save(b, sends[n]!, sends.slice(0, n)); if (r.status !== 409 || await now(b.id) !== "11:30") bad.push(`${name}: 앞서 보낸 ${n}번째가 늦게 · 답 ${r.status}`); }
    for (const x of [a, b]) ok200(await W("owner", act.replace("Save", "Delete"), { term_id: I.t1, id: x.id }));
  }
  eq(bad, []);
}});
Deno.test({ name: "시간대 · 회차 · 휴강 추가: 지운 뒤 늦게 닿은 저장이 되살리지 않고 알림(404) · 새 열쇠면 들어감", ...opts, fn: async () => {
  const bad: string[] = [];
  for (const [name, act, tab, mk] of [
    ["시간대", "slotSave", "class.slots", (v: string) => ({ term_id: I.t1, weekday: 2, start_t: "13:00", end_t: v, cells: [] })],
    ["회차", "sessionSave", "class.sessions", (v: string) => ({ term_id: I.t1, on_date: day(3), start_t: "13:00", end_t: v, kind: "class", cells: [] })],
    ["휴강", "sessionSave", "class.sessions", (v: string) => ({ term_id: I.t1, on_date: day(4), kind: "holiday", note: `가상 ${v}` })],
  ] as [string, string, string, (v: string) => J][]) {
    const ids = async () => (await sql`select id::int as id from ${sql(tab)} where term_id = ${I.t1} order by id`).map((r) => r.id as number), was = await ids(), fresh = async () => (await ids()).filter((x) => !was.includes(x));
    const k = key(), del = async () => { for (const id of await fresh()) ok200(await W("owner", act.replace("Save", "Delete"), { term_id: I.t1, id })); };
    ok200(await W("a1", act, { ...mk("14:00"), client_key: k })); eq((await fresh()).length, 1); await del();
    for (const [what, b] of [["그대로 늦게", { ...mk("14:00"), client_key: k }], ["고친 것 늦게", { ...mk("14:30"), ...after(k) }]] as const) { const r = await W("a1", act, b), n = (await fresh()).length; if (n || r.status !== 404 || r.json.sent_changed !== true) bad.push(`${name} ${what}: 되살아남 ${n} · 답 ${r.status}`); await del(); }
    ok200(await W("a1", act, { ...mk("14:30"), client_key: key() })); eq((await fresh()).length, 1, `${name}: 새 열쇠면 들어감`); await del();
  }
  eq(bad, []);
}});

Deno.test({ name: "반 옮기기 · 휴회 · 첫 반: 그대로 다시 = 끝난 것(again) · 고쳐 다시 = 앞 것이 들어갔다고 알림(409) · 다른 분이 바꿨으면 그냥 conflict", ...opts, fn: async () => {
  const s = I.마, v0 = (await enr(s)).ver as number, at = { course_id: I.c, term_id: I.t1, student_id: s };
  const mv = (to_class: number, b: J, u = "a1") => W(u, "classMove", { ...at, to_class, on_date: day(-5), kind: "기타", note: "", from_ver: v0, ...b }), say = (j: J) => [j.again, j.conflict], mine = (r: { status: number; json: J }) => [r.status, r.json.sent_changed];
  const k = key(), a = ok200(await mv(I.Q, { client_key: k })); eq(say(a), [undefined, undefined]);
  eq(say(ok200(await mv(I.Q, {}))), [undefined, true], "열쇠가 없으면 전처럼");
  eq([say(ok200(await mv(I.Q, { client_key: k }))), (await enr(s)).ver, (await moves(s)).length], [[true, undefined], a.ver, 1], "그대로 다시 — 한 줄");
  eq([mine(await mv(I.Q, { on_date: day(-3), ...after(k) })), await moves(s)], [[409, true], [[day(-5), "기타", I.Q]]], "고쳐 다시");
  // 옮기기의 답을 잃고 휴회를 넣음: 같은 줄이므로 다른 분이라고 하지 않음
  const ps = (b: J, u = "a1") => W(u, "classPauseSet", { ...at, start: day(-2), end: null, note: "", from_ver: v0, ...b }); eq(mine(await ps(after(k))), [409, true]);
  const p = key(), v1 = (await enr(s)).ver; ok200(await ps({ from_ver: v1, client_key: p })); eq(say(ok200(await ps({ from_ver: v1, client_key: p }))), [true, undefined]);
  eq([(await enr(s)).status, (await moves(s)).filter((m) => m[1] === "휴회").length], ["paused", 1]);
  ok200(await W("a2", "classPauseSet", { ...at, start: day(-1), end: today, id: (await sql`select id::int as id from class.class_moves where student_id = ${s} and kind = '휴회'`)[0].id, from_ver: (await enr(s)).ver }));
  eq([say(ok200(await ps({ from_ver: v1, client_key: p }))), say(ok200(await ps({ from_ver: v1, start: day(-3), ...after(p) })))], [[undefined, true], [undefined, true]], "그 뒤 다른 분이 바꿈");
  // 첫 반 넣기(반편성 저장과 같은 길)
  const j = (value: number, joined_on: string, b: J) => W("a1", "rosterSave", { course_id: I.c, term_id: I.t1, student_id: I.바, field: "class_id", value, from: null, joined_on, note: "", ...b });
  const q = key(); ok200(await j(I.P, day(-5), { client_key: q })); eq(say(ok200(await j(I.P, day(-5), { client_key: q }))), [true, undefined]);
  eq([mine(await j(I.P, day(-4), after(q))), mine(await j(I.Q, day(-5), after(q))), await moves(I.바)], [[409, true], [409, true], [[day(-5), "입반", I.P]]], "날짜나 반을 고쳐 다시 — 됐다고 하지 않고 알림");
}});
Deno.test({ name: "치우기", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); }});
