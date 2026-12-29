// 비고 → 세부 내용(0053_question_note_merge.sql, 원장님 12-29) 서버 시험 — 붙이기 규칙 · 두 번 실행 · 한도 · 되돌리기(파일 안 주석의 SQL 그대로) · 옮긴 뒤 새 비고 ·
//   옮긴 뒤의 화면(anaSheet · anaCell · anaUpload · anaUndo): 비고는 늘 빈 값, 옛 화면이 보낸 비고는 세부 내용 뒤에, 비고 칸 하나만 보내면 알리고 거절.
// 가상 자료만. 로컬 Postgres(db_reset 후), 주소는 SUPABASE_DB_URL.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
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
const { handle } = await import("../../supabase/functions/api/handler.ts");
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

const T: Record<string, string> = {}, S: J = {};
const k = (o: J = {}) => ({ school_id: S.sc, school_year: 2026, subject: "가상비고과목", grade: 2, semester: 1, period: "중간", ...o });
const MIG = await Deno.readTextFile(new URL("../../supabase/migrations/0053_question_note_merge.sql", import.meta.url));
/** 되돌리기 SQL = 파일 주석 안의 with last … ; 그대로(적힌 글이 정말 도는지) */
const BACK = MIG.split("\n").filter((l) => l.startsWith("--   ")).map((l) => l.slice(5)).join("\n").match(/with last as [\s\S]*?;/)![0];
const run = (q: string) => sql.unsafe(q);
/** 문항 줄을 표에 바로 넣음(비고 칸이 있던 때의 자료 모양) */
const put = async (paper: number, rows: [string, string][]) => {
  await sql`delete from exam_analysis.paper_questions where paper_id = ${paper}`;
  for (const [i, [content, note]] of rows.entries()) await sql`insert into exam_analysis.paper_questions (paper_id, seq, no, form, content, note) values (${paper}, ${i + 1}, ${String(i + 1)}, '객관식', ${content}, ${note})`;
};
const now = async (paper: number) => (await sql`select content, note from exam_analysis.paper_questions where paper_id = ${paper} order by seq`).map((r) => [r.content, r.note]);
const big = "가".repeat(1500), big2 = "나".repeat(1500); // 합치면 2,000자를 넘음(서로 다른 글)
const ROWS: [string, string][] = [["세부", "메모"], ["", "비고만"], ["같은 글", "같은 글"], ["메모 없음", ""], [big, big2], ["이미\n붙음", "붙음"], ["빈칸 비고", "  "], ["두 줄\n세부", "두 줄\n비고"]];
const DONE = ["세부\n메모", "비고만", "같은 글", "메모 없음", big, "이미\n붙음", "빈칸 비고", "두 줄\n세부\n두 줄\n비고"];

Deno.test({ name: "준비: 과목 · 학교 · 시험 하나", ...opts, fn: async () => {
  T.o = await login("owner@test.kr");
  const c = (await call({ action: "me", token: T.o })).json.centers.find((x: J) => x.workspace_id === "weiz");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`;
  ok200(await W("o", "naesinSubjectSave", { center_id: c.id, name: "가상비고과목", layout: "basic", sort: 10 }));
  S.sc = (await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${c.id}, '가상비고중', '중') returning id::int as id`)[0].id;
  S.p = ok200(await W("o", "anaEnsure", k())).id;
}});

Deno.test({ name: "0053: 비고를 세부 내용 뒤에 · 비고 값은 그대로 · 같거나 이미 붙은 줄 · 2,000자 넘는 줄은 그대로 · 두 번 돌려도 같음", ...opts, fn: async () => {
  await put(S.p, ROWS);
  const ver = (await sql`select ver from exam_analysis.papers where id = ${S.p}`)[0].ver;
  await run(MIG);
  eq((await now(S.p)).map((x) => x[0]), DONE);
  eq((await now(S.p)).map((x) => x[1]), ROWS.map((x) => x[1]), "비고 값은 지우지 않음");
  const mv = await sql`select before, note, after, before_len from exam_analysis.question_note_moves where paper_id = ${S.p} order by id`;
  eq(mv.map((m) => [m.before, m.note, m.after]), [0, 1, 2, 5, 7].map((i) => [ROWS[i][0], ROWS[i][1], DONE[i]]), "옮긴 줄 기록(한도를 넘는 줄 · 빈 비고는 없음)");
  eq(mv[0].after.slice(mv[0].before_len), "\n메모", "before_len 다음부터가 옛 비고");
  eq((await sql`select ver from exam_analysis.papers where id = ${S.p}`)[0].ver, ver + 1, "열어 둔 화면이 덮지 않게 저장 표시 +1");
  await run(MIG);
  eq((await now(S.p)).map((x) => x[0]), DONE, "두 번 실행해도 두 번 붙지 않음");
  eq([(await sql`select count(*)::int as n from exam_analysis.question_note_moves where paper_id = ${S.p}`)[0].n, (await sql`select ver from exam_analysis.papers where id = ${S.p}`)[0].ver], [5, ver + 1]);
  // 옮긴 뒤 옛 화면에서 새로 적은 비고만 더 옮김
  await sql`update exam_analysis.paper_questions set note = '새 메모' where paper_id = ${S.p} and seq = 4`;
  await run(MIG);
  eq((await now(S.p)).map((x) => x[0]), DONE.map((x, i) => (i === 3 ? "메모 없음\n새 메모" : x)));
}});

Deno.test({ name: "0053 되돌리기(파일 안 SQL 그대로): 고치지 않은 줄은 옛 글로 · 앞쪽만 고친 줄은 붙은 비고만 뗌 · 비고 쪽을 고친 줄은 그대로", ...opts, fn: async () => {
  await sql`delete from exam_analysis.question_note_moves`;
  await put(S.p, ROWS);
  await run(MIG);
  await sql`update exam_analysis.paper_questions set content = '고친 세부' || E'\n' || '메모' where paper_id = ${S.p} and seq = 1`;
  await sql`update exam_analysis.paper_questions set content = '두 줄' || E'\n' || '세부' || E'\n' || '두 줄 고친 비고' where paper_id = ${S.p} and seq = 8`;
  await run(BACK);
  eq((await now(S.p)).map((x) => x[0]), ["고친 세부", "", "같은 글", "메모 없음", big, "이미\n붙음", "빈칸 비고", "두 줄\n세부\n두 줄 고친 비고"]);
  eq((await now(S.p)).map((x) => x[1]), ROWS.map((x) => x[1]), "비고 값 그대로");
}});

Deno.test({ name: "옮긴 뒤의 문항 입력: 비고는 빈 값으로 옴 · 비고 칸 저장은 old_screen · 다른 칸을 고쳐도 남은 비고 값은 그대로 · 엑셀 비고는 세부 내용 뒤에 · 합쳐서 넘치면 거절", ...opts, fn: async () => {
  await sql`delete from exam_analysis.question_note_moves`;
  await put(S.p, [["세부", "메모"], ["둘째", ""]]);
  await run(MIG);
  const s = ok200(await W("o", "anaSheet", k())), [q1, q2] = s.questions;
  eq(s.questions.map((q: J) => [q.content, q.note]), [["세부\n메모", ""], ["둘째", ""]]);
  const no = await W("o", "anaCell", { id: S.p, q_id: q2.id, field: "note", value: "옛 화면", from: "" });
  eq([no.status, no.json.code], [400, "old_screen"]);
  ok200(await W("o", "anaCell", { id: S.p, q_id: q1.id, field: "content", value: "세부 고침\n메모", from: "세부\n메모" }));
  eq(await now(S.p), [["세부 고침\n메모", "메모"], ["둘째", ""]], "남은 비고 값은 되돌릴 때 쓰게 그대로");
  await run(MIG);
  eq((await now(S.p))[0][0], "세부 고침\n메모", "고친 뒤 다시 실행해도 붙지 않음");
  const v = ok200(await W("o", "anaSheet", k())).ver;
  const over = await W("o", "anaUpload", { id: S.p, base: v, questions: [{ no: "1", form: "객관식", content: big, note: big2 }] });
  eq(over.status, 400); ok(String(over.json.error).includes("2,000자"), over.json.error);
  ok200(await W("o", "anaUpload", { id: S.p, base: v, questions: [{ no: "1", form: "객관식", content: "올린 세부", note: "올린 비고" }, { no: "2", form: "객관식", note: "비고만" }] }));
  eq(await now(S.p), [["올린 세부\n올린 비고", ""], ["비고만", ""]]);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
