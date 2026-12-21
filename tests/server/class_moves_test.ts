// 실전특강 반 이력 서버 시험(로컬 Postgres, db_reset 후): 반 옮기기 classMove · 휴회·복귀 classPause · 옛 반편성 표(rosterSave)의 반 칸 · rosterHistory 의 moves.
// 짜임 문서 5·6절 · 부록 A6. 날짜별 반은 reviewScores(반·기준일 거르기 = lib/class_on.ts rosterOn)로 확인한다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8095);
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
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {};
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const I: J = {};
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const enr = async (sid: string) => (await sql`select class_id::int as class_id, status, ver::int as ver from class.enrollments where course_id = ${I.course} and student_id = ${sid}`)[0];
const moves = async (sid: string) => (await sql`select on_date::text as d, from_class::int as f, to_class::int as t, kind, note from class.class_moves
  where course_id = ${I.course} and student_id = ${sid} order by on_date, id`).map((m) => [m.d, m.f, m.t, m.kind, m.note]);
const move = async (u: string, sid: string, b: J) => W(u, "classMove", { course_id: I.course, student_id: sid, from_ver: (await enr(sid)).ver, ...b });
const pause = async (u: string, sid: string, b: J) => W(u, "classPause", { course_id: I.course, student_id: sid, from_ver: (await enr(sid)).ver, ...b });
/** 그날 그 반 명단(reviewScores 줄 = rosterOn) · 휴회 표시 */
const roster = async (cls: number, d: string) => ok200(await W("viewer", "reviewScores", { term_id: I.term, subject_id: I.sub, class_id: cls, on_date: d })).rows
  .map((r: J) => [I.name[r.student.student_id], r.paused]).sort();

Deno.test({ name: "준비: 과정·반 셋(C반 숨김)·과목·학생 다섯(가·나 A반, 다 반 없음, 라 수강 뺌, 마 반 없음)·권한", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const a of ["class", "scores_weekly"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${a}`;
  for (const [u, role] of [["tch", "editor"], ["viewer", "viewer"]] as [string, string][]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role }, { workspace_id: "weiz", area: "scores_weekly", role }] }));
    T[u] = await login(`${u}@test.kr`);
  }
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 과정" }));
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 과정2" }));
  const m0 = ok200(await W("owner", "classMeta"));
  I.course = m0.courses.find((c: J) => c.name === "가상 과정").id;
  I.course2 = m0.courses.find((c: J) => c.name === "가상 과정2").id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "1차", starts_on: "2026-09-01", ends_on: "2026-12-31" }));
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.course, name: "대수", category: "수학" }));
  for (const n of ["A반", "B반", "C반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.course, name: n }));
  ok200(await W("owner", "classSetup", { kind: "class", course_id: I.course2, name: "X반" }));
  const m = ok200(await W("owner", "classMeta", { course_id: I.course }));
  I.term = m.terms[0].id; I.sub = m.subjects[0].id;
  const k = (n: string) => m.classes.find((c: J) => c.name === n).id;
  I.A = k("A반"); I.B = k("B반"); I.C = k("C반");
  I.X = (await sql`select id::int as id from class.classes where course_id = ${I.course2}`)[0].id;
  await sql`update class.classes set active = false where id = ${I.C}`;
  I.name = {};
  for (const [n, cls] of [["가", I.A], ["나", I.A], ["다", null], ["라", I.A], ["마", null]] as [string, number | null][]) {
    const s = ok200(await W("owner", "studentSave", { name: `가상${n}` }));
    ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [s.id] }));
    if (cls) ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: s.id, field: "class_id", value: cls }));
    I[n] = s.id; I.name[s.id] = n;
  }
  ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: I.라, field: "status", value: "left" }));
  eq((await sql`select count(*)::int as n from class.class_moves`)[0].n, 0, "첫 반 정하기(빈 반 → 반)는 이력 줄을 남기지 않음");
}});

Deno.test({ name: "classMove: 값 검사 · 권한 · from_ver 충돌(쓰지 않음)", ...opts, fn: async () => {
  eq((await move("viewer", I.가, { to_class: I.B, kind: "승급" })).status, 403, "보기 권한");
  for (const b of [{ to_class: I.B, kind: "입반" }, { to_class: I.B }, { kind: "승급" }, { to_class: I.A, kind: "승급" }, { to_class: I.X, kind: "승급" },
    { to_class: I.B, kind: "승급", on_date: "2099-01-01" }, { to_class: I.B, kind: "승급", on_date: "2026-13-01" }, { to_class: I.B, kind: "승급", note: "가".repeat(301) },
    { to_class: I.B, kind: "승급", from_ver: "x" }] as J[]) {
    eq((await move("tch", I.가, b)).status, 400, JSON.stringify(b).slice(0, 80));
  }
  eq((await move("tch", I.가, { to_class: I.C, kind: "기타" })).json.code, "class_hidden", "숨긴 반");
  eq((await move("tch", I.라, { to_class: I.B, kind: "승급" })).status, 400, "수강 뺀 학생");
  eq((await W("tch", "classMove", { course_id: I.course, student_id: "00000000-0000-4000-8000-000000000000", to_class: I.B, kind: "승급", from_ver: 1 })).status, 404, "수강생 아님");
  const v = (await enr(I.가)).ver;
  const c = ok200(await W("tch", "classMove", { course_id: I.course, student_id: I.가, to_class: I.B, kind: "승급", from_ver: v - 1 }));
  eq([c.conflict, c.class_id, c.ver], [true, I.A, v], "보던 ver 가 다르면 지금 값만");
  eq(await moves(I.가), []);
}});

Deno.test({ name: "classMove: 이력 한 줄 · 지금 반 · 날짜별 명단 · 앞 날짜 금지 · 반 없던 학생은 입반", ...opts, fn: async () => {
  const v0 = (await enr(I.가)).ver;
  const r = ok200(await move("tch", I.가, { to_class: I.B, kind: "승급", on_date: "2026-10-01", note: "가상 메모" }));
  eq([r.ver, r.class_id], [v0 + 1, I.B]);
  eq([r.move.on_date, r.move.from_class, r.move.to_class, r.move.kind, r.move.note, r.move.by], ["2026-10-01", I.A, I.B, "승급", "가상 메모", "tch@test.kr"]);
  eq(await enr(I.가), { class_id: I.B, status: "active", ver: v0 + 1 });
  eq(await roster(I.A, "2026-09-20"), [["가", false], ["나", false]], "옮기기 전 날은 A반");
  eq(await roster(I.B, "2026-10-01"), [["가", false]], "옮긴 날부터 B반");
  eq((await move("tch", I.가, { to_class: I.A, kind: "하락", on_date: "2026-09-30" })).json.code, "move_order", "마지막 이동 전 날짜");
  ok200(await move("tch", I.가, { to_class: I.A, kind: "하락", on_date: "2026-10-01" })); // 같은 날은 됨(번호 차례)
  eq(await roster(I.A, "2026-10-01"), [["가", false], ["나", false]]);
  ok200(await move("owner", I.가, { to_class: I.B, kind: "기타", on_date: "2026-11-02" }));
  eq(await moves(I.가), [["2026-10-01", I.A, I.B, "승급", "가상 메모"], ["2026-10-01", I.B, I.A, "하락", ""], ["2026-11-02", I.A, I.B, "기타", ""]]);
  const d = ok200(await move("tch", I.다, { to_class: I.B, kind: "승급", on_date: "2026-10-05" }));
  eq([d.move.kind, d.move.from_class], ["입반", null], "반 없던 학생 = 입반");
  eq(await roster(I.B, "2026-10-04"), [], "입반 전에는 어느 반에도 없음");
  eq(await roster(I.B, "2026-10-05"), [["다", false]]);
  const b = ok200(await move("owner", I.다, { to_class: I.A, kind: "기타" }));
  eq(b.move.on_date, today, "날짜를 비우면 오늘");
}});

Deno.test({ name: "classPause: 휴회·복귀 · 반은 그대로 · 날짜별 휴회 표시 · 겹침·앞 날짜 금지 · 옛 표로는 못 풂", ...opts, fn: async () => {
  for (const b of [{}, { paused: "true" }, { paused: false }] as J[]) eq((await pause("tch", I.나, b)).status, 400, JSON.stringify(b));
  eq((await pause("viewer", I.나, { paused: true })).status, 403);
  const p = ok200(await pause("tch", I.나, { paused: true, on_date: "2026-10-10", note: "가상 사유" }));
  eq([p.status, p.move.kind, p.move.from_class, p.move.to_class, p.move.note], ["paused", "휴회", I.A, I.A, "가상 사유"]);
  eq((await enr(I.나)).status, "paused");
  eq((await pause("tch", I.나, { paused: true })).status, 400, "이미 휴회");
  eq((await pause("tch", I.나, { paused: false, on_date: "2026-10-09" })).json.code, "move_order", "휴회 전 날짜로 복귀");
  // 옛 반편성 표: 칸 길로 '수강 중'은 막고, 줄 전체 길은 휴회를 그대로 둔다(메모만 바뀜)
  eq((await W("owner", "rosterSave", { course_id: I.course, student_id: I.나, field: "status", value: "active" })).status, 400);
  const e = await enr(I.나);
  ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: I.나, ver: e.ver, class_id: I.A, status: "active", note: "메모", scores: {} }));
  eq((await enr(I.나)).status, "paused", "줄 전체 저장은 휴회를 풀지 않음");
  const q = ok200(await pause("tch", I.나, { paused: false, on_date: "2026-11-01" }));
  eq([q.status, q.move.kind], ["active", "복귀"]);
  eq(await roster(I.A, "2026-10-09"), [["가", false], ["나", false]], "휴회 전(가는 10-01 하락으로 A반)");
  eq(await roster(I.A, "2026-10-20"), [["가", false], ["나", true]], "휴회 중에도 명단에 남고 표시");
  eq(await roster(I.A, "2026-11-01"), [["가", false], ["나", false]], "복귀 날부터 휴회 아님(가는 11-02 에 B반으로)");
  eq((await moves(I.나)).map((m) => m[3]), ["휴회", "복귀"]);
}});

Deno.test({ name: "옛 반편성 표의 반 칸: 반을 바꾸면 오늘 '기타' 한 줄 · 반을 비워도 줄 · 첫 반 정하기는 줄 없음", ...opts, fn: async () => {
  const n0 = (await moves(I.나)).length;
  ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: I.나, field: "class_id", value: I.B }));
  eq((await moves(I.나)).at(-1), [today, I.A, I.B, "기타", "반편성 표에서 바꿈"]);
  eq((await moves(I.나)).length, n0 + 1);
  eq(await roster(I.B, today), [["가", false], ["나", false]], "오늘 B반 = 가(11-02) · 나(오늘)");
  ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: I.마, field: "class_id", value: I.A }));
  eq(await moves(I.마), [], "첫 반 정하기는 줄 없음");
  ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: I.마, field: "class_id", value: "" }));
  eq(await moves(I.마), [[today, I.A, null, "기타", "반편성 표에서 바꿈"]], "반을 비우는 것도 줄");
}});

Deno.test({ name: "rosterHistory: moves(반 이력 전부, 날짜 차례) · 바뀐 내역에 반 이동·휴회·복귀", ...opts, fn: async () => {
  const h = ok200(await W("viewer", "rosterHistory", { course_id: I.course }));
  const mine = h.moves.filter((m: J) => m.student_id === I.가);
  eq(mine.map((m: J) => [m.on_date, m.from_class, m.to_class, m.kind, m.name, m.by]),
    [["2026-10-01", I.A, I.B, "승급", "가상가", "tch@test.kr"], ["2026-10-01", I.B, I.A, "하락", "가상가", "tch@test.kr"], ["2026-11-02", I.A, I.B, "기타", "가상가", "owner@test.kr"]]);
  ok(h.moves.every((m: J) => !("updated_by" in m)), "이메일 칸은 보내지 않음");
  const whats = h.rows.filter((r: J) => r.student_id === I.나).map((r: J) => r.what);
  ok(whats.includes("휴회") && whats.includes("복귀") && whats.includes("반 이동"), whats.join(","));
  const g = h.rows.find((r: J) => r.student_id === I.가 && r.what === "반 이동" && r.changes["날짜·종류"]?.[1] === "2026-10-01 승급");
  eq(g?.changes["반"], ["A반", "B반"]);
}});

Deno.test({ name: "같이 쓰기: 같은 학생을 같은 from_ver 로 동시에 옮기기·휴회 → 하나만 씀", ...opts, fn: async () => {
  await race(["classMove"], { rounds: 6, ok: 2,
    setup: async () => (await enr(I.가)).ver,
    calls: [(v: number) => W("tch", "classMove", { course_id: I.course, student_id: I.가, to_class: I.A, kind: "하락", from_ver: v }),
      (v: number) => W("owner", "classMove", { course_id: I.course, student_id: I.가, to_class: I.A, kind: "하락", from_ver: v })],
    check: async ([a, b]) => {
      const n = [a, b].filter((x) => x.json.conflict === true).length;
      eq(n, 1, "하나는 충돌");
      // 다음 회도 '이미 그 반' 이 아니게 B 로 돌려 둔다
      await sql`update class.enrollments set class_id = ${I.B} where course_id = ${I.course} and student_id = ${I.가}`;
    } });
  await race(["classPause"], { rounds: 6, ok: 2,
    setup: async () => (await enr(I.다)).ver,
    calls: [(v: number) => W("tch", "classPause", { course_id: I.course, student_id: I.다, paused: true, from_ver: v }),
      (v: number) => W("owner", "classPause", { course_id: I.course, student_id: I.다, paused: true, from_ver: v })],
    check: async ([a, b]) => {
      eq([a.json.conflict === true, b.json.conflict === true].sort(), [false, true]);
      eq((await sql`select count(*)::int as n from class.class_moves where student_id = ${I.다} and kind = '휴회'`)[0].n, 1);
      await sql`delete from class.class_moves where student_id = ${I.다} and kind = '휴회'`;
      await sql`update class.enrollments set status = 'active' where course_id = ${I.course} and student_id = ${I.다}`;
    } });
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
