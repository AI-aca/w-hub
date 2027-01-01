// 관리 › 센터·학교·선생님 › 학교 [삭제](areas/admin/schools.ts · lib/school_use.ts): 쓰인 적 없는 학교만 지움. 자료는 모두 가상
//   그 학교를 쓰는 자료를 표마다 한 줄씩 넣어 보고, 하나라도 있으면 어디에 몇 건인지 알리며 막는지 본다. 새 표에 학교 칸이 생기면 첫 시험이 진다(세는 목록에 넣으라는 뜻).
import "../local/guard_first.ts";
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { race, watch } from "./race.ts";
import { testPort } from "../local/ports.mjs";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8095), DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr,owner2@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT), handle = watch((await import("../../supabase/functions/api/handler.ts")).handle), sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const call = async (body: J): Promise<{ status: number; json: J }> => {
  const r = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: r.status, json: await r.json() };
};
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false }, T: Record<string, string> = {};
const W = (action: string, b: J = {}, u = "one") => call({ action, token: T[u], ws: "weiz", ...b });
const ok = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const S: J = {};
Deno.test({ name: "준비: 원장 계정 둘", ...opts, fn: async () => { T.one = await login("owner@test.kr"); T.two = await login("owner2@test.kr"); } });
const school = async (name: string, b: J = {}) => { ok(await W("schoolSave", { name, level: "중", active: true, ...b })); return (ok(await W("orgList")).schools as J[]).find((s) => s.name === name && (s.center_id ?? null) === (b.center_id ?? null))!; };
const del = (s: J, b: J = {}, u = "one") => W("schoolDelete", { id: s.id, stamp: s.stamp, ...b }, u);
const there = async (id: number) => Number((await sql`select count(*)::int as n from org.schools where id = ${id}`)[0].n);
const t = (name: string, fn: () => Promise<void>) => Deno.test({ name, ...opts, fn });

t("학교를 가리키는 칸이 있는 표는 세는 목록(school_use.ts)과 같음", async () => {
  const src = await Deno.readTextFile(new URL("../../supabase/functions/api/lib/school_use.ts", import.meta.url));
  const fks = (await sql`select conrelid::regclass::text as t from pg_constraint where contype = 'f' and confrelid = 'org.schools'::regclass order by 1`).map((r) => r.t as string);
  const names = (await sql`select distinct table_schema || '.' || table_name as t from information_schema.columns where column_name ilike '%school%' and column_name not in ('school_year', 'school_id', 'school_name_at') and table_schema not in ('information_schema', 'pg_catalog') order by 1`).map((r) => r.t as string);
  eq(fks, ["assess.attempts", "exam_analysis.ai_runs", "exam_analysis.paper_backups", "exam_analysis.papers"]); eq(names.length, 14, names.join(" "));
  eq([...fks, ...names].filter((x) => !src.includes(`from ${x} `)), [], "빠진 표");
});
t("쓰인 적 없으면 지움 · 바뀐 내역에 남음 · 다시 눌러도 됨 · 원장만 · 그사이 바뀌었으면 지우지 않음 · 다른 작업공간 학교는 그대로", async () => {
  const s = await school("가상빈중"); ok(await call({ action: "userSave", token: T.one, email: "adm@test.kr", name: "관리", status: "approved", is_owner: false, memberships: ["students", "admission", "scores_naesin"].map((area) => ({ workspace_id: "weiz", area, role: "admin" })) })); T.adm = await login("adm@test.kr");
  eq((await del(s, {}, "adm")).status, 403); eq([ok(await del(s, { ws: "yonsei" })).gone, await there(s.id)], [true, 1]);
  ok(await W("schoolSave", { ...s, sort: 5 }, "two")); const r = await del(s); eq([r.status, r.json.code, await there(s.id)], [409, "conflict", 1]);
  const now = (ok(await W("orgList")).schools as J[]).find((x) => x.id === s.id)!; eq(ok(await del(now)), { ok: true }); eq([await there(s.id), ok(await del(now)).gone], [0, true]);
  eq((await sql`select detail from core.audit_log where action = '학교 삭제'`).map((x) => x.detail), [{ name: "가상빈중", level: "중", center_id: null, sort: 5, active: true }]);
});
t("쓰는 자료가 한 줄이라도 있으면 막고 어디에 몇 건인지 알림 — 표마다", async () => {
  ok(await W("centerSave", { name: "가상갑센터", sort: 90, active: true })); S.c = (ok(await W("orgList")).centers as J[]).find((x) => x.name === "가상갑센터")!.id;
  const s = await school("가상쓴중", { center_id: S.c }), N = "가상쓴중", kid = ok(await W("studentSave", { name: "가상학생", center_id: S.c })).id as string;
  const [tr] = await sql`insert into people.student_tracks (student_id, track, school_year) values (${kid}, 'sci', 2028) returning id`, tid = tr.id, y = 2027;
  const [as] = await sql`insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject) values ('weiz', 'naesin', ${y}, ${S.c}, 1, '중간', '수학') returning id`;
  const att = (gone: boolean) => sql`insert into assess.attempts (assessment_id, kind, center_id, taker_name, school_id, grade_at, deleted_at) values (${as.id}, 'naesin', ${S.c}, '가상응시', ${s.id}, '중1', ${gone ? new Date() : null})`;
  const p = { workspace_id: "weiz", school_id: s.id, school_year: y, subject: "수학", grade: 1, semester: 1, period: "중간" };
  const cases: [string, () => Promise<unknown>, string][] = [
    ["학생 1명", () => sql`update people.students set school_name = '가상쓴중학교' where id = ${kid}`, "update people.students set school_name = ''"],
    ["명단에서 뺀 학생 1명", () => sql`insert into people.students (workspace_id, name, center_id, school_name, status) values ('weiz', '가상뺀', ${S.c}, ${N}, 'archived')`, "delete from people.students where name = '가상뺀'"],
    ["내신 성적 1건", () => att(false), "delete from assess.attempts"], ["삭제한 내신 성적 1건", () => att(true), "delete from assess.attempts"],
    ["기출 분석 1건", () => sql`insert into exam_analysis.papers ${sql(p)}`, "delete from exam_analysis.papers"],
    ["기출 분석 이전 버전 1건", () => sql`insert into exam_analysis.paper_backups ${sql({ ...p, data: sql.json({}) as never })}`, "delete from exam_analysis.paper_backups"],
    ["기출 AI 분석 1건", () => sql`insert into exam_analysis.ai_runs ${sql({ ...p, picked: sql.json([]) as never })}`, "delete from exam_analysis.ai_runs"],
    ["일일보고 1건", () => sql`insert into daily.entries (workspace_id, day, kind, student_name, school_name) values ('weiz', '2027-01-04', 'diag', '가상', ${N})`, "delete from daily.entries"],
    ["지원학교 1건", () => sql`insert into admission.targets (track_id, school_name) values (${tid}, ${N})`, "delete from admission.targets"],
    ["지원학교 1건", () => sql`insert into admission.profiles (track_id, gifted_school) values (${tid}, ${N})`, "delete from admission.profiles"],
    ["학교별 자소서 문항 1건", () => sql`insert into admission.essay_schools (workspace_id, school_name) values ('weiz', ${N})`, "delete from admission.essay_schools where school_name = '가상쓴중'"],
    ["자소서 1건", () => sql`insert into admission.essays (track_id, school_name, question_label, content) values (${tid}, ${N}, '1', '가상')`, "delete from admission.essays"],
    ["자소서 첨삭 · AI 기록 1건", () => sql`insert into admission.essay_feedback (track_id, school_name, question_label) values (${tid}, ${N}, '1')`, "delete from admission.essay_feedback"],
    ["자소서 첨삭 · AI 기록 1건", () => sql`insert into admission.annotations (track_id, school_name, question_label, quote, color) values (${tid}, ${N}, '1', '가상', 'red')`, "delete from admission.annotations"],
    ["자소서 첨삭 · AI 기록 1건", () => sql`insert into admission.ai_results (track_id, school_name, kind, question_label) values (${tid}, ${N}, 'help', '1')`, "delete from admission.ai_results"],
    ["공통 예상질문 1건", () => sql`insert into admission.common_interview_questions (workspace_id, school_year, school_name, question) values ('weiz', 2028, ${N}, '가상')`, "delete from admission.common_interview_questions"],
    ["공통 예상질문 1건", () => sql`insert into admission.common_interview_flags (workspace_id, school_year, school_name) values ('weiz', 2028, ${N})`, "delete from admission.common_interview_flags"],
    ["모의면접 학교 1건", () => sql`insert into admission.mock_interview_schools (workspace_id, school_year, school_name) values ('weiz', 2028, ${N})`, "delete from admission.mock_interview_schools"],
    ["입시 자료실 1건", () => sql`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_path) values ('weiz', 'guide', ${N}, 'a.pdf', 'a')`, "delete from admission.materials"],
    ["합격 사례 1건", () => sql`insert into admission.exemplar_files (workspace_id, outcome, school_name, storage_path) values ('weiz', 'sci_doc', ${N}, 'a')`, "delete from admission.exemplar_files"],
  ];
  for (const [what, put, clear] of cases) {
    await put(); const r = await del(s);
    eq([r.status, r.json.code, r.json.error, await there(s.id)], [409, "in_use", `'가상쓴중'을 쓰는 자료가 있어 삭제할 수 없습니다: ${what}. 더 쓰지 않는 학교면 '사용 중'을 끄고 저장하세요.`, 1], what);
    await sql.unsafe(clear);
  }
  await att(false); await cases[0][1](); eq((await del(s)).json.error.includes("학생 1명 · 내신 성적 1건."), true, "여럿이면 모두"); await sql`delete from assess.attempts`; await sql`update people.students set school_name = ''`;
  eq(ok(await del(s)), { ok: true });
});
t("같은 이름의 학교가 둘이면(잘못 두 번 넣음) 그 센터 학생만 셈 — 안 쓰는 쪽은 지워지고 쓰는 쪽은 막힘", async () => {
  const a = await school("가상둘중", { center_id: S.c }), b = await school("가상둘중"); ok(await W("studentSave", { name: "가상둘학생", center_id: S.c, school_name: "가상둘중" }));
  eq((await del(a)).json.code, "in_use"); eq(ok(await del(b)), { ok: true }); eq([await there(a.id), await there(b.id)], [1, 0]);
});
t("같은 순간: 두 번 지우면 한 번만 적힘 · 지우는 순간 이름을 바꾸면 하나만 됨", async () => {
  await race(["schoolDelete"], { rounds: 4, setup: async (i) => await school(`가상겹침${i}중`), calls: [(s: J) => del(s), (s: J) => del(s, {}, "two")], statuses: [200, 200],
    check: async (rs, s) => { eq([rs.filter((r) => r.json.gone).length, await there(s.id)], [1, 0]); } });
  await race(["schoolDelete", "schoolSave"], { rounds: 4, setup: async (i) => await school(`가상엇갈림${i}중`), calls: [(s: J) => del(s), (s: J) => W("schoolSave", { ...s, sort: 7 }, "two")], statuses: [200, 409],
    check: async (rs, s) => { eq(await there(s.id), rs[0].status === 200 ? 0 : 1); } });
});
Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
