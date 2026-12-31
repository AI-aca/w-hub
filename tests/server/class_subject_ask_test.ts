import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
// 점수 · 기록이 든 수업의 과목, 그런 과목의 구분을 바꿀 때 한 번 묻기(총괄 결정 12-31): 묻는 동안 아무것도 쓰지 않음 · 바꾸면 바뀐 내역 한 줄. 자료는 모두 지어낸 것.
import { deepStrictEqual, ok } from "node:assert";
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
const handle = (await import("../../supabase/functions/api/handler.ts")).handle;
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const I: J = {};
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const W = (action: string, b: J = {}) => call({ action, token: I.token, ws: "weiz", ...b });
const O = async (action: string, b: J = {}): Promise<J> => { const r = await W(action, b); ok(r.status === 200, `${action} ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`); return r.json; };
const opts = { sanitizeOps: false, sanitizeResources: false };
const logs = async () => (await sql`select count(*)::int as n from class.change_log`)[0].n as number;
const cell = async (s: number) => (await sql`select c.subject_id::int as sub, s.ver from class.session_cells c join class.sessions s on s.id = c.session_id where c.session_id = ${s} and c.class_id = ${I.k}`)[0];
const move = (session_id: number, value: number | null, from: number | null, more: J = {}) => W("sessionCellSave", { term_id: I.t, session_id, class_id: I.k, field: "subject_id", value, from, ...more });
const score = async (sub: number) => (await O("weekSheet", { term_id: I.t, class_id: I.k, subject_id: sub, week_id: I.w })).rows.map((r: J) => r.test).filter((x: unknown) => x != null).sort();

Deno.test({ name: "준비: 과목 둘 · 학생 셋 · 점수가 든 회차 하나와 빈 회차 하나", ...opts, fn: async () => {
  I.token = (await call({ action: "login", credential: await googleToken({ email: "owner@test.kr", name: "가상원장" }) })).json.token;
  await O("classSetup", { kind: "course", name: "가상 과목묻기 과정" });
  I.c = (await O("classMeta")).courses.find((x: J) => x.name === "가상 과목묻기 과정").id;
  await O("classSetup", { kind: "term", course_id: I.c, name: "1차", starts_on: "2026-09-01", ends_on: "2026-12-31" });
  await O("classSetup", { kind: "class", course_id: I.c, name: "가상갑반" });
  for (const n of ["대수", "기하"]) await O("classSetup", { kind: "subject", course_id: I.c, name: n, category: "수학" });
  const m = await O("classMeta"), of = (l: string, n: string) => m[l].find((x: J) => x.course_id === I.c && x.name === n).id;
  I.t = of("terms", "1차"); I.k = of("classes", "가상갑반"); I.alg = of("subjects", "대수"); I.geo = of("subjects", "기하");
  I.kids = [];
  for (const n of ["가상묻기가", "가상묻기나", "가상묻기다"]) {
    const s = await O("studentSave", { name: n }); I.kids.push(s.id);
    await O("rosterAdd", { course_id: I.c, student_ids: [s.id] }); await O("rosterSave", { course_id: I.c, student_id: s.id, field: "class_id", value: I.k });
  }
  for (const [d, key] of [["2026-10-03", "s1"], ["2026-10-10", "s2"]]) {
    const r = await O("sessionSave", { term_id: I.t, on_date: d, start_t: "10:00", end_t: "12:00", week_label: key === "s1" ? "1주차" : "2주차", cells: [{ class_id: I.k, subject_id: I.alg, staff_id: null, note: "" }] });
    I[key] = r.sessions.find((x: J) => x.on_date === d).id; if (key === "s1") I.w = r.weeks.find((x: J) => x.label === "1주차" && x.category === "수학").id;
  }
  for (const [i, v] of [80, 70].entries()) await O("recordSave", { session_id: I.s1, class_id: I.k, student_id: I.kids[i], field: "test", value: v });
  // 넣었다가 비운 줄은 점수가 든 것이 아니다
  await O("recordSave", { session_id: I.s1, class_id: I.k, student_id: I.kids[2], field: "test", value: 60 }); await O("recordSave", { session_id: I.s1, class_id: I.k, student_id: I.kids[2], field: "test", value: null });
} });

Deno.test({ name: "수업 칸의 과목: 점수가 들었으면 학생 수와 옮겨 갈 과목을 적어 묻고 아무것도 쓰지 않음 → 바꾸면 점수가 따라가고 바뀐 내역 한 줄", ...opts, fn: async () => {
  const was = await cell(I.s1), n = await logs(), r = await move(I.s1, I.geo, I.alg);
  eq([r.status, r.json.code], [409, "ask_records"]);
  eq(r.json.error, "이 수업에 학생 2명의 점수 · 기록이 있습니다. 과목을 바꾸면 이 점수 · 기록이 모두 기하로 옮겨 갑니다.");
  eq([await cell(I.s1), await logs()], [was, n], "묻는 동안 칸 · 판 · 바뀐 내역이 그대로");
  eq((await move(I.s1, null, I.alg)).json.error, "이 수업에 학생 2명의 점수 · 기록이 있습니다. 과목을 비우면 이 점수 · 기록은 어느 과목에도 들어가지 않습니다.");
  // 그사이 다른 분이 바꿨으면 묻기보다 충돌이 먼저
  eq((await move(I.s1, I.geo, I.geo)).json.conflict, true);
  eq(await score(I.alg), [70, 80]);
  const g = await move(I.s1, I.geo, I.alg, { with_records: true });
  eq([g.status, g.json.cell.subject_id, await logs()], [200, I.geo, n + 1]);
  eq([await score(I.geo), await score(I.alg)], [[70, 80], []], "점수가 새 과목으로");
  const [l] = await sql`select target, field, before, after from class.change_log order by id desc limit 1`;
  eq([l.target, l.field], ["session_cell", "subject_id"]); ok(JSON.stringify(l.before).includes("대수") && JSON.stringify(l.after).includes("기하"), JSON.stringify(l));
  eq((await move(I.s1, I.alg, I.geo, { with_records: true })).status, 200); eq(await score(I.alg), [70, 80], "되돌리면 돌아옴");
} });

Deno.test({ name: "묻지 않는 것: 점수가 없는 회차 · 같은 과목 · 메모 칸 · 요일별 시간표", ...opts, fn: async () => {
  eq((await move(I.s2, I.geo, I.alg)).status, 200);
  eq((await move(I.s1, I.alg, I.alg)).status, 200);
  await O("sessionCellSave", { term_id: I.t, session_id: I.s1, class_id: I.k, field: "note", value: "가상 메모", from: "" });
  const r = await O("slotSave", { term_id: I.t, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: I.k, subject_id: I.alg, staff_id: null, note: "" }] });
  await O("slotCellSave", { term_id: I.t, slot_id: r.slots[0].id, class_id: I.k, field: "subject_id", value: I.geo, from: I.alg });
} });

Deno.test({ name: "복습 테스트 점수는 앞 과목에 남는다 — 묻는 글에도 적고 실제로도 남음", ...opts, fn: async () => {
  await O("reviewSave", { term_id: I.t, subject_id: I.alg, student_id: I.kids[0], no: 1, score: 90, session_id: I.s1, class_id: I.k });
  const r = await move(I.s1, I.geo, I.alg);
  eq(r.json.error, "이 수업에 학생 2명의 점수 · 기록이 있습니다. 과목을 바꾸면 이 점수 · 기록이 모두 기하로 옮겨 갑니다. 이 수업에서 본 복습 테스트 점수는 대수에 그대로 남습니다.");
  eq((await move(I.s1, I.geo, I.alg, { with_records: true })).status, 200);
  eq((await sql`select subject_id::int as s, score::float as v from class.review_scores where student_id = ${I.kids[0]} and term_id = ${I.t}`).map((x) => [x.s, x.v]), [[I.alg, 90]]);
  eq((await move(I.s1, I.alg, I.geo, { with_records: true })).status, 200);
} });

Deno.test({ name: "설정 › 과목의 구분: 점수가 든 과목이면 한 번 묻고, 없으면 바로", ...opts, fn: async () => {
  const cat = (id: number, value: string, from: string, more: J = {}) => W("setupCell", { kind: "subject", id, field: "category", value, from, ...more });
  const now = async (id: number) => (await sql`select category from class.subjects where id = ${id}`)[0].category, n = await logs();
  const r = await cat(I.alg, "과학", "수학");
  eq([r.status, r.json.code, r.json.error], [409, "ask_records", "대수에 학생 2명의 점수 · 기록이 있습니다. 구분을 바꾸면 수학이 아니라 과학으로 셈해 총점과 석차가 달라질 수 있습니다."]);
  eq([await now(I.alg), await logs()], ["수학", n]);
  eq((await cat(I.alg, "과학", "수학", { with_records: true })).status, 200); eq([await now(I.alg), await logs()], ["과학", n + 1]);
  eq((await cat(I.alg, "수학", "과학", { with_records: true })).status, 200);
  eq((await cat(I.geo, "과학", "수학")).status, 200, "점수가 없는 과목은 바로");
  await O("setupCell", { kind: "subject", id: I.alg, field: "name", value: "대수새", from: "대수" });
  await jwks.shutdown?.(); await sql.end();
} });
