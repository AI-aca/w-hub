// 관리 › 같은 학생 확인(항목 67) 서버 시험 — mergeList · mergeDecide · mergeUndo. 가상 자료만(이름·학교 모두 지어낸 것).
//   추천(같은 사람·다른 사람·없음) · 합치기(내신 보존용 줄 → 명부 학생, 모의 별칭·성적 → 다른 학생 + 빈 학생 보관) · 따로 두기(새 학생) ·
//   나중에(뒤로) · 되돌리기(줄·별칭·보관 원래대로, 새 학생 보관) · 같은 시험 겹침은 합치기 막음 · 원장 아닌 계정 막음 · 같은 순간 두 번 고르기.
// 로컬 Postgres(db_reset 후), 주소는 SUPABASE_DB_URL.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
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
const T: Record<string, string> = {}, S: Record<string, string> = {}, Q: Record<string, number> = {};
let cA = 0, cB = 0;
const O = (action: string, b: J = {}) => call({ action, token: T.owner, ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const list = async (source = "naesin", done = false) => ok200(await O("mergeList", { source, done })).items as J[];
const item = async (id: number, source = "naesin", done = false) => (await list(source, done)).find((x) => x.id === id) as J;
const sidOf = async (ref: string) => (await sql`select student_id::text as s from assess.attempts where legacy_ref = ${ref}`)[0].s as string | null;

/** 학생 한 명(가상) */
async function stu(name: string, center: number, school: string, entry: number | null, by = "test", no = 0): Promise<string> {
  const [r] = await sql`insert into people.students (workspace_id, name, name_no, center_id, school_name, entry_year, created_by, updated_by)
                        values ('weiz', ${name}, ${no}, ${center}, ${school}, ${entry}, ${by}, ${by}) returning id::text as id`;
  return r.id;
}
/** 내신 시험 하나 + 줄들. rows: [legacy_ref, 이름, 번호, 학교 id, 학교 글자, 학년, 학생] */
async function naesin(center: number, year: number, period: string, rows: [string, string, number, number, string, string, string | null][]): Promise<number> {
  const [a] = await sql`insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref, created_by, updated_by)
                        values ('weiz', 'naesin', ${year}, ${center}, 1, ${period}, '수학', ${"naesin.results:t" + year + period}, 'migrate:naesin', 'migrate:naesin') returning id::int as id`;
  for (const [ref, n, no, sc, sname, g, sid] of rows) {
    await sql`insert into assess.attempts (assessment_id, center_id, student_id, taker_name, taker_no, school_id, school_name_at, grade_at, score, source, legacy_ref, created_by, updated_by)
              values (${a.id}, ${center}, ${sid}::uuid, ${sid ? "" : n}, ${sid ? 0 : no}, ${sc}, ${sname}, ${g}, 80, 'legacy', ${ref}, 'migrate:naesin', 'migrate:naesin')`;
  }
  return a.id;
}
const queue = async (source: string, key: string, payload: J, cands: string[], reason: string) =>
  (await sql`insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
             values ('weiz', ${source}, ${key}, ${sql.json(payload)}, ${cands}::uuid[], ${reason}) returning id::int as id`)[0].id as number;

Deno.test({ name: "준비: 가상 학교·학생·옛 성적(내신 보존용 줄·모의 별칭)·확인 목록", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr", "원장");
  const cs = (await call({ action: "me", token: T.owner })).json.centers.filter((c: J) => c.workspace_id === "weiz");
  const cur = (await sql`select id::int as id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort, id`).map((r) => r.id as number);
  ok(cs.length >= 2 && cur.length >= 2);
  [cA, cB] = cur;
  const sc = async (center: number, name: string) =>
    (await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${center}, ${name}, '중') returning id::int as id`)[0].id as number;
  const g1 = await sc(cA, "가람중"), g2 = await sc(cA, "누리중"), g3 = await sc(cA, "다솜중");
  // ① 추천 같은 사람: 명부 학생(가람중·중1 입학 2024)과 보존용 줄(가람중·2025 중2 → 2024)
  S.same = await stu("가온", cA, "가람중", 2024);
  // ② 추천 다른 사람: 명부(누리중·2022) vs 보존용(다솜중·2024)
  S.diff = await stu("나래", cA, "누리중", 2022);
  // ③ 겹침: 같은 시험·같은 상세 과목에 명부 학생 성적이 이미 있음
  S.over = await stu("다온", cA, "가람중", 2024);
  await naesin(cA, 2025, "중간", [
    ["t1", "가온", 0, g1, "가람중", "중2", null], ["t2", "나래", 0, g3, "다솜중", "중2", null],
    ["t3", "다온", 0, g1, "가람중", "중2", null], ["t3b", "다온", 0, g2, "누리중", "중2", S.over],
    ["t4", "라온", 0, g2, "누리중", "중2", null], ["t5", "마루", 0, g1, "가람중", "중2", null],
    ["t8", "하람", 0, g1, "가람중", "중2", null],
  ]);
  // 나래 명부 학생은 2025 기말에 중3 — 이 기록(2025 중2)과 같은 해에 학년이 다름 → 다른 사람 추천
  await naesin(cA, 2025, "기말", [["t1x", "가온", 0, g1, "가람중", "중2", null], ["t2s", "나래", 0, g2, "누리중", "중3", S.diff],
    ["t7", "하람", 0, g1, "가람중", "중3", null]]);
  // 같은 센터·이름·번호, 입학 학년도만 다른 두 기록(학생 없음): 사랑 = 2023 중2(2022) · 2025 중2(2024) → 2 어긋나 다른 사람, 하람 = 2025 중2 · 2025 중3(같은 학교) → 추천 없음
  await naesin(cA, 2023, "중간", [["t6a", "사랑", 0, g1, "가람중", "중2", null]]);
  await naesin(cA, 2024, "중간", [["t6b", "사랑", 0, g1, "가람중", "중1", null]]);
  Q.same = await queue("naesin", `grp:weiz|${cA}|가온|0|2024`, { kind: "q_roster", rows: 2 }, [S.same], "명부");
  Q.diff = await queue("naesin", `grp:weiz|${cA}|나래|0|2024`, { kind: "q_roster", rows: 1 }, [S.diff], "명부");
  Q.over = await queue("naesin", `grp:weiz|${cA}|다온|0|2024`, { kind: "q_a2", rows: 1 }, [], "A-2");
  Q.none = await queue("naesin", `grp:weiz|${cA}|라온|0|2024`, { kind: "q_entry", rows: 1 }, [], "A-4"); // 후보 없음 → 따로 두기 = 새 학생
  Q.sibA = await queue("naesin", `grp:weiz|${cA}|사랑|0|2022`, { kind: "q_multi", rows: 1 }, [], "여럿");
  Q.sibB = await queue("naesin", `grp:weiz|${cA}|사랑|0|2024`, { kind: "q_multi", rows: 1 }, [], "여럿");
  Q.haA = await queue("naesin", `grp:weiz|${cA}|하람|0|2024`, { kind: "q_multi", rows: 1 }, [], "여럿");
  Q.haB = await queue("naesin", `grp:weiz|${cA}|하람|0|2023`, { kind: "q_multi", rows: 1 }, [], "여럿");
  Q.later = await queue("naesin", `grp:weiz|${cA}|마루|0|2024`, { kind: "q_multi", rows: 1 }, [], "여럿");
  // 모의: 이름 끝 숫자 학생(옮기기 도구가 만든 학생, 별칭 있음) — 같은 센터의 숫자 뺀 이름 학생이 후보
  S.mockOwn = await stu("바다2", cA, "", 2024, "migrate:mock");
  S.mockBase = await stu("바다", cA, "가람중", 2024);
  S.mockOther = await stu("바다", cB, "", null);
  const [m] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, legacy_ref, created_by, updated_by)
                        values ('weiz', 'mock', 2025, 1, 'mock.exams:t1', 'migrate:mock', 'migrate:mock') returning id::int as id`;
  await sql`insert into assess.attempts (assessment_id, center_id, student_id, grade_at, legacy_ref, created_by, updated_by)
            values (${m.id}, ${cA}, ${S.mockOwn}::uuid, '중2', 'm1', 'migrate:mock', 'migrate:mock')`;
  await sql`insert into people.student_aliases (student_id, source, source_key) values (${S.mockOwn}::uuid, 'mock', '바다2⏐가상센터')`;
  Q.mock = await queue("mock", "바다2⏐가상센터", { kind: "current", rows: 1, refs: ["mock.exams:t1"] }, [S.mockOwn], "이름 끝 숫자(동명이인 표시일 수 있음, Q-04 ①)");
}});

Deno.test({ name: "목록: 이 기록·후보·추천(같은 사람·다른 사람·겹침·후보 없음) · 탭 숫자", ...opts, fn: async () => {
  const r = ok200(await O("mergeList", { source: "naesin" }));
  eq(r.counts, { naesin: { open: 9, done: 0 }, mock: { open: 1, done: 0 } });
  const a = r.items.find((x: J) => x.id === Q.same);
  eq([a.exams, a.rows_n, a.entry, a.school, a.code, a.rec, a.rec_to], [2, 2, 2024, "가람중", "q_roster", "same", S.same]);
  eq(a.cands.map((c: J) => [c.id, c.rec, c.overlap]), [[S.same, "same", 0]]);
  eq((r.items.find((x: J) => x.id === Q.diff)).rec, "diff", "같은 해에 학년이 다른 명부 학생");
  const o = r.items.find((x: J) => x.id === Q.over);
  eq([o.rec, o.cands[0].id, o.cands[0].overlap], ["diff", S.over, 1], "같은 시험·상세 과목에 둘 다 성적");
  const sa = r.items.find((x: J) => x.id === Q.sibA);
  eq([sa.entry, sa.cands.map((c: J) => [c.kind, c.id, c.rec]), sa.rec], [2022, [["record", `q:${Q.sibB}`, "diff"]], "diff"], "입학 학년도가 2 어긋남");
  const ha = r.items.find((x: J) => x.id === Q.haA);
  eq([ha.cands.map((c: J) => [c.kind, c.clash, c.rec]), ha.rec], [[["record", 1, ""]], ""], "같은 해에 학년이 1 다르지만 학교가 같음 — 학년을 잘못 적었을 수 있어 추천 없음");
  eq([(r.items.find((x: J) => x.id === Q.none)).cands.length, (r.items.find((x: J) => x.id === Q.none)).rec], [0, ""]);
  ok(!("rows" in a), "줄 번호는 화면에 내지 않음");
  const mk = (await list("mock")).find((x) => x.id === Q.mock) as J;
  eq([mk.own?.id, mk.cands.map((c: J) => c.id).sort(), mk.code, mk.exams], [S.mockOwn, [S.mockBase, S.mockOther].sort(), "m_digit", 1]);
}});

Deno.test({ name: "막음: 원장 아닌 계정 · 후보 밖 학생 · 겹침 합치기 · 잘못된 고르기", ...opts, fn: async () => {
  T.t = await login("mq-t@test.kr", "가상선생");
  ok200(await call({ action: "userSave", token: T.owner, email: "mq-t@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role: "admin", center_ids: null }] }));
  T.t = await login("mq-t@test.kr", "가상선생"); // 승인 뒤 다시 로그인
  eq((await call({ action: "mergeList", token: T.t, ws: "weiz" })).status, 403);
  eq((await call({ action: "mergeDecide", token: T.t, ws: "weiz", id: Q.same, kind: "same", to: S.same })).status, 403);
  eq((await O("mergeDecide", { id: Q.same, kind: "same", to: S.diff })).status, 409, "후보 밖");
  eq((await O("mergeDecide", { id: Q.over, kind: "same", to: S.over })).status, 409, "겹침");
  eq((await O("mergeDecide", { id: Q.same, kind: "merge" })).status, 400);
  eq((await O("mergeDecide", { id: Q.same, kind: "same" })).status, 400);
  eq((await O("mergeDecide", { id: 999999, kind: "later" })).status, 404);
  eq((await O("mergeUndo", { id: Q.same })).status, 409, "고르기 전에는 되돌릴 것이 없음");
  eq(await sidOf("t1"), null, "아무것도 바뀌지 않음");
}});

Deno.test({ name: "합치기(내신) → 되돌리기: 줄·변경 번호·칸 기록·확인 목록·변경 기록", ...opts, fn: async () => {
  const rev0 = (await sql`select sum(rev)::int as r from assess.assessments where kind = 'naesin'`)[0].r;
  eq(ok200(await O("mergeDecide", { id: Q.same, kind: "same", to: S.same })).moved, 2);
  eq([await sidOf("t1"), await sidOf("t1x")], [S.same, S.same]);
  eq((await sql`select taker_name, taker_no from assess.attempts where legacy_ref = 't1'`)[0], { taker_name: "", taker_no: 0 });
  eq((await sql`select sum(rev)::int as r from assess.assessments where kind = 'naesin'`)[0].r, rev0 + 2, "두 시험 변경 번호 +1");
  eq((await sql`select count(*)::int as n from assess.attempt_log where field = 'student_id' and email = 'owner@test.kr'`)[0].n, 2);
  eq((await sql`select status from people.merge_queue where id = ${Q.same}`)[0].status, "done");
  const d = await item(Q.same, "naesin", true);
  eq([d.decision.kind, d.decision.to, d.decision.rows], ["same", S.same, 2]);
  eq((await sql`select count(*)::int as n from core.audit_log where action = '같은 학생 합치기'`)[0].n, 1);
  eq((await O("mergeDecide", { id: Q.same, kind: "separate" })).status, 409, "이미 고른 건");
  ok200(await O("mergeUndo", { id: Q.same }));
  eq([await sidOf("t1"), await sidOf("t1x")], [null, null]);
  eq((await sql`select taker_name, taker_no from assess.attempts where legacy_ref = 't1'`)[0], { taker_name: "가온", taker_no: 0 });
  eq((await sql`select status from people.merge_queue where id = ${Q.same}`)[0].status, "open");
  eq((await item(Q.same)).rec, "same", "되돌린 뒤 다시 고를 수 있음");
  eq((await sql`select count(*)::int as n from core.audit_log where action = '같은 학생 확인 되돌리기'`)[0].n, 1);
}});

Deno.test({ name: "되돌리기 막음: 고른 뒤 그 줄을 누가 바꿨으면", ...opts, fn: async () => {
  ok200(await O("mergeDecide", { id: Q.diff, kind: "same", to: S.diff }));
  const other = await stu("나래", cA, "누리중", 2025, "test", 1);
  await sql`update assess.attempts set student_id = ${other}::uuid where legacy_ref = 't2'`;
  eq((await O("mergeUndo", { id: Q.diff })).status, 409);
  await sql`update assess.attempts set student_id = ${S.diff}::uuid where legacy_ref = 't2'`;
  ok200(await O("mergeUndo", { id: Q.diff }));
  eq(await sidOf("t2"), null);
}});

Deno.test({ name: "따로 두기(후보 없음) → 새 학생에 잇기 → 되돌리면 새 학생 보관", ...opts, fn: async () => {
  const r = ok200(await O("mergeDecide", { id: Q.none, kind: "separate" }));
  eq([r.moved, r.created], [1, true]);
  const sid = await sidOf("t4");
  const [s] = await sql`select name, name_no, center_id::int as c, school_name, entry_year, status from people.students where id = ${sid}::uuid`;
  eq(s, { name: "라온", name_no: 0, c: cA, school_name: "누리중", entry_year: 2024, status: "active" });
  ok200(await O("mergeUndo", { id: Q.none }));
  eq(await sidOf("t4"), null);
  eq((await sql`select status from people.students where id = ${sid}::uuid`)[0].status, "archived");
  // 다시 따로 두면 또 새 학생(보관한 학생과 겹치지 않음)
  ok200(await O("mergeDecide", { id: Q.none, kind: "separate" }));
  ok((await sidOf("t4")) !== sid);
}});

Deno.test({ name: "합치기(다른 기록끼리): 새 학생 하나에 두 기록 → 두 건 함께 끝 → 함께 되돌리기", ...opts, fn: async () => {
  ok200(await O("mergeDecide", { id: Q.haA, kind: "same", to: `q:${Q.haB}` })); // 추천이 다른 사람이어도 겹침이 없으면 고를 수 있음(추천은 표시만)
  ok200(await O("mergeUndo", { id: Q.haA }));
  const r = ok200(await O("mergeDecide", { id: Q.sibA, kind: "same", to: `q:${Q.sibB}` }));
  eq([r.moved, r.created], [2, true]);
  const sid = await sidOf("t6a");
  ok(sid);
  eq(await sidOf("t6b"), sid);
  eq((await sql`select entry_year, school_name, status from people.students where id = ${sid}::uuid`)[0], { entry_year: 2024, school_name: "가람중", status: "active" }, "마지막 기록이 늦은 쪽");
  eq((await sql`select id::int as id, status from people.merge_queue where id in (${Q.sibA}, ${Q.sibB}) order by id`).map((x) => x.status), ["done", "done"]);
  const done = await list("naesin", true);
  eq(done.filter((x) => x.id === Q.sibA || x.id === Q.sibB).map((x) => x.decision.to), [sid, sid]);
  ok200(await O("mergeUndo", { id: Q.sibB })); // 함께 끝낸 건에서 되돌려도 처음 고른 건이 되돌아감
  eq([await sidOf("t6a"), await sidOf("t6b")], [null, null]);
  eq((await sql`select status from people.merge_queue where id in (${Q.sibA}, ${Q.sibB})`).map((x) => x.status), ["open", "open"]);
  eq((await sql`select status from people.students where id = ${sid}::uuid`)[0].status, "archived");
}});

Deno.test({ name: "나중에: 바뀌는 것 없이 목록 뒤로", ...opts, fn: async () => {
  const before = (await list()).map((x) => x.id);
  eq(before[0], Q.same, "처음은 번호 차례");
  ok200(await O("mergeDecide", { id: Q.same, kind: "later" }));
  eq((await list()).map((x) => x.id), [...before.slice(1), Q.same]);
  eq([(await item(Q.same)).later, (await item(Q.same)).status], [true, "open"]);
  eq(await sidOf("t1"), null);
}});

Deno.test({ name: "합치기(모의): 성적·별칭을 숫자 뺀 이름 학생에, 빈 옛 학생 보관 → 되돌리기", ...opts, fn: async () => {
  eq(ok200(await O("mergeDecide", { id: Q.mock, kind: "same", to: S.mockBase })).archived, true);
  eq(await sidOf("m1"), S.mockBase);
  eq((await sql`select student_id::text as s from people.student_aliases where source = 'mock' and source_key = '바다2⏐가상센터'`)[0].s, S.mockBase);
  eq((await sql`select status from people.students where id = ${S.mockOwn}::uuid`)[0].status, "archived");
  eq((await sql`select field from assess.attempt_log where field = 'relink'`).length, 1);
  ok200(await O("mergeUndo", { id: Q.mock }));
  eq(await sidOf("m1"), S.mockOwn);
  eq((await sql`select student_id::text as s from people.student_aliases where source = 'mock' and source_key = '바다2⏐가상센터'`)[0].s, S.mockOwn);
  eq((await sql`select status from people.students where id = ${S.mockOwn}::uuid`)[0].status, "active");
  // 다른 사람 — 이 기록에 학생이 이미 있으면 그대로 두고 표시만
  eq(ok200(await O("mergeDecide", { id: Q.mock, kind: "separate" })).moved, 0);
  eq(await sidOf("m1"), S.mockOwn);
  ok200(await O("mergeUndo", { id: Q.mock }));
}});

// 같은 건을 두 번(두 창·두 번 누름) 같은 순간에: 하나만 합쳐지고 다른 하나는 409. 되돌리기도 같게. 매 회 되돌려 다시 연다(3회 — 잠금 순서가 확정적이라 많이 돌릴 필요 없음)
Deno.test({ name: "같은 순간: 같은 건 두 번 고르기·두 번 되돌리기는 하나만", ...opts, fn: async () => {
  await race(["mergeDecide"], {
    rounds: 3,
    setup: async () => { if ((await sql`select status from people.merge_queue where id = ${Q.same}`)[0].status === "done") ok200(await O("mergeUndo", { id: Q.same })); },
    calls: same(2, () => O("mergeDecide", { id: Q.same, kind: "same", to: S.same })),
    statuses: [200, 409],
    check: async () => { eq([await sidOf("t1"), await sidOf("t1x")], [S.same, S.same]); },
  });
  await race(["mergeUndo"], {
    rounds: 3,
    setup: async () => { if ((await sql`select status from people.merge_queue where id = ${Q.same}`)[0].status === "open") ok200(await O("mergeDecide", { id: Q.same, kind: "same", to: S.same })); },
    calls: same(2, () => O("mergeUndo", { id: Q.same })),
    statuses: [200, 409],
    check: async () => { eq([await sidOf("t1"), await sidOf("t1x")], [null, null]); },
  });
}});

// ── 검수 지적(Rv305) 재현 ──
// 높음 1: 고를 때 만든 새 학생에 그 뒤 다른 건·다른 자료가 이어지면, 그 학생을 보관하는 되돌리기는 막고 까닭·먼저 되돌릴 건을 알린다
Deno.test({ name: "검수 높음1: 새 학생에 다른 건이 이어진 뒤 되돌리기는 막음(먼저 되돌릴 건 안내) → 그 건 먼저 되돌리면 됨", ...opts, fn: async () => {
  const [g] = await sql`select id::int as id from org.schools where workspace_id = 'weiz' and name = '가람중'`;
  await naesin(cA, 2026, "중간", [["t6c", "사랑", 1, g.id, "가람중", "중3", null]]);
  await naesin(cA, 2026, "기말", [["t6d", "사랑", 1, g.id, "가람중", "중3", null]]);
  await sql`update assess.attempts set deleted_at = now() where legacy_ref = 't6d'`; // 낮음 3: 지운 줄은 잇지 않음
  Q.sibD = await queue("naesin", `grp:weiz|${cA}|사랑|1|2024`, { kind: "q_name_no", rows: 1 }, [], "번호");
  ok200(await O("mergeDecide", { id: Q.sibA, kind: "same", to: `q:${Q.sibB}` }));
  const C = (await sidOf("t6a"))!;
  const d = await item(Q.sibD);
  eq([d.rows_n, d.cands.some((c: J) => c.id === C)], [1, true], "지운 줄은 세지 않음 · 새 학생이 후보로 나옴");
  ok200(await O("mergeDecide", { id: Q.sibD, kind: "same", to: C }));
  eq([await sidOf("t6c"), await sidOf("t6d")], [C, null]);
  const r = await O("mergeUndo", { id: Q.sibA });
  eq(r.status, 409, "다른 건이 이어진 새 학생은 보관하지 않음");
  ok(/먼저 되돌/.test(r.json.error ?? r.json.message ?? JSON.stringify(r.json)) && JSON.stringify(r.json).includes("사랑1"), JSON.stringify(r.json));
  eq([await sidOf("t6a"), await sidOf("t6c"), (await sql`select status from people.students where id = ${C}::uuid`)[0].status], [C, C, "active"], "아무것도 바뀌지 않음");
  ok200(await O("mergeUndo", { id: Q.sibD }));
  ok200(await O("mergeUndo", { id: Q.sibA }));
  eq([await sidOf("t6a"), await sidOf("t6c"), (await sql`select status from people.students where id = ${C}::uuid`)[0].status], [null, null, "archived"]);
  eq((await sql`select count(*)::int as n from assess.attempts where student_id = ${C}::uuid`)[0].n, 0, "보관한 학생에 남은 성적 없음");
}});

Deno.test({ name: "검수 높음1: 따로 두기로 만든 새 학생에 다른 자료(입시 구분)가 생기면 되돌리기 막음", ...opts, fn: async () => {
  const sid = (await sidOf("t4"))!; // 앞 시험에서 따로 두기로 새 학생에 이어 둠
  await sql`insert into people.student_tracks (student_id, track, school_year) values (${sid}::uuid, 'sci', 2026)`;
  const r = await O("mergeUndo", { id: Q.none });
  eq(r.status, 409);
  ok(JSON.stringify(r.json).includes("입시 구분"), JSON.stringify(r.json));
  eq([await sidOf("t4"), (await sql`select status from people.students where id = ${sid}::uuid`)[0].status], [sid, "active"]);
  await sql`delete from people.student_tracks where student_id = ${sid}::uuid`;
  ok200(await O("mergeUndo", { id: Q.none }));
  eq((await sql`select status from people.students where id = ${sid}::uuid`)[0].status, "archived");
}});

// 중간 1·2: 모의 '이 기록' 학생에 다른 자료가 남으면 보관하지 않고, 화면에 알릴 까닭을 돌려준다
Deno.test({ name: "검수 중간1·2: 모의 옛 학생에 다른 자료가 있으면 보관하지 않고 남은 자료를 알림", ...opts, fn: async () => {
  await sql`insert into people.student_tracks (student_id, track, school_year) values (${S.mockOwn}::uuid, 'sci', 2026)`;
  const r = ok200(await O("mergeDecide", { id: Q.mock, kind: "same", to: S.mockBase }));
  eq([r.archived, r.kept], [false, ["입시 구분 1"]]);
  eq((await sql`select status from people.students where id = ${S.mockOwn}::uuid`)[0].status, "active");
  ok200(await O("mergeUndo", { id: Q.mock }));
  await sql`delete from people.student_tracks where student_id = ${S.mockOwn}::uuid`;
}});

// 학생 id 를 가리키는 표 목록(STUDENT_REFS)이 DB 와 같아야 함 — 새 표가 생기면 여기서 실패한다(목록에 넣고 이름을 붙일 것)
Deno.test({ name: "검수 중간1: 학생을 가리키는 표 목록 = DB 의 외래 키·student 이름 uuid 칸 전부", ...opts, fn: async () => {
  const { STUDENT_REFS } = await import("../../supabase/functions/api/lib/merge_refs.ts");
  const db = await sql`
    select distinct n.nspname || '.' || c.relname || '.' || a.attname as k
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and not a.attisdropped and a.attnum > 0 and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'
      and (exists (select 1 from pg_constraint f where f.contype = 'f' and f.conrelid = c.oid and a.attnum = any(f.conkey) and f.confrelid = 'people.students'::regclass)
           or (a.atttypid in ('uuid'::regtype, 'uuid[]'::regtype) and a.attname like '%student%'))`;
  eq(db.map((x) => x.k as string).sort(), STUDENT_REFS.map((x) => `${x.t}.${x.c}`).sort());
}});

Deno.test({ name: "검수 낮음1·2: 나중에·되돌리기도 변경 기록에(되돌리기는 무엇을 떼었는지까지)", ...opts, fn: async () => {
  const n0 = (await sql`select count(*)::int as n from core.audit_log where action = '같은 학생 확인 나중에'`)[0].n;
  ok200(await O("mergeDecide", { id: Q.later, kind: "later" }));
  eq((await sql`select count(*)::int as n from core.audit_log where action = '같은 학생 확인 나중에'`)[0].n, n0 + 1);
  ok200(await O("mergeDecide", { id: Q.later, kind: "separate" }));
  ok200(await O("mergeUndo", { id: Q.later }));
  const [l] = await sql`select detail from core.audit_log where action = '같은 학생 확인 되돌리기' order by id desc limit 1`;
  const det = typeof l.detail === "string" ? JSON.parse(l.detail) : l.detail;
  ok(det.to && det.created && Array.isArray(det.row_ids) && det.row_ids.length === 1, JSON.stringify(det));
}});

// ── 재확인 낮음 A·B: 보관과 자료 잇기의 차례 ──
const archivedWithData = async () => (await sql`select count(*)::int as n from class.enrollments e join people.students s on s.id = e.student_id
  where s.workspace_id = 'weiz' and s.status <> 'active' and s.created_by = 'owner@test.kr'`)[0].n as number;
// 되돌리기(새 학생 보관) ↔ 반 배정이 같은 순간: 둘 중 하나만 되고, 보관한 학생에 반 배정이 남지 않음.
//   잠금이 없으면 '세기 → 보관' 사이에 반 배정이 끼어 둘 다 200 이 된다. 매 회 새 학생을 만들어 8회(틈이 짧아 여러 번 겹쳐 봄)
Deno.test({ name: "검수 재확인 A: 되돌리기와 반 배정이 같은 순간 — 하나만 되고 보관한 학생에 반 배정이 남지 않음", ...opts, fn: async () => {
  const [co] = await sql`insert into class.courses (workspace_id, name, sort) values ('weiz', '가상확인과정', 90) returning id::int as id`;
  Q.course = co.id;
  await race(["mergeUndo", "rosterAdd"], {
    rounds: 8,
    setup: async () => {
      if ((await sql`select status from people.merge_queue where id = ${Q.none}`)[0].status === "open") ok200(await O("mergeDecide", { id: Q.none, kind: "separate" }));
      const sid = (await sidOf("t4"))!;
      await sql`delete from class.enrollments where student_id = ${sid}::uuid`;
      return sid;
    },
    calls: [() => O("mergeUndo", { id: Q.none }), (sid) => O("rosterAdd", { course_id: co.id, student_ids: [sid] })],
    statuses: [200, 409],
    check: async (rs, sid) => {
      const [s] = await sql`select status, (select count(*)::int from class.enrollments where student_id = ${sid}::uuid) as n from people.students where id = ${sid}::uuid`;
      eq([s.status, s.n], rs[0].status === 200 ? ["archived", 0] : ["active", 1], JSON.stringify(rs.map((r) => r.status)));
      eq(await archivedWithData(), 0);
    },
  });
}});

Deno.test({ name: "검수 재확인 B: 보관한 학생에게 반 배정·입시 등록·모의 응시·내신 줄은 서버가 막음", ...opts, fn: async () => {
  const sid = await stu("가상보관", cA, "가람중", 2024, "test", 7);
  await sql`update people.students set status = 'archived' where id = ${sid}::uuid`;
  const r = await O("rosterAdd", { course_id: Q.course, student_ids: [sid] });
  eq(r.status, 409, JSON.stringify(r.json));
  ok(JSON.stringify(r.json).includes("명단에서 뺀 학생"));
  eq((await O("studentTrackSave", { student_id: sid, school_year: 2028 })).status, 409, "입시 등록");
  const [m] = await sql`select id::int as id from assess.assessments where legacy_ref = 'mock.exams:t1'`;
  ok([400, 409].includes((await O("mockTakerAdd", { id: m.id, student_ids: [sid] })).status), "모의 응시");
  const [n] = await sql`select id::int as id from assess.assessments where kind = 'naesin' order by id limit 1`;
  ok([404, 409].includes((await O("naesinRowAdd", { id: n.id, student_id: sid, school_id: 1, grade_at: "중2" })).status), "내신 줄");
  eq((await sql`select count(*)::int as n from class.enrollments where student_id = ${sid}::uuid`)[0].n, 0);
  eq((await sql`select count(*)::int as n from people.student_tracks where student_id = ${sid}::uuid`)[0].n, 0);
  eq((await sql`select count(*)::int as n from assess.attempts where student_id = ${sid}::uuid`)[0].n, 0);
}});

Deno.test({ name: "학교 이름을 바꾼 뒤 대기 자료를 합치면 새 학생의 학교는 지금 이름(성적 줄에는 옮길 때의 옛 이름 글자 그대로) — 되돌리기 · 안 바꾼 학교는 전과 같음", ...opts, fn: async () => {
  const mk = async (name: string) => (await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cA}, ${name}, '중') returning id::int as id`)[0].id as number;
  const a = await mk("가상옛이름중"), b = await mk("가상그대로중");
  await naesin(cA, 2031, "중간", [["ren1", "가상개명", 0, a, "가상옛이름중", "중2", null], ["ren2", "가상그대로", 0, b, "가상그대로중", "중2", null]]);
  const q1 = await queue("naesin", `grp:weiz|${cA}|가상개명|0|2030`, { kind: "q_entry", rows: 1 }, [], "A-4"), q2 = await queue("naesin", `grp:weiz|${cA}|가상그대로|0|2030`, { kind: "q_entry", rows: 1 }, [], "A-4");
  ok200(await O("schoolSave", { id: a, name: "가상새이름중", level: "중", center_id: cA }));
  const now = async (n: string) => (await sql`select school_name from people.students where name = ${n} and status = 'active'`).map((x) => x.school_name);
  for (const id of [q1, q2]) ok200(await O("mergeDecide", { id, kind: "separate" }));
  eq([await now("가상개명"), await now("가상그대로")], [["가상새이름중"], ["가상그대로중"]]);
  eq((await sql`select school_name_at from assess.attempts where legacy_ref = 'ren1'`)[0].school_name_at, "가상옛이름중", "옮길 때의 글자는 보존");
  ok200(await O("mergeUndo", { id: q1 })); eq([await now("가상개명"), await sidOf("ren1")], [[], null]);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
