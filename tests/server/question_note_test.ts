// 비고 → 세부 내용(0054_question_note_merge.sql, 원장님 12-29) 서버 시험 — '[메모]' 줄로 붙이기 · 배점뿐인 비고 · 두 번 실행 · 한도 · 되돌린 뒤 다시(파일 안 주석의 SQL 그대로) · 옮긴 뒤 새 비고 ·
//   옮긴 뒤의 화면(anaSheet · anaCell · anaUpload · anaUndo): 비고는 늘 빈 값, 옛 화면이 보낸 비고는 세부 내용 아래 줄에, 비고 칸 하나만 보내면 알리고 거절.
// 가상 자료만. 로컬 Postgres(db_reset 후), 주소는 SUPABASE_DB_URL.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { foldNote, publicContent } from "../../supabase/functions/api/lib/paper_calc.ts";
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
const { keepMemo } = await import("../../supabase/functions/api/lib/paper_scope.ts");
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
const MIG = await Deno.readTextFile(new URL("../../supabase/migrations/0054_question_note_merge.sql", import.meta.url));
/** 되돌리기 SQL = 파일의 '--sql' 줄 그대로(적힌 글이 정말 도는지). 마지막은 '[메모]'가 남은 줄 세기 */
const BACK = MIG.split("\n").filter((l) => l.startsWith("--sql ")).map((l) => l.slice(6)).join("\n");
const run = (q: string) => sql.unsafe(q);
/** 문항 줄을 표에 바로 넣음(비고 칸이 있던 때의 자료 모양) */
const put = async (paper: number, rows: [string, string][]) => {
  await sql`delete from exam_analysis.paper_questions where paper_id = ${paper}`;
  for (const [i, [content, note]] of rows.entries()) await sql`insert into exam_analysis.paper_questions (paper_id, seq, no, form, content, note) values (${paper}, ${i + 1}, ${String(i + 1)}, '객관식', ${content}, ${note})`;
};
const now = async (paper: number) => (await sql`select content, note from exam_analysis.paper_questions where paper_id = ${paper} order by seq`).map((r) => [r.content, r.note]);
const big = "가".repeat(1500), big2 = "나".repeat(1500); // 합치면 2,000자를 넘음
const ROWS: [string, string][] = [["세부", "메모"], ["", "비고만"], ["같은 글", "같은 글"], ["메모 없음", ""], ["배점 줄", "3점"], ["이미\n[메모] 붙음", "붙음"], ["빈칸 비고", "  "], ["두 줄\n세부", "두 줄\n비고"], ["", "(4.5점)"], ["섞임", "3점 가상 단원"]];
const DONE = ["세부\n[메모] 메모", "[메모] 비고만", "같은 글\n[메모] 같은 글", "메모 없음", "배점 줄", "이미\n[메모] 붙음", "빈칸 비고", "두 줄\n세부\n[메모] 두 줄\n비고", "", "섞임\n[메모] 3점 가상 단원"];
const MOVED = [0, 1, 2, 5, 7, 9];

Deno.test({ name: "준비: 과목 · 학교 · 시험 하나", ...opts, fn: async () => {
  T.o = await login("owner@test.kr");
  const c = (await call({ action: "me", token: T.o })).json.centers.find((x: J) => x.workspace_id === "weiz");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`;
  ok200(await W("o", "naesinSubjectSave", { center_id: c.id, name: "가상비고과목", layout: "basic", sort: 10 }));
  S.sc = (await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${c.id}, '가상비고중', '중') returning id::int as id`)[0].id;
  S.p = ok200(await W("o", "anaEnsure", k())).id;
}});

Deno.test({ name: "0054: 비고를 '[메모]' 줄로 · 배점뿐인 비고는 그대로 둠 · 비고 값은 그대로 · 두 번 돌려도 같음 · 새 비고만 더 옮김", ...opts, fn: async () => {
  await put(S.p, ROWS);
  const ver = (await sql`select ver from exam_analysis.papers where id = ${S.p}`)[0].ver;
  const moves = async () => (await sql`select before, note, after from exam_analysis.question_note_moves where paper_id = ${S.p} order by id`).map((m) => [m.before, m.note, m.after]);
  const stamp = async () => (await sql`select ver from exam_analysis.papers where id = ${S.p}`)[0].ver;
  await run(MIG);
  eq((await now(S.p)).map((x) => x[0]), DONE);
  eq((await now(S.p)).map((x) => x[1]), ROWS.map((x) => x[1]), "비고 값은 지우지 않음");
  eq(await moves(), MOVED.map((i) => [ROWS[i][0], ROWS[i][1], DONE[i]]), "옮긴 줄 기록(배점뿐인 줄 · 빈 비고는 없음)");
  eq(await stamp(), ver + 1, "열어 둔 화면이 덮지 않게 저장 표시 +1");
  eq(ROWS.map(([c, n]) => foldNote({ content: c, note: n }).content), DONE, "서버 함수의 규칙(foldNote)과 같음");
  eq(DONE.map(publicContent), ["세부", "", "같은 글", "메모 없음", "배점 줄", "이미", "빈칸 비고", "두 줄\n세부", "", "섞임"], "나가는 글");
  await run(MIG);
  eq((await now(S.p)).map((x) => x[0]), DONE, "두 번 실행해도 두 번 붙지 않음");
  eq([(await moves()).length, await stamp()], [MOVED.length, ver + 1]);
  // 옮긴 뒤 옛 화면에서 새로 적은 비고만 더 옮김
  await sql`update exam_analysis.paper_questions set note = '새 메모' where paper_id = ${S.p} and seq = 4`;
  await run(MIG);
  eq((await now(S.p)).map((x) => x[0]), DONE.map((x, i) => (i === 3 ? "메모 없음\n[메모] 새 메모" : x)));
}});

Deno.test({ name: "0054 되돌리기 → 다시 돌리기(파일 안 SQL 그대로): 옛 글로 돌아가고, 다시 돌리면 다시 붙음 · 세부 내용만 고친 줄은 메모만 뗌 · 메모를 고친 줄은 그대로", ...opts, fn: async () => {
  await sql`delete from exam_analysis.question_note_moves`;
  await put(S.p, ROWS);
  await run(MIG);
  await sql`update exam_analysis.paper_questions set content = '고친 세부' || E'\\n[메모] 메모' where paper_id = ${S.p} and seq = 1`;
  await sql`update exam_analysis.paper_questions set content = '두 줄' || E'\\n세부\\n[메모] 고친 비고' where paper_id = ${S.p} and seq = 8`;
  const left = await run(BACK);
  const want = ["고친 세부", "", "같은 글", "메모 없음", "배점 줄", "이미\n[메모] 붙음", "빈칸 비고", "두 줄\n세부\n[메모] 고친 비고", "", "섞임"];
  eq((await now(S.p)).map((x) => x[0]), want);
  eq((await now(S.p)).map((x) => x[1]), ROWS.map((x) => x[1]), "비고 값 그대로");
  // deno-lint-ignore no-explicit-any
  eq(Number((left as any).at(-1)[0].count), 2, "'[메모]'가 남은 줄");
  await run(MIG);
  eq((await now(S.p)).map((x) => x[0]), DONE.map((x, i) => (i === 0 ? "고친 세부\n[메모] 메모" : i === 7 ? want[7] : x)), "다시 돌리면 다시 붙고, 메모를 고친 줄에는 또 붙지 않음");
}});

Deno.test({ name: "0054: 합쳐 2,000자를 넘는 줄이 있으면 아무것도 옮기지 않고 몇 줄인지 알림", ...opts, fn: async () => {
  await sql`delete from exam_analysis.question_note_moves`;
  await put(S.p, [["세부", "메모"], [big, big2]]);
  const e = await run(MIG).then(() => "", (x) => String(x.message));
  await sql.unsafe("rollback").catch(() => {});
  ok(e.includes("줄이 1개"), e);
  eq((await now(S.p)).map((x) => x[0]), ["세부", big]);
}});

Deno.test({ name: "옮긴 뒤의 문항 입력: 비고는 빈 값으로 옴 · 비고 칸 저장은 old_screen · 다른 칸을 고쳐도 남은 비고 값은 그대로 · 엑셀 비고는 '[메모]' 줄로(배점뿐이면 버림) · 통째로 다시 저장해도 비고 원본은 남음 · 합쳐서 넘치면 거절", ...opts, fn: async () => {
  await sql`delete from exam_analysis.question_note_moves`;
  await put(S.p, [["세부", "메모"], ["둘째", ""]]);
  await run(MIG);
  const s = ok200(await W("o", "anaSheet", k())), [q1, q2] = s.questions;
  eq(s.questions.map((q: J) => [q.content, q.note]), [["세부\n[메모] 메모", ""], ["둘째", ""]]);
  eq(ok200(await W("o", "anaGet", k())).questions.map((q: J) => q.content), ["세부", "둘째"], "문항 리포트가 받는 응답에는 메모가 없음(새로 고치지 않은 옛 화면에서도)");
  const [was] = await sql`select comment from exam_analysis.papers where id = ${S.p}`;
  await sql`update exam_analysis.papers set comment = E'가상 총평\n[메모] 총평 메모' where id = ${S.p}`;
  eq([ok200(await W("o", "anaGet", k())).paper.comment, ok200(await W("o", "anaSheet", k())).paper.comment], ["가상 총평", "가상 총평\n[메모] 총평 메모"], "총평도 리포트에는 메모가 없고, 고치는 화면에는 그대로");
  await sql`update exam_analysis.papers set comment = ${was.comment} where id = ${S.p}`;
  const no = await W("o", "anaCell", { id: S.p, q_id: q2.id, field: "note", value: "옛 화면", from: "" });
  eq([no.status, no.json.code], [400, "old_screen"]);
  ok200(await W("o", "anaCell", { id: S.p, q_id: q1.id, field: "content", value: "세부 고침\n[메모] 메모", from: "세부\n[메모] 메모" }));
  eq(await now(S.p), [["세부 고침\n[메모] 메모", "메모"], ["둘째", ""]], "남은 비고 값은 되돌릴 때 쓰게 그대로");
  await run(MIG);
  eq((await now(S.p))[0][0], "세부 고침\n[메모] 메모", "고친 뒤 다시 실행해도 붙지 않음");
  const v = ok200(await W("o", "anaSheet", k())).ver;
  const over = await W("o", "anaUpload", { id: S.p, base: v, questions: [{ no: "1", form: "객관식", content: big, note: big2 }] });
  eq(over.status, 400); ok(String(over.json.error).includes("2,000자"), over.json.error);
  // 메모는 말없이 지우지 않는다: 같은 문항(번호 · 세부 내용)이면 이어 붙이고, 둘 곳이 없으면 저장하지 않고 묻는다
  const same = ok200(await W("o", "anaUpload", { id: S.p, base: v, questions: [{ no: "1", form: "서술형", content: "세부 고침" }, { no: "2", form: "객관식", content: "바뀐 둘째" }] }));
  eq(same.questions.map((q: J) => [q.form, q.content]), [["서술형", "세부 고침\n[메모] 메모"], ["객관식", "바뀐 둘째"]]);
  const gone = await W("o", "anaUpload", { id: S.p, base: same.ver, questions: [{ no: "1", form: "객관식", content: "다른 세부" }] });
  eq([gone.status, gone.json.code], [409, "memo_lost"]); ok(String(gone.json.error).startsWith("적어 둔 메모 1줄(1번)이"), gone.json.error);
  eq((await now(S.p)).map((x) => x[0]), ["세부 고침\n[메모] 메모", "바뀐 둘째"], "묻는 동안 그대로");
  const sv = await W("o", "anaSave", k({ base: same.ver, base_id: S.p, author: "", comment: "", memo: "", questions: [{ no: "1", content: "다른 세부" }] }));
  eq([sv.status, sv.json.code], [409, "memo_lost"], "통째 저장도 같음");
  ok200(await W("o", "anaUpload", { id: S.p, base: same.ver, memo_ok: true, questions: [{ no: "1", form: "객관식", content: "올린 세부", note: "올린 비고" }, { no: "2", form: "객관식", note: "비고만" }, { no: "3", form: "객관식", content: "배점 줄", note: "3점" }] }));
  eq(await now(S.p), [["올린 세부\n[메모] 올린 비고", ""], ["[메모] 비고만", ""], ["배점 줄", ""]]);
  // 바뀐 내역: 옛 비고 칸의 배점뿐인 기록은 응답에 없음, 그 밖의 비고 기록은 그대로
  const c = (await sql`select workspace_id from exam_analysis.papers where id = ${S.p}`)[0].workspace_id;
  for (const [be, af] of [["", "3점"], ["4점", "가상 메모"]]) await sql`insert into exam_analysis.paper_log (workspace_id, paper_id, q_id, field, kind, before, after, label, client_key, email) values (${c}, ${S.p}, 1, 'note', 'edit', ${sql.json(be)}, ${sql.json(af)}, '가상', '', 'owner@test.kr')`;
  const lg = ok200(await W("o", "anaLog", { id: S.p })).rows.filter((r: J) => r.field === "note");
  eq(lg.map((r: J) => [r.before, r.after]), [["", "가상 메모"]]);
}});

Deno.test({ name: "0054 를 넣은 뒤 옛 서버에서 통째로 바꾼 시험(줄 번호가 모두 새것): 한 번 더 돌리면 비고가 붙고, 이미 붙어 있던 줄에는 두 번 붙지 않음", ...opts, fn: async () => {
  await sql`delete from exam_analysis.question_note_moves`;
  await put(S.p, [["세부", "메모"], ["둘째", "둘째 메모"], ["셋째", ""]]);
  await run(MIG);
  // 엑셀 · 이전 버전 되돌리기로 0054 앞의 모양이 새 번호로 들어옴(1 · 2번째), 0054 뒤의 이전 버전이 되돌아옴(3번째), 비고 없이 올린 줄(4번째)
  await put(S.p, [["세부", "메모"], ["", "엑셀 비고"], ["둘째\n[메모] 둘째 메모", "둘째 메모"], ["셋째", ""]]);
  const want = ["세부\n[메모] 메모", "[메모] 엑셀 비고", "둘째\n[메모] 둘째 메모", "셋째"];
  for (const at of ["한 번 더", "또 한 번"]) { await run(MIG); eq((await now(S.p)).map((x) => x[0]), want, at); }
}});

Deno.test({ name: "메모 짝짓기(keepMemo): 줄끼리 하나씩, 글 전체가 같을 때만 남은 것", ...opts, fn: () => {
  const q = (no: string, content: string) => ({ no, form: "", source: "", qtype: "", unit: "", difficulty: "", variant: "", content, note: "" });
  const go = (old: [string, string][], next: [string, string][]) => { const r = keepMemo(old.map((x) => q(...x)), next.map((x) => q(...x))); return [r.questions.map((x) => x.content), r.lost]; };
  const M = "\n[메모] ";
  eq(go([["1", `가${M}다시 보기`], ["5", `마${M}다시 보기`]], [["1", `가${M}다시 보기`], ["5", "마"]]), [[`가${M}다시 보기`, `마${M}다시 보기`], []], "같은 메모가 다른 줄에 있어도 5번에 이어 붙임");
  eq(go([["1", `가${M}다시 보기`], ["5", `마${M}다시 보기`]], [["1", `가${M}다시 보기`], ["5", "바뀜"]]), [[`가${M}다시 보기`, "바뀜"], ["5번"]], "이어 붙일 수 없으면 물음");
  eq(go([["5", `마${M}다시 보기`]], [["1", `가${M}다시 보기`], ["5", "바뀜"]])[1], ["5번"], "다른 문항에 우연히 같은 글");
  eq(go([["1", `가${M}오류`]], [["1", "바뀜"], ["2", `나${M}오류 아님`]])[1], ["1번"], "글의 일부만 같음");
  eq(go([["1", `가${M}오류`]], [["1", `가${M}오류 아님`]])[1], ["1번"], "같은 문항이어도 메모가 다르면 물음");
  eq(go([["1", `가${M}오류`], ["2", `나${M}오류`]], [["2", `가${M}오류`], ["3", `나${M}오류`]])[1], [], "번호만 밀림");
  eq(go([["1", `가${M}오류`]], [["1", `고친 가${M}오류`]])[1], [], "세부 내용만 고침");
  eq(go([["1", `가${M}오류`], ["1", `가${M}오류`]], [["1", `가${M}오류`]])[1], ["1번"], "똑같은 두 줄이 한 줄로");
  eq(go([["", "[메모] 메모만"]], [["", "글"]])[1], ["번호 없는 줄"]);
  eq(go([["1", `가\r\n나${M}둘\r\n줄`]], [["1", `가\n나${M}둘\n줄`]])[1], [], "줄바꿈 모양만 다름");
}});

Deno.test({ name: "통째로 바꾸는 길(엑셀 · 가져오기 · 통째 저장): 다른 줄에 같은 메모 · 일부만 같은 메모가 있어도 없어질 메모는 묻고, 그대로인 문항에는 이어 붙임", ...opts, fn: async () => {
  const c = (await call({ action: "me", token: T.o })).json.centers.find((x: J) => x.workspace_id === "weiz");
  const old: [string, string][] = [["가\n[메모] 다시 보기", ""], ["나\n[메모] 오류", ""], ["다\n[메모] 다시 보기", ""]];
  const keep = [{ no: "1", content: "가\n[메모] 다시 보기" }, { no: "2", content: "나" }, { no: "3", content: "다" }];
  const lose = [{ no: "1", content: "가\n[메모] 다시 보기" }, { no: "2", content: "바뀐 나\n[메모] 오류 아님" }, { no: "3", content: "바뀐 다" }];
  const ways: [string, (questions: J[]) => Promise<{ status: number; json: J }>][] = [
    ["엑셀", (questions) => W("o", "anaUpload", { id: S.p, base: 0, force: true, questions })],
    ["통째 저장", async (questions) => W("o", "anaSave", k({ base: ok200(await W("o", "anaStamp", k())).ver, base_id: S.p, author: "", comment: "", memo: "", questions }))],
    ["가져오기", (questions) => W("o", "anaImport", { center_id: c.id, subject: "가상비고과목", groups: [{ school: "가상비고중", year: 2026, grade: 2, semester: 1, term: "중간", questions }] })],
  ];
  for (const [name, send] of ways) {
    await put(S.p, old);
    const no = await send(lose);
    eq([no.status, no.json.code], [409, "memo_lost"], `${name}: ${JSON.stringify(no.json)}`);
    for (const n of ["2번", "3번"]) ok(String(no.json.error).includes(n), `${name}: ${no.json.error}`);
    ok(!String(no.json.error).includes("1번"), `${name}: ${no.json.error}`);
    eq((await now(S.p)).map((x) => x[0]), old.map((x) => x[0]), `${name}: 묻는 동안 그대로`);
    ok200(await send(keep));
    eq((await now(S.p)).map((x) => x[0]), old.map((x) => x[0]), `${name}: 이어 붙임`);
  }
}});

Deno.test({ name: "기록 가져오기: 묶음 가운데 한 시험이라도 없어질 메모가 있으면 묶음 전체를 저장하지 않고(기록도 남기지 않음) 묻고, 그대로 하라면 저장", ...opts, fn: async () => {
  const c = (await call({ action: "me", token: T.o })).json.centers.find((x: J) => x.workspace_id === "weiz");
  const count = async () => [
    (await sql`select count(*)::int as n from exam_analysis.papers where school_id = ${S.sc}`)[0].n,
    (await sql`select count(*)::int as n from core.audit_log where action = '문항 분석 일괄 가져오기'`)[0].n,
    (await sql`select count(*)::int as n from exam_analysis.paper_log where paper_id = ${S.p} and kind = 'import'`)[0].n,
  ];
  const g = (grade: number, questions: J[]) => ({ school: "가상비고중", year: 2026, grade, semester: 1, term: "중간", questions });
  const imp = (more: J = {}) => W("o", "anaImport", { center_id: c.id, subject: "가상비고과목", groups: [g(3, [{ no: "1", content: "새 시험" }]), g(2, [{ no: "1", content: "바뀐 가" }])], ...more });
  await put(S.p, [["가\n[메모] 다시 보기", ""]]);
  const was = await count(), no = await imp();
  eq([no.status, no.json.code], [409, "memo_lost"], JSON.stringify(no.json));
  ok(String(no.json.error).includes("가상비고중 2학년 1학기 중간 1번"), no.json.error);
  eq((await now(S.p)).map((x) => x[0]), ["가\n[메모] 다시 보기"], "묻는 동안 그대로");
  eq(await count(), was, "앞 시험도 · 기록도 남지 않음");
  ok200(await imp({ memo_ok: true }));
  eq((await now(S.p)).map((x) => x[0]), ["바뀐 가"]);
  eq(await count(), was.map((n) => n + 1));
  await sql`delete from exam_analysis.papers where school_id = ${S.sc} and grade = 3`; // 이 시험이 만든 것만
}});

Deno.test({ name: "여러 칸 붙여넣기: 세부 내용을 덮어 없어질 메모는 저장하지 않고 묻고, 세부 내용이 그대로면 메모를 남김", ...opts, fn: async () => {
  await put(S.p, [["가\n[메모] 다시 보기", ""], ["나\n[메모] 오류", ""], ["다", ""]]);
  const all = async () => (await now(S.p)).map((x) => x[0]), was = await all();
  const q = ok200(await W("o", "anaSheet", k())).questions as J[];
  const paste = (vals: string[], more: J = {}) => W("o", "anaCells", { id: S.p, why: "paste", cells: vals.map((value, i) => ({ q_id: q[i].id, field: "content", value, from: q[i].content })), ...more });
  const no = await paste(["가", "바뀐 나", "바뀐 다"]);
  eq([no.status, no.json.code], [409, "memo_lost"], JSON.stringify(no.json));
  ok(String(no.json.error).startsWith("적어 둔 메모 1줄(2번)이"), no.json.error);
  eq(await all(), was, "묻는 동안 그대로");
  ok200(await paste(["가", "바뀐 나", "바뀐 다"], { memo_ok: true }));
  eq(await all(), ["가\n[메모] 다시 보기", "바뀐 나", "바뀐 다"]);
}});

Deno.test({ name: "두 번째 0054 앞에 옛 서버에서 적은 비고: 새 서버가 메모로 함께 읽고, 고칠 때 옮겨 적음 · 지운 메모는 되살아나지 않음 · 두 번째 0054 를 돌려도 같음", ...opts, fn: async () => {
  const moves = async () => (await sql`select note from exam_analysis.question_note_moves where paper_id = ${S.p} order by id`).map((m) => m.note);
  const sheet = async () => ok200(await W("o", "anaSheet", k()));
  const start = async () => {
    await sql`delete from exam_analysis.question_note_moves`;
    await put(S.p, [["세부", "메모"], ["둘째", ""], ["셋째", "3점"]]);
    await run(MIG);
    await sql`update exam_analysis.paper_questions set note = '틈 비고' where paper_id = ${S.p} and seq = 2`; // 옛 서버에서 새로 적음
  };
  await start();
  const s = await sheet();
  eq(s.questions.map((q: J) => [q.content, q.note]), [["세부\n[메모] 메모", ""], ["둘째\n[메모] 틈 비고", ""], ["셋째", ""]], "읽을 때 함께");
  eq((await now(S.p))[1], ["둘째", "틈 비고"], "읽기만으로는 쓰지 않음");
  eq(ok200(await W("o", "anaGet", k())).questions.map((q: J) => q.content), ["세부", "둘째", "셋째"], "리포트 응답에는 메모가 없음");
  // 통째로 바꾸면 묻는다
  const no = await W("o", "anaUpload", { id: S.p, base: s.ver, questions: [{ no: "1", content: "세부" }, { no: "2", content: "바뀐 둘째" }] });
  eq([no.status, no.json.code], [409, "memo_lost"]); ok(String(no.json.error).includes("(2번)"), no.json.error);
  // 다른 칸 하나를 고쳐도 옮겨 적히고, 두 번째 0054 는 건너뜀
  ok200(await W("o", "anaCell", { id: S.p, q_id: s.questions[1].id, field: "form", value: "서술형", from: "객관식" }));
  eq((await now(S.p)).map((x) => x[0]), ["세부\n[메모] 메모", "둘째\n[메모] 틈 비고", "셋째"]);
  eq(await moves(), ["메모", "틈 비고"]);
  // 메모를 지우면 다시 읽어도, 통째로 다시 저장해 줄 번호가 바뀌어도, 두 번째 0054 를 돌려도 돌아오지 않음
  ok200(await W("o", "anaCell", { id: S.p, q_id: s.questions[1].id, field: "content", value: "둘째", from: "둘째\n[메모] 틈 비고" }));
  const none = async (at: string) => eq((await sheet()).questions.map((q: J) => q.content), ["세부\n[메모] 메모", "둘째", "셋째"], at);
  await none("지운 뒤");
  const cur = await sheet();
  ok200(await W("o", "anaSave", k({ base: cur.ver, base_id: S.p, author: "가상", comment: "", memo: "", questions: cur.questions })));
  await none("통째 저장 뒤");
  await run(MIG);
  await none("두 번째 0054 뒤");
  // 두 번째 0054 를 바로 돌린 결과와 새 서버가 읽던 글이 같음
  await start();
  const read = (await sheet()).questions.map((q: J) => q.content);
  await run(MIG);
  eq((await now(S.p)).map((x) => x[0]), read);
}});

Deno.test({ name: "합치면 2,000자를 넘는 틈 비고: 읽을 때 자르지 않고 함께 보이고, 세부 내용을 줄여 저장하면 지운 메모가 되살아나지 않음(칸 하나 · 여러 칸)", ...opts, fn: async () => {
  const sheet = async () => ok200(await W("o", "anaSheet", k()));
  for (const way of ["anaCell", "anaCells"]) {
    await sql`delete from exam_analysis.question_note_moves`;
    await put(S.p, [[big, big2]]);
    const q = (await sheet()).questions[0], all = `${big}\n[메모] ${big2}`;
    eq(q.content, all, way);
    const cell = { q_id: q.id, field: "content", value: big, from: all };
    if (way === "anaCells") { const no = await W("o", way, { id: S.p, cells: [cell] }); eq([no.status, no.json.code], [409, "memo_lost"], "여러 칸은 없어질 메모를 먼저 물음"); }
    ok200(await W("o", way, way === "anaCell" ? { id: S.p, ...cell } : { id: S.p, cells: [cell], memo_ok: true }));
    eq((await sheet()).questions[0].content, big, `${way}: 지운 메모는 그대로 없음`);
    await run(MIG);
    eq(await now(S.p), [[big, big2]], `${way}: 0054 를 다시 돌려도 같음`);
  }
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
