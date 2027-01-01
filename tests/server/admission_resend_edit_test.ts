// 답만 잃은 뒤 고쳐서 다시 넣기 — 입시의 셋(모의면접 날짜 · 자소서 첨삭 · 예상질문 첨삭). 저장은 들어갔는데 답을 못 받은 화면이 값을 고쳐 다시 보내면 줄이 둘이 되던 것.
// 화면은 답을 못 받은 열쇠들(was_keys)을 같이 보내고, 서버는 그 열쇠로 들어간 줄이 있으면 새로 만들지 않고 그 줄을 고친다(lib/resend.ts). 자료는 모두 가상
import "../local/guard_first.ts";
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { testPort } from "../local/ports.mjs";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { watch } from "./race.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8096), DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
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
const W = (action: string, b: J = {}, u = "ed") => call({ action, token: T[u], ws: "weiz", ...b });
const ok = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const key = () => crypto.randomUUID();
const SCH = "가상다시과고", Q1 = "가상 동기", TITLE = "📝 Q1. [가상 대분류 - 가상 중분류] 가상 소제목";
const DAY = { school_year: 2031, day_date: "2031-10-05", category: "면접", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가", "나"] };

Deno.test({ name: "준비: 선생님 둘 · 가상 학생 · 학교 문항 · 예상질문과 답", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  const c = (ok(await call({ action: "me", token: T.owner })).centers as J[]).find((x) => x.workspace_id === "weiz")!.id;
  for (const u of ["ed", "two"]) {
    const email = `ar${u}@test.kr`; await login(email);
    ok(await call({ action: "userSave", token: T.owner, email, status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role: "editor" }] }));
    T[u] = await login(email);
  }
  I.s = ok(await W("studentSave", { name: "가상다시가", center_id: c, school_name: "가상중학교" }, "owner")).id;
  ok(await W("studentTrackSave", { student_id: I.s, school_year: 2031 }, "owner"));
  ok(await W("admEssaySchoolSave", { school_name: SCH, school_year: "", include_spaces: true, questions: [{ label: Q1, content: "가상 문항", limit_chars: 60, details: [] }] }, "owner"));
  I.k = (await sql`select id::int as id from people.student_tracks where student_id = ${I.s} and school_year = 2031`)[0].id;
  ok(await W("admProfileSave", { track_id: I.k, target_school: SCH, ver: 0 }, "owner"));
  const qs = [{ qNum: 1, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 질문", intention: "", tailQuestions: [] }];
  await sql`insert into admission.interviews (track_id, kind, questions_json) values (${I.k}, 'ps', ${sql.json(qs)})`;
  await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${I.k}, 'ps', ${TITLE}, '가상 학생 답 하나입니다.')`;
}});

/** a = 처음 보낸 값, b = 고쳐 다시 보낸 값, wa · wb = 그때 표에 있어야 할 줄, other = 그사이 다른 분이 고친 값(id · 판은 시험이 넣음) */
const mark = async (t: string) => (await sql.unsafe(`select color, memo from admission.${t} where track_id = ${I.k} order by id`)).map((x) => `${x.color} ${x.memo}`);
const CASES: { name: string; action: string; a: () => J; b: () => J; rows: () => Promise<string[]>; wa: string; wb: string; clear: () => Promise<unknown>; other: () => Promise<J> }[] = [
  { name: "모의면접 날짜", action: "admMockDaySave", a: () => DAY, b: () => ({ ...DAY, start_time: "09:30", end_time: "11:00", interviewers: ["가"] }),
    rows: async () => (await sql`select start_time, end_time, interviewers from admission.mock_interview_days where workspace_id = 'weiz' and school_year = 2031 order by id`).map((x) => `${x.start_time}~${x.end_time} ${x.interviewers}`),
    wa: "09:00~10:00 가,나", wb: "09:30~11:00 가", clear: () => sql`delete from admission.mock_interview_days where workspace_id = 'weiz' and school_year = 2031`,
    other: async () => ({ ...DAY, end_time: "12:00", ...(await sql`select id::int as id, ver from admission.mock_interview_days where workspace_id = 'weiz' and school_year = 2031`)[0] }) },
  { name: "자소서 첨삭", action: "admAnnotSave", a: () => ({ track_id: I.k, school: SCH, label: Q1, quote: "가상 문장", occurrence: 0, color: "green", memo: "가상 메모" }), b: () => ({ ...CASES[1].a(), color: "red", memo: "가상 고친 메모" }),
    rows: () => mark("annotations"), wa: "green 가상 메모", wb: "red 가상 고친 메모", clear: () => sql`delete from admission.annotations where track_id = ${I.k}`,
    other: async () => { const x = (ok(await W("admEssayGet", { track_id: I.k })).annotations as J[])[0]; return { track_id: I.k, id: x.id, base_at: x.base_at, color: "blue", memo: "가상 다른 분" }; } },
  { name: "예상질문 첨삭", action: "admIqAnnotSave", a: () => ({ track_id: I.k, kind: "ps", question_title: TITLE, quote: "답 하나", occurrence: 0, color: "green", memo: "가상 메모" }), b: () => ({ ...CASES[2].a(), color: "red", memo: "가상 고친 메모" }),
    rows: () => mark("interview_annotations"), wa: "green 가상 메모", wb: "red 가상 고친 메모", clear: () => sql`delete from admission.interview_annotations where track_id = ${I.k}`,
    other: async () => ({ track_id: I.k, color: "blue", memo: "가상 다른 분", ...(await sql`select id::int as id, ver from admission.interview_annotations where track_id = ${I.k}`)[0] }) },
];
for (const c of CASES) {
  const t = (name: string, fn: () => Promise<void>) => Deno.test({ name: `${c.name}: ${name}`, ...opts, fn: async () => { await c.clear(); await fn(); await c.clear(); } });
  const A = (b: J = {}, u = "ed") => W(c.action, { ...c.a(), ...b }, u), B = (b: J = {}, u = "ed") => W(c.action, { ...c.b(), ...b }, u);
  t("일부러 하나 더 넣으면(앞 열쇠 없음) 둘", async () => { ok(await A({ client_key: key() })); ok(await B({ client_key: key() })); eq(await c.rows(), [c.wa, c.wb]); });
  t("답만 잃고 고쳐 다시 넣으면 한 줄 — 고친 값 · 같은 것을 또 보내면 '이미 있음'", async () => {
    const k1 = key(), k2 = key(), first = ok(await A({ client_key: k1 })), r = ok(await B({ client_key: k2, was_keys: [k1] }));
    eq([await c.rows(), r.id], [[c.wb], first.id]);
    eq([ok(await B({ client_key: k2, was_keys: [k1] })).again, await c.rows()], [true, [c.wb]]);
  });
  t("고친 것보다 늦게 온 앞 것은 줄을 늘리지도 값을 되돌리지도 않는다", async () => {
    const k1 = key(), k2 = key(); ok(await B({ client_key: k2, was_keys: [k1] })); ok(await A({ client_key: k1 })); eq(await c.rows(), [c.wb]);
  });
  t("앞서 들어간 줄을 그사이 다른 분이 고쳤으면 409 — 덮지도 새로 만들지도 않는다", async () => {
    const k1 = key(); ok(await A({ client_key: k1 })); ok(await W(c.action, await c.other(), "two")); const now = await c.rows();
    const r = await B({ client_key: key(), was_keys: [k1] });
    eq([r.status, r.json.code, await c.rows()], [409, "conflict", now]);
  });
}
Deno.test({ name: "모의면접 날짜: 앞서 들어간 날짜에 그사이 학생을 넣었고 고친 값이 그 칸을 없애면 409 — 학생이 든 칸이 그대로", ...opts, fn: async () => {
  const c = CASES[0], k1 = key(), d = ok(await W(c.action, { ...c.a(), client_key: k1 }));
  ok(await W("admMockSlotSave", { day_id: d.id, slot_time: "09:00", interviewer: "나", student_id: I.s }, "two"));
  const r = await W(c.action, { ...c.b(), client_key: key(), was_keys: [k1] });
  eq([r.status, await c.rows(), (await sql`select count(*)::int as n from admission.mock_interview_slots where day_id = ${d.id}`)[0].n], [409, [c.wa], 1]);
  await c.clear();
}});
Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
