// 답만 잃은 뒤 고쳐서 다시 넣기(2027-01-01): 저장은 들어갔는데 답을 못 받은 화면이 값을 고쳐 다시 보내면 줄이 둘이 되던 것 — 시간대 · 업무 일정 · 조치 기록.
// 화면은 답을 못 받은 열쇠들(was_keys)을 같이 보내고, 서버는 그 열쇠로 들어간 줄이 있으면 새로 만들지 않고 그 줄을 고친다(lib/resend.ts resendOf 의 fix). 자료는 모두 가상
import "../local/guard_first.ts";
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { lostKeys, sendKeys } from "../../web/src/shared/core/resend.ts";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { watch } from "./race.ts";
import { testPort } from "../local/ports.mjs";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8095), DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT), handle = watch((await import("../../supabase/functions/api/handler.ts")).handle), sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const call = async (body: J): Promise<{ status: number; json: J }> => {
  const r = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: r.status, json: await r.json() };
};
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false }, T: Record<string, string> = {}, I: J = {};
const W = (action: string, b: J = {}, u = "owner") => call({ action, token: T[u], ws: "weiz", ...b });
const ok = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
let k = 0; const key = () => `test-key-${String(++k).padStart(6, "0")}`;

Deno.test({ name: "준비: 과정 · 학기 · 과목 · 반 · 학생 · 다른 관리 선생님", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`;
  await login("two@test.kr"); ok(await call({ action: "userSave", token: T.owner, email: "two@test.kr", status: "approved", memberships: ["class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "admin" })) })); T.two = await login("two@test.kr");
  ok(await W("classSetup", { kind: "course", name: "가상 다시넣기" })); I.c = ok(await W("classMeta")).courses.find((c: J) => c.name === "가상 다시넣기").id;
  ok(await W("classSetup", { kind: "term", course_id: I.c, name: "가상 학기", starts_on: "2026-09-01", ends_on: "2027-02-28" }));
  ok(await W("classSetup", { kind: "subject", course_id: I.c, name: "대수", category: "수학" })); ok(await W("classSetup", { kind: "class", course_id: I.c, name: "갑반" }));
  const m = ok(await W("classMeta")), of = (L: J[]) => L.find((x) => x.course_id === I.c)!.id; I.t = of(m.terms); I.sub = of(m.subjects); I.A = of(m.classes);
  I.s = ok(await W("studentSave", { name: "가상학생" })).id; ok(await W("rosterAdd", { course_id: I.c, student_ids: [I.s] })); ok(await W("rosterSave", { course_id: I.c, student_id: I.s, field: "class_id", value: I.A }));
}});

/** [이름, 동작, 첫 값, 고친 값, 표에 있는 줄] */
const slots = async () => (await sql`select weekday, start_t, end_t from class.slots where term_id = ${I.t} order by id`).map((x) => `${x.weekday} ${String(x.start_t).slice(0, 5)}~${String(x.end_t).slice(0, 5)}`);
const events = async () => (await sql`select on_date::text as d, title, note from calendar.events where term_id = ${I.t} order by id`).map((x) => `${x.d} ${x.title} ${x.note}`.trim());
const fus = async () => (await sql`select on_date::text as d, kind, body from class.followups where term_id = ${I.t} order by id`).map((x) => `${x.d} ${x.kind} ${x.body}`);
const CASES: { name: string; action: string; a: () => J; b: () => J; rows: () => Promise<string[]>; wa: string; wb: string; clear: () => Promise<unknown> }[] = [
  { name: "시간대", action: "slotSave", a: () => ({ term_id: I.t, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [] }), b: () => ({ term_id: I.t, weekday: 6, start_t: "10:30", end_t: "12:30", cells: [] }),
    rows: slots, wa: "6 10:00~12:00", wb: "6 10:30~12:30", clear: () => sql`delete from class.slots where term_id = ${I.t}` },
  { name: "업무 일정", action: "eventSave", a: () => ({ term_id: I.t, on_date: "2026-12-05", title: "가상 캠프" }), b: () => ({ term_id: I.t, on_date: "2026-12-06", title: "가상 캠프(이틀)" }),
    rows: events, wa: "2026-12-05 가상 캠프", wb: "2026-12-06 가상 캠프(이틀)", clear: () => sql`delete from calendar.events where term_id = ${I.t}` },
  { name: "조치 기록", action: "followupSave", a: () => ({ term_id: I.t, student_id: I.s, subject_id: I.sub, on_date: "2026-12-05", kind: "보충수업", body: "가상 보충" }), b: () => ({ term_id: I.t, student_id: I.s, subject_id: I.sub, on_date: "2026-12-06", kind: "학생 상담", body: "가상 보충과 상담" }),
    rows: fus, wa: "2026-12-05 보충수업 가상 보충", wb: "2026-12-06 학생 상담 가상 보충과 상담", clear: () => sql`delete from class.followups where term_id = ${I.t}` },
];
for (const c of CASES) {
  const t = (name: string, fn: () => Promise<void>) => Deno.test({ name: `${c.name}: ${name}`, ...opts, fn: async () => { await fn(); await c.clear(); } });
  const A = (b: J = {}, u = "owner") => W(c.action, { ...c.a(), ...b }, u), B = (b: J = {}, u = "owner") => W(c.action, { ...c.b(), ...b }, u);
  t("앞 열쇠를 안 보내면(옛 화면 · 일부러 하나 더) 전처럼 둘", async () => { ok(await A({ client_key: key() })); ok(await B({ client_key: key() })); eq(await c.rows(), [c.wa, c.wb]); });
  t("답만 잃고 고쳐 다시 넣으면 한 줄 — 고친 값 · 같은 것을 또 보내면 '이미 있음'", async () => {
    const k1 = key(), k2 = key(); ok(await A({ client_key: k1 })); const r = ok(await B({ client_key: k2, was_keys: [k1] }));
    eq([await c.rows(), r.again], [[c.wb], undefined]);
    eq([ok(await B({ client_key: k2, was_keys: [k1] })).again, await c.rows()], [true, [c.wb]]);
  });
  t("두 번 잃고 처음 값으로 되돌려 보내도 한 줄 — 마지막에 보낸 값", async () => {
    const [k1, k2, k3] = [key(), key(), key()]; ok(await A({ client_key: k1 })); ok(await B({ client_key: k2, was_keys: [k1] })); ok(await A({ client_key: k3, was_keys: [k1, k2] }));
    eq(await c.rows(), [c.wa]);
    eq([ok(await B({ client_key: k2, was_keys: [k1] })).again, await c.rows()], [true, [c.wa]], "늦게 온 가운데 것은 덮지 않는다");
  });
  t("앞 것이 아예 안 들어갔으면 새 줄 하나 · 고친 것보다 늦게 온 앞 것은 '이미 있음'(줄이 늘지도 값이 돌아가지도 않음)", async () => {
    const [k1, k2] = [key(), key()]; ok(await B({ client_key: k2, was_keys: [k1] })); eq(await c.rows(), [c.wb]);
    eq([ok(await A({ client_key: k1 })).again, await c.rows()], [true, [c.wb]]);
  });
  t("앞 것과 고친 것이 같은 순간에 와도 한 줄 · 고친 값", async () => {
    for (let n = 0; n < 4; n++) {
      const [k1, k2] = [key(), key()], two = [() => A({ client_key: k1 }), () => B({ client_key: k2, was_keys: [k1] })];
      for (const r of await Promise.all((n % 2 ? two : two.reverse()).map((f) => f()))) ok(r);
      eq(await c.rows(), [c.wb], `${n}번째`); await c.clear();
    }
  });
  // 시간대만 전처럼 새로 만든다. 일정 · 조치 기록은 지운 것을 되살리지 않고 알린 뒤, 한 번 더 누르면(새 열쇠) 들어간다(2027-01-01)
  t("앞서 들어간 줄이 그사이 지워졌으면 " + (c.action === "slotSave" ? "새 줄 하나" : "되살리지 않고 알림 · 새 열쇠면 새 줄 하나"), async () => {
    const [k1, k2] = [key(), key()]; ok(await A({ client_key: k1 })); await c.clear(); const r = await B({ client_key: k2, was_keys: [k1] });
    if (c.action !== "slotSave") { eq([r.status, r.json.sent_changed, await c.rows()], [404, true, []]); ok(await B({ client_key: key() })); } else ok(r);
    eq(await c.rows(), [c.wb]);
  });
  t("다른 분이 보낸 열쇠는 쓰지 않는다 · 모양이 틀린 앞 열쇠는 400", async () => {
    const [k1, k2] = [key(), key()]; ok(await A({ client_key: k1 }, "two")); ok(await B({ client_key: k2, was_keys: [k1] })); eq(await c.rows(), [c.wa, c.wb]);
    eq(ok(await A({ client_key: k1 }, "two")).again, true); eq(await c.rows(), [c.wa, c.wb], "그 분의 다시 보내기는 전처럼 자기 줄로");
    for (const bad of ["x", ["짧음"], Array.from({ length: 21 }, key)]) eq((await B({ client_key: key(), was_keys: bad })).status, 400);
    eq(await c.rows(), [c.wa, c.wb]);
  });
}

// 그사이 바뀐 줄 — 조치 기록은 고치는 길이 없어(넣기 · 지우기뿐) 시간대 · 일정만
for (const c of CASES.slice(0, 2)) for (const who of ["two", "owner"]) Deno.test({ name: `${c.name}: 앞서 들어간 줄을 그사이 ${who === "two" ? "다른 분이" : "다른 창에서 내가"} 고쳤으면 409 — 덮지 않고 새로 만들지도 않는다`, ...opts, fn: async () => {
  const [k1, k2] = [key(), key()]; ok(await W(c.action, { ...c.a(), client_key: k1 }));
  const id = (await (c.action === "slotSave" ? sql`select id::int from class.slots where term_id = ${I.t}` : sql`select id::int from calendar.events where term_id = ${I.t}`))[0].id;
  const other = c.action === "slotSave" ? { term_id: I.t, id, ver: 1, weekday: 0, start_t: "15:00", end_t: "16:00" } : { term_id: I.t, id, ver: 1, on_date: "2026-12-09", title: "가상 고침" };
  ok(await W(c.action, other, who)); const now = await c.rows();
  const r = await W(c.action, { ...c.b(), client_key: k2, was_keys: [k1] });
  eq([r.status, r.json.code, r.json.sent_changed, await c.rows()], [409, "conflict", true, now], "이름은 그대로 · 앞 것이 들어갔다는 표시"); await c.clear();
}});
Deno.test({ name: "시간대: 앞서 들어간 줄에 그사이 반 칸을 넣었으면 409 — 칸이 그대로 · 고친 뒤 다시 고쳐 보내면(판이 우리 것) 그대로 고침", ...opts, fn: async () => {
  const c = CASES[0], [k1, k2, k3] = [key(), key(), key()]; ok(await W("slotSave", { ...c.a(), client_key: k1 }));
  const id = (await sql`select id::int from class.slots where term_id = ${I.t}`)[0].id;
  ok(await W("slotCellSave", { term_id: I.t, slot_id: id, class_id: I.A, field: "subject_id", value: I.sub }, "two"));
  eq((await W("slotSave", { ...c.b(), client_key: k2, was_keys: [k1] })).status, 409); eq((await sql`select count(*)::int as n from class.slot_cells where slot_id = ${id}`)[0].n, 1); eq(await c.rows(), [c.wa]);
  await c.clear(); const [q1, q2] = [key(), key()]; ok(await W("slotSave", { ...c.a(), client_key: q1 })); ok(await W("slotSave", { ...c.b(), client_key: q2, was_keys: [q1] })); ok(await W("slotSave", { ...c.b(), start_t: "11:00", client_key: k3, was_keys: [q1, q2] }));
  eq(await c.rows(), ["6 11:00~12:30"]);
  eq((await sql`select kind, count(*)::int as n from class.change_log where target = 'slot' and ref_id = (select id from class.slots where term_id = ${I.t}) group by kind order by kind`).map((x) => [x.kind, x.n]), [["add", 1], ["edit", 3]], "바뀐 내역: 넣음 1 · 고침(시작 · 끝 · 시작)"); await c.clear();
}});

Deno.test({ name: "화면 열쇠(lostKeys): 답 못 받은 것만 앞 열쇠로 · 되돌린 값은 새 열쇠 · 확인되면 비움", ...opts, fn: () => {
  const K = sendKeys(), L = lostKeys(K), a = { v: 1 }, b = { v: 2 }, a1 = L.of(a); eq(a1, { client_key: K.of(a) }); eq(L.of(a), a1);
  L.lost(a, true); eq(L.of(b).was_keys, undefined, "서버가 막은 것은 안 들어간 것"); L.lost(a, false); eq(L.of(a), a1, "같은 값은 같은 열쇠");
  const b1 = L.of(b); eq(b1.was_keys, [a1.client_key]); L.lost(b, false); eq(L.of(b), b1);
  const a2 = L.of(a); eq([a2.client_key !== a1.client_key, a2.was_keys], [true, [a1.client_key, b1.client_key]]); eq(L.of(a), a2, "그 뒤로는 그 열쇠 그대로"); eq(lostKeys(K).of(a), { client_key: a2.client_key }, "창을 새로 열면 앞 열쇠를 안 물려받음");
  L.done(a); eq(L.of(b).was_keys, undefined); eq([a1, a2, b1].some((x) => [L.of(a).client_key, L.of(b).client_key].includes(x.client_key)), false);
}});
Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
