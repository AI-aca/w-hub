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
    eq([r.status, r.json.code, r.json.sent_changed, await c.rows()], [409, "conflict", true, now], "이름은 그대로 · 앞 것이 들어갔다는 표시");
  });
}
Deno.test({ name: "모의면접 날짜: 앞서 들어간 날짜에 그사이 학생을 넣었고 고친 값이 그 칸을 없애면 409 — 학생이 든 칸이 그대로", ...opts, fn: async () => {
  const c = CASES[0], k1 = key(), d = ok(await W(c.action, { ...c.a(), client_key: k1 }));
  ok(await W("admMockSlotSave", { day_id: d.id, slot_time: "09:00", interviewer: "나", student_id: I.s }, "two"));
  const r = await W(c.action, { ...c.b(), client_key: key(), was_keys: [k1] });
  eq([r.status, await c.rows(), (await sql`select count(*)::int as n from admission.mock_interview_slots where day_id = ${d.id}`)[0].n], [409, [c.wa], 1]);
  await c.clear();
}});

Deno.test({ name: "자소서 문항의 새 학교: 답만 잃고 다시 · 고쳐 다시 보내도 한 학교 — 그사이 다른 분이 고쳤으면 409", ...opts, fn: async () => {
  const q = (limit: number) => [{ label: Q1, content: "가상 새 문항", limit_chars: limit, details: [] }], put = (b: J) => W("admEssaySchoolSave", { school_year: "", include_spaces: true, questions: q(300), ...b }, "owner");
  const list = async () => (await sql`select s.school_name, q.limit_chars from admission.essay_schools s left join admission.essay_questions q on q.school_id = s.id where s.workspace_id = 'weiz' and s.school_name like '가상새학교%' order by s.school_name`).map((x) => `${x.school_name} ${x.limit_chars}`);
  const k1 = key(), k2 = key(), a = ok(await put({ school_name: "가상새학교", client_key: k1 })); // 이 답을 화면이 못 받음
  const r = ok(await put({ school_name: "가상새학교", client_key: k1 }));
  eq([r.id, r.ver, r.again, await list()], [a.id, a.ver, true, ["가상새학교 300"]], "그대로 다시 누름 — '이미 있습니다'로 막지 않음");
  const f = ok(await put({ school_name: "가상새학교둘", questions: q(500), client_key: k2, was_keys: [k1] }));
  eq([f.id, f.ver > a.ver, await list()], [a.id, true, ["가상새학교둘 500"]], "이름을 고쳐 다시 보내도 한 학교");
  // 열쇠가 다르면(일부러 새로 추가) 전처럼 이미 있다고 막는다
  eq((await put({ school_name: "가상새학교둘", client_key: key() })).status, 409);
  ok(await put({ id: f.id, ver: f.ver, school_name: "가상새학교둘", questions: q(700) })); // 그사이 다른 분이 고침
  const c = await put({ school_name: "가상새학교셋", client_key: key(), was_keys: [k2] });
  eq([c.status, c.json.sent_changed, await list()], [409, true, ["가상새학교둘 700"]], "다른 분 것을 덮지도 새로 만들지도 않음");
  await sql`delete from admission.essay_schools where workspace_id = 'weiz' and school_name like '가상새학교%'`;
}});

// ── 학생 링크: 답만 잃은 뒤 글을 더 고쳐 다시 저장(자소서 · 예상질문 · 공통과제). 화면은 보냈지만 답을 못 받은 글(was)을 같이 보내고, 서버는 그 글을 다른 분 것으로 치지 않는다
const ST = (action: string, link: string, b: J = {}) => call({ action, link, ...b });
const linkOf = async (track: number, ws = "weiz") => ok(await call({ action: "admLink", token: T.owner, ws, track_id: track })).token as string;
const newest = async () => (await sql`select writer, content from admission.essays where track_id = ${I.k} order by id desc limit 1`).map((x) => `${x.writer} ${x.content}`)[0];
const one = (content: string) => ({ items: [{ school: SCH, label: Q1, content }] }), lost = (...xs: string[]) => ({ was: xs.map((content) => ({ school: SCH, label: Q1, content })) });
Deno.test({ name: "학생 자소서: 답만 잃고 더 고쳐 저장하면 바로 저장 · 그사이 선생님이 저장했으면 묻는다", ...opts, fn: async () => {
  I.link = await linkOf(I.k);
  const base = ok(await ST("stuEssayGet", I.link)).base;
  ok(await ST("stuEssaySave", I.link, { base, ...one("가상 첫 글") })); // 이 답을 화면이 못 받음
  eq(ok(await ST("stuEssaySave", I.link, { base, ...one("가상 첫 글 더 씀") })).ok, false, "was 없이는 전처럼 묻는다(옛 화면)");
  const r = ok(await ST("stuEssaySave", I.link, { base, ...one("가상 첫 글 더 씀"), ...lost("가상 첫 글") }));
  eq([r.ok, r.saved, await newest()], [true, 1, "학생 가상 첫 글 더 씀"]);
  // 또 답을 잃음 → 그사이 선생님이 저장 → 더 고쳐 저장: 묻는다(선생님 글이 지금 글로 남음)
  ok(await ST("stuEssaySave", I.link, { base: r.last, ...one("가상 둘째 글") }));
  ok(await W("admEssaySave", { track_id: I.k, base: ok(await W("admEssayGet", { track_id: I.k })).base, ...one("가상 선생님 글"), feedback: [] }));
  const c = ok(await ST("stuEssaySave", I.link, { base: r.last, ...one("가상 둘째 글 더 씀"), ...lost("가상 둘째 글") }));
  eq([c.ok, c.conflict?.writer, await newest()], [false, "선생님", "선생님 가상 선생님 글"]);
}});
for (const action of ["stuEssaySave", "stuEssaySubmit"]) Deno.test({ name: `학생 자소서 ${action}: '그래도 저장'을 고르는 사이 선생님이 또 저장하면 넘어가지 않고 다시 묻는다`, ...opts, fn: async () => {
  const teacher = async (t: string) => ok(await W("admEssaySave", { track_id: I.k, base: ok(await W("admEssayGet", { track_id: I.k })).base, ...one(t), feedback: [] }));
  const base = ok(await ST("stuEssayGet", I.link)).base, mine = { ...one(`가상 ${action} 학생 글`), school: SCH };
  await teacher(`가상 ${action} 선생님 하나`);
  const c1 = ok(await ST(action, I.link, { base, ...mine })); eq([c1.ok, typeof c1.conflict?.last], [false, "number"], "무엇을 보고 고르는지 알려 준다");
  await teacher(`가상 ${action} 선생님 둘`); // 학생이 창을 보는 사이
  const c2 = ok(await ST(action, I.link, { base: c1.conflict.last, ...mine })); eq([c2.ok, c2.conflict?.last > c1.conflict.last, await newest()], [false, true, `선생님 가상 ${action} 선생님 둘`]);
  eq([ok(await ST(action, I.link, { base: c2.conflict.last, ...mine })).ok, await newest()], [true, `학생 가상 ${action} 학생 글`]);
}});
const lock = (e: Promise<{ status: number; json: J }>) => e.then((r) => [r.status, r.json.code ?? "", r.json.saved ?? 0]);
Deno.test({ name: "학생 예상질문 답: 답만 잃고 더 고쳐 저장하면 바로 저장 · 다른 창이 고쳤으면 409", ...opts, fn: async () => {
  const at = async () => ok(await ST("stuIqGet", I.link)).answers_updated_at.ps, put = (answer: string, base_at: string, was?: string[]) => ST("stuIqSave", I.link, { kind: "ps", basis: "", base_at, items: [{ title: TITLE, answer }], ...(was ? { was: was.map((a) => ({ title: TITLE, answer: a })) } : {}) });
  const now = async () => (await sql`select answer from admission.interview_answers where track_id = ${I.k}`)[0].answer, b0 = await at();
  ok(await put("가상 답 둘", b0));
  eq(await lock(put("가상 답 둘 더 씀", b0)), [409, "conflict", 0], "was 없이는 전처럼 409(옛 화면)");
  eq([await lock(put("가상 답 둘 더 씀", b0, ["가상 답 둘"])), await now()], [[200, "", 1], "가상 답 둘 더 씀"]);
  const b1 = await at(); ok(await put("가상 답 셋", b1)); ok(await put("가상 다른 창", await at()));
  eq([await lock(put("가상 답 셋 더 씀", b1, ["가상 답 셋"])), await now()], [[409, "conflict", 0], "가상 다른 창"]);
}});
Deno.test({ name: "학생 공통과제 답(작업공간 B): 답만 잃고 더 고쳐 저장하면 바로 저장 · 다른 창이 고쳤으면 409", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = true where workspace_id = 'yonsei' and area = 'admission'`;
  const Y = async (action: string, b: J) => ok(await call({ action, token: T.owner, ws: "yonsei", ...b })), c = (ok(await call({ action: "me", token: T.owner })).centers as J[]).find((x) => x.workspace_id === "yonsei")!.id;
  const s = (await Y("studentSave", { name: "가상다시나", center_id: c, school_name: "가상중학교" })).id;
  await sql`insert into people.student_tracks (student_id, track, school_year, status) values (${s}, 'foreign', 2031, 'active')`;
  await sql`insert into admission.assignments (workspace_id, school_year, label, content, sort) values ('yonsei', 2031, '가상 과제', '가상 물음', 1)`;
  const k = (await sql`select id::int as id from people.student_tracks where student_id = ${s}`)[0].id, L = await linkOf(k, "yonsei");
  const put = (answer: string, ver: number, was?: string[]) => ST("stuAsgSave", L, { school_year: 2031, items: [{ label: "가상 과제", answer, ver, ...(was ? { was } : {}) }] });
  const now = async () => (await sql`select answer, ver from admission.assignment_answers where track_id = ${k}`).map((x) => `${x.ver} ${x.answer}`)[0];
  ok(await put("가상 답", 0));
  eq(await lock(put("가상 답 더 씀", 0)), [409, "conflict", 0], "was 없이는 전처럼 409(옛 화면)");
  eq([await lock(put("가상 답 더 씀", 0, ["가상 답"])), await now()], [[200, "", 1], "2 가상 답 더 씀"]);
  ok(await put("가상 답 셋", 2)); ok(await put("가상 다른 창", 3));
  eq([await lock(put("가상 답 셋 더 씀", 2, ["가상 답 셋"])), await now()], [[409, "conflict", 0], "4 가상 다른 창"]);
}});
Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
