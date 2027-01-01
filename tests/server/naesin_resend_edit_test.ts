// 답만 잃은 뒤 고쳐서 다시 넣기(2027-01-01) — 내신 새 줄 · 명부에 새 학생 만들기 · 새 과목. 전에는 학년 · 학생 · 이름을 고쳐 다시 보내면 앞 것과 고친 것이 둘 다 남았다.
// 화면은 답을 못 받은 열쇠들(was_keys)을 같이 보내고, 서버는 그 열쇠로 들어간 것이 있으면 그것을 고친다(lib/resend.ts). 자료는 모두 가상
import "../local/guard_first.ts";
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { watch } from "./race.ts";
import { testPort } from "../local/ports.mjs";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8101), DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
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
const t = (name: string, fn: () => Promise<void>) => Deno.test({ name, ...opts, fn });

t("준비: 센터 · 과목 · 학교 · 학생 · 시험 · 다른 관리 선생님", async () => {
  T.owner = await login("owner@test.kr");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_naesin', 'analysis', 'students')`;
  await login("two@test.kr"); ok(await call({ action: "userSave", token: T.owner, email: "two@test.kr", status: "approved",
    memberships: ["scores_naesin", "analysis", "students"].map((area) => ({ workspace_id: "weiz", area, role: "admin" })) })); T.two = await login("two@test.kr");
  I.c = ok(await call({ action: "me", token: T.owner })).centers.find((x: J) => x.workspace_id === "weiz").id;
  ok(await W("naesinSubjectSave", { center_id: I.c, name: "수학", layout: "basic" }));
  for (const [n, l] of [["가상갑중", "중"], ["가상을중", "중"], ["가상병고", "고"]]) I[n] = Number((await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${I.c}, ${n}, ${l}) returning id`)[0].id);
  for (const n of ["가상하나", "가상두리", "가상세나"]) I[n] = ok(await W("studentSave", { name: n, center_id: I.c, school_name: "가상갑중", entry_year: 2025 })).id;
  I.unit = { center_id: I.c, school_year: 2026, semester: 1, period: "중간", subject: "수학" }; I.e = ok(await W("naesinExamEnsure", I.unit)).id;
});

// ---- 세 가지가 같은 규칙: 두 번 잃음 · 늦게 온 앞 글 · 같은 순간 · 지워진 뒤 · 다른 분 열쇠 ----
const line = (o: J = {}): J => ({ id: I.e, school_id: I["가상갑중"], grade_at: "중2", student_id: I["가상하나"], score: "90", status: "정상", ...o });
const rows = async () => (await sql`select s.name, a.school_name_at as sc, a.grade_at as g, a.score::float8 as score from assess.attempts a join people.students s on s.id = a.student_id where a.assessment_id = ${I.e} and a.deleted_at is null order by a.id`)
  .map((x) => `${x.name} ${x.sc} ${x.g} ${x.score}`);
const clearRows = async () => { await sql`delete from assess.attempt_log where assessment_id = ${I.e}`; await sql`delete from assess.attempts where assessment_id = ${I.e}`; };
const stu = (o: J = {}): J => ({ ...I.unit, name: "가상오타", school_id: I["가상갑중"], grade_at: "중2", ...o });
const studs = async () => (await sql`select name, name_no, school_name, entry_year from people.students where name in ('가상오타', '가상바름') order by created_at, name`).map((x) => `${x.name}${x.name_no || ""} ${x.school_name} ${x.entry_year}`);
const subj = (o: J = {}): J => ({ center_id: I.c, name: "국여", layout: "basic", sort: 50, active: true, ...o });
const subs = async () => (await sql`select name, layout from exam_analysis.subjects where center_id = ${I.c} and name <> '수학' order by id`).map((x) => `${x.name} ${x.layout}`);
const CASES: { name: string; action: string; a: () => J; b: () => J; rows: () => Promise<string[]>; wa: string; wb: string; clear: () => Promise<unknown> }[] = [
  { name: "새 줄(학년 · 학교 · 점수)", action: "naesinRowAdd", a: () => line(), b: () => line({ school_id: I["가상을중"], grade_at: "중3", score: "95" }), rows, wa: "가상하나 가상갑중 중2 90", wb: "가상하나 가상을중 중3 95", clear: clearRows },
  { name: "새 줄(학생)", action: "naesinRowAdd", a: () => line(), b: () => line({ student_id: I["가상두리"] }), rows, wa: "가상하나 가상갑중 중2 90", wb: "가상두리 가상갑중 중2 90", clear: clearRows },
  { name: "새 학생", action: "naesinStudentAdd", a: () => stu(), b: () => stu({ name: "가상바름", grade_at: "중1" }), rows: studs, wa: "가상오타 가상갑중 2025", wb: "가상바름 가상갑중 2026", clear: () => sql`delete from people.students where name in ('가상오타', '가상바름')` },
  { name: "새 과목", action: "naesinSubjectSave", a: () => subj(), b: () => subj({ name: "국어", layout: "english" }), rows: subs, wa: "국여 basic", wb: "국어 english", clear: () => sql`delete from exam_analysis.subjects where center_id = ${I.c} and name <> '수학'` },
];
for (const c of CASES) {
  const u = (name: string, fn: () => Promise<void>) => t(`${c.name}: ${name}`, async () => { await fn(); await c.clear(); });
  const A = (b: J = {}, w = "owner") => W(c.action, { ...c.a(), ...b }, w), B = (b: J = {}, w = "owner") => W(c.action, { ...c.b(), ...b }, w);
  u("앞 열쇠를 안 보내면(옛 화면 · 일부러 하나 더) 전처럼 둘", async () => { ok(await A({ client_key: key() })); ok(await B({ client_key: key() })); eq(await c.rows(), [c.wa, c.wb]); });
  u("그대로 다시 보내면 '이미 있음'(합치기 · 겹침 안내 없이)", async () => {
    const k1 = key(); ok(await A({ client_key: k1 })); const r = ok(await A({ client_key: k1 })); eq([r.again, r.exists, await c.rows()], [true, undefined, [c.wa]]);
  });
  u("답만 잃고 고쳐 다시 넣으면 한 줄 — 고친 값 · 또 보내면 '이미 있음'", async () => {
    const k1 = key(), k2 = key(); ok(await A({ client_key: k1 })); const r = ok(await B({ client_key: k2, was_keys: [k1] })); eq([await c.rows(), r.again, r.exists], [[c.wb], undefined, undefined]);
    eq([ok(await B({ client_key: k2, was_keys: [k1] })).again, await c.rows()], [true, [c.wb]]);
  });
  u("두 번 잃고 처음 값으로 되돌려 보내도 한 줄 · 늦게 온 가운데 것은 덮지 않음", async () => {
    const [k1, k2, k3] = [key(), key(), key()]; ok(await A({ client_key: k1 })); ok(await B({ client_key: k2, was_keys: [k1] })); ok(await A({ client_key: k3, was_keys: [k1, k2] })); eq(await c.rows(), [c.wa]);
    eq([ok(await B({ client_key: k2, was_keys: [k1] })).again, await c.rows()], [true, [c.wa]]);
  });
  u("고친 것보다 늦게 온 앞 글은 '이미 있음'(늘지도 돌아가지도 않음)", async () => {
    const [k1, k2] = [key(), key()]; ok(await B({ client_key: k2, was_keys: [k1] })); eq(await c.rows(), [c.wb]); eq([ok(await A({ client_key: k1 })).again, await c.rows()], [true, [c.wb]]);
  });
  u("앞 것과 고친 것이 같은 순간에 와도 하나 · 고친 값", async () => {
    for (let n = 0; n < 4; n++) {
      const [k1, k2] = [key(), key()], two = [() => A({ client_key: k1 }), () => B({ client_key: k2, was_keys: [k1] })];
      for (const r of await Promise.all((n % 2 ? two : two.reverse()).map((f) => f()))) ok(r);
      eq(await c.rows(), [c.wb], `${n}번째`); await c.clear();
    }
  });
  u("앞서 들어간 것이 그사이 지워졌으면 새로 하나", async () => { const [k1, k2] = [key(), key()]; ok(await A({ client_key: k1 })); await c.clear(); ok(await B({ client_key: k2, was_keys: [k1] })); eq(await c.rows(), [c.wb]); });
  u("다른 분이 보낸 열쇠는 쓰지 않는다", async () => { const [k1, k2] = [key(), key()]; ok(await A({ client_key: k1 }, "two")); ok(await B({ client_key: k2, was_keys: [k1] })); eq(await c.rows(), [c.wa, c.wb]); });
}

// ---- 그사이 바뀐 줄 · 겹치는 줄 ----
const no409 = async (r: { status: number; json: J }, now: string[], list: () => Promise<string[]>) => { eq([r.status, r.json.code], [409, "conflict"], JSON.stringify(r.json)); eq(await list(), now); };
t("새 줄: 그사이 다른 분이 비고만 고쳤어도 409 — 덮지 않고 새로 만들지도 않음", async () => {
  const [k1, k2] = [key(), key()], r = ok(await W("naesinRowAdd", { ...line(), client_key: k1 })).row; ok(await W("naesinCell", { id: I.e, attempt_id: r.id, field: "memo", value: "가상 비고", from: "" }, "two"));
  await no409(await W("naesinRowAdd", { ...line({ grade_at: "중3" }), client_key: k2, was_keys: [k1] }), ["가상하나 가상갑중 중2 90"], rows);
  eq((await sql`select memo from assess.attempts where id = ${r.id}`)[0].memo, "가상 비고"); await clearRows();
});
t("새 줄: 고친 값의 줄이 이미 있으면 앞서 들어간 줄은 삭제 표시(되살릴 수 있음) · 그 줄로 합치기를 묻게 하고, 답을 잃어도 다시 묻는다", async () => {
  const [k1, k2, k3] = [key(), key(), key()]; const his = ok(await W("naesinRowAdd", line({ student_id: I["가상두리"], score: "70" }), "two")).row, mine = ok(await W("naesinRowAdd", { ...line(), client_key: k1 })).row;
  const b = { ...line({ student_id: I["가상두리"] }), client_key: k2, was_keys: [k1] }, r = ok(await W("naesinRowAdd", b));
  eq([r.exists, r.row.id, r.gone, await rows()], [true, his.id, mine.id, ["가상두리 가상갑중 중2 70"]]);
  const again = ok(await W("naesinRowAdd", b)); eq([again.exists, again.again, again.row.id], [true, undefined, his.id]);
  eq(ok(await W("naesinRowAdd", { ...line(), client_key: k1 })).row.id, his.id, "늦게 온 앞 글은 줄을 만들지 않는다"); eq(await rows(), ["가상두리 가상갑중 중2 70"]);
  ok(await W("naesinRowAdd", { ...line({ student_id: I["가상세나"] }), client_key: k3, was_keys: [k1, k2] })); // 다른 분의 줄은 고치지 않고 새로
  eq(await rows(), ["가상두리 가상갑중 중2 70", "가상세나 가상갑중 중2 90"]); eq(ok(await W("naesinRowRestore", { id: I.e, attempt_id: mine.id })).row.name, "가상하나"); await clearRows();
});
t("새 줄: 고친 칸마다 변경 기록이 남고 시험 번호(rev)가 오른다 · 바뀐 것이 없으면 기록 없음", async () => {
  const [k1, k2, k3] = [key(), key(), key()], r1 = ok(await W("naesinRowAdd", { ...line(), client_key: k1 })), r2 = ok(await W("naesinRowAdd", { ...line({ school_id: I["가상병고"], grade_at: "고1", detail_subject: "가상대수" }), client_key: k2, was_keys: [k1] }));
  eq([r2.row.id, r2.rev, r2.row.ver], [r1.row.id, r1.rev + 1, r1.row.ver + 1]);
  const logs = async () => (await sql`select action, field, before, after from assess.attempt_log where attempt_id = ${r1.row.id} order by id`).map((x) => `${x.action} ${x.field} ${JSON.stringify(x.before?.name ?? x.before)}→${JSON.stringify(x.after?.name ?? x.after)}`);
  const want = [`add  {"deleted":true}→{"deleted":false}`, `edit school_id "가상갑중"→"가상병고"`, `edit grade_at "중2"→"고1"`, `edit detail_subject ""→"가상대수"`]; eq(await logs(), want);
  ok(await W("naesinRowAdd", { ...line({ school_id: I["가상병고"], grade_at: "고1", detail_subject: " 가상대수 " }), client_key: k3, was_keys: [k1, k2] })); eq(await logs(), want); await clearRows();
});
for (const [what, act] of [["다른 분이 학생 탭에서 고쳤으면", async (id: string) => ok(await W("studentSave", { id, ver: 1, name: "가상오타", center_id: I.c, school_name: "가상을중", entry_year: 2025 }, "two"))],
  ["성적 줄에 쓰기 시작했으면", async (id: string) => ok(await W("naesinRowAdd", line({ student_id: id }), "two"))]] as [string, (id: string) => Promise<unknown>][])
  t(`새 학생: 그사이 ${what} 409`, async () => {
    const [k1, k2] = [key(), key()], id = ok(await W("naesinStudentAdd", { ...stu(), client_key: k1 })).student.id; await act(id); const now = await studs();
    await no409(await W("naesinStudentAdd", { ...stu({ name: "가상바름" }), client_key: k2, was_keys: [k1] }), now, studs); await clearRows(); await sql`delete from people.students where name = '가상오타'`;
  });
t("새 학생: 번호만 붙여 고쳐도 자기 자신과 겹친다고 하지 않음 · 고친 이름이 이미 있으면 전처럼 번호를 권하고 앞 학생은 그대로", async () => {
  const [k1, k2, k3] = [key(), key(), key()]; ok(await W("naesinStudentAdd", { ...stu(), client_key: k1 })); eq(ok(await W("naesinStudentAdd", { ...stu({ name: "가상오타2" }), client_key: k2, was_keys: [k1] })).student.name_no, 2);
  const r = await W("naesinStudentAdd", { ...stu({ name: "가상하나" }), client_key: k3, was_keys: [k1, k2] }); eq([r.status, r.json.code, await studs()], [409, "same_name", ["가상오타2 가상갑중 2025"]]); await sql`delete from people.students where name = '가상오타'`;
});
t("새 과목: 그사이 그 과목으로 시험을 만들었거나 사용을 껐으면 409 · 순서만 바뀐 것은 고치고 그 순서를 둔다", async () => {
  const ks = Array.from({ length: 6 }, key), id = async () => Number((await sql`select id from exam_analysis.subjects where center_id = ${I.c} and name = '국여'`)[0].id), clear = CASES[3].clear;
  ok(await W("naesinSubjectSave", { ...subj(), client_key: ks[0] })); const ex = ok(await W("naesinExamEnsure", { ...I.unit, subject: "국여" }, "two")).id;
  await no409(await W("naesinSubjectSave", { ...subj({ name: "국어" }), client_key: ks[1], was_keys: [ks[0]] }), ["국여 basic"], subs); await sql`delete from assess.assessments where id = ${ex}`; await clear();
  ok(await W("naesinSubjectSave", { ...subj(), client_key: ks[2] })); ok(await W("naesinSubjectSave", { center_id: I.c, id: await id(), sort: 50, active: false }, "two"));
  await no409(await W("naesinSubjectSave", { ...subj({ name: "국어" }), client_key: ks[3], was_keys: [ks[2]] }), ["국여 basic"], subs); await clear();
  ok(await W("naesinSubjectSave", { ...subj(), client_key: ks[4] })); ok(await W("naesinSubjectSave", { center_id: I.c, id: await id(), sort: 5, active: true }, "two"));
  ok(await W("naesinSubjectSave", { ...subj({ name: "국어" }), client_key: ks[5], was_keys: [ks[4]] })); eq((await sql`select name, sort from exam_analysis.subjects where center_id = ${I.c} and name <> '수학'`).map((x) => [x.name, x.sort]), [["국어", 5]]); await clear();
});
Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
