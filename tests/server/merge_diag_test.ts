// 관리 › 같은 학생 확인 › 온라인 진단 서버 시험 — mergeDiagFind · mergeList(source diag) · mergeDiagLink · mergeDecide · mergeUndo. 가상 자료만(이름·학교 모두 지어낸 것).
//   후보 찾기(명부에 같은 이름이 있는 응시만 · 다시 눌러도 겹치지 않음) · 까닭(한 명 · 1·2월 응시 · 여럿 · 학년 다름 · 보관한 학생) · 한 번에 잇기(바뀐 건은 빼고 개수로) ·
//   건마다 되돌리기 · 이름·학년 글자 보존 · 재응시 · 다른 사람 뒤 새 응시 · 권한 · 학생 화면 탭 · 같은 순간.
//   묶음 가운데 응시를 골라 잇기(이름 · 학년이 같은 두 학생) · 이은 응시의 이름을 다른 사람으로 고칠 때 이음을 풀지 묻기.
// 로컬 Postgres(db_reset 후), 주소는 SUPABASE_DB_URL.
import "../local/guard_first.ts"; // 맨 앞: 시험 DB 지킴이
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { race, same, watch } from "./race.ts";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";
import { entriesOf } from "../../supabase/functions/api/lib/merge_diag.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8097);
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
const WS = "yonsei";
const T: Record<string, string> = {}, S: Record<string, string> = {}, A: Record<string, number> = {}, P: number[] = [];
const O = (action: string, b: J = {}) => call({ action, token: T.owner, ws: WS, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const list = async (done = false) => ok200(await O("mergeList", { source: "diag", done })).items as J[];
const item = async (name: string, done = false) => (await list(done)).filter((x) => x.name === name);
const att = async (k: string) => (await sql`select student_id::text as sid, taker_name as n, grade_at as g, ver from assess.attempts where id = ${A[k]}`)[0];
const sid = async (k: string) => (await att(k)).sid as string | null;
const add = async (k: string, paper: number, name: string, grade: string | null, date: string | null, status = "submitted") => {
  A[k] = (await sql`insert into assess.attempts (assessment_id, taker_name, grade_at, test_date, status, source, total_score, max_score, class_name, grade_status)
    values (${P[paper]}, ${name}, ${grade}, ${date}, ${status}, 'legacy', 70, 100, '가상반', 'confirmed') returning id::int as id`)[0].id;
};
const stu = async (k: string, name: string, entry: number | null, no = 0) => {
  S[k] = (await sql`insert into people.students (workspace_id, name, name_no, center_id, school_name, entry_year, created_by, updated_by)
    values (${WS}, ${name}, ${no}, (select id from org.centers where workspace_id = ${WS} and kind = 'current' order by sort, id limit 1), '가상중', ${entry}, 'test', 'test') returning id::text as id`)[0].id;
};

Deno.test({ name: "학년 해: 3월부터 그 해 · 1·2월은 두 해 모두 · 초등 · 모르면 없음", fn: () => {
  eq([entriesOf("2025-03-02", "중2"), entriesOf("2025-12-31", "초5"), entriesOf("2025-06-01", "초6"), entriesOf("2025-06-01", "고1")], [[2024], [2027], [2026], [2022]]);
  eq([entriesOf("2025-02-28", "중1"), entriesOf("2025-01-02", "중 1학년")], [[2024, 2025], [2024, 2025]]);
  eq([entriesOf("", "중1"), entriesOf("2025-05-05", ""), entriesOf("2025-05-05", "성인")], [[], [], []]);
}});

Deno.test({ name: "준비: 가상 시험지 둘 · 응시 · 명부 학생", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr", "원장");
  for (const n of ["가상 진단 하나", "가상 진단 둘"]) {
    const [a] = await sql`insert into assess.assessments (workspace_id, kind, school_year) values (${WS}, 'diag', 2025) returning id::int as id`;
    await sql`insert into bank.papers (workspace_id, assessment_id, name) values (${WS}, ${a.id}, ${n})`;
    P.push(a.id);
  }
  // 가온: 같은 학생이 두 해 · 재응시까지 세 번(2025 중1 두 번 = 2026 중2 한 번) · 나래: 1월 응시 · 다온: 같은 이름·학년 학생 둘 · 라온: 학년 다름 · 마루: 명부에 없음
  await add("ga1", 0, "가온", "중1", "2025-05-01"); await add("ga2", 0, "가온", "중1", "2025-09-01"); await add("ga3", 1, "가 온", "중2", "2026-05-01");
  await add("na", 0, "나래", "중1", "2026-01-10"); await add("da", 0, "다온", "중1", "2025-05-01"); await add("ra", 0, "라온", "중3", "2025-05-01");
  await add("ma", 0, "마루", "중1", "2025-05-01"); await add("ba", 0, "바다", "중1", "2025-05-01"); await add("sa", 0, "사랑", null, "2025-05-01");
  await add("ing", 0, "가온", "중1", "2025-05-02", "in_progress"); await add("del", 0, "가온", "중1", "2025-05-03");
  await sql`update assess.attempts set deleted_at = now() where id = ${A.del}`;
  await stu("ga", "가온", 2025); await stu("na", "나래", 2025); await stu("da1", "다온", 2025); await stu("da2", "다온", 2025, 1); await stu("ra", "라온", 2025);
  await stu("ba", "바다", 2025); await stu("ba2", "바다", 2025, 1); await stu("sa", "사랑", 2025); await stu("xx", "하늘", 2025);
  await sql`update people.students set status = 'archived' where id = ${S.ba2}::uuid`;
}});

Deno.test({ name: "후보 찾기: 명부에 같은 이름이 있는 묶음만 · 다시 눌러도 그대로 · 까닭과 한 번에 잇기 대상", ...opts, fn: async () => {
  eq((await list()).length, 0, "누르기 전에는 비어 있음");
  eq(ok200(await O("mergeDiagFind")), { ok: true, added: 6, removed: 0 });
  eq(ok200(await O("mergeDiagFind")), { ok: true, added: 0, removed: 0 });
  const r = ok200(await O("mergeList", { source: "diag" })), by: Record<string, J> = Object.fromEntries((r.items as J[]).map((x) => [x.name, x]));
  eq(r.counts.diag, { open: 6, done: 0 });
  eq(Object.fromEntries(Object.entries(by).map(([k, x]) => [k, [x.code, x.bulk_to, x.unsure, x.rec, x.exams]])), {
    가온: ["d_one", S.ga, false, "same", 3], 나래: ["d_season", S.na, true, "", 1], 다온: ["d_multi", "", false, "", 1],
    라온: ["d_grade", "", false, "", 1], 바다: ["d_arch", "", false, "", 1], 사랑: ["d_nograde", "", false, "", 1],
  });
  eq(by["가온"].tests.map((t: J) => [t.title, t.date, t.grade]), [["가상 진단 둘", "2026-05-01", "중2"], ["가상 진단 하나", "2025-09-01", "중1"], ["가상 진단 하나", "2025-05-01", "중1"]]);
  ok(!("rows" in by["가온"]) && !("attempts" in by["가온"]), "줄 번호는 화면에 내지 않음");
  eq(by["바다"].cands.map((c: J) => c.id), [S.ba], "보관한 학생은 후보로 내지 않음");
  eq((await Promise.all(["ga1", "na", "da", "ra"].map(sid))), [null, null, null, null], "찾기만으로는 아무것도 잇지 않음");
  eq(ok200(await call({ action: "mergeList", token: T.owner, ws: "weiz" })).counts.diag, undefined, "온라인 진단이 없는 작업공간에는 숫자가 없음");
  eq((await call({ action: "mergeDiagFind", token: T.owner, ws: "weiz" })).status, 400);
}});

Deno.test({ name: "막음: 원장 아닌 계정 · 빈 고르기 · 같은 건 두 번 · 후보 밖 학생", ...opts, fn: async () => {
  T.t = await login("md-t@test.kr", "가상선생");
  ok200(await O("userSave", { email: "md-t@test.kr", status: "approved", memberships: [{ workspace_id: WS, area: "scores_diag", role: "admin", center_ids: null }, { workspace_id: WS, area: "students", role: "admin", center_ids: null }] }));
  T.t = await login("md-t@test.kr", "가상선생");
  const [ga] = await item("가온");
  for (const [a, b] of [["mergeDiagFind", {}], ["mergeDiagLink", { picks: [{ id: ga.id, to: S.ga }] }], ["mergeUndo", { id: ga.id }]] as const) eq((await call({ action: a, token: T.t, ws: WS, ...b })).status, 403, a);
  for (const picks of [[], [{ id: ga.id }], [{ id: ga.id, to: S.ga }, { id: ga.id, to: S.ga }], "x"]) eq((await O("mergeDiagLink", { picks })).status, 400, JSON.stringify(picks));
  eq((await O("mergeDecide", { id: ga.id, kind: "same", to: S.xx })).status, 409);
  eq((await O("mergeUndo", { id: ga.id })).status, 409, "고르기 전에는 되돌릴 것이 없음");
}});

Deno.test({ name: "한 번에 잇기: 고른 건만 · 다른 학생이 된 건은 빼고 개수로 · 이름·학년 글자는 그대로 · 건마다 되돌리기", ...opts, fn: async () => {
  const [ga] = await item("가온"), [na] = await item("나래"), [da] = await item("다온");
  // 다온은 '한 명뿐'이 아니라 화면이 보내도 잇지 않는다
  eq(ok200(await O("mergeDiagLink", { picks: [{ id: ga.id, to: S.ga }, { id: na.id, to: S.na }, { id: da.id, to: S.da1 }] })), { ok: true, linked: 2, rows: 4, skipped: 1 });
  eq(await Promise.all(["ga1", "ga2", "ga3", "na", "da", "ing", "del"].map(sid)), [S.ga, S.ga, S.ga, S.na, null, null, null], "응시 중·삭제한 응시는 잇지 않음");
  const g3 = await att("ga3");
  eq([g3.n, g3.g, g3.ver], ["가 온", "중2", 2], "이름·학년 글자 보존");
  const [d] = await item("가온", true);
  eq([d.decision.kind, d.decision.to, d.decision.rows, d.exams, d.bulk_to], ["same", S.ga, 3, 3, ""]);
  const [l] = await sql`select detail from core.audit_log where action = '같은 학생 한 번에 잇기' order by id desc limit 1`;
  eq([l.detail.queues.length, l.detail.rows, l.detail.skipped], [2, 4, 1]);
  // 한 건만 되돌리면 다른 건은 그대로
  eq(ok200(await O("mergeUndo", { id: ga.id })).moved, 3);
  eq(await Promise.all(["ga1", "ga3", "na"].map(sid)), [null, null, S.na]);
  eq((await item("가온")).map((x) => [x.id, x.bulk_to]), [[ga.id, S.ga]], "다시 남은 것으로");
  // 보던 사이 명부가 바뀌면(같은 이름·학년 학생이 하나 더) 잇지 않는다
  await stu("ga2", "가온", 2025, 1);
  eq(ok200(await O("mergeDiagLink", { picks: [{ id: ga.id, to: S.ga }] })), { ok: true, linked: 0, rows: 0, skipped: 1 });
  eq(await sid("ga1"), null);
  await sql`delete from people.students where id = ${S.ga2}::uuid`;
}});

Deno.test({ name: "하나씩: 잇기 · 다른 사람(새 학생을 만들지 않음) · 나중에 · 그 뒤 새 응시는 다시 후보로 · 되돌리면 한 건으로", ...opts, fn: async () => {
  const n0 = (await sql`select count(*)::int as n from people.students`)[0].n;
  const [da] = await item("다온"), [ra] = await item("라온"), [ba] = await item("바다");
  eq(ok200(await O("mergeDecide", { id: da.id, kind: "same", to: S.da2 })).moved, 1);
  eq(await sid("da"), S.da2);
  ok200(await O("mergeDecide", { id: ba.id, kind: "later" }));
  eq((await list()).at(-1)!.name, "바다");
  eq(ok200(await O("mergeDecide", { id: ra.id, kind: "separate" })), { ok: true, moved: 0, created: false, archived: false, kept: [] });
  eq([await sid("ra"), (await sql`select count(*)::int as n from people.students`)[0].n], [null, n0]);
  eq(ok200(await O("mergeDiagFind")).added, 0, "다른 사람으로 둔 응시는 다시 묻지 않음");
  await add("ra2", 1, "라온", "중3", "2025-10-01");
  eq(ok200(await O("mergeDiagFind")).added, 1);
  eq((await item("라온")).map((x) => [x.exams, x.tests[0].date]), [[1, "2025-10-01"]], "새 응시만");
  ok200(await O("mergeUndo", { id: ra.id }));
  eq((await item("라온")).map((x) => [x.id, x.exams]), [[ra.id, 2]], "되돌리면 겹치지 않고 한 건에 두 응시");
  // 이은 뒤 그 응시를 다른 학생으로 바꿨으면 되돌리기를 막는다
  await sql`update assess.attempts set student_id = ${S.da1}::uuid where id = ${A.da}`;
  eq((await O("mergeUndo", { id: da.id })).status, 409);
  await sql`update assess.attempts set student_id = ${S.da2}::uuid where id = ${A.da}`;
  ok200(await O("mergeUndo", { id: da.id }));
  eq(await sid("da"), null);
}});

Deno.test({ name: "후보 찾기: 이름을 고쳐 후보가 없어진 건은 빼고, 고른 건은 건드리지 않음", ...opts, fn: async () => {
  await sql`update assess.attempts set taker_name = '없는이름' where id = ${A.sa}`;
  eq(ok200(await O("mergeDiagFind")), { ok: true, added: 0, removed: 1 });
  eq((await item("나래", true)).length, 1);
  await sql`update assess.attempts set taker_name = '사랑' where id = ${A.sa}`;
  eq(ok200(await O("mergeDiagFind")), { ok: true, added: 1, removed: 0 });
}});

Deno.test({ name: "학생 화면: 이은 응시가 온라인 진단 탭에 · 보기 권한이 없으면 없음 · 삭제한 응시는 빠짐", ...opts, fn: async () => {
  const g = ok200(await O("studentGet", { id: S.na })), s = ok200(await O("studentScores", { id: S.na }));
  eq(g.summary.diag, { n: 1, last: "2026-01-10" });
  eq(s.diag.rows.map((r: J) => [r.id, r.paper, r.date, r.grade, r.total, r.max]), [[A.na, "가상 진단 하나", "2026-01-10", "중1", 70, 100]]);
  eq(ok200(await O("studentScores", { id: S.ga })).diag, { rows: [] });
  // 학생 권한만 있는 선생님(온라인 진단 권한 없음)
  await login("md-s@test.kr", "가상학생담당");
  ok200(await O("userSave", { email: "md-s@test.kr", status: "approved", memberships: [{ workspace_id: WS, area: "students", role: "viewer", center_ids: null }] }));
  const t = await login("md-s@test.kr", "가상학생담당");
  eq(ok200(await call({ action: "studentScores", token: t, ws: WS, id: S.na })).diag, null);
  eq(ok200(await call({ action: "studentGet", token: t, ws: WS, id: S.na })).summary.diag, null);
  await sql`update assess.attempts set deleted_at = now() where id = ${A.na}`;
  eq(ok200(await O("studentGet", { id: S.na })).summary.diag, { n: 0, last: "" });
  await sql`update assess.attempts set deleted_at = null where id = ${A.na}`;
}});

// 두 창에서 같은 순간에 누름. 잠금(이 일 전체)이 차례를 정하므로 되풀이는 3회(홀수 회는 거꾸로 출발)
Deno.test({ name: "같은 순간: 후보 찾기 둘은 한 벌만 · 한 번에 잇기 둘은 한 번만 · 잇기와 되돌리기", ...opts, fn: async () => {
  await race(["mergeDiagFind"], {
    rounds: 3, setup: async () => { await sql`delete from people.merge_queue where workspace_id = ${WS} and source = 'diag' and status = 'open'`; },
    calls: same(2, () => O("mergeDiagFind")), statuses: [200, 200],
    check: async (rs) => { eq(rs.map((r) => r.json.added).sort(), [0, 5]); eq((await list()).length, 5); },
  });
  const ga = (await item("가온"))[0].id as number;
  await race(["mergeDiagLink"], {
    rounds: 3, setup: async () => { if ((await item("가온", true)).length) ok200(await O("mergeUndo", { id: ga })); },
    calls: same(2, () => O("mergeDiagLink", { picks: [{ id: ga, to: S.ga }] })), statuses: [200, 200],
    check: async (rs) => { eq(rs.map((r) => r.json.linked).sort(), [0, 1]); eq(await sid("ga1"), S.ga); },
  });
  await race(["mergeDiagLink", "mergeUndo"], {
    rounds: 4, setup: async () => { if (!(await item("가온", true)).length) ok200(await O("mergeDiagLink", { picks: [{ id: ga, to: S.ga }] })); },
    calls: [() => O("mergeDiagLink", { picks: [{ id: ga, to: S.ga }] }), () => O("mergeUndo", { id: ga })], statuses: [200, 200],
    check: async (rs) => { eq([await sid("ga1"), await sid("ga3")], rs[0].json.linked ? [S.ga, S.ga] : [null, null]); },
  });
}});

Deno.test({ name: "응시를 골라 잇기: 고른 것만 잇고 나머지는 바로 새 건으로 · 두 학생에게 나눠 잇기 · 되돌리면 다시 한 묶음", ...opts, fn: async () => {
  for (const [k, d] of [["ha1", "2025-05-01"], ["ha2", "2025-09-01"], ["ha3", "2025-10-01"]]) await add(k, 0, "하람", "중1", d);
  await stu("ha", "하람", 2025); await stu("hb", "하람", 2025, 1);
  ok200(await O("mergeDiagFind"));
  const [q] = await item("하람");
  eq([q.exams, q.tests.map((t: J) => [t.id, t.date, t.cls])], [3, [[A.ha3, "2025-10-01", "가상반"], [A.ha2, "2025-09-01", "가상반"], [A.ha1, "2025-05-01", "가상반"]]]);
  const pick = (id: number, to: string, attempts: unknown) => O("mergeDecide", { id, kind: "same", to, attempts });
  for (const bad of [[], "x", [0]]) eq((await pick(q.id, S.ha, bad)).status, 400, JSON.stringify(bad));
  eq((await pick(q.id, S.ha, [A.ha1, A.na])).status, 409, "묶음에 없는 응시");
  eq(await Promise.all(["ha1", "ha2", "ha3"].map(sid)), [null, null, null]);
  const first = ok200(await pick(q.id, S.ha, [A.ha1, A.ha3])); eq(first.moved, 2);
  eq(await Promise.all(["ha1", "ha2", "ha3"].map(sid)), [S.ha, null, S.ha]);
  const [rest] = await item("하람"); eq([rest.id !== q.id, rest.id], [true, first.rest]); eq([rest.exams, rest.tests[0].id], [1, A.ha2], "남은 응시는 [후보 찾기] 없이 바로");
  eq(ok200(await O("mergeDecide", { id: rest.id, kind: "same", to: S.hb })).moved, 1, "고르지 않으면 묶음 전체");
  eq([await sid("ha2"), (await item("하람")).length, (await item("하람", true)).length], [S.hb, 0, 2]);
  eq(ok200(await O("mergeUndo", { id: q.id })).moved, 2);
  eq((await item("하람")).map((x) => x.exams), [2]);
  eq(ok200(await O("mergeUndo", { id: rest.id })).moved, 1);
  eq((await item("하람")).map((x) => x.exams), [3], "다시 한 묶음");
  // 다른 사람으로 두기도 고른 것만
  const [h] = await item("하람"); ok200(await O("mergeDecide", { id: h.id, kind: "separate", attempts: [A.ha2] }));
  eq((await item("하람")).map((x) => x.tests.map((t: J) => t.id)), [[A.ha3, A.ha1]]);
  ok200(await O("mergeUndo", { id: h.id })); eq((await item("하람")).map((x) => x.exams), [3]);
}});

Deno.test({ name: "이은 응시의 이름을 다른 사람으로 고침: 묻고(아무것도 안 바꿈) · 풀기 · 그대로 두기 · 이은 학생의 이름이나 학급만 고치면 묻지 않음", ...opts, fn: async () => {
  const [h] = await item("하람"); ok200(await O("mergeDecide", { id: h.id, kind: "same", to: S.ha }));
  const save = async (k: string, values: J, link?: string) => await O("diagAttemptSave", { id: A[k], ver: (await att(k)).ver, values, ...(link ? { link } : {}) });
  const seen = async (k: string) => { const x = await att(k); return [x.n, x.sid]; };
  const v0 = (await att("ha1")).ver, q = ok200(await save("ha1", { taker_name: "가상딴이" }, "ask"));
  eq([q.ask_link, q.need_ack, await seen("ha1"), (await att("ha1")).ver], [{ name: "하람", name_no: 0 }, true, ["하람", S.ha], v0], "묻는 동안은 그대로 · 저장 안 됨 표시(need_ack)");
  eq((await save("ha1", { taker_name: "가상딴이" })).status, 409, "물을 줄 모르는 옛 화면은 막음");
  eq(await seen("ha1"), ["하람", S.ha]);
  // 묻지 않는 것: 띄어쓰기 · 학급만
  for (const v of [{ taker_name: "하 람" }, { class_name: "가상나반" }]) { const r = ok200(await save("ha1", v, "ask")); eq([r.ask_link, r.need_ack], [undefined, undefined], JSON.stringify(v)); }
  // 그대로 두기(오타) → 다시 이은 학생의 이름으로 고칠 때는 묻지 않음
  eq(ok200(await save("ha2", { taker_name: "하란" }, "keep")).ask_link, undefined); eq(await seen("ha2"), ["하란", S.ha]);
  eq(ok200(await save("ha2", { taker_name: "하람" }, "ask")).ask_link, undefined); eq(await seen("ha2"), ["하람", S.ha]);
  // 풀기: 앞 학생 화면에서 빠지고, 남은 둘은 그대로 되돌릴 수 있음
  eq(ok200(await save("ha1", { taker_name: "가상딴이" }, "cut")).need_ack, undefined, "고르고 저장됨");
  eq([await seen("ha1"), ok200(await O("studentScores", { id: S.ha })).diag.rows.length], [["가상딴이", null], 2]);
  eq((await item("하람", true)).map((x) => x.exams), [2], "고른 것에서도 빠짐");
  eq((await sql`select detail from core.audit_log where action = '진단 응시 이음 풀기'`).map((r) => r.detail), [{ id: A.ha1, was: S.ha }]);
  for (const k of ["ha2", "ha3"]) ok200(await save(k, { taker_name: "가상딴이" }, "cut"));
  eq([(await item("하람", true)).length, await sid("ha3")], [0, null], "남은 응시가 없으면 그 건도 빠짐");
  // 점수 직접 넣기의 [고치기]도 같음
  await sql`update assess.attempts set source = 'manual', student_id = ${S.hb}::uuid, taker_name = '하람' where id = ${A.ha3}`;
  const man = async (link: string) => ok200(await O("diagManualSave", { id: A.ha3, ver: (await att("ha3")).ver, link, values: { taker_name: "가상셋째", grade: "중1", mode: "sections", sections: {} } }));
  const m = await man("ask"); eq([m.ask_link, m.need_ack, await seen("ha3")], [{ name: "하람", name_no: 1 }, true, ["하람", S.hb]]);
  eq((await man("cut")).need_ack, undefined); eq(await seen("ha3"), ["가상셋째", null]);
}});

Deno.test({ name: "많은 건: 묶음 400건을 한 번에 불러오고 잇는 데 각각 3초 안", ...opts, fn: async () => {
  await sql`insert into people.students (workspace_id, name, center_id, entry_year, created_by, updated_by)
    select ${WS}, '가상많음' || chr(44032 + g), (select id from org.centers where workspace_id = ${WS} and kind = 'current' order by sort, id limit 1), 2025, 'test', 'test' from generate_series(1, 400) g`;
  await sql`insert into assess.attempts (assessment_id, taker_name, grade_at, test_date, status, source) select ${P[0]}, '가상많음' || chr(44032 + g), '중1', '2025-06-01', 'submitted', 'legacy' from generate_series(1, 400) g`;
  ok200(await O("mergeDiagFind"));
  const t0 = performance.now(), big = (await list()).filter((x) => x.name.startsWith("가상많음")), t1 = performance.now();
  eq(big.length, 400);
  eq(ok200(await O("mergeDiagLink", { picks: big.map((x) => ({ id: x.id, to: x.bulk_to })) })).linked, 400);
  const t2 = performance.now();
  console.log(`목록 ${Math.round(t1 - t0)}ms · 잇기 ${Math.round(t2 - t1)}ms`);
  ok(t1 - t0 < 3000 && t2 - t1 < 3000);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
