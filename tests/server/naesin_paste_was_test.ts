// 답만 잃은 뒤 고친 표를 다시 붙여넣기(내신 성적 표 · 기출 문항 표) 서버 시험: 지금 값이 내가 앞서 보냈던 값(was)이면 넣고,
//   다른 분이 바꾼 값이 한 칸이라도 있으면 전처럼 하나도 넣지 않음. 모의고사 붙여넣기(mock_test.ts 틀193)와 같은 규칙. 가상 자료만. 로컬 Postgres(db_reset 후).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8101);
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
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string, name = email) => (await call({ action: "login", credential: await googleToken({ email, name }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };

const T: Record<string, string> = {}, I: J = {}, NY = 2026;
const code = (r: { status: number; json: J }) => [r.status, r.json.code ?? "ok"];

Deno.test({ name: "준비: 센터 · 과목 · 학교 · 학생 둘의 성적 줄 · 문항 둘", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const c = ((await call({ action: "me", token: T.owner })).json.centers as J[]).find((x) => x.workspace_id === "weiz")!.id as number;
  for (const area of ["analysis", "scores_naesin"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${area}`;
  ok200(await W("owner", "naesinSubjectSave", { center_id: c, name: "수학", layout: "basic" }));
  const sc = (await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${c}, '가상붙임중', '중', 1) returning id::int as id`)[0].id as number;
  I.e = ok200(await W("owner", "naesinExamEnsure", { center_id: c, school_year: NY, semester: 1, period: "중간", subject: "수학" })).id;
  I.a = [];
  for (const n of ["붙임하나", "붙임두리"]) {
    const s = ok200(await W("owner", "naesinStudentAdd", { center_id: c, school_year: NY, school_id: sc, grade_at: "중2", name: n })).student.id;
    I.a.push(ok200(await W("owner", "naesinRowAdd", { id: I.e, school_id: sc, grade_at: "중2", student_id: s })).row.id);
  }
  I.p = ok200(await W("owner", "anaEnsure", { school_id: sc, school_year: NY, subject: "수학", grade: 2, semester: 1, period: "중간" })).id;
  I.q = [];
  for (const no of ["1", "2"]) I.q.push(ok200(await W("owner", "anaRowAdd", { id: I.p, values: { no, content: `처음 글 ${no}` } })).row.id);
}});

Deno.test({ name: "내신 성적 표: was 가 없으면 전처럼 거절 · 내가 보냈던 값이면 넣음(다듬어 저장된 값도) · 하나라도 다른 분의 값이면 통째로 거절 · 바뀐 내역의 앞 값", ...opts, fn: async () => {
  const now = async () => (ok200(await W("owner", "naesinExamGet", { id: I.e })).rows as J[]).sort((x, y) => x.id - y.id).map((r) => [r.score, r.teacher_name]);
  const paste = (v: [string, unknown, unknown, unknown?][], at = 0) => W("owner", "naesinPaste", { id: I.e, cells: v.map(([field, value, from, was], i) => ({ attempt_id: I.a[(at + i) % 2], field, value, from, ...(was === undefined ? {} : { was }) })) });
  ok200(await paste([["score", "80", null], ["score", "70", null]])); eq(await now(), [[80, ""], [70, ""]]); // 들어갔지만 답을 잃음: 화면은 아직 빈칸(from = null)
  eq(code(await paste([["score", "85", null], ["score", "75", null]])), [409, "cell_conflict"], "was 가 없으면(옛 화면) 전처럼");
  eq(code(await paste([["score", "85", null, ["80"]], ["score", "75", null, ["99"]]])), [409, "cell_conflict"], "하나라도 다른 분의 값이면 통째로");
  eq(await now(), [[80, ""], [70, ""]], "아무것도 넣지 않음");
  ok200(await paste([["score", "85", null, ["1", "80.0"]], ["score", "75", null, [70]]])); eq(await now(), [[85, ""], [75, ""]], "내가 보냈던 값이면 넣음");
  const log = (await sql`select before::text as b, after::text as a from assess.attempt_log where assessment_id = ${I.e} and action = 'paste' order by id desc limit 2`).map((x) => [x.b, x.a]).reverse();
  eq(log, [["80", "85"], ["70", "75"]], "바뀐 내역의 앞 값은 정말 있던 값");
  ok200(await paste([["teacher_name", "가상 담당", ""]])); eq((await now())[0][1], "가상담당");
  ok200(await paste([["teacher_name", "나상", "", ["가상 담당"]]])); eq((await now())[0][1], "나상", "저장할 때 다듬은 글(띄어쓰기)과도 견줌");
  for (const was of ["85", { 0: "85" }, Array(21).fill("85"), ["점수아님", null]]) eq((await paste([["score", "90", null, was]])).status, 409, `모양이 다른 was 는 없는 것으로: ${JSON.stringify(was).slice(0, 30)}`);
  eq((await now())[0][0], 85);
}});

Deno.test({ name: "기출 문항 표: 같은 규칙 · 시험 정보 칸 · 없어진 줄은 전처럼 거절", ...opts, fn: async () => {
  const now = async () => (await sql`select content from exam_analysis.paper_questions where paper_id = ${I.p} order by seq`).map((r) => r.content);
  const paste = (v: [unknown, unknown, unknown?][], more: J = {}) => W("owner", "anaCells", { id: I.p, why: "paste", cells: v.map(([value, from, was], i) => ({ q_id: I.q[i], field: "content", value, from, ...(was === undefined ? {} : { was }) })), ...more });
  const F = ["처음 글 1", "처음 글 2"];
  ok200(await paste([["보낸 글 1", F[0]], ["보낸 글 2", F[1]]])); eq(await now(), ["보낸 글 1", "보낸 글 2"]);
  eq(code(await paste([["고친 글 1", F[0]], ["고친 글 2", F[1]]])), [409, "cell_conflict"], "was 가 없으면(옛 화면) 전처럼");
  eq(code(await paste([["고친 글 1", F[0], ["보낸 글 1"]], ["고친 글 2", F[1], ["남의 글"]]])), [409, "cell_conflict"], "하나라도 다른 분의 값이면 통째로");
  eq(await now(), ["보낸 글 1", "보낸 글 2"]);
  ok200(await paste([["고친 글 1", F[0], ["다른 글", "  보낸 글 1 "]], ["고친 글 2", F[1], ["보낸 글 2"]]])); eq(await now(), ["고친 글 1", "고친 글 2"], "내가 보냈던 값이면 넣음(앞뒤 빈칸을 다듬은 글과도)");
  eq((await paste([["또 고침", F[0], "고친 글 1"]])).status, 409, "모양이 다른 was 는 없는 것으로");
  const info = (value: string, from: string, was?: string[]) => W("owner", "anaCells", { id: I.p, why: "paste", cells: [{ q_id: null, field: "author", value, from, ...(was ? { was } : {}) }] });
  ok200(await info("가상갑", "")); eq((await info("가상을", "")).status, 409); ok200(await info("가상을", "", ["가상갑"]));
  ok200(await W("owner", "anaRowDelete", { id: I.p, q_id: I.q[1] }));
  eq(code(await paste([["셋째 글", F[0], ["고친 글 1"]], ["x", F[1], ["고친 글 2"]]])), [409, "cell_conflict"], "없어진 줄"); eq(await now(), ["고친 글 1"]);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
