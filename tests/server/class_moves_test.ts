// 실전특강 반 이력 서버 시험(로컬 Postgres, db_reset 후): 반 옮기기 classMove · 휴회·복귀 classPause · 옛 반편성 표(rosterSave)의 반 칸 · rosterHistory 의 moves.
// 뒤쪽: 담임(0044 · 항목 175) — 반편성 칸 지난 반·담임 · homeroomList · homeroomRotate.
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
  await sql`update class.enrollments set status = 'left' where course_id = ${I.course} and student_id = ${I.라}`; // 날짜 없이 그만둔 학생(0061 앞의 자료) — 어느 날 명단에도 없음. 날짜가 있는 그만둠은 class_carried_test.ts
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

const pset = async (u: string, sid: string, b: J) => W(u, "classPauseSet", { course_id: I.course, student_id: sid, from_ver: (await enr(sid)).ver, ...b });
const spans = async (sid: string) => ok200(await W("viewer", "classHistory", { course_id: I.course, student_id: sid })).periods.map((p: J) => [p.start, p.end]);
Deno.test({ name: "classPauseSet · classHistory: 휴회 넣기(복귀 날 함께 · 비움) · 겹침·붙음·앞날·순서 막기 · 고치기 · 거두기 · 수강 상태 · 바뀐 내역", ...opts, fn: async () => {
  const L = ok200(await W("viewer", "classHistory", { course_id: I.course, student_id: I.다 }));
  eq([L.status, L.periods, L.classes.length > 0, typeof L.ver], ["active", [], true, "number"]);
  eq((await pset("viewer", I.다, { start: "2026-10-05" })).status, 403);
  const p1 = ok200(await pset("tch", I.다, { start: "2026-10-05", end: "2026-10-20", note: "가상 여행" }));
  eq([p1.status, p1.periods.map((p: J) => [p.start, p.end, p.note])], ["active", [["2026-10-05", "2026-10-20", "가상 여행"]]]);
  eq((await moves(I.다)).filter((m) => m[3] === "휴회" || m[3] === "복귀").map((m) => [m[0], m[3]]), [["2026-10-05", "휴회"], ["2026-10-20", "복귀"]]);
  const p2 = ok200(await pset("tch", I.다, { start: "2026-11-01" }));
  eq([p2.status, (await enr(I.다)).status], ["paused", "paused"], "복귀 날을 비우면 휴회 중");
  for (const [b, code] of [[{ start: "2026-10-15", end: "2026-10-18" }, "pause_overlap"], [{ start: "2026-10-20", end: "2026-10-25" }, "pause_overlap"],
    [{ start: "2026-10-21", end: "2026-10-21" }, "bad_request"], [{ start: "2099-01-01" }, "bad_request"]] as [J, string | undefined][]) {
    const r = await pset("tch", I.다, b);
    eq([r.status, r.json.code], [400, code], JSON.stringify(b));
  }
  const id1 = p2.periods[0].id, id2 = p2.periods[1].id;
  eq((await pset("tch", I.다, { id: id1, start: "2026-10-05" })).json.code, "pause_overlap", "앞 기간의 복귀를 비우면 뒤 기간과 겹침");
  ok200(await pset("tch", I.다, { id: id1, start: "2026-10-06", end: "2026-10-25", note: "가상 고침" }));
  eq(await spans(I.다), [["2026-10-06", "2026-10-25"], ["2026-11-01", null]]);
  const back = ok200(await pset("tch", I.다, { id: id2, start: "2026-11-01", end: "2026-11-10" }));
  eq([back.status, await spans(I.다)], ["active", [["2026-10-06", "2026-10-25"], ["2026-11-01", "2026-11-10"]]], "복귀 날 넣기 = 복귀");
  ok200(await pset("tch", I.다, { id: id2, start: "2026-11-01", end: "" }));
  eq((await enr(I.다)).status, "paused", "복귀 날을 지우면 다시 휴회 중");
  const d = ok200(await pset("tch", I.다, { id: id2, drop: true }));
  eq([d.status, await spans(I.다)], ["active", [["2026-10-06", "2026-10-25"]]], "거두면 줄이 없어지고 수강 중");
  eq((await pset("tch", I.다, { id: id2, start: "2026-11-01" })).status, 404, "거둔 휴회는 못 고침");
  const h = ok200(await W("viewer", "rosterHistory", { course_id: I.course }));
  const mine = h.rows.filter((r: J) => r.student_id === I.다);
  ok(["휴회", "휴회 고침", "휴회 거둠"].every((w) => mine.some((r: J) => r.what === w)), mine.map((r: J) => r.what).join(","));
  eq(mine.find((r: J) => r.what === "휴회 거둠").changes["휴회 기간"], ["2026-11-01 ~ 복귀 전", ""]);
  ok200(await pset("owner", I.다, { id: id1, drop: true }));
  eq([await spans(I.다), (await moves(I.다)).filter((m) => m[3] === "휴회" || m[3] === "복귀").length], [[], 0], "다(앞 시험의 입반 · 기타 줄은 그대로)");
}});

Deno.test({ name: "같이 쓰기: 같은 학생 휴회 넣기를 같은 from_ver 로 동시에 → 하나만 씀", ...opts, fn: async () => {
  await race(["classPauseSet"], { rounds: 6, ok: 2,
    setup: async () => (await enr(I.다)).ver,
    calls: [(v: number) => W("tch", "classPauseSet", { course_id: I.course, student_id: I.다, start: "2026-10-05", from_ver: v }),
      (v: number) => W("owner", "classPauseSet", { course_id: I.course, student_id: I.다, start: "2026-10-05", from_ver: v })],
    check: async ([a, b]) => {
      eq([a.json.conflict === true, b.json.conflict === true].sort(), [false, true]);
      eq((await sql`select count(*)::int as n from class.class_moves where student_id = ${I.다} and kind = '휴회'`)[0].n, 1);
      await sql`delete from class.class_moves where student_id = ${I.다} and kind = '휴회'`;
      await sql`update class.enrollments set status = 'active' where course_id = ${I.course} and student_id = ${I.다}`;
    } });
}});

// ---- 담임(0044 · 항목 175): 반편성 칸 지난 반 · 담임(rosterSave 칸 길 · 되돌리기) · homeroomList · homeroomRotate(규칙 넷 — lib/class_homeroom.ts) ----
// 가상 자료: 과정 '담임 과정', 반 P·Q·R, 강사 가상강사가·나·다(가·나만 시간표 칸), 학생 담1~담7, 모의고사 2096학년도 1차(11월)·2차(11월)·3차(12월).
//   환산 총점 = 수학 × 1.2(과학 0점). 1차/2차 수학: 담1 80/90 · 담2 90/80 · 담3 100/100 · 담4 50/60 · 담5 70/없음 · 담6 없음 · 담7 50/60
//   → 차례 담3(200) · 담1(170, 2차 90) · 담2(170, 2차 80) · 담4(110, 이름) · 담7(110) · 담5(점수 빠짐, 이름) · 담6.
const H: J = {};
const hrOf = async () => Object.fromEntries((await sql`select student_id::text as s, homeroom_staff_id::text as h from class.enrollments where course_id = ${H.course}`).map((r) => [r.s, r.h]));
const enrH = async (sid: string) => (await sql`select class_id::int as class_id, ver::int as ver from class.enrollments where course_id = ${H.course} and student_id = ${sid}`)[0];
Deno.test({ name: "담임 준비: 과정·반·강사·시간표·학생·모의고사 셋 · 권한(모의 보기 있는 편집 · 모의 센터 한정 · 수업만)", ...opts, fn: async () => {
  // 모의고사 영역을 센터 범위가 있는 영역으로(센터 한정 계정 hmc 를 만들려고 — 기본 DB 값은 센터 범위 없음)
  await sql`update core.workspace_areas set ready = true, uses_centers = true where workspace_id = 'weiz' and area = 'scores_mock'`;
  const [cen] = await sql`insert into org.centers (workspace_id, name) values ('weiz', '가상센터담임') returning id::int as id`;
  for (const [u, ms] of [["hm", [["class", "editor", null], ["scores_mock", "viewer", null]]], ["hmc", [["class", "editor", null], ["scores_mock", "viewer", [cen.id]]]],
    ["hcv", [["class", "viewer", null]]]] as [string, [string, string, number[] | null][]][]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved",
      memberships: ms.map(([area, role, c]) => ({ workspace_id: "weiz", area, role, ...(c ? { center_ids: c } : {}) })) }));
    T[u] = await login(`${u}@test.kr`);
  }
  ok200(await W("owner", "classSetup", { kind: "course", name: "담임 과정" }));
  H.course = (ok200(await W("owner", "classMeta"))).courses.find((c: J) => c.name === "담임 과정").id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: H.course, name: "담임 학기", starts_on: "2026-09-01", ends_on: "2026-12-31" }));
  for (const n of ["P반", "Q반", "R반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: H.course, name: n }));
  const m = ok200(await W("owner", "classMeta", { course_id: H.course }));
  H.term = m.terms.find((t: J) => t.course_id === H.course).id;
  H.P = m.classes.find((c: J) => c.name === "P반").id;
  for (const n of ["가", "나", "다"]) H[`t${n}`] = (await sql`insert into org.staff (workspace_id, name) values ('weiz', ${`가상강사${n}`}) returning id::text as id`)[0].id;
  const [sl] = await sql`insert into class.slots (term_id, weekday) values (${H.term}, 6) returning id::int as id`;
  await sql`insert into class.slot_cells (slot_id, class_id, staff_id) values (${sl.id}, ${H.P}, ${H.t가})`;
  const [sl2] = await sql`insert into class.slots (term_id, weekday) values (${H.term}, 0) returning id::int as id`;
  await sql`insert into class.slot_cells (slot_id, class_id, staff_id) values (${sl2.id}, ${H.P}, ${H.t나})`;
  for (let i = 1; i <= 7; i++) {
    const s = ok200(await W("owner", "studentSave", { name: `담${i}` }));
    H[`s${i}`] = s.id;
    ok200(await W("owner", "rosterAdd", { course_id: H.course, student_ids: [s.id] }));
  }
  const score: Record<number, [number | null, number | null]> = { 1: [80, 90], 2: [90, 80], 3: [100, 100], 4: [50, 60], 5: [70, null], 6: [null, null], 7: [50, 60] };
  for (const [round, date] of [[1, "2096-11-01"], [2, "2096-11-15"], [3, "2096-12-01"]] as [number, string][]) {
    const [e] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config, created_by, updated_by)
      values ('weiz', 'mock', 2096, ${round}, ${`가상 모의 ${round}`}, ${date}, '{}'::jsonb, 'owner@test.kr', 'owner@test.kr') returning id::int as id`;
    H[`e${round}`] = e.id;
    const it: Record<string, number> = {};
    for (const k of ["math", "sci"]) {
      const [sec] = await sql`insert into assess.sections (assessment_id, key) values (${e.id}, ${k}) returning id::int as id`;
      it[k] = (await sql`insert into assess.items (assessment_id, section_id, no, area, max) values (${e.id}, ${sec.id}, '1', ${k === "math" ? "대수" : "물리"}, 100) returning id::int as id`)[0].id;
    }
    for (let i = 1; i <= 7; i++) {
      const v = round === 3 ? 10 * i : score[i][round - 1];
      if (v == null) continue;
      const [a] = await sql`insert into assess.attempts (assessment_id, kind, student_id) values (${e.id}, 'mock', ${H[`s${i}`]}) returning id::int as id`;
      await sql`insert into assess.item_scores (attempt_id, item_id, score) values (${a.id}, ${it.math}, ${v}), (${a.id}, ${it.sci}, 0)`;
    }
  }
}});

Deno.test({ name: "반편성 칸: 지난 반(20자) · 담임(이 작업공간 강사만) · 바뀐 내역 · 되돌리기", ...opts, fn: async () => {
  const b = { course_id: H.course, student_id: H.s1 };
  eq(ok200(await W("owner", "rosterSave", { ...b, field: "prev_class", value: "가상W2", from: "" })).value, "가상W2");
  eq((await W("owner", "rosterSave", { ...b, field: "prev_class", value: "가".repeat(21) })).status, 400, "21자는 자르지 않고 거절");
  eq(ok200(await W("owner", "rosterSave", { ...b, field: "prev_class", value: "가".repeat(20) })).value, "가".repeat(20), "20자는 그대로");
  // 메모는 500자까지: 넘으면 뒤를 자르지 않고 거절(적어 둔 메모 그대로)
  const memo = "가".repeat(500), memoNow = async () => ok200(await W("owner", "rosterList", { course_id: H.course })).rows.find((r: J) => r.student_id === H.s1).note;
  eq(ok200(await W("owner", "rosterSave", { ...b, field: "note", value: memo, from: "" })).value, memo);
  const long = await W("owner", "rosterSave", { ...b, field: "note", value: memo + "나", from: memo });
  eq([long.status, /500자까지/.test(String(long.json.error))], [400, true], "501자는 거절");
  eq(await memoNow(), memo, "적어 둔 메모 그대로");
  ok200(await W("owner", "rosterSave", { ...b, field: "note", value: "", from: memo }));
  eq((await W("owner", "rosterSave", { ...b, field: "homeroom_staff_id", value: "x" })).status, 400, "강사 번호 꼴 아님");
  eq((await W("owner", "rosterSave", { ...b, field: "homeroom_staff_id", value: "00000000-0000-4000-8000-000000000000" })).status, 400, "없는 강사");
  eq((await W("hcv", "rosterSave", { ...b, field: "homeroom_staff_id", value: H.t다 })).status, 403, "보기 권한");
  eq(ok200(await W("owner", "rosterSave", { ...b, field: "homeroom_staff_id", value: H.t다, from: null })).value, H.t다);
  eq(ok200(await W("owner", "rosterSave", { ...b, field: "homeroom_staff_id", value: H.t가, from: H.t나 })).conflict, true, "그사이 바뀜 → 쓰지 않음");
  const rows = ok200(await W("owner", "rosterList", { course_id: H.course })).rows;
  const r1 = rows.find((r: J) => r.student_id === H.s1);
  eq([r1.prev_class, r1.homeroom_staff_id], ["가".repeat(20), H.t다]);
  const [lg] = await sql`select id::int as id, before, after from class.change_log where student_id = ${H.s1} and field = 'homeroom_staff_id' order by id desc limit 1`;
  eq([lg.before, lg.after], [null, { id: H.t다, name: "가상강사다" }], "담임은 그때 이름으로");
  ok200(await W("owner", "classUndo", { log_id: lg.id }));
  eq((await hrOf())[H.s1], null, "되돌리기 → 담임 없음");
  ok200(await W("owner", "rosterSave", { ...b, field: "homeroom_staff_id", value: H.t다 }));
}});

Deno.test({ name: "homeroomList: 모의 보기 권한이 없으면 점수 없음 · 있으면 11월 두 시험 합계(처음 고름) · 시간표 강사", ...opts, fn: async () => {
  const v = ok200(await W("hcv", "homeroomList", { course_id: H.course }));
  eq(v.mock, null, "수업 권한만으로는 모의고사 점수가 보이지 않음");
  ok(v.rotate_why, "보기 계정은 돌려 맡기 못 함(까닭 글)");
  eq(v.staff.filter((s: J) => s.tt.length).map((s: J) => s.name).sort(), ["가상강사가", "가상강사나"]);
  const o = ok200(await W("hm", "homeroomList", { course_id: H.course }));
  eq([o.mock.pair.a.id, o.mock.pair.b.id], [H.e1, H.e2], "가장 최근 학년도의 11월 시험 둘(앞 = 1차)");
  eq(o.rotate_why, "");
  const sum = Object.fromEntries(o.mock.pair.rows.map((r: J) => [r.student_id, Math.round(r.sum * 10) / 10]));
  eq(sum, { [H.s1]: 204, [H.s2]: 204, [H.s3]: 240, [H.s4]: 132, [H.s7]: 132 }, "두 시험 모두 본 학생만(환산 = 수학 × 1.2)");
  const sw = ok200(await W("hm", "homeroomList", { course_id: H.course, exam_a: H.e3, exam_b: H.e2 }));
  eq([sw.mock.pair.a.id, sw.mock.pair.b.id], [H.e2, H.e3], "고른 차례와 상관없이 앞 차수 = 1차");
  // 모의 종합 반영을 끈 시험은 처음에 고르지 않음(직접 고르면 됨) · 만점이 다른 두 시험은 만점을 따로 보냄
  eq(o.mock.pair.full.map((x: number) => Math.round(x * 10) / 10), [186.7, 186.7], "시험마다 환산 만점(수학 100 × 1.2 + 과학 100 × 2/3)");
  const first = async () => { const p = ok200(await W("hm", "homeroomList", { course_id: H.course })).mock.pair; return p && [p.a.id, p.b.id]; };
  const total = async (id: number, v: boolean) => { await sql`update assess.assessments set in_mock_total = ${v} where id = ${id}`; };
  await total(H.e2, false);
  eq(await first(), [H.e1, H.e3], "끈 시험을 뺀 나머지에서 고름");
  const own = ok200(await W("hm", "homeroomList", { course_id: H.course, exam_a: H.e1, exam_b: H.e2 })).mock;
  eq([own.pair.b.id, own.exams.length >= 3], [H.e2, true], "끈 시험도 목록에 있고 직접 고를 수 있음");
  await sql`update assess.items set max = 80 where assessment_id = ${H.e2} and area = '물리'`;
  const df = ok200(await W("hm", "homeroomList", { course_id: H.course, exam_a: H.e1, exam_b: H.e2 })).mock.pair;
  eq([...df.full, df.max].map((x: number) => Math.round(x * 10) / 10), [186.7, 173.3, 360], "만점이 다른 두 시험");
  await sql`update assess.items set max = 100 where assessment_id = ${H.e2} and area = '물리'`;
  await total(H.e1, false); await total(H.e3, false);
  const none = ok200(await W("hm", "homeroomList", { course_id: H.course })).mock;
  ok(none.exams.length >= 3 && (none.pair === null || ![none.pair.a.id, none.pair.b.id].some((x: number) => [H.e1, H.e2, H.e3].includes(x))), "켠 시험이 둘보다 적으면 끈 시험으로 채우지 않음");
  for (const id of [H.e1, H.e2, H.e3]) await total(id, true);
  eq(await first(), [H.e1, H.e2], "다시 켜면 그대로");
  eq(ok200(await W("hmc", "homeroomList", { course_id: H.course })).mock.pair.rows.length, 0, "모의 센터 한정 → 그 센터 응시 줄만(여기서는 없음)");
  ok(ok200(await W("hmc", "homeroomList", { course_id: H.course })).rotate_why);
}});

Deno.test({ name: "환산 비율이 잘못된 시험(0 · 1/0)을 고르면: 목록은 까닭을 주고 나눠 주기는 400(이름순으로 나누지 않음)", ...opts, fn: async () => {
  const [was] = await sql`select config from assess.assessments where id = ${H.e2}`;
  try {
    for (const bad of ["0", "1/0"]) {
      await sql`update assess.assessments set config = jsonb_set(jsonb_set(config, '{conv}', coalesce(config->'conv', '{}'::jsonb)), '{conv,math}', to_jsonb(${bad}::text)) where id = ${H.e2}`;
      const p = ok200(await W("hm", "homeroomList", { course_id: H.course, exam_a: H.e1, exam_b: H.e2 })).mock.pair;
      eq(p.rows.length, 0, bad);
      ok(p.bad.includes("환산 비율이 잘못돼") && p.bad.includes(`수학 "${bad}"`), p.bad);
      const before = await hrOf(), r = await W("hm", "homeroomRotate", { course_id: H.course, exam_a: H.e1, exam_b: H.e2, staff_ids: [H.t나, H.t가], apply: true });
      eq([r.status, r.json.error], [400, p.bad]);
      eq(await hrOf(), before, "담임은 그대로");
    }
  } finally { await sql`update assess.assessments set config = ${sql.json(was.config)} where id = ${H.e2}`; }
}});

Deno.test({ name: "학기마다 선생님이 다름: '자기 반' · 담임 탭의 맡은 반은 고른 학기 것만 · 지난 학기에만 맡은 선생님 · 새 학기 시간표 전 · 다른 과정의 학기는 막음", ...opts, fn: async () => {
  // hm(수업 입력) = 가상강사가: 담임 학기에 P반을 맡음. 다음 학기에는 가상강사다가 P반을 맡음
  await sql`update org.staff set email = 'hm@test.kr' where id = ${H.t가}`;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: H.course, name: "다음 학기", starts_on: "2027-01-01", ends_on: "2027-06-30" }));
  const t2 = ok200(await W("owner", "classMeta")).terms.find((t: J) => t.name === "다음 학기").id as number;
  const own = async (term?: number) => ok200(await W("hm", "rosterList", { course_id: H.course, term_id: term })).own;
  const s = H.s6, before = await enrH(s);
  await sql`update class.enrollments set class_id = ${H.P} where course_id = ${H.course} and student_id = ${s}`;
  const memo = (term?: number) => W("hm", "rosterSave", { course_id: H.course, term_id: term, student_id: s, field: "note", value: `가상 ${term ?? "없음"}` });
  const pause = async (term?: number) => (await W("hm", "classPause", { course_id: H.course, term_id: term, student_id: s, paused: true, from_ver: (await enrH(s)).ver })).status;
  eq([await own(H.term), await own(t2), await own()], [[H.P], [H.P], [H.P]], "다음 학기 시간표에 선생님이 아직 없으면 전처럼 모든 학기");
  const [sl] = await sql`insert into class.slots (term_id, weekday) values (${t2}, 6) returning id::int as id`;
  await sql`insert into class.slot_cells (slot_id, class_id, staff_id) values (${sl.id}, ${H.P}, ${H.t다})`;
  eq([await own(H.term), await own(t2), await own()], [[H.P], [], [H.P]], "다음 학기에는 맡은 반이 없음(null 이면 묻지도 막지도 않게 되므로 빈 목록)");
  eq([(await memo(H.term)).status, (await memo(t2)).status, (await memo()).status], [200, 403, 200]);
  eq(await pause(t2), 403, "휴회도 고른 학기 것만");
  eq((await W("hm", "classMove", { course_id: H.course, term_id: t2, student_id: s, to_class: H.P, from_ver: (await enrH(s)).ver })).status, 400, "이미 그 반");
  eq((await W("hm", "classHistory", { course_id: H.course, term_id: t2, student_id: s })).json.own, []);
  eq(ok200(await W("owner", "rosterList", { course_id: H.course, term_id: t2 })).own, null, "원장은 가리지 않음");
  const tt = async (term?: number) => (ok200(await W("owner", "homeroomList", { course_id: H.course, term_id: term })).staff as J[]).filter((x) => x.tt.length).map((x) => x.name).sort();
  eq([await tt(H.term), await tt(t2), await tt()], [["가상강사가", "가상강사나"], ["가상강사다"], ["가상강사가", "가상강사나", "가상강사다"]], "담임 탭의 맡은 반 · 과목");
  eq((await W("owner", "rosterList", { course_id: H.course, term_id: I.term })).status, 400, "다른 과정의 학기");
  // 뒤 시험이 보던 자료로 되돌림
  await sql`delete from class.slots where id = ${sl.id}`; await sql`delete from class.terms where id = ${t2}`;
  await sql`update org.staff set email = null where id = ${H.t가}`;
  await sql`update class.enrollments set class_id = ${before.class_id}, note = '' where course_id = ${H.course} and student_id = ${s}`;
}});

Deno.test({ name: "homeroomRotate: 권한 · 값 검사 · 미리보기(쓰지 않음) · 규칙 차례 · 적용(바뀐 학생만 · 바뀐 내역) · 다시 적용 0명", ...opts, fn: async () => {
  const b = { course_id: H.course, exam_a: H.e1, exam_b: H.e2, staff_ids: [H.t나, H.t가] };
  eq((await W("hcv", "homeroomRotate", b)).status, 403, "보기");
  eq((await W("hmc", "homeroomRotate", b)).status, 403, "모의 센터 한정");
  eq((await W("tch", "homeroomRotate", b)).status, 403, "모의 권한 없는 편집");
  for (const x of [{ staff_ids: [] }, { staff_ids: [H.t가, H.t가] }, { staff_ids: ["00000000-0000-4000-8000-000000000000"] }, { staff_ids: ["x"] }, { exam_b: H.e1 }, { exam_a: "" }] as J[]) {
    eq((await W("hm", "homeroomRotate", { ...b, ...x })).status, 400, JSON.stringify(x));
  }
  const before = await hrOf();
  const p = ok200(await W("hm", "homeroomRotate", b));
  eq(await hrOf(), before, "미리보기는 쓰지 않음"); eq("need_ack" in p, false, "미리보기 답에는 need_ack 가 없음(다시 받으면 끊김 띠가 걷힘)");
  const want = [[3, "나"], [1, "가"], [2, "나"], [4, "가"], [7, "나"], [5, "가"], [6, "나"]];
  eq(p.rows.map((r: J) => [r.student_id, r.staff_id, r.order]), want.map(([i, t], k) => [H[`s${i}`], H[`t${t}`], k + 1]), "합계 → 2차 → 이름, 점수 빠진 학생은 맨 뒤 이름순, 선생님 차례대로 한 명씩");
  eq([p.changed, p.overwrite], [7, 1], "담1 은 이미 담임(다)이 있어 덮어씀");
  const n0 = (await sql`select count(*)::int as n from class.change_log where field = 'homeroom_staff_id'`)[0].n;
  const a = ok200(await W("hm", "homeroomRotate", { ...b, apply: true }));
  eq([a.changed, "need_ack" in a], [7, false], "쓴 답에는 need_ack 가 없음");
  const now = await hrOf();
  for (const [i, t] of want) eq(now[H[`s${i}`]], H[`t${t}`], `담${i}`);
  eq((await sql`select count(*)::int as n from class.change_log where field = 'homeroom_staff_id'`)[0].n, n0 + 7, "학생마다 바뀐 내역 한 줄");
  const again = ok200(await W("hm", "homeroomRotate", { ...b, apply: true })); eq([again.changed, "need_ack" in again], [0, false], "같은 조건 다시 적용 → 바뀌는 학생 없음");
  // 적용 뒤에도 한 명씩 손으로 바꿀 수 있음
  eq(ok200(await W("hm", "rosterSave", { course_id: H.course, student_id: H.s6, field: "homeroom_staff_id", value: H.t다, from: H.t나 })).value, H.t다);
}});

// 담임 기록의 '이전' 은 선생님 번호(글자)라 반 번호로 읽으면 DB 가 거절해 [바뀐 내역]이 통째로 안 열렸다(12-29)
Deno.test({ name: "바뀐 내역: 담임을 바꿈 · 비움 · 돌려 맡기 뒤에도 열림(선생님 이름 앞 · 뒤) · 하나씩 되돌리기 · 없어진 선생님으로는 못 되돌림", ...opts, fn: async () => {
  const set = async (value: string | null) => ok200(await W("owner", "rosterSave", { course_id: H.course, student_id: H.s1, field: "homeroom_staff_id", value }));
  const logs = async (n: number) => ok200(await W("owner", "classLog", { course_id: H.course, screen: "roster", student_id: H.s1, limit: n })).rows.map((r: J) => ({ id: r.id, f: r.field, ko: [r.before_ko, r.after_ko], undo: r.can_undo }));
  await set(H.t가); await set(H.t다); await set(null);
  const L = await logs(2);
  eq(L.map((x: J) => [x.f, x.ko, x.undo]), [["homeroom_staff_id", ["가상강사다", "빈칸"], true], ["homeroom_staff_id", ["가상강사가", "가상강사다"], false]], "이름으로 보이고, 가장 최근 것만 되돌릴 수 있음");
  // 비운 것 되돌리기 → 다시 가상강사다. 되돌린 기록도 되돌릴 수 있음(→ 다시 빈칸)
  ok200(await W("owner", "classUndo", { log_id: L[0].id }));
  eq((await hrOf())[H.s1], H.t다);
  const [u] = await logs(1);
  eq([u.ko, u.undo], [["빈칸", "가상강사다"], true]);
  ok200(await W("owner", "classUndo", { log_id: u.id }));
  eq((await hrOf())[H.s1], null);
  // 돌려 맡기 뒤(있던 담임을 덮어쓴 기록이 여럿)
  await set(H.t다);
  const r = ok200(await W("hm", "homeroomRotate", { course_id: H.course, exam_a: H.e1, exam_b: H.e2, staff_ids: [H.t가, H.t나], apply: true }));
  ok(r.changed > 1);
  const all = ok200(await W("owner", "classLog", { course_id: H.course, screen: "roster", limit: 100 })).rows.filter((x: J) => x.field === "homeroom_staff_id");
  ok(all.length > r.changed && all.every((x: J) => ["빈칸", "가상강사가", "가상강사나", "가상강사다"].includes(x.before_ko)), "모두 선생님 이름");
  const top = all.find((x: J) => x.student_id === H.s1);
  ok200(await W("owner", "classUndo", { log_id: top.id }));
  eq((await hrOf())[H.s1], H.t다, "돌려 맡기 한 줄 되돌리기");
  // 되돌아갈 선생님이 그사이 없어짐: 목록에서 되돌리기가 없고, 눌러도 까닭을 알리며 거절
  const gone = ok200(await W("owner", "staffSave", { name: "가상강사갈" })).id ?? (await sql`select id::text as id from org.staff where name = '가상강사갈'`)[0].id;
  await set(gone); await set(H.t가);
  await sql`delete from org.staff where id = ${gone}`;
  const [g] = await logs(1);
  eq([g.ko, g.undo], [["가상강사갈", "가상강사가"], false]);
  eq((await W("owner", "classUndo", { log_id: g.id })).status, 400);
  await set(H.t다);
}});

Deno.test({ name: "담임을 학기마다(0057): 고른 학기에만 적음 · 적지 않은 학기는 앞 학기를 이어받음 · 되돌리기 · 돌려 맡기 · 반 담임 · 집중관리 · 학기 지우기 막음", ...opts, fn: async () => {
  const term = async (name: string, a: string, b: string) => {
    ok200(await W("owner", "classSetup", { kind: "term", course_id: H.course, name, starts_on: a, ends_on: b }));
    return ok200(await W("owner", "classMeta")).terms.find((t: J) => t.name === name).id as number;
  };
  const t2 = await term("가상 둘째 학기", "2027-01-01", "2027-06-30"), t3 = await term("가상 셋째 학기", "2027-07-01", "2027-12-31");
  await sql`update class.enrollments set homeroom_staff_id = ${H.t가} where course_id = ${H.course}`;
  await sql`update class.classes set homeroom_staff_id = ${H.t가} where id = ${H.P}`;
  const raw = await hrOf(), S7 = H.s7 as string;
  const kid = async (t?: number, sid = S7) => ok200(await W("owner", "rosterList", { course_id: H.course, term_id: t })).rows.find((r: J) => r.student_id === sid).homeroom_staff_id;
  const three = async (sid = S7) => [await kid(H.term, sid), await kid(t2, sid), await kid(t3, sid), await kid(undefined, sid)];
  const put = (t: number | undefined, value: string | null, from: string | null) => W("owner", "rosterSave", { course_id: H.course, term_id: t, student_id: S7, field: "homeroom_staff_id", value, from });

  eq(await three(), [H.t가, H.t가, H.t가, H.t가], "아직 아무 학기도 적지 않음 → 모두 과정의 담임");
  eq(ok200(await put(t2, H.t나, H.t가)).value, H.t나);
  eq(await three(), [H.t가, H.t나, H.t나, H.t가], "둘째 학기부터 바뀜(셋째는 이어받음) · 첫 학기는 그대로");
  eq(await hrOf(), raw, "과정에 적힌 담임은 그대로");
  eq(ok200(await put(t2, H.t다, H.t가)).conflict, true, "그 학기의 지금 담임과 견줌");
  eq(ok200(await put(t3, null, H.t나)).value, null);
  eq(await three(), [H.t가, H.t나, null, H.t가], "셋째 학기는 담임 없음(앞 학기 · 과정의 담임으로 돌아가지 않음)");
  // 다른 칸을 고쳐도 담임이 과정 쪽으로 새지 않음
  ok200(await W("owner", "rosterSave", { course_id: H.course, term_id: t2, student_id: S7, field: "note", value: "가상 메모" }));
  eq([await hrOf(), await three()], [raw, [H.t가, H.t나, null, H.t가]]);
  // 바뀐 내역 · 되돌리기는 적은 학기에만
  const logs = async () => await sql`select id::int as id, term_id::int as t, label from class.change_log where student_id = ${S7} and field = 'homeroom_staff_id' order by id desc limit 2`;
  const [l3, l2] = await logs();
  eq([[l3.t, l3.label], [l2.t, l2.label]], [[t3, "가상 셋째 학기"], [t2, "가상 둘째 학기"]]);
  ok200(await W("owner", "classUndo", { log_id: l2.id })); // 셋째 학기의 더 나중 기록이 막지 않음
  eq(await three(), [H.t가, H.t가, null, H.t가]);
  eq((await W("owner", "classUndo", { log_id: l2.id })).status, 409, "이미 되돌린 기록");
  ok200(await put(t2, H.t나, H.t가));

  // 돌려 맡기: 고른 학기에만
  const rot = { course_id: H.course, term_id: t2, exam_a: H.e1, exam_b: H.e2, staff_ids: [H.t나, H.t다], apply: true };
  const r = ok200(await W("hm", "homeroomRotate", rot));
  eq(r.changed > 0, true);
  const L = ok200(await W("hm", "homeroomList", { course_id: H.course, term_id: t2 })).students as J[];
  eq(L.map((x) => [x.student_id, x.homeroom_staff_id]).sort(), (r.rows as J[]).map((x) => [x.student_id, x.staff_id]).sort());
  eq(ok200(await W("hm", "homeroomRotate", rot)).changed, 0);
  eq([await hrOf(), await kid(H.term)], [raw, H.t가], "과정 · 첫 학기는 그대로");

  // 반 담임: 칸 저장 · 반 고치기 모두 고른 학기에만
  const cell = (t: number | undefined, value: string | null, from: string | null) => W("owner", "setupCell", { kind: "class", id: H.P, term_id: t, field: "homeroom_staff_id", value, from });
  const homes = async () => { const m = ok200(await W("owner", "classMeta")); return [m.classes.find((c: J) => c.id === H.P).homeroom_staff_id, (m.homerooms as J[]).filter((x) => x.class_id === H.P).map((x) => [x.term_id, x.staff_id])]; };
  eq(await homes(), [H.t가, []]);
  const c1 = ok200(await cell(t2, H.t나, H.t가));
  eq([c1.value, c1.row.homeroom_staff_id, await homes()], [H.t나, H.t나, [H.t가, [[t2, H.t나]]]]);
  eq(ok200(await cell(t2, H.t다, H.t가)).conflict, true);
  ok200(await W("owner", "classSetup", { kind: "class", course_id: H.course, term_id: t3, id: H.P, name: "P반", homeroom_staff_id: "" }));
  eq(await homes(), [H.t가, [[t2, H.t나], [t3, null]]]);
  eq((await W("owner", "setupCell", { kind: "class", id: H.P, term_id: I.term, field: "homeroom_staff_id", value: null })).status, 400, "다른 과정의 학기");
  const fc = async (t: number) => ok200(await W("owner", "focusData", { term_id: t })).classes.find((c: J) => c.id === H.P).homeroom_staff_id;
  eq([await fc(H.term), await fc(t2), await fc(t3)], [H.t가, H.t나, null], "집중관리의 반 담임도 그 학기 것");

  // 담임을 적은 학기는 말없이 지워지지 않음 · 선생님을 지우면 빈 값
  const del = await W("owner", "classSetup", { kind: "term", course_id: H.course, id: t3, name: "x", remove: true });
  eq([del.status, /이 학기 담임 2/.test(String(del.json.error))], [400, true], String(del.json.error));
  // migration 을 다시 돌려도 그대로, 넣기 앞 · 뒤에 보는 SQL 은 쓰지 않고 돈다
  const before = JSON.stringify(await homes()), read = (f: string) => Deno.readTextFileSync(new URL(`../../${f}`, import.meta.url));
  await sql.unsafe(read("supabase/migrations/0057_class_term_homerooms.sql"));
  const sel = (rs: unknown) => (rs as J[][]).find((x) => x.length)!;
  const pre = sel(await sql.unsafe(read("tools/live-check/0057_before.sql"))), post = sel(await sql.unsafe(read("tools/live-check/0057_after.sql")));
  eq(post.slice(0, 2).map((x) => [x["줄 수"], x["담임이 있는 줄"], x["담임 지문"]]), pre.map((x) => [x["줄 수"], x["담임이 있는 줄"], x["담임 지문"]]), "넣기 앞과 뒤의 같은 줄");
  eq(post.slice(2).map((x) => [x["접근 막음"], Number(x["줄 수"]) > 0]), [[true, true], [true, true]]);
  eq(JSON.stringify(await homes()), before);

  await sql`delete from class.terms where id in (${t2}, ${t3})`;
  await sql`update class.classes set homeroom_staff_id = null where id = ${H.P}`;
  await sql`update class.enrollments set homeroom_staff_id = null, note = '' where course_id = ${H.course}`;
}});

Deno.test({ name: "담임 이어받기(총괄 결정 12-30): 과정 값만 · 첫 학기만 적음 · 둘째 학기에 바꿈 · 뒤 학기는 앞으로 안 감 · 만든 차례가 아니라 시작일 · 시작일 없는 학기 · 다른 과정", ...opts, fn: async () => {
  const mk = async (course: number, name: string, a: string | null) => (await sql`insert into class.terms (course_id, name, starts_on) values (${course}, ${name}, ${a}) returning id::int as id`)[0].id as number;
  // 만든 차례를 일부러 뒤섞음: 셋째 → 첫째 → 둘째 · 시작일 없는 학기. H.term(2026-09-01)은 모두보다 앞
  const c = await mk(H.course, "이음 셋째", "2028-07-01"), a = await mk(H.course, "이음 첫째", "2027-07-01"), b = await mk(H.course, "이음 둘째", "2028-01-01"), z = await mk(H.course, "이음 날짜 없음", null);
  const [oc] = await sql`insert into class.courses (workspace_id, name) values ('weiz', '이음 다른 과정') returning id::int as id`, ot = await mk(oc.id, "다른 과정 학기", "2020-01-01");
  const kid = H.s2 as string, all = [H.term as number, a, b, c, z];
  await sql`update class.enrollments set homeroom_staff_id = ${H.t가} where course_id = ${H.course} and student_id = ${kid}`;
  await sql`update class.classes set homeroom_staff_id = ${H.t가} where id = ${H.P}`;
  await sql`insert into class.term_student_homerooms (term_id, student_id, staff_id) values (${ot}, ${kid}, ${H.t다})`; // 다른 과정의 앞선 학기는 이어받지 않음
  // 학생: 반편성 · 담임 탭이 같은 값 / 반: 집중관리
  const kids = async () => { const o: (string | null)[] = []; for (const t of all) { const x = ok200(await W("owner", "rosterList", { course_id: H.course, term_id: t })).rows.find((r: J) => r.student_id === kid).homeroom_staff_id;
    eq(ok200(await W("owner", "homeroomList", { course_id: H.course, term_id: t })).students.find((r: J) => r.student_id === kid).homeroom_staff_id, x); o.push(x); } return o; };
  const cls = async () => { const o: (string | null)[] = []; for (const t of all) o.push(ok200(await W("owner", "focusData", { term_id: t })).classes.find((k: J) => k.id === H.P).homeroom_staff_id); return o; };
  const set = async (t: number, value: string | null, from: string | null) => {
    eq(ok200(await W("owner", "rosterSave", { course_id: H.course, term_id: t, student_id: kid, field: "homeroom_staff_id", value, from })).value, value);
    eq(ok200(await W("owner", "setupCell", { kind: "class", id: H.P, term_id: t, field: "homeroom_staff_id", value, from })).value, value);
  };
  const both = async (want: (string | null)[], m: string) => { eq(await kids(), want, `학생 · ${m}`); eq(await cls(), want, `반 · ${m}`); };
  await both([H.t가, H.t가, H.t가, H.t가, H.t가], "과정 값만 있음");
  await set(a, H.t나, H.t가);
  await both([H.t가, H.t나, H.t나, H.t나, H.t나], "첫째만 적음 → 뒤 학기가 이어받고, 그보다 앞 학기는 과정 값");
  await set(b, H.t다, H.t나);
  await both([H.t가, H.t나, H.t다, H.t다, H.t다], "둘째에 바꿈 → 비어 있는 셋째는 가장 가까운 둘째 것");
  await set(z, H.t가, H.t다);
  await both([H.t가, H.t나, H.t다, H.t다, H.t가], "뒤 학기에 적은 것은 앞 학기로 가지 않음");
  await set(b, null, H.t다);
  await both([H.t가, H.t나, null, null, H.t가], "'담임 없음'으로 적은 것도 이어받음");
  await sql`delete from class.terms where id = any(${[a, b, c, z, ot]})`; await sql`delete from class.courses where id = ${oc.id}`;
  await sql`update class.classes set homeroom_staff_id = null where id = ${H.P}`;
  await sql`update class.enrollments set homeroom_staff_id = null where course_id = ${H.course}`;
}});

Deno.test({ name: "그 학기에서 고른 담임은 이어받던 분과 같아도 그 학기에 남음(한 명씩 · 돌려 맡기 · 반 담임): 앞 학기를 고쳐도 그대로 · 처음 적은 것을 되돌리면 다시 이어받음 · 미리 본 뒤 달라졌으면 적용하지 않고 알림", ...opts, fn: async () => {
  const t2 = (await sql`insert into class.terms (course_id, name, starts_on) values (${H.course}, '남김 둘째', '2027-07-01') returning id::int as id`)[0].id as number;
  await sql`update class.enrollments set homeroom_staff_id = ${H.t가} where course_id = ${H.course}`; await sql`update class.classes set homeroom_staff_id = ${H.t가} where id = ${H.P}`;
  const at = async (t: number, sid: string) => { const r = ok200(await W("owner", "rosterList", { course_id: H.course, term_id: t })).rows.find((x: J) => x.student_id === sid); return [r.homeroom_staff_id, r.home_inh]; };
  const put = async (t: number, sid: string, value: string | null, from: string | null) => ok200(await W("owner", "rosterSave", { course_id: H.course, term_id: t, student_id: sid, field: "homeroom_staff_id", value, from }));
  const A = H.s7 as string, B = H.s2 as string, last = async (sid: string) => (await sql`select id::int as id, row_new from class.change_log where student_id = ${sid} and field = 'homeroom_staff_id' order by id desc limit 1`)[0];
  eq([await at(H.term, A), await at(t2, A)], [[H.t가, false], [H.t가, true]], "첫 학기는 이어받을 앞 학기가 없음");
  // 한 명씩: 같은 분을 고름
  eq((await put(t2, A, H.t가, H.t가)).value, H.t가); eq(await at(t2, A), [H.t가, false]);
  await put(H.term, A, H.t나, H.t가); eq([await at(H.term, A), await at(t2, A)], [[H.t나, false], [H.t가, false]], "앞 학기를 고쳐도 둘째는 그대로");
  // 처음 적은 것을 되돌림 → 다시 이어받음 → 앞 학기를 따라감. 되돌린 것을 다시 되돌리면 이 학기에 다시 적힘
  await put(t2, B, H.t다, H.t가); const l1 = await last(B); eq(l1.row_new, true);
  eq(ok200(await W("owner", "classUndo", { log_id: l1.id })).value, H.t가); eq(await at(t2, B), [H.t가, true], "되돌리면 이어받음");
  const l2 = await last(B); await put(H.term, B, H.t나, H.t가); eq(await at(t2, B), [H.t나, true], "앞 학기를 따라감");
  await put(H.term, B, H.t가, H.t나); ok200(await W("owner", "classUndo", { log_id: l2.id })); eq(await at(t2, B), [H.t다, false], "되돌리기를 되돌림");
  const l3 = await last(B); ok200(await W("owner", "classUndo", { log_id: l3.id })); eq(await at(t2, B), [H.t가, true]);
  // 이미 이 학기에 적은 것을 고친 기록은 되돌려도 이 학기 것
  await put(t2, A, H.t다, H.t가); const l4 = await last(A); eq(l4.row_new, false); ok200(await W("owner", "classUndo", { log_id: l4.id })); eq(await at(t2, A), [H.t가, false]);
  // 돌려 맡기: 바뀌지 않는 학생도 이 학기에 적힘
  const rot = { course_id: H.course, term_id: t2, exam_a: H.e1, exam_b: H.e2, staff_ids: [H.t가, H.t나] }, seen = (r: J) => (r.rows as J[]).map((x) => [x.student_id, x.before, x.staff_id]);
  const own = async () => (await sql`select student_id::text as s, staff_id::text as h from class.term_student_homerooms where term_id = ${t2} order by s`).map((r) => [r.s, r.h]);
  const pre = ok200(await W("hm", "homeroomRotate", rot)); eq([pre.keep > 0, pre.changed + pre.keep >= 6], [true, true], `이어받은 그대로 ${pre.keep}명`);
  // 미리 본 사이 다른 분이 다른 차례로 적용 → 알리고 쓰지 않음 → 새 미리 보기로 다시 적용
  const other = { ...rot, staff_ids: [H.t나, H.t다] };
  ok200(await W("owner", "homeroomRotate", { ...other, apply: true })); const was = await own(); eq(was.length, 7);
  const st = ok200(await W("hm", "homeroomRotate", { ...rot, apply: true, seen: seen(pre) })); eq([st.stale, st.need_ack, await own()], [true, true, was], "앞 사람 것이 그대로 · 쓰지 않은 답");
  const done = ok200(await W("hm", "homeroomRotate", { ...rot, apply: true, seen: seen(st) })), now = await own(); eq([done.stale, done.need_ack, now.length], [undefined, undefined, 7]);
  eq(now, (done.rows as J[]).map((x) => [x.student_id, x.staff_id]).sort());
  await sql`delete from class.term_student_homerooms where term_id = ${t2}`; ok200(await W("hm", "homeroomRotate", { ...rot, apply: true })); // 옛 화면(seen 없음)도 그대로 됨
  for (const [sid] of now) await sql`insert into class.term_student_homerooms (term_id, student_id, staff_id) values (${H.term}, ${sid}, ${H.t다}) on conflict (term_id, student_id) do update set staff_id = excluded.staff_id`;
  eq(await own(), now); eq(ok200(await W("hm", "homeroomList", { course_id: H.course, term_id: t2 })).students.map((x: J) => [x.student_id, x.homeroom_staff_id]).sort(), now, "앞 학기를 모두 고쳐도 나눠 준 7명은 그대로");
  // 같은 순간에 둘이 적용: 하나만 쓰고 하나는 알림
  let ps: J[] = [];
  await race(["homeroomRotate"], {
    rounds: 3, ok: 2,
    setup: async () => { await sql`delete from class.term_student_homerooms where term_id = ${t2}`; ps = [ok200(await W("hm", "homeroomRotate", rot)), ok200(await W("owner", "homeroomRotate", other))]; },
    calls: [() => W("hm", "homeroomRotate", { ...rot, apply: true, seen: seen(ps[0]) }), () => W("owner", "homeroomRotate", { ...other, apply: true, seen: seen(ps[1]) })],
    check: async ([x, y]) => { eq([x.json.stale === true, y.json.stale === true].sort(), [false, true]); const win = x.json.stale ? y.json : x.json; eq(await own(), (win.rows as J[]).map((r) => [r.student_id, r.staff_id]).sort()); },
  });
  // 반 담임
  const cell = (t: number, value: string | null, from: string | null) => W("owner", "setupCell", { kind: "class", id: H.P, term_id: t, field: "homeroom_staff_id", value, from });
  const fc = async (t: number) => ok200(await W("owner", "focusData", { term_id: t })).classes.find((c: J) => c.id === H.P).homeroom_staff_id;
  eq(ok200(await cell(t2, H.t가, H.t가)).value, H.t가); ok200(await cell(H.term, H.t나, H.t가)); eq([await fc(H.term), await fc(t2)], [H.t나, H.t가], "반 담임도 같음");
  await sql`delete from class.terms where id = ${t2}`; await sql`delete from class.term_student_homerooms where term_id = ${H.term}`; await sql`delete from class.term_class_homerooms where term_id = ${H.term}`;
  await sql`update class.classes set homeroom_staff_id = null where id = ${H.P}`; await sql`update class.enrollments set homeroom_staff_id = null where course_id = ${H.course}`;
}});

Deno.test({ name: "같이 쓰기: 담임 돌려 맡기 적용 둘이 같은 순간 → 둘 다 200 · 결과는 한 가지(학생 줄 잠금)", ...opts, fn: async () => {
  await race(["homeroomRotate"], {
    rounds: 3, ok: 2,
    setup: async () => { await sql`update class.enrollments set homeroom_staff_id = null where course_id = ${H.course}`; },
    calls: [() => W("hm", "homeroomRotate", { course_id: H.course, exam_a: H.e1, exam_b: H.e2, staff_ids: [H.t가, H.t나], apply: true }),
      () => W("owner", "homeroomRotate", { course_id: H.course, exam_a: H.e1, exam_b: H.e2, staff_ids: [H.t가, H.t나], apply: true })],
    check: async ([x, y]) => {
      eq(x.json.changed + y.json.changed, 7, "한쪽이 7명을 쓰면 다른 쪽은 0명");
      eq(Object.values(await hrOf()).filter((h) => h == null).length, 0);
    },
  });
  // 학기를 고른 채(0057) 둘이 같은 순간: 학기 줄은 잠근 뒤에 읽어야 뒤 사람이 앞 사람 것을 본다
  const kids = async () => (await sql`select student_id::text as s, staff_id::text as h from class.term_student_homerooms where term_id = ${H.term}`).map((r) => [r.s, r.h]);
  await sql`update class.enrollments set homeroom_staff_id = null where course_id = ${H.course}`;
  await race(["homeroomRotate"], {
    rounds: 3, ok: 2,
    setup: async () => { await sql`delete from class.term_student_homerooms where term_id = ${H.term}`; },
    calls: [() => W("hm", "homeroomRotate", { course_id: H.course, term_id: H.term, exam_a: H.e1, exam_b: H.e2, staff_ids: [H.t가, H.t나], apply: true }),
      () => W("owner", "homeroomRotate", { course_id: H.course, term_id: H.term, exam_a: H.e1, exam_b: H.e2, staff_ids: [H.t가, H.t나], apply: true })],
    check: async ([x, y]) => { eq([x.json.changed + y.json.changed, (await kids()).length, Object.values(await hrOf()).every((h) => h == null)], [7, 7, true]); },
  });
  // 한 학생 담임을 두 분이 같은 '고치기 전 값'으로: 하나만 저장, 하나는 충돌
  const one = (u: string, v: string) => () => W(u, "rosterSave", { course_id: H.course, term_id: H.term, student_id: H.s2, field: "homeroom_staff_id", value: v, from: null });
  await race(["rosterSave"], {
    rounds: 3, ok: 2,
    setup: async () => { await sql`delete from class.term_student_homerooms where term_id = ${H.term}`; },
    calls: [one("hm", H.t가), one("owner", H.t나)],
    check: async ([x, y]) => { eq([x.json.conflict === true, y.json.conflict === true].sort(), [false, true]); },
  });
  await sql`delete from class.term_student_homerooms where term_id = ${H.term}`;
}});

Deno.test({ name: "휴회 → 그만둠 → 다시 수강: 열린 휴회가 오늘 복귀로 닫혀 날짜로 보는 화면도 수강 중(휴회가 없던 학생은 그만둠 줄만)", ...opts, fn: async () => {
  const st = async (name: string) => { const id = ok200(await W("owner", "studentSave", { name })).id as string; ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [id] })); return id; };
  const put = async (sid: string, value: string) => ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: sid, field: "status", value }));
  const a = await st("가상다시"), b = await st("가상그냥");
  ok200(await pause("owner", a, { on_date: today, paused: true }));
  eq((await enr(a)).status, "paused");
  for (const s of [a, b]) { await put(s, "left"); await put(s, "active"); }
  eq((await enr(a)).status, "active");
  eq((await moves(a)).map((m) => [m[0], m[3]]), [[today, "휴회"], [today, "그만둠"], [today, "복귀"]]);
  eq((await moves(b)).map((m) => [m[0], m[3]]), [[today, "그만둠"]], "반이 없던 학생");
  const h = ok200(await W("owner", "classHistory", { course_id: I.course, student_id: a }));
  eq([h.status, h.periods.map((p: J) => p.end)], ["active", [today]]);
  // 한 번 더 그만두고 다시 수강하면 그만둠 줄만 하나 더(복귀는 더 쌓이지 않음)
  await put(a, "left"); await put(a, "active");
  eq((await moves(a)).map((m) => m[3]), ["휴회", "그만둠", "복귀", "그만둠"]);
}});

Deno.test({ name: "들어온 날(총괄 12-31): 앞선 수업 날이 있는 학기의 첫 반 — 날짜를 보내면 그 날짜로 '입반' · 안 보내면 줄 없음 · 날짜 검사 · 앞선 수업 날이 없으면 묻지 않음", ...opts, fn: async () => {
  const day = (n: number) => new Date(Date.parse(today) + n * 86400e3).toISOString().slice(0, 10);
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 들어온날" }));
  const cid = ok200(await W("owner", "classMeta")).courses.find((c: J) => c.name === "가상 들어온날").id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: cid, name: "지금", starts_on: day(-30), ends_on: day(30) }));
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: cid, name: "대수", category: "수학" }));
  for (const n of ["가반", "나반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: cid, name: n }));
  const m = ok200(await W("owner", "classMeta", { course_id: cid })), of = (L: J[], n: string) => L.find((x) => x.course_id === cid && x.name === n)!.id;
  const t = of(m.terms, "지금"), ga = of(m.classes, "가반"), na = of(m.classes, "나반"), sub = of(m.subjects, "대수");
  const kid = async (name: string) => { const id = ok200(await W("owner", "studentSave", { name })).id as string; ok200(await W("owner", "rosterAdd", { course_id: cid, student_ids: [id] })); return id; };
  const put = (sid: string, b: J) => W("owner", "rosterSave", { course_id: cid, student_id: sid, field: "class_id", from: null, ...b });
  const mv = async (sid: string) => (await sql`select on_date::text as d, from_class::int as f, to_class::int as t, kind, note from class.class_moves where course_id = ${cid} and student_id = ${sid} order by on_date, id`).map((x) => [x.d, x.f, x.t, x.kind, x.note]);
  const lesson = (d: string) => W("owner", "sessionSave", { term_id: t, on_date: d, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: ga, subject_id: sub }] });
  const ask = async (sid: string) => [ok200(await W("owner", "rosterList", { course_id: cid })).join, ok200(await W("owner", "classHistory", { course_id: cid, student_id: sid })).join];
  const [a, b, c, d] = [await kid("가상들온가"), await kid("가상들온나"), await kid("가상들온다"), await kid("가상들온라")];
  eq(await ask(a), [null, null], "수업이 아직 없음");
  ok200(await lesson(today));
  eq(await ask(a), [null, null], "오늘 수업뿐 — 앞선 수업 날 없음");
  ok200(await lesson(day(-14)));
  eq(await ask(a), [day(-30), day(-30)], "앞선 수업 날이 있으면 그 학기 시작일");
  for (const x of [day(-31), day(1), "2026-13-01"]) eq((await put(a, { value: ga, joined_on: x })).status, 400, x);
  eq((await put(a, { value: null, joined_on: today })).status, 400, "반 없이 날짜만");
  eq([await mv(a), (await sql`select class_id from class.enrollments where course_id = ${cid} and student_id = ${a}`)[0].class_id], [[], null], "막힌 저장은 아무것도 남기지 않음");
  ok200(await put(a, { value: ga, joined_on: day(-7), note: "가상 메모" }));
  eq(await mv(a), [[day(-7), null, ga, "입반", "가상 메모"]]);
  eq(ok200(await W("owner", "classHistory", { course_id: cid, student_id: a })).join, null, "반이 있으면 묻지 않음");
  eq(ok200(await W("owner", "rosterList", { course_id: cid })).rows.map((r: J) => [r.student_id === a, r.moved]).filter((x: boolean[]) => x[0] || x[1]), [[true, true]]);
  // 그날부터만 명단에 듦
  const on = async (day0: string) => ok200(await W("owner", "reviewScores", { term_id: t, subject_id: sub, class_id: ga, on_date: day0 })).rows.map((r: J) => r.student.student_id);
  eq([await on(day(-8)), await on(day(-7))], [[], [a]]);
  // 날짜를 안 보내면 전과 같음(처음부터) · 그사이 다른 분이 반을 넣었으면 충돌
  ok200(await put(b, { value: ga }));
  eq(await mv(b), []);
  const x = ok200(await put(b, { value: na, joined_on: today }));
  eq([x.conflict, x.value, await mv(b)], [true, ga, []]);
  ok200(await put(c, { value: ga, joined_on: day(-30) }));
  eq((await mv(c))[0][0], day(-30), "학기 시작일은 됨");
  // 반이 있던 학생을 비웠다 다시 넣는 길 · 되돌리기는 그대로 오늘 한 줄
  ok200(await put(d, { value: ga })); ok200(await put(d, { value: null, from: ga })); ok200(await put(d, { value: ga }));
  eq((await mv(d)).map((y) => [y[0], y[3]]), [[today, "기타"], [today, "입반"]]);
}});

Deno.test({ name: "저장할 날짜는 2000 ~ 2100년만(총괄 2027-01-01): 옮긴 날 · 그만둔 날을 0027년으로 보내면 막고 기록은 앞 반 그대로 · 이미 그렇게 저장된 날짜는 읽히고 고쳐짐", ...opts, fn: async () => {
  const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10), OLD = "0027-01-01";
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 두 자리 해" }));
  const cid = ok200(await W("owner", "classMeta")).courses.find((c: J) => c.name === "가상 두 자리 해").id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: cid, name: "지금", starts_on: day(-30), ends_on: day(30) }));
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: cid, name: "대수", category: "수학" }));
  for (const n of ["가반", "나반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: cid, name: n }));
  const m = ok200(await W("owner", "classMeta", { course_id: cid })), of = (L: J[], n: string) => L.find((x) => x.course_id === cid && x.name === n)!.id;
  const t = of(m.terms, "지금"), ga = of(m.classes, "가반"), na = of(m.classes, "나반"), sub = of(m.subjects, "대수");
  const kid = async (name: string) => { const id = ok200(await W("owner", "studentSave", { name })).id as string; ok200(await W("owner", "rosterAdd", { course_id: cid, student_ids: [id] })); ok200(await W("owner", "rosterSave", { course_id: cid, student_id: id, field: "class_id", value: ga })); return id; };
  const [a, b, c] = [await kid("가상두자리가"), await kid("가상두자리나"), await kid("가상두자리다")], bad = (r: { status: number; json: J }, what: string) => { eq(r.status, 400, what); ok(String(r.json.error).includes("2000년부터 2100년"), `${what}: ${r.json.error}`); };
  const v = async (sid: string) => (await sql`select ver::int as ver from class.enrollments where course_id = ${cid} and student_id = ${sid}`)[0].ver as number;
  const lesson = (on_date: string, more: J = {}) => W("owner", "sessionSave", { term_id: t, on_date, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [ga, na].map((class_id) => ({ class_id, subject_id: sub })), ...more });
  for (const n of [-14, -7]) {
    ok200(await lesson(day(n)));
    const session_id = (await sql`select max(id)::int as id from class.sessions where term_id = ${t}`)[0].id;
    for (const s of [a, b, c]) ok200(await W("owner", "recordSave", { session_id, class_id: ga, student_id: s, field: "att", value: "출석" }));
  }
  const recs = async (s: string) => (await sql`select class_id::int as k, count(*)::int as n from class.records where student_id = ${s} group by 1`).map((x) => [x.k, x.n]);
  // 옮긴 날: 앞 반 기록이 새 반으로 옮겨가지 않고 이력도 남지 않는다
  const mv = async (on_date: string) => W("owner", "classMove", { course_id: cid, student_id: a, to_class: na, kind: "기타", note: "", on_date, from_ver: await v(a) });
  for (const d of [OLD, "0202-12-31", "1999-12-31", "2101-01-01"]) bad(await mv(d), `옮긴 날 ${d}`);
  eq([await recs(a), await sql`select 1 from class.class_moves where student_id = ${a}`.then((x) => x.length)], [[[ga, 2]], 0]);
  ok200(await mv(day(-3))); eq(await recs(a), [[ga, 2]], "바른 날짜는 그대로 됨 · 앞 기록은 앞 반");
  bad(await W("owner", "rosterSave", { course_id: cid, student_id: b, field: "status", value: "left", from: "active", status_on: OLD }), "그만둔 날");
  const pz = async (s: string, more: J) => W("owner", "classPauseSet", { course_id: cid, student_id: s, note: "", from_ver: await v(s), ...more });
  bad(await pz(b, { start: OLD, end: null }), "휴회 시작 날"); eq((await sql`select status from class.enrollments where student_id = ${b}`)[0].status, "active");
  // 날짜를 받는 다른 저장도 같은 규칙
  const who = { course_id: cid, client_key: "year-key-0001" };
  for (const [what, act, body] of [["특이사항", "incidentSave", { ...who, kind: "기타", level: "normal", body: "가상", on_date: OLD }], ["요청", "requestSave", { ...who, kind: "기타", title: "가상", body: "가상", on_date: OLD }],
    ["조치 기록", "followupSave", { term_id: t, student_id: a, subject_id: sub, kind: "기타", body: "가상", on_date: OLD, client_key: "year-key-0002" }], ["일정", "eventSave", { term_id: t, title: "가상", on_date: OLD, client_key: "year-key-0003" }],
    ["휴강", "sessionSave", { term_id: t, on_date: OLD, kind: "holiday", note: "가상" }], ["학기 시작일", "classSetup", { kind: "term", course_id: cid, name: "옛", starts_on: OLD, ends_on: day(30) }],
    ["보낸 날", "sendSave", { term_id: t, student_id: a, kind: "report", k: 1, field: "sent_on", value: OLD }]] as [string, string, J][]) bad(await W("owner", act, body), what);
  // 이미 그렇게 저장된 줄: 화면이 열리고(읽기는 꼴만 봄), 휴회는 시작 날을 그대로 둔 채 복귀를 적을 수 있고, 바른 날짜로 고칠 수 있다
  ok200(await pz(c, { start: day(-5), end: null }));
  await sql`update class.class_moves set on_date = ${OLD} where student_id = ${c}`; await sql`update class.sessions set on_date = ${OLD} where id = (select min(id) from class.sessions where term_id = ${t})`; await sql`update class.terms set starts_on = ${OLD} where id = ${t}`;
  for (const [act, body] of [["classMeta", { course_id: cid }], ["classTerm", { term_id: t }], ["rosterList", { course_id: cid }], ["classHistory", { course_id: cid, student_id: c }], ["classBoard", { term_id: t, view: "now", on_date: OLD }],
    ["evalClass", { term_id: t, class_id: ga, on_date: OLD }], ["evalResult", { term_id: t, view: "class", class_id: ga, on_date: OLD }], ["reviewScores", { term_id: t, subject_id: sub, class_id: ga, on_date: OLD }]] as [string, J][]) ok200(await W("owner", act, body));
  const id = ok200(await W("owner", "classHistory", { course_id: cid, student_id: c })).periods[0].id;
  ok200(await pz(c, { id, start: OLD, end: day(-1) })); bad(await pz(c, { id, start: "0028-01-01", end: day(-1) }), "다른 틀린 해로는 못 고침");
  eq(ok200(await pz(c, { id, start: day(-5), end: day(-1) })).periods.map((x: J) => [x.start, x.end]), [[day(-5), day(-1)]]);
}});

/** 학기 전체 엑셀의 [조치 기록] 시트: 한 파일의 [성적기록] 시트와 반 · 이름이 어긋나지 않게 */
Deno.test({ name: "학기 전체 엑셀 [조치 기록]: 반을 옮긴 학생은 조치를 쓸 때의 반(과학 과목은 과학 반) · 그만둔 날 없이 뺀 학생도 이름으로", ...opts, fn: async () => {
  const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10), D = day(-7);
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 조치 엑셀" }));
  const cid = ok200(await W("owner", "classMeta")).courses.find((c: J) => c.name === "가상 조치 엑셀").id;
  await sql`update class.courses set split_sci = true where id = ${cid}`;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: cid, name: "지금", starts_on: day(-30), ends_on: day(30) }));
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) ok200(await W("owner", "classSetup", { kind: "subject", course_id: cid, name, category }));
  for (const n of ["가반", "나반", "다반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: cid, name: n }));
  const m = ok200(await W("owner", "classMeta", { course_id: cid })), of = (L: J[], n: string) => L.find((x) => x.course_id === cid && x.name === n)!.id;
  const t = of(m.terms, "지금"), ga = of(m.classes, "가반"), na = of(m.classes, "나반"), da = of(m.classes, "다반"), math = of(m.subjects, "대수"), sci = of(m.subjects, "물리");
  const ver = async (sid: string) => (await sql`select ver::int as ver from class.enrollments where course_id = ${cid} and student_id = ${sid}`)[0].ver as number;
  const kid = async (name: string) => { const id = ok200(await W("owner", "studentSave", { name })).id as string; ok200(await W("owner", "rosterAdd", { course_id: cid, student_ids: [id] })); ok200(await W("owner", "rosterSave", { course_id: cid, student_id: id, field: "class_id", value: ga })); return id; };
  const [moved, gone, left] = [await kid("가상옮김"), await kid("가상날짜없이뺌"), await kid("가상그만둠")];
  const lesson = async (start_t: string, end_t: string, subject_id: number) => { ok200(await W("owner", "sessionSave", { term_id: t, on_date: D, start_t, end_t, week_label: "1주차", cells: [ga, na, da].map((class_id) => ({ class_id, subject_id })) })); return (await sql`select max(id)::int as id from class.sessions where term_id = ${t}`)[0].id as number; };
  const s1 = await lesson("10:00", "12:00", math), s2 = await lesson("13:00", "15:00", sci);
  let n = 0;
  for (const s of [moved, gone, left]) for (const [session_id, subject_id] of [[s1, math], [s2, sci]]) {
    ok200(await W("owner", "recordSave", { session_id, class_id: ga, student_id: s, field: "att", value: "지각" }));
    ok200(await W("owner", "followupSave", { term_id: t, student_id: s, subject_id, kind: "기타", body: "가상 조치", on_date: D, client_key: `fu-xlsx-${1000 + n++}` }));
  }
  // 수학 반은 나반, 과학 반은 다반으로 옮김 · 한 명은 그만둔 날을 적고, 한 명은 그만둔 날이 없던 때처럼(그만둔 날 줄이 없음) 뺌
  ok200(await W("owner", "classMove", { course_id: cid, student_id: moved, to_class: na, kind: "기타", note: "", on_date: day(-3), from_ver: await ver(moved) }));
  ok200(await W("owner", "rosterSave", { course_id: cid, student_id: moved, field: "sci_class_id", value: da }));
  for (const s of [gone, left]) ok200(await W("owner", "rosterSave", { course_id: cid, student_id: s, field: "status", value: "left", from: "active", status_on: day(-1) }));
  await sql`delete from class.class_moves where course_id = ${cid} and student_id = ${gone}`;
  eq((await sql`select class_id::int as a, sci_class_id::int as b from class.enrollments where course_id = ${cid} and student_id = ${moved}`).map((x) => [x.a, x.b]), [[na, da]], "지금 반은 바뀜");
  const sheets = ok200(await W("owner", "weeklyBackup", { term_id: t })).sheets as J[];
  const rows = (name: string) => { const [h, ...L] = sheets.find((x) => x.name === name)!.rows as unknown[][], at = ["날짜", "반", "학생", "과목"].map((k) => h.indexOf(k)); return L.map((r) => at.map((i) => String(r[i])).join(" · ")).sort(); };
  eq(rows("조치 기록"), ["가상그만둠", "가상날짜없이뺌", "가상옮김"].flatMap((k) => ["대수", "물리"].map((sub) => `${D} · 가반 · ${k} · ${sub}`)).sort());
  eq(rows("조치 기록"), rows("성적기록"), "두 시트의 반 · 이름이 같음");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
