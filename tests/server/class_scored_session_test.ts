// 점수가 든 회차는 지우거나 휴강으로 바꾸거나 반 칸을 비울 수 없다 — 점수를 모두 비우면 다시 할 수 있다(lib/week_fill.ts scoredIn).
//   전에는 ① 점수를 비워도 빈 기록 줄이 남아 '성적을 먼저 비우세요'로 계속 막혔고 ② 복습 테스트 점수만 든 회차는 그냥 지워져 점수가 본 날을 잃었다. 자료는 모두 가상
import "../local/guard_first.ts";
import { deepStrictEqual as eq } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";
import { race, same, watch } from "./race.ts";
const PORT = testPort("WHUB_TEST_JWKS_PORT", 8095), DB = Deno.env.get("SUPABASE_DB_URL")!;
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${PORT}/certs`); Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER); Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr"); Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(PORT);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB, { prepare: false, max: 1, onnotice: () => {} });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const opts = { sanitizeOps: false, sanitizeResources: false };
let token = "";
const call = async (body: J) => { const r = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) })); return { status: r.status, json: await r.json() as J }; };
const W = (action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const O = async (action: string, b: J = {}) => { const r = await W(action, b); if (r.status !== 200) throw new Error(`${action} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
const I: J = {};
let day = 0;
/** 두 반이 든 회차 하나(갑 = 대수, 을 = 기하). 날짜는 하루씩 뒤로 */
async function session(): Promise<number> {
  const on = new Date(Date.UTC(2026, 8, 5 + day)).toISOString().slice(0, 10), week = `${++day}주차`;
  await O("sessionSave", { term_id: I.t, on_date: on, start_t: "10:00", end_t: "12:00", week_label: week, cells: [{ class_id: I.A, subject_id: I.sub }, { class_id: I.B, subject_id: I.geo }] });
  return (await sql`select id::int as id from class.sessions where term_id = ${I.t} and on_date = ${on}`)[0].id;
}
const rec = (id: number, value: string) => O("recordSave", { session_id: id, class_id: I.A, student_id: I.s, field: "hw", value });
const review = (id: number, score: number | null) => O("reviewSave", { term_id: I.t, subject_id: I.sub, student_id: I.s, no: 1, score, state: "응시", session_id: id });
/** 점수가 사라질 수 있는 네 길 */
const WAYS: Record<string, (id: number) => Promise<{ status: number; json: J }>> = {
  "회차 삭제": (id) => W("sessionDelete", { term_id: I.t, id }),
  "휴강으로 바꾸기": async (id) => W("sessionSave", { ...await line(id), kind: "holiday" }),
  "회차 창에서 반 빼기": async (id) => W("sessionSave", { ...await line(id), kind: "class", cells: [{ class_id: I.B, subject_id: I.geo }] }),
  "반 칸 비우기": (id) => W("sessionCellSave", { term_id: I.t, session_id: id, class_id: I.A, remove: true }),
};
async function line(id: number) {
  const s = (await O("classTerm", { term_id: I.t })).sessions.find((x: J) => x.id === id);
  return { id, ver: s.ver, term_id: I.t, on_date: s.on_date, start_t: s.start_t, end_t: s.end_t, week_label: s.week_label };
}
const tryAll = async (make: (id: number) => Promise<unknown>) => { const out: J = {}; for (const [k, f] of Object.entries(WAYS)) { const id = await session(); await make(id); out[k] = (await f(id)).status; } return out; };
const all = (n: number) => Object.fromEntries(Object.keys(WAYS).map((k) => [k, n]));

Deno.test({ name: "준비: 과정 하나 · 반 둘 · 학생 하나", ...opts, fn: async () => {
  token = (await call({ action: "login", credential: await googleToken({ email: "owner@test.kr", name: "가상원장" }) })).json.token;
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz'`;
  await O("classSetup", { kind: "course", name: "가상 점수 과정" });
  I.c = (await O("classMeta")).courses.find((x: J) => x.name === "가상 점수 과정").id;
  await O("classSetup", { kind: "term", course_id: I.c, name: "가상 학기", starts_on: "2026-09-01", ends_on: "2027-02-28" });
  for (const n of ["대수", "기하"]) await O("classSetup", { kind: "subject", course_id: I.c, name: n, category: "수학" });
  for (const n of ["갑반", "을반"]) await O("classSetup", { kind: "class", course_id: I.c, name: n });
  const m = await O("classMeta"), id = (L: J[], n: string) => L.find((x) => x.course_id === I.c && x.name === n)!.id;
  Object.assign(I, { t: id(m.terms, "가상 학기"), sub: id(m.subjects, "대수"), geo: id(m.subjects, "기하"), A: id(m.classes, "갑반"), B: id(m.classes, "을반") });
  I.s = (await O("studentSave", { name: "가상학생", entry_year: 2025 })).id;
  await O("rosterAdd", { course_id: I.c, student_ids: [I.s] }); await O("rosterSave", { course_id: I.c, student_id: I.s, field: "class_id", value: I.A });
} });

Deno.test({ name: "점수가 든 회차: 네 길 모두 막힘 · 점수가 없는 회차: 네 길 모두 됨", ...opts, fn: async () => {
  eq(await tryAll((id) => rec(id, "A")), all(400));
  eq(await tryAll(() => Promise.resolve()), all(200));
} });

Deno.test({ name: "점수를 넣었다가 비운 회차: 네 길 모두 됨(빈 기록 줄이 남아 막히지 않음)", ...opts, fn: async () => {
  eq(await tryAll(async (id) => { await rec(id, "A"); await rec(id, ""); }), all(200));
} });

Deno.test({ name: "복습 테스트 점수만 든 회차: 네 길 모두 막힘 · 점수가 본 날을 잃지 않음 · 점수를 비우면 지워짐", ...opts, fn: async () => {
  eq(await tryAll((id) => review(id, 77)), all(400));
  const id = await session(); await review(id, 77);
  const r = await W("sessionDelete", { term_id: I.t, id }); eq([r.status, String(r.json.error).includes("복습 테스트 포함")], [400, true]);
  eq((await sql`select session_id::int as s, score::float as v from class.review_scores`).map((x) => [x.s, x.v]), [[id, 77]]);
  await review(id, null); eq((await W("sessionDelete", { term_id: I.t, id })).status, 200);
} });

Deno.test({ name: "점수가 없는 다른 반 칸은 비울 수 있음(점수가 든 반만 막힘)", ...opts, fn: async () => {
  const id = await session(); await rec(id, "B");
  eq((await W("sessionCellSave", { term_id: I.t, session_id: id, class_id: I.B, remove: true })).status, 200);
  const r = await W("sessionCellSave", { term_id: I.t, session_id: id, class_id: I.A, remove: true }); eq([r.status, r.json.code, String(r.json.error).startsWith("갑반 칸에")], [400, "has_records", true]);
} });

// ── 전에 '미응시' · '빼기'로 둔 복습 칸(총괄 결정 01-01): 그대로 막되 누구의 어떤 칸인지 알리고, 물은 뒤에만 비운다
const mark = (id: number, no: number, state: string, score: number | null, sid = I.s, sub = I.sub, cls = I.A) =>
  sql`insert into class.review_scores (term_id, subject_id, student_id, no, score, state, class_id, session_id) values (${I.t}, ${sub}, ${sid}, ${no}, ${score}, ${state}, ${cls}, ${id})
      on conflict (term_id, subject_id, student_id, no) do update set score = excluded.score, state = excluded.state, class_id = excluded.class_id, session_id = excluded.session_id`;
const marks = async () => (await sql`select no::int as no, state, score::float as score from class.review_scores order by subject_id, no`).map((x) => [x.no, x.state, x.score]);
const HELD = "전에 미응시 · 빼기로 둔 복습 테스트 칸이 남아 있어 ";

Deno.test({ name: "점수 없이 '미응시'로만 둔 칸 · 점수가 남은 '빼기' 칸: 네 길 모두 막히고 학생 이름 · 까닭 · 남은 점수 수를 알림", ...opts, fn: async () => {
  for (const [state, score, left] of [["미응시", null, 0], ["빼기", 70, 1]] as const) {
    const out: J = {};
    for (const [k, f] of Object.entries(WAYS)) { const id = await session(); await mark(id, 1, state, score); const r = await f(id); out[k] = [r.status, r.json.code, r.json.error]; }
    const say = (what: string) => [400, "old_marks", `${HELD}${what} 수 없습니다. 학생 1명(가상학생)의 복습 테스트 1칸 · 빼기 칸에 남은 점수 ${left}개.`];
    eq(out, { "회차 삭제": say("이 회차를 삭제할"), "휴강으로 바꾸기": say("비우거나 휴강으로 바꿀"), "회차 창에서 반 빼기": say("비우거나 휴강으로 바꿀"), "반 칸 비우기": say("갑반 칸을 비울") });
  }
} });

Deno.test({ name: "표시 비우기: 보인 글과 달라졌으면 비우지 않고 새 글 · 고른 반의 옛 표시만 비움(응시한 점수 · 다른 반은 그대로) · 관리 기록에 앞 값 · 비운 뒤 지워짐", ...opts, fn: async () => {
  await sql`delete from class.review_scores`;
  const id = await session(), del = () => W("sessionDelete", { term_id: I.t, id }), un = (told: string, b: J = {}) => W("reviewUnmark", { term_id: I.t, session_id: id, told, ...b });
  await mark(id, 1, "빼기", 70); const old = String((await del()).json.error);
  await mark(id, 2, "미응시", null); await mark(id, 1, "미응시", null, I.s, I.geo, I.B);
  const no = await un(old); eq([no.status, no.json.code, String(no.json.error).startsWith("그사이 칸이 달라져 비우지 않았습니다. 학생 1명(가상학생)의 복습 테스트 3칸 · 빼기 칸에 남은 점수 1개")], [409, "old_marks", true]);
  eq((await un("")).status, 409); eq(await marks(), [[1, "빼기", 70], [2, "미응시", null], [1, "미응시", null]], "하나도 안 바뀜");
  const cell = await W("sessionCellSave", { term_id: I.t, session_id: id, class_id: I.A, remove: true });
  eq((await un(cell.json.error, { class_id: I.A })).json, { ok: true, kids: 1, scores: 1 });
  eq(await marks(), [[1, "응시", null], [2, "응시", null], [1, "미응시", null]], "을반 표시는 그대로");
  const [g] = await sql`select detail from core.audit_log where action = '복습 테스트 옛 표시 비우기' order by id desc limit 1`;
  eq(g.detail.was.map((x: J) => [x.no, x.state, x.score]), [[1, "빼기", 70], [2, "미응시", null]]);
  eq((await un(String((await del()).json.error))).json.kids, 1); eq((await un("")).json, { ok: true, kids: 0, scores: 0 }, "비울 것이 없으면 그대로");
  eq((await del()).status, 200);
} });

Deno.test({ name: "응시한 점수와 옛 표시가 같이 있으면 점수 때문에 막힘 · 비우기는 옛 표시만", ...opts, fn: async () => {
  const id = await session(); await mark(id, 1, "응시", 88); await mark(id, 2, "빼기", 60);
  const r = await W("sessionDelete", { term_id: I.t, id }); eq([r.status, r.json.code, String(r.json.error).includes("성적을 먼저 비우세요")], [400, "bad_request", true]);
  const who = (await W("reviewUnmark", { term_id: I.t, session_id: id, told: "" })).json.error;
  eq((await W("reviewUnmark", { term_id: I.t, session_id: id, told: who })).json, { ok: true, kids: 1, scores: 1 });
  eq((await marks()).slice(0, 2), [[1, "응시", 88], [2, "응시", null]]);
} });

Deno.test({ name: "표시 비우기: 둘이 동시에 눌러도 한 번만 비우고 둘 다 성공", ...opts, fn: async () => {
  const id = await session(); let told = "";
  await race(["reviewUnmark"], { rounds: 8, ok: 2,
    setup: async () => { await mark(id, 1, "빼기", 70); told = String((await W("sessionDelete", { term_id: I.t, id })).json.error); },
    calls: same(2, () => W("reviewUnmark", { term_id: I.t, session_id: id, told })),
    check: async (rs) => { eq(rs.map((r) => r.json.kids).sort(), [0, 1]); eq((await marks())[0], [1, "응시", null]); } });
} });

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
