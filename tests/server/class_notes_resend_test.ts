// 답만 끊긴 뒤 고쳐 다시 넣기(로컬 Postgres, db_reset 후): 특이사항 · 요청 · 회차.
// 앞 저장은 서버에 들어갔는데 화면이 답을 못 받았고, 선생님이 글을 고쳐 다시 누른 경우. 줄은 하나여야 하고 고친 글이 남아야 한다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
import { watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";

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
Deno.test({ name: "치우기", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); }});
