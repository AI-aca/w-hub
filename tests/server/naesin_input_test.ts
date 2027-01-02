// 5-B 서버 시험: 성적 › 내신 › 성적 입력 — 줄 추가(명부 학생·학교·학년, 같은 학생이면 그 줄 돌려줌), 칸 저장(from 충돌·같은 값 다시 보내기·검사),
// 같은 칸 동시 저장은 한쪽만(줄 잠금), 다른 칸은 서로 안 지움, 붙여넣기(전부 아니면 없음·5,000칸·남이 바꾼 칸), 삭제·되살리기, 변경 기록·되돌리기(최근부터만),
// 변경 번호·바뀐 줄·함께 보는 중, 명부 찾기·새 학생(명부 입력 권한), 권한(열람·입력·센터 범위·다른 작업공간), 학생 탭 '내신' 구분에서 삭제 줄 빼기,
// 학교 센터·학교급 바꾸기 막기, 잠금 순서(쓰기 여럿 동시에 500 없음), 검수 L-2(학교 저장과 줄 넣기 경쟁)·L-3(같은 이름 새 학생 동시).
// 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

import { thisSchoolYear } from "../../supabase/functions/api/lib/naesin_calc.ts";
import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8092);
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
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const T: Record<string, string> = {};
const C: Record<string, number> = {};
const SC: Record<string, number> = {};
const S: Record<string, string> = {};
let E = 0, E2 = 0;
const year = thisSchoolYear();
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const rowsNow = async (id = E) => ok200(await W(T.owner, "naesinExamGet", { id })).rows as J[];
const rowOf = async (aid: number) => (await rowsNow()).find((r) => r.id === aid)!;
const revOf = async (id = E) => ok200(await W(T.vw, "naesinRev", { id })).rev as number;

Deno.test({ name: "준비: 영역 켜기·계정(열람·입력 둘·소라만 입력·입력+명부 입력·작업공간 B 입력)·과목·학교·학생·시험", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  await sql`update core.workspace_areas set ready = true where area in ('scores_naesin', 'analysis')`;
  const m = (area: string, role: string, ws = "weiz", cids: number[] | null = null) => ({ workspace_id: ws, area, role, center_ids: cids });
  const users: [string, J[]][] = [
    ["vw", [m("scores_naesin", "viewer")]], ["ed", [m("scores_naesin", "editor")]], ["ed2", [m("scores_naesin", "editor")]],
    ["sed", [m("scores_naesin", "editor", "weiz", [C["weiz:송도"]])]],
    ["edst", [m("scores_naesin", "editor"), m("students", "editor", "weiz", [C["weiz:송도"]])]],
    ["yed", [m("scores_naesin", "editor", "yonsei")]],
  ];
  for (const [u, ms] of users) {
    await login(`${u}@test.kr`, `선생${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`${u}@test.kr`, `선생${u}`);
  }
  for (const c of ["송도", "청라"]) ok200(await W(T.owner, "naesinSubjectSave", { center_id: C["weiz:" + c], name: "수학", layout: "basic" }));
  for (const [c, n, l] of [["송도", "소라중", "중"], ["송도", "소라고", "고"], ["청라", "다래중", "중"]]) {
    const [s] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C["weiz:" + c]}, ${n}, ${l}) returning id::int as id`;
    SC[n] = s.id;
  }
  for (const [n, c, sc] of [["가", "송도", "소라중"], ["나", "송도", "소라중"], ["다", "송도", "소라고"], ["라", "청라", "다래중"]]) {
    S[n] = ok200(await W(T.owner, "studentSave", { name: n, center_id: C["weiz:" + c], school_name: sc })).id;
  }
  E = ok200(await W(T.ed, "naesinExamEnsure", { center_id: C["weiz:송도"], school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  E2 = ok200(await W(T.ed, "naesinExamEnsure", { center_id: C["weiz:청라"], school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
}});

const add = (t: string, x: J = {}) => W(t, "naesinRowAdd", { id: E, school_id: SC.소라중, grade_at: "중2", student_id: S.가, ...x });

Deno.test({ name: "줄 추가: 입력만, 학교·학년·학생 검사, 센터 범위, 같은 학생이면 그 줄(합치기), 점수 검사", ...opts, fn: async () => {
  eq((await add(T.vw)).status, 403, "열람은 추가 못 함");
  eq((await add(T.yed)).status, 403, "작업공간 B 계정이 작업공간 A");
  eq((await add(T.ed, { student_id: "" })).status, 400, "학생 없음");
  eq((await add(T.ed, { school_id: SC.다래중 })).status, 400, "시험 센터가 아닌 학교");
  eq((await add(T.ed, { school_id: SC.소라고 })).status, 400, "고등학교에 중2");
  eq((await add(T.ed, { grade_at: "초6" })).status, 400, "학년 글자");
  eq((await add(T.ed, { score: "100.1" })).status, 400, "점수 100 초과");
  eq((await add(T.sed, { student_id: S.라 })).status, 403, "소라만 계정이 다래 학생");
  eq((await W(T.sed, "naesinRowAdd", { id: E2, school_id: SC.다래중, grade_at: "중1", student_id: S.라 })).status, 403, "소라만 계정이 다래 시험");
  const rev0 = await revOf();
  const a = ok200(await add(T.ed, { score: " 87 ", teacher_name: "김 선생" }));
  eq([a.row.name, a.row.score, a.row.teacher_name, a.row.status, a.row.by_name, a.rev], ["가", 87, "김선생", "정상", "선생ed", rev0 + 1], "점수 앞뒤 공백 지움·담당자 공백 지움·입력자 = 계정");
  const b = ok200(await add(T.ed2, { score: "50" }));
  eq([b.exists, b.row.id, b.row.score], [true, a.row.id, 87], "같은 학생·학교·학년이면 만들지 않고 그 줄(합치기 안내)");
  ok200(await add(T.ed, { student_id: S.나, score: "92.5" }));
  ok200(await add(T.ed, { student_id: S.다, school_id: SC.소라고, grade_at: "고1", detail_subject: "수학Ⅰ", achievement: "A" }));
  eq((await rowsNow()).map((r) => [r.school_name, r.grade_at, r.name, r.score]), [["소라고", "고1", "다", null], ["소라중", "중2", "가", 87], ["소라중", "중2", "나", 92.5]]);
}});

Deno.test({ name: "칸 저장: from 충돌이면 쓰지 않고 지금 값, 같은 값은 그대로, 검사, 학교 바꾸면 학년 학교급도, 같은 학생 줄 거절", ...opts, fn: async () => {
  const ga = (await rowsNow()).find((r) => r.name === "가")!;
  const cell = (t: string, field: string, value: unknown, from: unknown, aid = ga.id) => W(t, "naesinCell", { id: E, attempt_id: aid, field, value, from });
  eq((await cell(T.vw, "score", "90", 87)).status, 403, "열람은 저장 못 함");
  const r0 = await revOf();
  const s1 = ok200(await cell(T.ed, "score", "90", 87));
  eq([s1.row.score, s1.rev], [90, r0 + 1]);
  const c = ok200(await cell(T.ed2, "score", "95", 87));
  eq([c.conflict, c.row.score, await revOf()], [true, 90, r0 + 1], "남이 그사이 바꿈 → 쓰지 않음(덮지 않음)");
  const again = ok200(await cell(T.ed2, "score", "90", 87));
  eq([again.conflict, again.row.score, "rev" in again], [undefined, 90, false], "이미 그 값이면 성공(다시 보내기) · 올린 것이 없으면 변경 번호를 주지 않음");
  eq(await revOf(), r0 + 1, "같은 값은 변경 번호 그대로");
  eq((await cell(T.ed, "score", "99.95", 90)).status, 400, "소수 두 자리");
  eq((await cell(T.ed, "score", "1e2", 90)).status, 400, "지수");
  eq(ok200(await cell(T.ed, "score", "", 90)).row.score, null, "빈칸 = 점수 없음");
  eq((await cell(T.ed, "status", "결석", "정상")).status, 400, "상태 목록 밖");
  eq(ok200(await cell(T.ed, "status", "미응시", "")).row.status, "미응시", "빈 from 은 정상으로 봄");
  eq((await cell(T.ed, "field_x", "1", "")).status, 400, "없는 칸 이름");
  const sch = ok200(await cell(T.ed, "school_id", SC.소라고, SC.소라중));
  eq([sch.row.school_name, sch.row.grade_at], ["소라고", "고2"], "학교급이 바뀌면 학년 학교급도 따라감");
  eq((await cell(T.ed, "school_id", SC.다래중, SC.소라고)).status, 400, "다른 센터 학교");
  eq((await cell(T.ed, "grade_at", "중2", "고2")).status, 400, "고등학교에 중2");
  ok200(await cell(T.ed, "grade_at", "고1", "고2"));
  ok200(await cell(T.ed, "detail_subject", "수학Ⅰ", ""));
  const dup = await cell(T.ed, "student_id", S.다, S.가);
  eq([dup.status, dup.json.code], [409, "dup_row"], "같은 학교·학년·상세 과목에 같은 학생 줄이 생기면 거절");
  ok200(await cell(T.ed, "detail_subject", "수학Ⅱ", "수학Ⅰ"));
  eq(ok200(await cell(T.ed, "student_id", S.다, S.가)).row.name, "다", "상세 과목이 다르면 같은 학생 줄 둘 가능(원본 유일 키)");
  eq((await cell(T.ed, "student_id", S.라, S.다)).status, 200, "다래 학생도 전체 범위 계정은 고를 수 있음");
  eq((await W(T.sed, "naesinCell", { id: E, attempt_id: ga.id, field: "student_id", value: S.라, from: S.라 })).status, 200, "이미 그 값이면 범위 밖이어도 쓰지 않으므로 성공");
  eq((await W(T.sed, "naesinCell", { id: E, attempt_id: ga.id, field: "student_id", value: S.가, from: S.라 })).status, 200);
  eq((await W(T.sed, "naesinCell", { id: E2, attempt_id: ga.id, field: "memo", value: "x", from: "" })).status, 403, "소라만 계정이 다래 시험");
  eq((await W(T.ed, "naesinCell", { id: E2, attempt_id: ga.id, field: "memo", value: "x", from: "" })).status, 404, "다른 시험의 줄 번호");
  const inj = ["1", "'", " or ", "1=1"].join("");
  eq((await cell(T.ed, "school_id", inj, SC.소라고)).status, 400, "숫자 아닌 학교 번호");
  eq((await cell(T.ed, "student_id", inj, S.가)).status, 400, "학생 번호 모양 아님");
}});

Deno.test({ name: "동시 저장: 같은 칸은 한쪽만(20번), 다른 칸은 서로 안 지움, 쓰기 여럿 동시에 500 없음", ...opts, fn: async () => {
  const na = (await rowsNow()).find((r) => r.name === "나")!;
  let cur: number | null = 92.5;
  await race(["naesinCell"], {
    rounds: 20, ok: 2,
    setup: (i) => ({ i, from: cur }),
    calls: [60, 30].map((v, k) => ({ i, from }: { i: number; from: number | null }) => W(k ? T.ed2 : T.ed, "naesinCell", { id: E, attempt_id: na.id, field: "score", value: String(v + i), from })),
    check: async ([x, y], { i }) => {
      eq([!!x.json.conflict, !!y.json.conflict].filter((v) => !v).length, 1, "한쪽만 씀");
      cur = (await rowOf(na.id)).score;
      ok(cur === 60 + i || cur === 30 + i);
    },
  });
  const before = await rowOf(na.id);
  await race(["naesinCell"], { ok: 2, calls: [() => W(T.ed, "naesinCell", { id: E, attempt_id: na.id, field: "memo", value: "비고1", from: before.memo }),
    () => W(T.ed2, "naesinCell", { id: E, attempt_id: na.id, field: "teacher_name", value: "박", from: before.teacher_name })],
    check: ([a, b]) => eq([a.json.conflict, b.json.conflict], [undefined, undefined]) });
  const after = await rowOf(na.id);
  eq([after.memo, after.teacher_name, after.score], ["비고1", "박", before.score], "다른 칸은 둘 다 남음");
  const rows = await rowsNow();
  // 서버 오류 0(잠금 순서 하나) — 500 은 틀이 늘 막음
  await race(["naesinPaste", "naesinCell"], { calls: Array.from({ length: 6 }, (_, i) => [
    () => W(T.ed, "naesinPaste", { id: E, cells: rows.map((r) => ({ attempt_id: r.id, field: "memo", value: `p${i}`, from: r.memo })) }),
    () => W(T.ed2, "naesinCell", { id: E, attempt_id: rows[0].id, field: "rank_grade", value: String(i), from: "" }),
    () => W(T.vw, "naesinChanged", { id: E, since: new Date(Date.now() - 60000).toISOString() }),
  ]).flat() });
}});

Deno.test({ name: "붙여넣기: 전부 아니면 없음 — 틀린 칸·남이 바꾼 칸·삭제 줄·5,001칸·학교 칸이면 아무것도 안 넣음", ...opts, fn: async () => {
  await sql`update assess.attempts set memo = '' where assessment_id = ${E}`;
  const rows = await rowsNow();
  const cells = (v: (r: J, i: number) => string, f = "score", from = (r: J) => r.score) => rows.map((r, i) => ({ attempt_id: r.id, field: f, value: v(r, i), from: from(r) }));
  const snap = async () => JSON.stringify((await rowsNow()).map((r) => [r.score, r.memo, r.status]));
  const s0 = await snap(), r0 = await revOf();
  eq((await W(T.vw, "naesinPaste", { id: E, cells: cells(() => "80") })).status, 403, "열람");
  const bad = await W(T.ed, "naesinPaste", { id: E, cells: cells((_, i) => (i === 1 ? "101" : "80")) });
  eq([bad.status, bad.json.code], [400, "bad_value"]);
  const clash = await W(T.ed, "naesinPaste", { id: E, cells: cells(() => "80", "score", () => 1) });
  eq([clash.status, clash.json.code], [409, "cell_conflict"]);
  const big = Array.from({ length: 5001 }, () => ({ attempt_id: rows[0].id, field: "memo", value: "x", from: "" }));
  const tm = await W(T.ed, "naesinPaste", { id: E, cells: big });
  eq([tm.status, tm.json.code], [400, "too_many"]);
  eq((await W(T.ed, "naesinPaste", { id: E, cells: [{ attempt_id: rows[0].id, field: "school_id", value: SC.소라중, from: rows[0].school_id }] })).status, 400, "학교 칸");
  // 한도를 넘는 글은 자르지 않고 거절(틀84): 비고 500자 · 담당자 40자 — 칸 하나 · 붙여넣기 · 새 줄 모두
  const cellOf = (f: string, value: string) => W(T.ed, "naesinCell", { id: E, attempt_id: rows[0].id, field: f, value, from: rows[0][f] });
  for (const [f, max, what] of [["memo", 500, "비고는"], ["teacher_name", 40, "담당 선생님은"], ["detail_subject", 20, "상세 과목은"], ["achievement", 10, "성취도는"], ["rank_grade", 10, "등급은"]] as const) {
    const x = await cellOf(f, "가".repeat(max + 1));
    eq([x.status, String(x.json.error).startsWith(`${what} ${max}자까지입니다(지금 ${max + 1}자)`)], [400, true], `${f} ${max + 1}자`);
  }
  const lp = await W(T.ed, "naesinPaste", { id: E, cells: [...cells(() => "80"), { attempt_id: rows[0].id, field: "memo", value: "가".repeat(560), from: rows[0].memo }] });
  eq([lp.status, lp.json.code, String(lp.json.error).includes("비고(560자 — 500자까지)")], [400, "bad_value", true], "붙여넣기 전체를 거절");
  eq((await W(T.ed, "naesinRowAdd", { id: E, school_id: rows[0].school_id, grade_at: rows[0].grade_at, student_id: rows[0].student_id, memo: "가".repeat(501) })).status, 400, "새 줄");
  eq([await snap(), await revOf()], [s0, r0], "아무것도 안 바뀜");
  const okp = ok200(await W(T.ed, "naesinPaste", { id: E, cells: [...cells((_, i) => String(70 + i)), ...cells(() => "기타", "status", (r) => r.status)] }));
  eq([okp.changed, okp.rev], [rows.length * 2, r0 + 1], "바뀐 칸 수·변경 번호 한 번");
  eq(okp.rows.map((r: J) => [r.score, r.status]), rows.map((_, i) => [70 + i, "기타"]));
  const big5000 = Array.from({ length: 5000 }, (_, i) => ({ attempt_id: rows[i % rows.length].id, field: "memo", value: "m", from: "" }));
  eq(ok200(await W(T.ed, "naesinPaste", { id: E, cells: big5000 })).changed, rows.length, "5,000칸은 받음(같은 칸 겹침은 한 번)");
  const old = ok200(await W(T.ed, "naesinRowDelete", { id: E, attempt_id: rows[0].id, ver: rows[0].ver })); // 묻는 사이(붙여넣기로) 줄이 바뀜
  eq([old.conflict, old.row.id, old.row.memo, old.rev, (await rowsNow()).some((r) => r.id === rows[0].id)], [true, rows[0].id, "m", undefined, true], "내가 본 뒤 바뀐 줄은 삭제하지 않고 지금 줄을 돌려줌");
  const del = ok200(await W(T.ed, "naesinRowDelete", { id: E, attempt_id: rows[0].id, ver: old.row.ver }));
  ok(del.rev > r0);
  const dz = await W(T.ed, "naesinPaste", { id: E, cells: [{ attempt_id: rows[0].id, field: "memo", value: "z", from: "m" }] });
  eq([dz.status, dz.json.code], [409, "cell_conflict"], "삭제된 줄");
  ok200(await W(T.ed, "naesinRowRestore", { id: E, attempt_id: rows[0].id }));
}});

Deno.test({ name: "줄의 학생이 그사이 바뀌었으면: 칸 저장 · 붙여넣기가 바뀐 학생에게 넣지 않고 알림(kids = 화면이 보던 학생), 옛 화면(kids 없음)은 전과 같음", ...opts, fn: async () => {
  const r = (await rowsNow()).find((x) => x.student_id === S.나)!, r0 = await revOf();
  const cell = (field: string, value: unknown, from: unknown, more: J = {}) => W(T.ed2, "naesinCell", { id: E, attempt_id: r.id, field, value, from, ...more });
  ok200(await W(T.ed, "naesinCell", { id: E, attempt_id: r.id, field: "student_id", value: S.라, from: S.나 })); // 다른 분이 줄의 학생을 바꿈
  const c = ok200(await cell("score", "55", r.score, { kids: [S.나] }));
  eq([c.conflict, c.moved, c.row.student_id, c.row.score, c.rev, await revOf()], [true, true, S.라, r.score, r0 + 1, r0 + 1], "점수는 그대로인데 학생이 바뀜 → 넣지 않고 지금 줄");
  const p = await W(T.ed2, "naesinPaste", { id: E, cells: [{ attempt_id: r.id, field: "memo", value: "가상 비고", from: r.memo, kids: [S.나] }] });
  eq([p.status, p.json.code, (await rowsNow()).find((x) => x.id === r.id)!.memo], [409, "cell_conflict", r.memo], "붙여넣기도 아무것도 넣지 않음");
  const m = ok200(await cell("score", "56", r.score, { kids: [S.나, S.라] }));
  eq([m.conflict, m.row.score], [undefined, 56], "내가 바꾼 학생(함께 보냄)이면 들어감");
  eq(ok200(await cell("score", "57", 56)).row.score, 57, "옛 화면은 학생을 보내지 않음");
  eq(ok200(await cell("student_id", S.나, S.라, { kids: [S.가] })).row.student_id, S.나, "이름 칸은 고치기 전 값(from)으로만 봄");
  eq(ok200(await cell("score", r.score, 57, { kids: [S.나] })).row.score, r.score, "학생이 그대로면 들어감");
}});

Deno.test({ name: "삭제·되살리기·변경 기록·되돌리기(최근부터만), 바뀐 줄·함께 보는 중", ...opts, fn: async () => {
  const rows = await rowsNow();
  const t = rows[1];
  eq((await W(T.vw, "naesinRowDelete", { id: E, attempt_id: t.id })).status, 403);
  const since = new Date(Date.now() - 1000).toISOString();
  ok200(await W(T.ed, "naesinRowDelete", { id: E, attempt_id: t.id }));
  eq((await rowsNow()).some((r) => r.id === t.id), false, "삭제 줄은 목록에 없음");
  const ch = ok200(await W(T.vw, "naesinChanged", { id: E, since }));
  ok(ch.rows.some((r: J) => r.id === t.id && r.deleted), "바뀐 줄에 삭제 표시로 옴");
  const cc = ok200(await W(T.ed2, "naesinCell", { id: E, attempt_id: t.id, field: "memo", value: "x", from: t.memo }));
  eq([cc.conflict, cc.deleted], [true, true], "삭제된 줄 칸 저장 → 알림");
  const lg = ok200(await W(T.vw, "naesinLog", { id: E })).rows as J[];
  eq([lg[0].action, lg[0].attempt_id, lg[0].by_name, lg[0].deleted], ["delete", t.id, "선생ed", true], "열람도 기록을 봄");
  eq((await W(T.vw, "naesinUndo", { id: E, log_id: lg[0].id })).status, 403, "열람은 되돌리기 못 함");
  ok200(await W(T.ed, "naesinUndo", { id: E, log_id: lg[0].id }));
  eq((await rowsNow()).some((r) => r.id === t.id), true, "삭제 되돌리기 = 되살리기");
  // 칸: 바꾼 뒤 되돌리기, 더 나중 기록이 있으면 거절
  const s0 = (await rowOf(t.id)).score;
  ok200(await W(T.ed, "naesinCell", { id: E, attempt_id: t.id, field: "score", value: "11", from: s0 }));
  ok200(await W(T.ed, "naesinCell", { id: E, attempt_id: t.id, field: "score", value: "12", from: 11 }));
  const l2 = (ok200(await W(T.vw, "naesinLog", { id: E })).rows as J[]).filter((x) => x.attempt_id === t.id && x.field === "score");
  const old = await W(T.ed, "naesinUndo", { id: E, log_id: l2[1].id });
  eq([old.status, old.json.code], [409, "not_latest"], "최근 기록부터");
  ok200(await W(T.ed, "naesinUndo", { id: E, log_id: l2[0].id }));
  eq((await rowOf(t.id)).score, 11, "되돌림 12 → 11");
  const l3 = (ok200(await W(T.vw, "naesinLog", { id: E })).rows as J[])[0];
  eq([l3.action, l3.field, l3.before, l3.after], ["undo", "score", 12, 11]);
  ok200(await W(T.ed, "naesinUndo", { id: E, log_id: l3.id }));
  eq((await rowOf(t.id)).score, 12, "되돌린 것을 다시 되돌림");
  // 줄 추가 되돌리기 = 삭제
  const n = ok200(await add(T.ed, { student_id: S.가, grade_at: "중3" })).row;
  const la = (ok200(await W(T.vw, "naesinLog", { id: E })).rows as J[]).find((x) => x.attempt_id === n.id && x.action === "add")!;
  ok200(await W(T.ed, "naesinUndo", { id: E, log_id: la.id }));
  eq((await rowsNow()).some((r) => r.id === n.id), false, "추가 되돌리기 = 삭제");
  // 함께 보는 중
  ok200(await W(T.ed, "naesinPing", { id: E }));
  eq(ok200(await W(T.ed2, "naesinPing", { id: E })).viewers, ["선생ed"]);
  eq((await W(T.sed, "naesinPing", { id: E2 })).status, 403, "담당 센터 밖 시험");
  eq((await W(T.vw, "naesinChanged", { id: E, since: "x" })).status, 400);
}});

Deno.test({ name: "명부에서 이름 · 학교를 고침: 5초 확인(naesinRev)의 people 이 달라지고, 그 수를 보낸 화면에만 그 학생의 줄을 준다 · 안 보내는 옛 화면은 전과 같음(할 일 128번)", ...opts, fn: async () => {
  const get = async () => ok200(await W(T.vw, "naesinExamGet", { id: E })), rev = async () => ok200(await W(T.vw, "naesinRev", { id: E }));
  await sql`update assess.attempts set updated_at = now() - interval '30 days' + id * interval '1 minute' where assessment_id = ${E}`; // 줄마다 1분씩 벌려, 기준 시각(30초 겹침)에는 마지막 한 줄만 걸린다
  await sql`update people.students set updated_at = now() - interval '60 days' where id in (select student_id from assess.attempts where assessment_id = ${E})`;
  const f0 = await get(), r0 = await rev(), t = (f0.rows as J[]).find((r) => r.student_id === S.가)!, since = (f0.rows as J[]).map((r) => r.updated_at).sort().at(-1);
  eq(typeof f0.people, "number"); eq(r0.people, f0.people, "그대로면 같은 수");
  const st = ok200(await W(T.owner, "studentGet", { id: S.가 })).student, save = async (v: J) => { const now = ok200(await W(T.owner, "studentGet", { id: S.가 })).student; ok200(await W(T.owner, "studentSave", { ...now, ...v })); };
  await save({ name: "가상바뀜", school_name: "가상새중" });
  const r1 = await rev(); eq(r1.rev, r0.rev, "시험의 변경 번호는 그대로"); ok(r1.people !== r0.people, "명부를 고친 것을 앎");
  const ask = async (more: J) => ok200(await W(T.vw, "naesinChanged", { id: E, since, ...more })), c = await ask({ people: f0.people }), mine = (c.rows as J[]).filter((r) => r.student_id === S.가);
  eq([c.people, c.rev], [r1.people, r0.rev]); ok(mine.length > 0, "그 학생의 줄"); eq(mine.every((r) => r.name === "가상바뀜"), true);
  const m = mine.find((r) => r.id === t.id)!; eq([m.ver, m.score, m.school_name], [t.ver, t.score, t.school_name], "점수 · 줄의 학교(그때 학교) · 판은 그대로");
  eq((c.rows as J[]).every((r) => r.student_id === S.가 || r.updated_at === since), true, "다른 학생의 줄은 전처럼 기준 시각에 걸친 것만");
  eq(c.same !== undefined, true, "구별 글도 함께");
  eq((await ask({ people: c.people })).rows.length, (await ask({})).rows.length, "같은 수를 보내면 더 주지 않음"); eq((await ask({})).rows.some((r: J) => r.student_id === S.가 && !r.deleted && r.updated_at !== since), false, "people 을 안 보내는 옛 화면은 전과 같음");
  await save({ name: st.name, school_name: st.school_name });
}});

Deno.test({ name: "명부 찾기·새 학생: 범위·같은 센터 먼저, 새 학생은 내신 입력 권한, 같은 이름은 빈 번호 권함, 중학생 입학연도", ...opts, fn: async () => {
  eq((await W(T.vw, "naesinStudents", { id: E, q: "가" })).status, 403, "열람은 이름 칸 못 씀");
  eq(ok200(await W(T.ed, "naesinStudents", { id: E, q: "라" })).rows.map((r: J) => r.center), ["청라"], "전체 범위");
  eq(ok200(await W(T.sed, "naesinStudents", { id: E, q: "라" })).rows, [], "소라만 계정에는 다래 학생 안 보임");
  const g = ok200(await W(T.ed, "naesinStudents", { id: E, q: "가", school_id: SC.소라중 })).rows;
  eq([g[0].name, g[0].center, !!g[0].in_exam], ["가", "송도", true], "이 시험에 이미 있으면 표시");
  const nb = { id: E, name: "마", school_id: SC.소라중, grade_at: "중2" };
  eq(ok200(await W(T.ed, "naesinStudentAdd", { ...nb, name: "마내신" })).student.name, "마내신", "내신 입력 권한만으로 만듦(원장님 결정 2026-12-28)");
  const ln = await W(T.ed, "naesinStudentAdd", { ...nb, name: "가".repeat(41) });
  eq([ln.status, String(ln.json.error).startsWith("이름은 40자까지입니다(지금 41자)")], [400, true], "긴 이름을 잘라 다른 이름으로 만들지 않음");
  eq((await W(T.vw, "naesinStudentAdd", nb)).status, 403, "열람은 만들지 못함");
  eq((await W(T.sed, "naesinStudentAdd", { ...nb, id: E2, school_id: SC.다래중 })).status, 403, "소라만 맡았는데 다래 시험");
  const s = ok200(await W(T.edst, "naesinStudentAdd", nb)).student;
  eq([s.name, s.name_no], ["마", 0]);
  const [st] = await sql`select center_id::int as c, school_name, entry_year from people.students where id = ${s.id}`;
  eq([st.c, st.school_name, st.entry_year], [C["weiz:송도"], "소라중", year - 1], "중2 → 중1 입학 학년도");
  // 감사 기록 '학생 등록'에는 학생 번호만 — 이름은 남기지 않음(품질 고치기 2차, 5-B C3)
  const [lg] = await sql`select detail from core.audit_log where action = '학생 등록' and detail->>'id' = ${s.id}`;
  eq(lg.detail, { id: s.id, from: "내신 성적 입력" }, "감사 기록에 이름 없음");
  ok(!JSON.stringify(lg.detail).includes("마"), "감사 기록 글자에 학생 이름이 없음");
  const d = await W(T.edst, "naesinStudentAdd", nb);
  eq([d.status, d.json.code], [409, "same_name"]);
  ok(String(d.json.error).includes("번호 2"), "빈 번호 2 를 권함");
  eq(ok200(await W(T.edst, "naesinStudentAdd", { ...nb, name: "마2" })).student.name_no, 2, "이름 뒤 숫자 = 번호(원본 C-10)");
  const hi = ok200(await W(T.edst, "naesinStudentAdd", { ...nb, name: "바", school_id: SC.소라고, grade_at: "고1" })).student;
  eq((await sql`select entry_year from people.students where id = ${hi.id}`)[0].entry_year, null, "고등학생 입학연도는 비움(Q-08 ④)");
}});

Deno.test({ name: "명부 이름에 숫자가 든 학생: 이름을 끝까지 적어도 찾고, 같은 학생을 새로 만들지 않는다(항목 117 A06)", ...opts, fn: async () => {
  const [st] = await sql`insert into people.students (workspace_id, name, name_no, center_id, school_name)
    values ('weiz', '가상숫자13', 0, (select center_id from people.students where id = ${S.가}), (select name from org.schools where id = ${SC.소라중})) returning id::text as id`;
  for (const q of ["가상숫자13", "가상숫자1", "가상숫자 13"]) {
    eq(ok200(await W(T.ed, "naesinStudents", { id: E, q })).rows.map((r: J) => r.id), [st.id], `'${q}' 로 찾음`);
  }
  const nb = { id: E, school_id: SC.소라중, grade_at: "중2" };
  const d = await W(T.edst, "naesinStudentAdd", { ...nb, name: "가상숫자13" });
  eq([d.status, d.json.code], [409, "same_name"], "이름 글자 그대로인 학생이 있으면 만들지 않음");
  const n = await sql`select count(*)::int as n from people.students where workspace_id = 'weiz' and name like '가상숫자%'`;
  eq(n[0].n, 1, "같은 학생이 둘이 되지 않음");
  // 번호 규칙(원본 C-10)은 그대로: '가상번호' 학생이 있을 때 '가상번호2' 는 번호 2 로 만든다
  ok200(await W(T.edst, "naesinStudentAdd", { ...nb, name: "가상번호" }));
  eq(ok200(await W(T.edst, "naesinStudentAdd", { ...nb, name: "가상번호2" })).student.name_no, 2);
  eq(ok200(await W(T.ed, "naesinStudents", { id: E, q: "가상번호2" })).rows.map((r: J) => [r.name, r.name_no]), [["가상번호", 2]], "번호로 찾기도 그대로");
}});

Deno.test({ name: "학생 탭 '내신' 구분은 삭제 줄을 뺌, 내신 줄 있는 학교는 센터·학교급 못 바꿈(이름은 됨)", ...opts, fn: async () => {
  const counts = async () => ok200(await W(T.owner, "studentList", { track: "naesin" })).rows.map((r: J) => r.name).sort();
  const before = await counts();
  ok(before.includes("나"));
  const na = (await rowsNow()).find((r) => r.name === "나")!;
  ok200(await W(T.ed, "naesinRowDelete", { id: E, attempt_id: na.id }));
  eq((await counts()).includes("나"), false, "삭제 줄만 있는 학생은 내신 구분에서 빠짐");
  ok200(await W(T.ed, "naesinRowRestore", { id: E, attempt_id: na.id }));
  eq((await counts()).includes("나"), true);
  const save = (x: J) => W(T.owner, "schoolSave", { id: SC.소라중, name: "소라중", level: "중", center_id: C["weiz:송도"], sort: 0, active: true, ...x });
  const r = await save({ center_id: C["weiz:청라"] });
  eq([r.status, r.json.code], [409, "conflict"], "센터 바꾸기");
  eq((await save({ level: "고" })).status, 409, "학교급 바꾸기");
  ok200(await save({ name: "소라중학교" }));
  eq((await rowsNow()).some((x) => x.school_name === "소라중학교"), true, "이름은 바뀌고 줄은 학교 번호로 이어짐(F-06)");
  const [nc] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C["weiz:송도"]}, '빈학교', '중') returning id::int as id`;
  ok200(await W(T.owner, "schoolSave", { id: nc.id, name: "빈학교", level: "중", center_id: C["weiz:청라"], sort: 0, active: true }));
}});

Deno.test({ name: "검수 L-2: 학교 저장과 줄 넣기가 겹쳐도 센터가 다른 줄이 남지 않음(학교 줄 잠금 순서)", ...opts, fn: async () => {
  const mk = async (n: string) => (await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C["weiz:송도"]}, ${n}, '중') returning id::int as id`)[0].id as number;
  const mismatch = async () => (await sql`select count(*)::int as n from assess.attempts a join org.schools s on s.id = a.school_id where a.kind = 'naesin' and s.center_id is distinct from a.center_id`)[0].n;
  // ① 학교 저장이 학교 줄을 잡고 센터를 바꾸는 중에 줄 넣기 → 기다렸다가 '이 센터의 학교가 아님'으로 거절(잠금이 없으면 먼저 들어가 센터가 다른 줄이 남음)
  const sc = await mk("경쟁중");
  let pending: Promise<{ status: number; json: J }> | null = null;
  await sql.begin(async (t) => {
    await t`select 1 from org.schools where id = ${sc} for update`;
    pending = add(T.ed, { school_id: sc, grade_at: "중1", student_id: S.나 });
    const raced = await Promise.race([pending.then(() => "done"), new Promise((ok) => setTimeout(() => ok("waiting"), 800))]);
    eq(raced, "waiting", "줄 넣기가 학교 줄 잠금을 기다림");
    await t`update org.schools set center_id = ${C["weiz:청라"]} where id = ${sc}`;
  });
  const r = await pending!;
  eq(r.status, 400, JSON.stringify(r.json));
  eq(await mismatch(), 0);
  // ② 동시에 10번(학교 센터 바꾸기 + 그 학교로 줄 넣기): 서버 오류 0, 센터가 다른 줄 0
  const cB = await centerOf(SC.다래중);
  await race(["schoolSave", "naesinRowAdd"], {
    rounds: 10, ok: 1, // 둘 다 성공하면 안 됨
    setup: async (i) => ({ i, s2: await mk(`경쟁${i}중`) }),
    calls: [({ i, s2 }) => W(T.owner, "schoolSave", { id: s2, name: `경쟁${i}중`, level: "중", center_id: cB, sort: 0, active: true }),
      ({ s2 }) => add(T.ed, { school_id: s2, grade_at: "중1", student_id: S.나 })],
    check: ([a, b]) => ok([200, 409].includes(a.status) && [200, 400].includes(b.status)),
  });
  eq(await mismatch(), 0, "센터가 다른 내신 줄 0");
}});

Deno.test({ name: "검수 L-3: 같은 이름 새 학생을 동시에 만들면 하나만 성공·나머지 409(500 없음)", ...opts, fn: async () => {
  const nb = { id: E, name: "동시학생", school_id: SC.소라중, grade_at: "중2" };
  await race(["naesinStudentAdd"], { statuses: [200, ...Array(9).fill(409)], calls: same(10, () => W(T.edst, "naesinStudentAdd", nb)),
    check: (res) => ok(res.filter((r) => r.status === 409).every((r) => r.json.code === "same_name")) });
  // 다른 길(학생 탭)로 같은 학생이 그사이 생겨 명부 유일 색인에 걸려도 500 대신 409
  let pending: Promise<{ status: number; json: J }> | null = null;
  await sql.begin(async (t) => {
    await t`insert into people.students (workspace_id, name, name_no, center_id, school_name) values ('weiz', '그사이', 0, ${C["weiz:송도"]}, (select name from org.schools where id = ${SC.소라중}))`;
    pending = W(T.edst, "naesinStudentAdd", { ...nb, name: "그사이" });
    await new Promise((ok) => setTimeout(ok, 500)); // 같은 줄을 넣으려다 유일 색인에서 기다림
  });
  const r = await pending!;
  eq([r.status, r.json.code], [409, "same_name"], JSON.stringify(r.json));
}});

// 센터 번호는 가상 학교 줄에서 읽는다(시험 글에 센터 이름 열쇠를 새로 늘리지 않음, 검수 PR #96 낮음-3)
const centerOf = async (school: number) => (await sql`select center_id::int as c from org.schools where id = ${school}`)[0].c as number;

// 동시 저장 시험 틀(race.ts)로 [내신] 저장 동작마다: 같은 줄을 같은 순간에 두 사람이 → 줄·기록이 하나씩만, 500·멈춤 0.
// 새 시험(같은 학년도 기말)에서만. 회마다 줄 잠금(lockRow) 한 번이라 결과가 정해져 있다(확률에 기대지 않음).
Deno.test({ name: "동시 저장(틀): 줄 넣기·삭제·되살리기·되살리기↔같은 학생 줄 넣기·되돌리기·과목 만들기·옮기기·함께 보는 중", ...opts, fn: async () => {
  const cA = await centerOf(SC.소라중), cB = await centerOf(SC.다래중);
  const X = ok200(await W(T.ed, "naesinExamEnsure", { center_id: cA, school_year: year, semester: 1, period: "기말", subject: "수학" })).id as number;
  const rows = async () => ok200(await W(T.owner, "naesinExamGet", { id: X })).rows as J[];
  const logOf = async (aid: number, action: string) => (ok200(await W(T.vw, "naesinLog", { id: X })).rows as J[]).filter((l) => l.attempt_id === aid && l.action === action).length;
  const put = (t: string) => W(t, "naesinRowAdd", { id: X, school_id: SC.소라중, grade_at: "중2", student_id: S.나 });
  // 같은 학생 줄 넣기 둘 → 줄 하나(다른 쪽은 exists)
  await race(["naesinRowAdd"], { ok: 2, calls: [T.ed, T.ed2].map((t) => () => put(t)),
    check: async (rs) => { eq((await rows()).filter((r) => r.student_id === S.나).length, 1, "줄 하나"); eq(rs.filter((r) => r.json.exists).length, 1); } });
  const aid = (await rows()).find((r) => r.student_id === S.나)!.id as number;
  // 같은 줄 삭제 둘·되살리기 둘 → 둘 다 성공, 기록은 한 줄씩
  let n0 = await logOf(aid, "delete");
  await race(["naesinRowDelete"], { ok: 2, calls: [T.ed, T.ed2].map((t) => () => W(t, "naesinRowDelete", { id: X, attempt_id: aid })), check: async () => eq(await logOf(aid, "delete"), n0 + 1, "삭제 기록 한 줄") });
  n0 = await logOf(aid, "restore");
  await race(["naesinRowRestore"], { ok: 2, calls: [T.ed, T.ed2].map((t) => () => W(t, "naesinRowRestore", { id: X, attempt_id: aid })), check: async () => eq(await logOf(aid, "restore"), n0 + 1, "되살리기 기록 한 줄") });
  // 되살리기 ↔ 같은 학생 새 줄: 어느 쪽이 먼저든 살아 있는 줄 하나
  await race(["naesinRowRestore", "naesinRowAdd"], { rounds: 4,
    setup: async () => { ok200(await W(T.ed, "naesinRowDelete", { id: X, attempt_id: aid })); },
    calls: [() => W(T.ed, "naesinRowRestore", { id: X, attempt_id: aid }), () => put(T.ed2)],
    check: async () => {
      const live = (await rows()).filter((r) => r.student_id === S.나);
      eq(live.length, 1, "살아 있는 줄 하나");
      if (live[0].id !== aid) { ok200(await W(T.ed, "naesinRowDelete", { id: X, attempt_id: live[0].id })); ok200(await W(T.ed, "naesinRowRestore", { id: X, attempt_id: aid })); }
    } });
  // 되돌리기 둘(같은 기록) → 하나만 되돌림
  await race(["naesinUndo"], { rounds: 3, ok: 1,
    setup: async (i) => {
      const s0 = (await rows()).find((r) => r.id === aid)!.score;
      ok200(await W(T.ed, "naesinCell", { id: X, attempt_id: aid, field: "score", value: String(50 + i), from: s0 }));
      return { s0, log: (ok200(await W(T.vw, "naesinLog", { id: X })).rows as J[])[0].id as number };
    },
    calls: [T.ed, T.ed2].map((t) => ({ log }: { log: number }) => W(t, "naesinUndo", { id: X, log_id: log })),
    check: async (_, { s0 }) => eq((await rows()).find((r) => r.id === aid)!.score, s0, "한 번만 되돌림(앞 값)") });
  // 과목 만들기: 같은 이름 둘 → 하나 200, 하나 409 / 옮기기: 서로 반대로 → 과목이 겹치거나 빠지지 않음
  const subs = async () => (await sql`select id::int as id from exam_analysis.subjects where center_id = ${cB} order by sort, name`).map((r) => r.id as number);
  await race(["naesinSubjectSave"], { rounds: 3, statuses: [200, 409],
    calls: [1, 2].map(() => () => W(T.owner, "naesinSubjectSave", { center_id: cB, name: "가상과목", layout: "basic" })),
    setup: async () => { await sql`delete from exam_analysis.subjects where center_id = ${cB} and name = '가상과목'`; } });
  ok200(await W(T.owner, "naesinSubjectSave", { center_id: cB, name: "가상둘", layout: "basic" }));
  const s1 = await subs();
  await race(["naesinSubjectMove"], { rounds: 4, ok: [1, 2],
    calls: [["down", s1[1]], ["up", s1[0]]].map(([dir, over], k) => () => W(T.owner, "naesinSubjectMove", { center_id: cB, id: s1[k ? 1 : 0], dir, over })),
    check: async () => eq((await subs()).sort(), [...s1].sort(), "과목이 겹치거나 빠지지 않음") });
  // 함께 보는 중: 둘이 같은 순간에 → 둘 다 성공, 서로 보임
  await race(["naesinPing"], { ok: 2, calls: [T.ed, T.ed2].map((t) => () => W(t, "naesinPing", { id: X })) });
  eq((ok200(await W(T.ed, "naesinPing", { id: X })).viewers as string[]).includes("선생ed2"), true);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
