// 실전특강 진도(planGrid · planSave · weekAdd, 부록 A4)와 시간표 읽기(timetableView, 부록 A5) 서버 시험 (로컬 Postgres, db_reset 후). 짜임 문서 2절 · 9절.
// 진도: 학기 주차 = 수학 진도 주차 · 반끼리 / 한 반 · from 충돌 · 담당 강사 칸 · 주차 더하기(번호·이름·수업 붙이기).
// 시간표: 같은 틀 기간 묶기(휴강만 다른 주는 같은 기간) · 주 보기 · 할 일(시험·휴강·강사 빈 칸) · 상세 n차 · 시험 날 · 반·월 거르기.
// 같이 쓰기: planSave 두 분 같은 from → 하나만, weekAdd 같은 순간 둘 → 번호 겹침 없이 둘 다(rounds 5·3 — 잠금이 없으면 거의 매번 겹침).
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
const tt = async (b: J) => ok200(await W("viewer", "timetableView", { term_id: I.term, ...b }));

Deno.test({ name: "준비: 반 둘 · 대수(수학)·물리(과학) · 수업 네 주(3주차 휴강, 4주차 틀 바뀜) · 주차는 수업 저장이 같이 만듦 · 시험 1회 09-12", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const a of ["class", "scores_weekly"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${a}`;
  for (const [u, role] of [["tch", "editor"], ["ed", "editor"], ["viewer", "viewer"]] as [string, string][]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role }, { workspace_id: "weiz", area: "scores_weekly", role }] }));
    T[u] = await login(`${u}@test.kr`);
  }
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "가상강사", email: "tch@test.kr" }));
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 과정" }));
  I.course = ok200(await W("owner", "classMeta")).courses[0].id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "1차", starts_on: "2026-09-01", ends_on: "2026-12-31" }));
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.course, name: "대수", category: "수학" }));
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.course, name: "물리", category: "과학" }));
  for (const n of ["A반", "B반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.course, name: n }));
  const m = ok200(await W("owner", "classMeta"));
  I.term = m.terms[0].id; I.alg = m.subjects[0].id; I.phy = m.subjects[1].id; I.A = m.classes[0].id; I.B = m.classes[1].id;
  I.staff = m.staff.find((s: J) => s.name === "가상강사").id;
  const mk = async (d: string, label: string, b: J) => ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: label, ...b }))
    .sessions.find((x: J) => x.on_date === d).id as number;
  const base = [{ class_id: I.A, subject_id: I.alg, staff_id: I.staff }, { class_id: I.B, subject_id: I.phy }];
  I.s1 = await mk("2026-09-05", "1주차", { cells: base });
  I.s2 = await mk("2026-09-12", "2주차", { cells: base });
  I.s3 = await mk("2026-09-19", "3주차", { kind: "holiday", note: "가상 휴일" });
  I.s4 = await mk("2026-09-26", "4주차", { cells: [{ class_id: I.A, subject_id: I.phy }] });
  // 수업을 저장하면 같은 이름의 진도 주차(수학 줄)가 없을 때 같이 생긴다(총괄 결정 12-21 — timetable.ts ensureWeek). 휴강 회차도 주차 이름이 있으면 같다
  const ws4 = await sql`select id::int as id, no::int as no, label from class.weeks where term_id = ${I.term} and category = '수학' order by no`;
  eq(ws4.map((w) => [w.no, w.label]), [[1, "1주차"], [2, "2주차"], [3, "3주차"], [4, "4주차"]], "수업 저장이 진도 주차를 같이 만듦");
  for (let i = 1; i <= 4; i++) I[`w${i}`] = ws4[i - 1].id;
  eq((await sql`select week_id::int as w from class.sessions where term_id = ${I.term} order by on_date`).map((r) => r.w), [I.w1, I.w2, I.w3, I.w4], "같은 이름 수업이 붙음");
  // 시험 표시용: 학기에 가상 모의고사 1회를 잇는다(모의고사 날짜는 비우고 학기 칸 날짜 9/12)
  const [{ id: aid }] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config) values ('weiz', 'mock', 2093, 1, '가상 모의 1회', null, ${sql.json({})}) returning id::int as id`;
  await sql`insert into class.term_mocks (term_id, no, assessment_id, on_date) values (${I.term}, 1, ${aid}, '2026-09-12')`;
}});

Deno.test({ name: "주차 더하기(weekAdd): 이름 겹침 거절 · 이름 주면 그 이름 · 열람 403 · 같은 순간 둘 → 번호 겹침 없음", ...opts, fn: async () => {
  eq((await W("owner", "weekAdd", { term_id: I.term, label: "1주차" })).status, 400, "같은 이름");
  eq((await W("viewer", "weekAdd", { term_id: I.term })).status, 403);
  const nos = async () => (await sql`select no::int as no from class.weeks where term_id = ${I.term} and category = '수학'`).map((r) => r.no as number);
  await race(["weekAdd"], { rounds: 3, ok: 2, setup: nos,
    calls: ["owner", "ed"].map((u) => () => W(u, "weekAdd", { term_id: I.term })),
    check: async (rs, before) => {
      const now = await nos();
      eq(new Set(now).size, now.length, "번호 겹침 없음");
      eq(now.length, before.length + 2);
      eq(new Set(rs.map((r) => r.json.week.no)).size, 2);
    } });
  await sql`delete from class.weeks where term_id = ${I.term} and category = '수학' and no > 4`;
}});

Deno.test({ name: "진도 읽기·저장(planGrid · planSave): 반끼리 · 한 반 · from 충돌 · 담당 강사 칸만 · 수학 주차만", ...opts, fn: async () => {
  const g0 = ok200(await W("tch", "planGrid", { term_id: I.term, view: "compare", subject_id: I.alg }));
  eq([g0.weeks.map((w: J) => [w.label, w.from, w.now]), g0.cols, g0.cells, g0.can_edit, g0.own],
    [[["1주차", "2026-09-05", false], ["2주차", "2026-09-12", false], ["3주차", "2026-09-19", false], ["4주차", "2026-09-26", false]],
      [{ class_id: I.A, label: "A반" }, { class_id: I.B, label: "B반" }], [], true, [`${I.A}:${I.alg}`]]);
  const c = { term_id: I.term, week_id: I.w1, class_id: I.A, subject_id: I.alg };
  eq(ok200(await W("tch", "planSave", { ...c, text: "가상 1단원", from: "" })), { ok: true, ver: 1, text: "가상 1단원", important: false });
  eq(ok200(await W("ed", "planSave", { ...c, text: "가상 다른 글", from: "" })), { ok: true, conflict: true, ver: 1, text: "가상 1단원", important: false }, "덮어쓰지 않음");
  eq(ok200(await W("ed", "planSave", { ...c, important: true, from: false })), { ok: true, ver: 2, text: "가상 1단원", important: true });
  eq((await W("ed", "planSave", { ...c, text: "x", important: true })).status, 400, "둘 중 하나만");
  eq((await W("viewer", "planSave", { ...c, text: "x", from: "" })).status, 403);
  eq((await W("tch", "planSave", { ...c, class_id: I.B, subject_id: I.phy, text: "x", from: "" })).status, 403, "담당 강사는 맡은 칸만");
  const sci = ok200(await W("owner", "weekSave", { term_id: I.term, category: "과학", label: "과학1" })).weeks.find((w: J) => w.category === "과학").id;
  eq((await W("ed", "planSave", { ...c, week_id: sci, text: "x", from: "" })).status, 400, "학기 주차 = 수학 줄");
  const g = ok200(await W("viewer", "planGrid", { term_id: I.term, view: "compare", subject_id: I.alg }));
  eq(g.cells.map((x: J) => [x.week_id, x.class_id, x.text, x.important, x.ver, x.by.length > 0]), [[I.w1, I.A, "가상 1단원", true, 2, true]]);
  eq([g.can_edit, g.own], [false, null]);
  const k = ok200(await W("viewer", "planGrid", { term_id: I.term, view: "class", class_id: I.A }));
  eq([k.cols, k.cells.length], [[{ subject_id: I.alg, label: "대수" }, { subject_id: I.phy, label: "물리" }], 1]);
  eq((await W("viewer", "planGrid", { term_id: I.term, view: "x" })).status, 400);
  eq((await W("viewer", "planGrid", { term_id: I.term, view: "class" })).status, 400, "반 없음");
  await race(["planSave"], { rounds: 5, ok: 2,
    setup: async (i) => { const v = `가상진도${i}`; ok200(await W("owner", "planSave", { ...c, week_id: I.w2, text: v })); return v; },
    calls: ["ed", "owner"].map((u) => (from: string) => W(u, "planSave", { ...c, week_id: I.w2, text: `${from}${u}`, from })),
    check: (rs) => eq(rs.filter((r) => r.json.conflict).length, 1, "같은 from 으로 둘 → 하나만 씀") });
}});

Deno.test({ name: "시간표 간략(timetableView brief): 같은 틀 기간 · 휴강만 다른 주는 같은 기간 · 주 보기 · 할 일", ...opts, fn: async () => {
  const b = await tt({ view: "brief" });
  eq(b.classes.map((k: J) => k.name), ["A반", "B반"]);
  eq(b.periods.map((p: J) => [p.weeks, p.holidays, p.rows.length]), [[[1, 3], 1, 1], [[4, 4], 0, 1]], "1~3주차(휴강 1) · 4주차");
  const r = b.periods[0].rows[0];
  eq([r.dow, r.start_t.slice(0, 5), r.end_t.slice(0, 5), r.cells], [6, "10:00", "12:00",
    [{ class_id: I.A, subject: "대수", staff: "가상강사" }, { class_id: I.B, subject: "물리", staff: null }]]);
  eq(b.periods[1].rows[0].cells, [{ class_id: I.A, subject: "물리", staff: null }, { class_id: I.B, subject: null, staff: null }]);
  eq(b.no_week, 0);
  const w3 = await tt({ view: "brief", week_id: I.w3 });
  eq([w3.periods[0].holidays, w3.periods[0].rows.map((x: J) => [x.holiday, x.cells])], [1, [["가상 휴일", []]]]);
  eq([w3.todo.week.id, w3.todo.holidays, w3.todo.exams, w3.todo.no_staff], [I.w3, [{ on_date: "2026-09-19", note: "가상 휴일" }], [], 0]);
  const w2 = await tt({ view: "brief", week_id: I.w2 });
  eq([w2.todo.exams, w2.todo.no_staff], [[{ round_no: 1, on_date: "2026-09-12" }], 1], "시험 날 · B반 물리 강사 빈 칸");
  eq((await W("viewer", "timetableView", { term_id: I.term, view: "brief", week_id: 999999 })).status, 400);
}});

Deno.test({ name: "시간표 상세(timetableView detail): 줄 = 수업 · n차 · 휴강 · 시험 날 · 반·월 거르기", ...opts, fn: async () => {
  const d = await tt({ view: "detail" });
  eq(d.rows.map((x: J) => [x.on_date, x.dow, x.week?.label, x.kind, x.exam]),
    [["2026-09-05", 6, "1주차", "class", null], ["2026-09-12", 6, "2주차", "class", { round_no: 1 }], ["2026-09-19", 6, "3주차", "holiday", null], ["2026-09-26", 6, "4주차", "class", null]]);
  eq(d.rows[1].cells, [{ class_id: I.A, subject_id: I.alg, nth: 2, staff_id: I.staff }, { class_id: I.B, subject_id: I.phy, nth: 2, staff_id: null }]);
  eq([d.rows[2].note, d.rows[2].cells, d.rows[3].cells[0].nth], ["가상 휴일", [], 1], "A반 물리는 4주차가 1번째");
  eq([d.subjects.length, d.staff.some((s: J) => s.id === I.staff), d.can_edit], [2, true, false]);
  const b = await tt({ view: "detail", class_id: I.B, month: "2026-09" });
  eq([b.classes.map((k: J) => k.name), b.rows.length, b.rows[0].cells.map((c: J) => c.class_id)], [["B반"], 4, [I.B]]);
  eq((await tt({ view: "detail", month: "2026-10" })).rows, []);
  eq((await W("viewer", "timetableView", { term_id: I.term, view: "detail", month: "2026-13" })).status, 400);
  eq(ok200(await W("ed", "timetableView", { term_id: I.term, view: "detail" })).can_edit, true);
  ok(true);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
