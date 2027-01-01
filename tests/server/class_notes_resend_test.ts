// 답만 끊긴 뒤 고쳐 다시 넣기(로컬 Postgres, db_reset 후): 특이사항 · 요청 · 회차.
// 앞 저장은 서버에 들어갔는데 화면이 답을 못 받았고, 선생님이 글을 고쳐 다시 누른 경우. 줄은 하나여야 하고 고친 글이 남아야 한다.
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
const T: Record<string, string> = {};
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const I: J = {};
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

Deno.test({ name: "준비: 과정 하나(반 P · Q) · 학생 둘 · 계정 넷(수업 viewer · editor 둘 · admin)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'class'`;
  for (const [u, role] of [["nv", "viewer"], ["ne", "editor"], ["ne2", "editor"], ["na", "admin"]]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, name: `가상${u}`, status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role }] }));
    T[u] = await login(`${u}@test.kr`);
  }
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 보고과정" }));
  I.c = ok200(await W("owner", "classMeta")).courses.find((c: J) => c.name === "가상 보고과정").id;
  for (const n of ["P반", "Q반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.c, name: n }));
  const m = ok200(await W("owner", "classMeta"));
  I.P = m.classes.find((x: J) => x.course_id === I.c && x.name === "P반").id; I.Q = m.classes.find((x: J) => x.course_id === I.c && x.name === "Q반").id;
  for (const [n, cls] of [["가", I.P], ["나", I.Q]] as [string, number][]) {
    const s = ok200(await W("owner", "studentSave", { name: `가상보고${n}` }));
    ok200(await W("owner", "rosterAdd", { course_id: I.c, student_ids: [s.id] }));
    ok200(await W("owner", "rosterSave", { course_id: I.c, student_id: s.id, field: "class_id", value: cls }));
    I[n] = s.id;
  }
}});


const key = () => crypto.randomUUID();
/** 고쳐 다시 보낼 때 화면이 같이 보내는 앞 열쇠 */
const after = (prev: string) => ({ client_key: key(), was_keys: [prev] });
const incs = async () => (await sql`select id::int as id, body, ver from class.incidents where course_id = ${I.c} order by id`).map((x) => x.body as string);
const reqs = async () => (await sql`select title || ' / ' || body as t from class.requests where course_id = ${I.c} order by id`).map((x) => x.t as string);
const sess = async () => (await sql`select on_date::text || ' ' || start_t || '~' || end_t || ' ' || week_label as t from class.sessions where term_id = ${I.t} order by id`).map((x) => x.t as string);
const inc = (body: string) => ({ course_id: I.c, on_date: today, kind: "학생 생활", level: "normal", class_id: I.P, student_id: I.가, body });
const req = (body: string) => ({ course_id: I.c, on_date: today, kind: "물품", title: "가상 요청", body });
const ses = (end_t: string, more: J = {}) => ({ term_id: I.t, on_date: "2026-09-05", start_t: "10:00", end_t, week_label: "1주차", note: "", cells: [], ...more });

Deno.test({ name: "특이사항: 앞 글이 들어간 뒤 고쳐 다시 보내면 한 줄 · 고친 글", ...opts, fn: async () => {
  const k = key(), a = ok200(await W("ne", "incidentSave", { ...inc("가상 앞 글"), client_key: k }));
  const b = ok200(await W("ne", "incidentSave", { ...inc("가상 고친 글"), ...after(k) }));
  eq([b.id, await incs()], [a.id, ["가상 고친 글"]]);
  await sql`delete from class.incidents where course_id = ${I.c}`;
}});
Deno.test({ name: "특이사항: 앞 글이 고친 글보다 늦게 도착해도 한 줄 · 고친 글", ...opts, fn: async () => {
  const k = key(), b = ok200(await W("ne", "incidentSave", { ...inc("가상 고친 글"), ...after(k) }));
  await W("ne", "incidentSave", { ...inc("가상 앞 글"), client_key: k }); // 늦게 온 답은 볼 화면이 없다
  eq((await sql`select id::int as id, body from class.incidents where course_id = ${I.c}`).map((x) => [x.id, x.body]), [[b.id, "가상 고친 글"]]);
  await sql`delete from class.incidents where course_id = ${I.c}`;
}});
Deno.test({ name: "특이사항: 그사이 원장이 확인한 글은 덮지 않고 409 로 알린다", ...opts, fn: async () => {
  const k = key(), a = ok200(await W("ne", "incidentSave", { ...inc("가상 앞 글"), client_key: k }));
  ok200(await W("na", "incidentCheck", { id: a.id, ver: a.ver }));
  eq([(await W("ne", "incidentSave", { ...inc("가상 고친 글"), ...after(k) })).status, await incs()], [409, ["가상 앞 글"]]);
  await sql`delete from class.incidents where course_id = ${I.c}`;
}});
Deno.test({ name: "특이사항: 다른 분의 열쇠로는 그분 글을 고치지 못한다", ...opts, fn: async () => {
  const k = key(); ok200(await W("ne", "incidentSave", { ...inc("가상 앞 글"), client_key: k }));
  await W("ne2", "incidentSave", { ...inc("가상 남의 글"), ...after(k) });
  eq((await incs())[0], "가상 앞 글");
  await sql`delete from class.incidents where course_id = ${I.c}`;
}});
Deno.test({ name: "옛 화면(같은 열쇠로 고친 글): 버린 글을 '저장했다'고 답하지 않는다", ...opts, fn: async () => {
  const k = key(), k2 = key(); ok200(await W("ne", "incidentSave", { ...inc("가상 앞 글"), client_key: k })); ok200(await W("ne", "requestSave", { ...req("가상 앞 글"), client_key: k2 }));
  const a = await W("ne", "incidentSave", { ...inc("가상 고친 글"), client_key: k }), b = await W("ne", "requestSave", { ...req("가상 고친 글"), client_key: k2 });
  eq([a.status === 200 && (await incs())[0] !== "가상 고친 글", b.status === 200 && (await reqs())[0] !== "가상 요청 / 가상 고친 글"], [false, false], "200 이면 고친 글이 들어 있어야 한다");
  eq([(await incs()).length, (await reqs()).length], [1, 1]);
  await sql`delete from class.incidents where course_id = ${I.c}`; await sql`delete from class.requests where course_id = ${I.c}`;
}});
Deno.test({ name: "요청: 고쳐 다시 보내면 한 줄 · 고친 글, 늦게 온 앞 글도 한 줄", ...opts, fn: async () => {
  const k = key(), a = ok200(await W("ne", "requestSave", { ...req("가상 앞 글"), client_key: k }));
  const b = ok200(await W("ne", "requestSave", { ...req("가상 고친 글"), ...after(k) }));
  eq([b.id, await reqs()], [a.id, ["가상 요청 / 가상 고친 글"]]);
  const k2 = key(); ok200(await W("ne", "requestSave", { ...req("가상 고친 둘"), ...after(k2) })); await W("ne", "requestSave", { ...req("가상 앞 둘"), client_key: k2 });
  eq(await reqs(), ["가상 요청 / 가상 고친 글", "가상 요청 / 가상 고친 둘"]);
  await sql`delete from class.requests where course_id = ${I.c}`;
}});
Deno.test({ name: "요청: 그사이 원장이 상태를 바꾼 요청은 덮지 않고 409 로 알린다", ...opts, fn: async () => {
  const k = key(), a = ok200(await W("ne", "requestSave", { ...req("가상 앞 글"), client_key: k }));
  ok200(await W("na", "requestAnswer", { id: a.id, status: "review", ver: a.ver }));
  eq([(await W("ne", "requestSave", { ...req("가상 고친 글"), ...after(k) })).status, await reqs()], [409, ["가상 요청 / 가상 앞 글"]]);
  await sql`delete from class.requests where course_id = ${I.c}`;
}});
Deno.test({ name: "회차: 끝 시각을 고쳐 다시 보내면 한 회차", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.c, name: "가상 학기", starts_on: "2026-09-01", ends_on: "2026-12-31" }));
  I.t = ok200(await W("owner", "classMeta")).terms.find((x: J) => x.course_id === I.c).id;
  const k = key(); ok200(await W("owner", "sessionSave", { ...ses("12:00"), client_key: k }));
  ok200(await W("owner", "sessionSave", { ...ses("12:30"), ...after(k) }));
  eq(await sess(), ["2026-09-05 10:00~12:30 1주차"]);
  await sql`delete from class.sessions where term_id = ${I.t}`;
}});
Deno.test({ name: "회차: 늦게 온 앞 저장도 한 회차 · 그사이 다른 분이 고친 회차는 409", ...opts, fn: async () => {
  const k = key(); ok200(await W("owner", "sessionSave", { ...ses("12:30"), ...after(k) })); ok200(await W("owner", "sessionSave", { ...ses("12:00"), client_key: k }));
  eq(await sess(), ["2026-09-05 10:00~12:30 1주차"]);
  await sql`delete from class.sessions where term_id = ${I.t}`;
  const k2 = key(); ok200(await W("owner", "sessionSave", { ...ses("12:00"), client_key: k2 }));
  const [s] = await sql`select id::int as id, ver from class.sessions where term_id = ${I.t}`;
  ok200(await W("ne", "sessionSave", { ...ses("12:00", { note: "가상 메모" }), cells: undefined, id: s.id, ver: s.ver }));
  eq([(await W("owner", "sessionSave", { ...ses("12:30"), ...after(k2) })).status, await sess()], [409, ["2026-09-05 10:00~12:00 1주차"]]);
  await sql`delete from class.sessions where term_id = ${I.t}`;
}});
Deno.test({ name: "회차: 그사이 다른 분이 반 칸을 채웠으면 그 칸을 비우지 않는다", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.c, name: "가상대수", category: "수학" }));
  const sub = ok200(await W("owner", "classMeta")).subjects.find((x: J) => x.course_id === I.c).id, k = key();
  ok200(await W("owner", "sessionSave", { ...ses("12:00"), client_key: k }));
  const [s] = await sql`select id::int as id, ver from class.sessions where term_id = ${I.t}`;
  ok200(await W("ne", "sessionSave", { ...ses("12:00"), id: s.id, ver: s.ver, cells: [{ class_id: I.P, subject_id: sub }] }));
  eq([(await W("owner", "sessionSave", { ...ses("12:30"), ...after(k) })).status, (await sess()).length, (await sql`select count(*)::int as n from class.session_cells where session_id = ${s.id}`)[0].n], [409, 1, 1]);
  await sql`delete from class.sessions where term_id = ${I.t}`;
}});
Deno.test({ name: "회차: 주차 이름을 고쳐 다시 보내면 앞 이름의 빈 진도 주차가 남지 않는다", ...opts, fn: async () => {
  const wk = async () => (await sql`select label from class.weeks where term_id = ${I.t} order by no`).map((x) => x.label as string);
  const before = await wk(), k = key();
  ok200(await W("owner", "sessionSave", { ...ses("12:00", { week_label: "7주차" }), client_key: k })); ok200(await W("owner", "sessionSave", { ...ses("12:00", { week_label: "8주차" }), ...after(k) }));
  eq([await sess(), (await wk()).filter((x) => !before.includes(x))], [["2026-09-05 10:00~12:00 8주차"], ["8주차"]]);
}});
Deno.test({ name: "답을 두 번 잇달아 잃어도 한 줄 · 마지막 글, 앞 줄이 지워졌으면 새로 넣는다", ...opts, fn: async () => {
  const three = async (save: (n: number, keys: J) => Promise<{ status: number; json: J }>) => { const [a, b, c] = [key(), key(), key()]; ok200(await save(1, { client_key: a })); ok200(await save(2, { client_key: b, was_keys: [a] })); ok200(await save(3, { client_key: c, was_keys: [a, b] })); return c; };
  const k = await three((n, x) => W("ne", "incidentSave", { ...inc(`가상 글 ${n}`), ...x })); eq(await incs(), ["가상 글 3"]);
  await three((n, x) => W("ne", "requestSave", { ...req(`가상 글 ${n}`), ...x })); eq(await reqs(), ["가상 요청 / 가상 글 3"]);
  await sql`delete from class.sessions where term_id = ${I.t}`; await three((n, x) => W("owner", "sessionSave", { ...ses(`12:${n}0`), ...x })); eq(await sess(), ["2026-09-05 10:00~12:30 1주차"]);
  await sql`delete from class.incidents where course_id = ${I.c}`; ok200(await W("ne", "incidentSave", { ...inc("가상 새 글"), ...after(k) })); eq(await incs(), ["가상 새 글"]);
}});
Deno.test({ name: "휴강 추가: 사유를 고쳐 다시 보내면 한 줄", ...opts, fn: async () => {
  await sql`delete from class.sessions where term_id = ${I.t}`; const k = key(), h = (note: string) => ({ ...ses("", { kind: "holiday", start_t: "", note }) });
  ok200(await W("owner", "sessionSave", { ...h("가상 사유"), client_key: k })); ok200(await W("owner", "sessionSave", { ...h("가상 고친 사유"), ...after(k) }));
  eq((await sql`select kind, note from class.sessions where term_id = ${I.t}`).map((x) => [x.kind, x.note]), [["holiday", "가상 고친 사유"]]);
}});
// 있던 줄을 고치다 답만 잃음(총괄 2027-01-01): 앞 저장이 들어가 판이 올랐어도 내 앞 저장이면 이어 고치고, 그 뒤 누가 바꿨으면 전처럼 409
Deno.test({ name: "고치기의 답만 잃은 뒤 다시: 내 앞 저장이면 그대로도 · 더 고쳐도 저장 · was 가 없거나 그 뒤 바뀌었으면 409 — 특이사항 · 요청 · 회차 · 일정 · 시간대", ...opts, fn: async () => {
  for (const q of ["incidents", "requests"]) await sql`delete from ${sql("class." + q)} where course_id = ${I.c}`; await sql`delete from class.sessions where term_id = ${I.t}`; await sql`delete from class.slots where term_id = ${I.t}`;
  const slot = (end_t: string) => ({ term_id: I.t, weekday: 6, start_t: "10:00", end_t }), ed = (end_t: string, more: J = {}) => ({ ...ses(end_t, more), cells: undefined });
  const last = (r: J) => r.sessions.at(-1), lastSlot = (r: J) => r.slots.at(-1);
  // [이름, 동작, 누가, 다른 분, 값 만들기, 만든 줄의 id · ver, 지금 글]
  const T4: [string, string, string, string, (v: string) => J, (r: J) => J, () => Promise<string>][] = [
    ["특이사항", "incidentSave", "ne", "", (v) => inc(`가상 ${v}`), (r) => r, async () => (await incs()).join()],
    ["요청", "requestSave", "ne", "", (v) => req(`가상 ${v}`), (r) => r, async () => (await reqs()).join()],
    ["회차", "sessionSave", "ne", "owner", (v) => ed(`12:${v}`, { kind: "class", important: false, mock: false }), last, async () => (await sess()).join()],
    ["일정", "eventSave", "ne", "owner", (v) => ({ term_id: I.t, on_date: "2026-09-05", title: `가상 ${v}`, note: "", important: false }), (r) => r.events.at(-1), async () => (await sql`select title from calendar.events where term_id = ${I.t}`).map((x) => x.title).join()],
    ["시간대", "slotSave", "ne", "owner", (v) => slot(`12:${v}`), lastSlot, async () => (await sql`select end_t from class.slots where term_id = ${I.t}`).map((x) => x.end_t).join()],
  ];
  for (const [name, act, u, u2, v, pickRow, now] of T4) {
    const a = pickRow(ok200(await W(u, act, { ...v("10"), cells: [], client_key: key() }))), at = { id: a.id, ver: a.ver };
    ok200(await W(u, act, { ...v("20"), ...at })); // 들어갔지만 화면은 답을 못 받음(화면의 판은 그대로)
    eq((await W(u, act, { ...v("30"), ...at })).status, 409, `${name}: was 가 없으면 전처럼`);
    eq((await W(u, act, { ...v("30"), ...at, was: [v("25")] })).status, 409, `${name}: 보낸 적 없는 값이면 409`);
    for (const bad of [null, "x", [null], [[]], [{}], [{ ...v("20"), on_date: undefined, weekday: undefined }]]) eq((await W(u, act, { ...v("30"), ...at, was: bad })).status, 409, `${name}: 모양이 틀린 was`);
    ok200(await W(u, act, { ...v("20"), ...at, was: [v("20")] })); ok(/20/.test(await now()), `${name}: 그대로 다시`);
    ok200(await W(u, act, { ...v("30"), ...at, was: [v("20"), v("20")] })); ok(/30/.test(await now()), `${name}: 더 고쳐 다시`);
    // 그 뒤 다른 값으로 바뀜(다른 창 · 다른 분)
    const ver = (await sql`select ver from ${sql({ incidentSave: "class.incidents", requestSave: "class.requests", sessionSave: "class.sessions", slotSave: "class.slots", eventSave: "calendar.events" }[act]!)} where id = ${a.id}`)[0].ver;
    ok200(await W(u2 || u, act, { ...v("40"), id: a.id, ver }));
    eq([(await W(u, act, { ...v("50"), ...at, was: [v("20"), v("30")] })).status, /40/.test(await now())], [409, true], `${name}: 그 뒤 바뀌었으면 덮지 않음`);
    // 값은 내 것 그대로인데 마지막으로 고친 사람이 다른 분이면(확인 · 반 칸) 409
    if (u2) { ok200(await W(u2, act, { ...v("30"), id: a.id, ver: ver + 1 })); eq((await W(u, act, { ...v("50"), ...at, was: [v("30")] })).status, 409, `${name}: 다른 분이 같은 값으로 저장`); }
  }
  // 확인: 원장이 확인한 뒤면 내 앞 저장이어도 묻지 않고 확인을 풀지 않게 409
  const c = ok200(await W("ne", "incidentSave", { ...inc("가상 확인 전"), client_key: key() })), at = { id: c.id, ver: c.ver };
  ok200(await W("ne", "incidentSave", { ...inc("가상 확인할 글"), ...at })); ok200(await W("na", "incidentCheck", { id: c.id }));
  eq((await W("ne", "incidentSave", { ...inc("가상 또 고침"), ...at, was: [inc("가상 확인할 글")] })).status, 409, "그사이 확인함");
  // 회차: 주차 이름을 또 바꾸며 '같이 바꾸기' — 앞 저장이 옮겨 간 주차의 다른 회차를 바꾸지 않게 409
  await sql`delete from class.sessions where term_id = ${I.t}`;
  ok200(await W("owner", "sessionSave", { ...ses("12:00", { week_label: "8주차", on_date: "2026-09-12" }), client_key: key() }));
  const s0 = ok200(await W("owner", "sessionSave", { ...ses("12:00"), client_key: key() })).sessions.find((x: J) => x.on_date === "2026-09-05"), a8 = ed("12:00", { week_label: "8주차", kind: "class", important: false, mock: false }), s1 = { id: s0.id, ver: s0.ver };
  ok200(await W("owner", "sessionSave", { ...a8, ...s1 }));
  eq((await W("owner", "sessionSave", { ...a8, week_label: "9주차", ...s1, was: [a8], rename_week: true })).status, 409);
  ok200(await W("owner", "sessionSave", { ...a8, week_label: "9주차", ...s1, was: [a8], rename_week: false }));
  eq((await sess()).sort(), ["2026-09-05 10:00~12:00 9주차", "2026-09-12 10:00~12:00 8주차"], "그 주차의 다른 회차는 그대로");
}});
// 진도 [+ 주차 추가]: 이름을 비우면 다음 번호가 붙어, 답만 잃고 다시 누르면 주차가 둘 생기던 것
Deno.test({ name: "주차 추가: 이름을 비운 채 답만 잃고 다시 눌러도 하나 · 새 열쇠면 하나 더 · 이름을 고쳐 다시면 앞 것 대신 · 다른 분이 이름을 바꿨거나 진도를 적었으면 409", ...opts, fn: async () => {
  await sql`delete from class.sessions where term_id = ${I.t}`; await sql`delete from class.weeks where term_id = ${I.t}`;
  const wk = async () => (await sql`select label from class.weeks where term_id = ${I.t} and category = '수학' order by no`).map((x) => x.label as string);
  const add = (label: string, more: J = {}, u = "ne") => W(u, "weekSave", { term_id: I.t, category: "수학", label, ...more });
  for (const n of ["1주차", "2주차", "3주차"]) ok200(await add(n, { client_key: key() }));
  const k = key(); ok200(await add("", { client_key: k })); ok200(await add("", { client_key: k }));
  eq(await wk(), ["1주차", "2주차", "3주차", "4주차"], "다시 눌러도 하나");
  ok200(await add("", { client_key: key() })); eq((await wk()).at(-1), "5주차", "일부러 하나 더");
  // 이름을 고쳐 다시: 앞 이름의 주차가 남지 않고 이름의 숫자 차례 자리에
  const a = key(); ok200(await add("9주차", { client_key: a })); ok200(await add("2주차 보강", after(a)));
  eq(await wk(), ["1주차", "2주차", "2주차 보강", "3주차", "4주차", "5주차"]);
  ok200(await add("9주차", { client_key: a })); eq((await wk()).includes("9주차"), false, "늦게 온 앞 것은 만들지 않음");
  // 그사이 다른 분이 이름을 바꿈 · 진도를 적음 → 덮지도 지우지도 않음
  const at = async (label: string) => (await sql`select id::int as id from class.weeks where term_id = ${I.t} and label = ${label}`)[0].id as number;
  const b = key(); ok200(await add("11주차", { client_key: b })); ok200(await add("12주차", { id: await at("11주차") }, "owner"));
  eq([(await add("13주차", after(b))).status, (await wk()).at(-1)], [409, "12주차"]);
  const c = key(); ok200(await add("14주차", { client_key: c }));
  const sub = ok200(await W("owner", "classMeta")).subjects.find((x: J) => x.course_id === I.c).id;
  ok200(await W("owner", "currSave", { week_id: await at("14주차"), subject_id: sub, class_id: I.P, field: "content", value: "가상 진도", from: "" }));
  eq([(await add("15주차", after(c))).status, (await wk()).at(-1)], [409, "14주차"], "진도가 적힌 주차는 지우지 않음");
  // 남의 열쇠로는 그분 주차를 지우지 못함 · 열쇠가 없는 옛 화면은 전처럼
  const d = key(); ok200(await add("16주차", { client_key: d })); ok200(await add("17주차", after(d), "owner")); eq((await wk()).slice(-2), ["16주차", "17주차"]);
  ok200(await add("")); eq((await wk()).length, 11);
}});
Deno.test({ name: "치우기", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); }});
