// 실전특강 다시 짜기 — 주간 기록·복습 테스트·반 이동·휴회·새학기 반 나누기·시간표 간략/상세·진도 표 서버 시험(0038, 짜임 문서 부록 A1~A6).
// 가상 자료만. 반 이동 규칙(짜임 문서 6절): 이동 전 기록은 그때 반, 주간 기록 명단은 그 주 날짜의 반, 휴회 기간 칸은 셈에서 뺌.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { classOn, joinedOn, type MoveRow, pausedOn } from "../../supabase/functions/api/lib/class_on.ts";
import { gradeScore, hwScore, reviewScore } from "../../supabase/functions/api/lib/week_score.ts";
import { classAt, pausedAt } from "../../web/src/areas/class/model/board.ts";
import type { Move } from "../../web/src/areas/class/model/types.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8102);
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
const login = async (email: string, name = email) => (await call({ action: "login", credential: await googleToken({ email, name }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {}, I: J = {};
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json).slice(0, 300)); return r.json; };
const code = (r: { status: number; json: J }) => [r.status, r.json.code ?? "ok"];

Deno.test({ name: "순수 함수: 날짜별 반·휴회·옮겨 온 날, 과제·적극성·복습 점수(기록표 산식)", ...opts, fn: () => {
  const mv = (id: number, on_date: string, from_class: number | null, to_class: number | null, kind: string): MoveRow =>
    ({ id, student_id: "s", on_date, from_class, to_class, kind, note: "", by: "", at: "", ver: 1 });
  const e = { student_id: "s", class_id: 2, status: "active" };
  const ms = [mv(1, "2026-09-10", 1, 2, "승급"), mv(2, "2026-09-12", 2, 2, "휴회"), mv(3, "2026-09-19", 2, 2, "복귀")];
  eq([classOn(e, ms, "2026-09-05"), classOn(e, ms, "2026-09-10"), classOn(e, ms, "2026-12-01")], [1, 2, 2]);
  eq([pausedOn(e, ms, "2026-09-11"), pausedOn(e, ms, "2026-09-12"), pausedOn(e, ms, "2026-09-19")], [false, true, false]);
  eq(joinedOn(ms, 2, "2026-09-20")?.id, 1); eq(joinedOn(ms, 2, "2026-09-05"), null);
  eq(classOn({ ...e, class_id: 5 }, [], "2000-01-01"), 5, "이력이 없으면 지금 반");
  eq(classOn(e, [mv(1, "2026-09-10", null, 2, "입반")], "2026-09-05"), null, "입반 전에는 반에 없음");
  eq(classOn({ ...e, status: "left" }, [], "2026-09-05"), null, "그만둠은 명단에 없음");
  eq(pausedOn({ ...e, status: "paused" }, [], "2026-09-05"), true, "휴회 줄이 없으면 지금 상태");
  eq([hwScore(["A", "B", "D"]), hwScore([]), gradeScore(["A", "C"]), gradeScore(["D"])], [(5 + 3 + 0) / 3 * 20, 0, 60, 0]);
  eq(reviewScore([{ score: 80, state: "응시" }, { score: null, state: "빼기" }]), 80, "빼기 차수는 셈에서 뺌(2차만 반영 예외)");
  eq(reviewScore([{ score: 80, state: "응시" }, { score: null, state: "미응시" }]), 40, "미응시 = 0");
  eq(reviewScore([null, null]), 0, "하나도 없으면 0(D6)");
  eq(reviewScore([{ score: null, state: "빼기" }]), 0, "모두 빼기여도 0(기록표: 2차만 반영인데 2차가 비면 0)");
  eq(reviewScore([{ score: null, state: "빼기" }, { score: null, state: "응시" }]), 0, "2차만 반영 · 2차 빈칸 → 0");
}});

Deno.test("화면 날짜별 반·휴회(web model/board.ts classAt·pausedAt): 서버 classOn·pausedOn 과 무작위 이력 600명 × 날짜 40개 차이 0", () => {
  let seed = 7;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const day = (i: number) => new Date(Date.UTC(2026, 8, 1) + i * 86400000).toISOString().slice(0, 10);
  const kinds = ["입반", "승급", "하락", "기타", "휴회", "복귀", "새학기"];
  let diff = 0, n = 0;
  for (let s = 0; s < 600; s++) {
    const moves: MoveRow[] = Array.from({ length: rnd(5) }, (_, i) => ({ id: i + 1, student_id: "x", on_date: day(rnd(90)), from_class: rnd(4) === 0 ? null : 1 + rnd(3), to_class: rnd(5) === 0 ? null : 1 + rnd(3), kind: kinds[rnd(7)], note: "", by: "", at: "", ver: 1 }));
    const status = (["active", "paused", "left"] as const)[rnd(3)], cls = rnd(4) === 0 ? null : 1 + rnd(3);
    const row = { class_id: cls, status, moves: moves as Move[] };
    for (let d = 0; d < 40; d++) {
      const date = day(rnd(100) - 5);
      const e = { student_id: "x", class_id: cls, status };
      if (classAt(row, date) !== classOn(e, moves, date) || pausedAt(row, date) !== pausedOn(e, moves, date)) diff++;
      n++;
    }
  }
  eq([diff, n], [0, 24000]);
});

Deno.test({ name: "준비: 계정·과정·반(정원)·과목·강사·주차·수업·학생", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`;
  T.owner = await login("owner@test.kr", "가상원장");
  const m = (area: string, role: string) => ({ workspace_id: "weiz", area, role });
  for (const [u, ms] of [["t1", [m("class", "editor"), m("scores_weekly", "editor")]], ["sw", [m("scores_weekly", "editor")]], ["cv", [m("class", "viewer")]]] as [string, J[]][]) {
    await login(`rb${u}@test.kr`, `가상${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `rb${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`rb${u}@test.kr`, `가상${u}`);
  }
  ok200(await W("owner", "classSetup", { kind: "course", name: "다시짜기과정" }));
  I.course = (ok200(await W("owner", "classMeta"))).courses.find((c: J) => c.name === "다시짜기과정").id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "가을" }));
  for (const n of ["대수", "기하"]) ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.course, name: n, category: "수학" }));
  for (const n of ["가반", "나반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.course, name: n }));
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "가상강사일", email: "rbt1@test.kr" }));
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "가상강사이" }));
  const meta = ok200(await W("owner", "classMeta"));
  const mine = (xs: J[]): J[] => xs.filter((x) => x.course_id === I.course);
  I.term = mine(meta.terms)[0].id;
  I.alg = mine(meta.subjects).find((s: J) => s.name === "대수")!.id; I.geo = mine(meta.subjects).find((s: J) => s.name === "기하")!.id;
  I.A = mine(meta.classes).find((s: J) => s.name === "가반")!.id; I.B = mine(meta.classes).find((s: J) => s.name === "나반")!.id;
  I.S1 = meta.staff.find((s: J) => s.name === "가상강사일").id; I.S2 = meta.staff.find((s: J) => s.name === "가상강사이").id;
  await sql`update class.classes set cap = 3 where id = ${I.B}`;
  for (const l of ["1주차", "2주차", "3주차"]) ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학", label: l }));
  const cellsA = (sub: number) => [{ class_id: I.A, subject_id: sub, staff_id: I.S1 }, { class_id: I.B, subject_id: I.alg, staff_id: I.S2 }];
  const ss = async (on_date: string, week_label: string, cells: J[]) => ok200(await W("owner", "sessionSave", { term_id: I.term, on_date, start_t: "18:30", end_t: "21:30", week_label, cells }));
  await ss("2026-09-05", "1주차", cellsA(I.alg)); await ss("2026-09-12", "2주차", cellsA(I.alg)); await ss("2026-09-19", "3주차", cellsA(I.geo));
  ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2026-09-13", start_t: "15:00", end_t: "18:00", kind: "holiday", week_label: "2주차", note: "가상 휴강" }));
  const t = ok200(await W("owner", "classTerm", { term_id: I.term }));
  I.wk = Object.fromEntries(t.weeks.map((w: J) => [w.label, w.id]));
  I.s = Object.fromEntries(t.sessions.filter((s: J) => s.kind === "class").map((s: J) => [s.on_date, s.id]));
  for (const [n, cls] of [["가학생", I.A], ["나학생", I.A], ["다학생", I.A], ["라학생", I.B]] as [string, number][]) {
    const s = ok200(await W("owner", "studentSave", { name: n }));
    ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [s.id] }));
    ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: s.id, field: "class_id", value: cls, from: null }));
    I[n] = s.id;
  }
  // 첫 반 배정도 반 이력에 '입반'으로 남는다(rosterSave → addMove)
  const mv = await sql`select kind, from_class::int as f, to_class::int as t from class.class_moves where course_id = ${I.course} and student_id = ${I.가학생}`;
  eq(mv.map((x) => [x.kind, x.f, x.t]), [["입반", null, I.A]]);
  // 시험이 9월 날짜로 반 명단을 보므로, 첫 배정 줄은 학기 앞 날짜로 옮겨 둔다(실제로는 반편성 화면에서 날짜를 고름)
  await sql`update class.class_moves set on_date = '2026-08-01' where course_id = ${I.course}`;
}});

Deno.test({ name: "A1 이번 주: 그 주 반 명단 · 칸 · 담당 강사만 고침 · 적극성 등급 · 태도 1회", ...opts, fn: async () => {
  const q = { term_id: I.term, class_id: I.A, subject_id: I.alg, week_id: I.wk["1주차"] };
  let j = ok200(await W("t1", "weekSheet", q));
  eq([j.cell.session_id, j.rows.length, j.can_edit, j.mine, j.fill], [I.s["2026-09-05"], 3, true, true, { done: 0, total: 3 }]);
  eq(ok200(await W("t1", "weekSheet", { ...q, class_id: I.B })).can_edit, false, "담당 강사는 남의 칸을 못 고침");
  eq(ok200(await W("t1", "weekSheet", { ...q, week_id: I.wk["3주차"] })).cell, null, "3주차 가반은 기하 수업 — 대수 칸 없음");
  const c = { session_id: I.s["2026-09-05"], class_id: I.A, student_id: I.가학생 };
  ok200(await W("t1", "recordSave", { ...c, field: "act_g", value: "A" }));
  eq(code(await W("t1", "recordSave", { ...c, field: "act_g", value: "D" })), [400, "bad_request"], "적극성은 A~C");
  eq(code(await W("t1", "recordSave", { ...c, field: "beh", value: 2 })), [400, "bad_request"], "태도 지적은 한 주 1회까지(D3)");
  ok200(await W("t1", "recordSave", { ...c, field: "beh", value: 1 }));
  ok200(await W("t1", "recordSave", { ...c, field: "hw", value: "B" }));
  j = ok200(await W("t1", "weekSheet", q));
  const g = j.rows.find((r: J) => r.student.id === I.가학생);
  eq([g.act_g, g.beh, g.hw, j.fill.done], ["A", 1, "B", 1]);
  eq((await W("cv", "weekSheet", q)).status, 403, "수업 열람만으로는 성적을 못 봄");
}});

Deno.test({ name: "반 이동: 날짜·종류·이력, 이동 전 기록은 그때 반, 그 주 명단, 막는 경우", ...opts, fn: async () => {
  const mv = { course_id: I.course, student_id: I.다학생, to_class: I.B, on_date: "2026-09-10", kind: "승급", note: "가상 메모" };
  eq(code(await W("t1", "classMove", mv)), [403, "not_mine"], "담당 강사는 맡은 반끼리만");
  eq(code(await W("sw", "classMove", mv)), [403, "forbidden"], "수업 권한이 없으면 못 옮김");
  eq(code(await W("owner", "classMove", { ...mv, kind: "졸업" })), [400, "bad_request"]);
  eq(code(await W("owner", "classMove", { ...mv, to_class: I.A })), [400, "bad_request"], "이미 그 반");
  const d = ok200(await W("owner", "classMove", mv));
  eq([d.class_id, d.move.kind, d.move.from_class, d.move.to_class, d.move.on_date, d.move.by], [I.B, "승급", I.A, I.B, "2026-09-10", "가상원장"]);
  eq(code(await W("owner", "classMove", { ...mv, to_class: I.A, on_date: "2026-09-08" })), [400, "bad_request"], "뒤에 반 바뀐 기록이 있으면 그 앞 날짜로 못 옮김");
  // 1주차(09-05) 가반 명단엔 있고, 2주차(09-12) 가반엔 없고 나반엔 '2주차부터'
  const sheet = async (cls: number, wk: string) => ok200(await W("owner", "weekSheet", { term_id: I.term, class_id: cls, subject_id: I.alg, week_id: I.wk[wk] }));
  eq((await sheet(I.A, "1주차")).rows.some((r: J) => r.student.id === I.다학생), true);
  eq((await sheet(I.A, "2주차")).rows.some((r: J) => r.student.id === I.다학생), false);
  const b2 = (await sheet(I.B, "2주차")).rows.find((r: J) => r.student.id === I.다학생);
  eq([b2.member, b2.from_week], [true, 2]);
  // 정원(나반 3명): 라·다 + 1명은 되고, 그다음은 막힘
  ok200(await W("owner", "classMove", { course_id: I.course, student_id: I.나학생, to_class: I.B, on_date: "2026-09-10", kind: "기타" }));
  eq(code(await W("owner", "classMove", { course_id: I.course, student_id: I.가학생, to_class: I.B, on_date: "2026-09-10", kind: "기타" })), [400, "class_full"]);
  ok200(await W("owner", "classMove", { course_id: I.course, student_id: I.나학생, to_class: I.A, on_date: "2026-09-11", kind: "하락" }));
  const b = ok200(await W("owner", "classBoard", { course_id: I.course, on_date: "2026-09-10" }));
  eq(b.classes.map((k: J) => [k.name, k.count, k.cap]), [["가반", 1, null], ["나반", 3, 3]]);
  eq(b.rows.find((r: J) => r.student.id === I.다학생).moves.map((x: J) => x.kind), ["입반", "승급"]);
  // 옛 반편성 표(rosterSave)로 반을 바꿔도 이력이 남는다(오늘 날짜)
  const n0 = (await sql`select count(*)::int as n from class.class_moves where student_id = ${I.라학생}`)[0].n;
  ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: I.라학생, field: "class_id", value: I.A, from: I.B }));
  eq((await sql`select count(*)::int as n from class.class_moves where student_id = ${I.라학생}`)[0].n, n0 + 1);
  ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: I.라학생, field: "class_id", value: I.B, from: I.A }));
}});

Deno.test({ name: "휴회·복귀: 날짜, 그 기간 칸은 흐림, 상태는 오늘 기준", ...opts, fn: async () => {
  const p = { course_id: I.course, student_id: I.가학생 };
  ok200(await W("owner", "classPause", { ...p, paused: true, on_date: "2026-09-12" }));
  eq(code(await W("owner", "classPause", { ...p, paused: true, on_date: "2026-09-13" })), [400, "bad_request"], "이미 휴회");
  const back = ok200(await W("owner", "classPause", { ...p, paused: false, on_date: "2026-09-19" }));
  eq(back.status, "active");
  const g = ok200(await W("owner", "weekItemGrid", { term_id: I.term, class_id: I.A, subject_id: I.alg, item: "hw" }));
  const r = g.rows.find((x: J) => x.student.id === I.가학생);
  eq(r.paused, [false, true, false]);
  eq(g.cols.map((c: J) => c.session_id), [I.s["2026-09-05"], I.s["2026-09-12"], null], "3주차 가반은 대수 수업 없음");
  eq([r.values[0], r.score], ["B", 60], "과제 B 한 칸 = 3×20");
}});

Deno.test({ name: "A2·복습 테스트: 차수·빼기·미응시·겹침·설정보다 큰 차수", ...opts, fn: async () => {
  const b = { term_id: I.term, subject_id: I.alg, student_id: I.가학생, session_id: I.s["2026-09-05"], class_id: I.A };
  eq(ok200(await W("t1", "reviewSave", { ...b, no: 1, score: 80, from: { score: null, state: "응시" } })).score, 80);
  eq(ok200(await W("t1", "reviewSave", { ...b, no: 1, score: 70, from: { score: null, state: "응시" } })).conflict, true, "그사이 바뀜 → 지금 값으로 답함");
  ok200(await W("t1", "reviewSave", { ...b, no: 2, state: "빼기" }));
  eq(code(await W("t1", "reviewSave", { ...b, no: 3, score: 50 })), [400, "bad_request"], "복습 횟수(기본 2)보다 큼");
  eq(code(await W("t1", "reviewSave", { ...b, no: 1, score: 101 })), [400, "bad_request"]);
  eq(code(await W("t1", "reviewSave", { ...b, class_id: I.B, session_id: I.s["2026-09-05"], no: 1, score: 50 })), [403, "not_mine"]);
  const g = ok200(await W("t1", "weekItemGrid", { term_id: I.term, class_id: I.A, subject_id: I.alg, item: "review" }));
  const r = g.rows.find((x: J) => x.student.id === I.가학생);
  eq([g.review_n, r.values, r.states, r.score], [2, [80, null], ["응시", "빼기"], 80]);
  const w = ok200(await W("t1", "weekSheet", { term_id: I.term, class_id: I.A, subject_id: I.alg, week_id: I.wk["1주차"] }));
  eq(w.review.map((x: J) => [x.no, x.rows.length]), [[1, 1], [2, 1]]);
}});

Deno.test({ name: "A3 입력 현황: 주차 × 반·과목, 그 주 반 명단 기준, 내 칸만", ...opts, fn: async () => {
  const j = ok200(await W("t1", "weekStatus", { term_id: I.term }));
  const c = j.cells.find((x: J) => x.week_id === I.wk["1주차"] && x.class_id === I.A);
  eq([c.done, c.total, c.subject_id, c.staff_id], [1, 3, I.alg, I.S1]);
  const m = ok200(await W("t1", "weekStatus", { term_id: I.term, mine: true }));
  eq(m.cells.every((x: J) => x.staff_id === I.S1), true);
  eq(m.cells.length, 3, "가반 대수 2주 + 기하 1주");
}});

Deno.test({ name: "A5 시간표: 간략은 틀이 바뀐 주에서 기간이 나뉘고 휴강은 센다, 상세는 n번째·휴강 사유", ...opts, fn: async () => {
  const b = ok200(await W("cv", "timetableView", { term_id: I.term, view: "brief" }));
  eq(b.periods.map((p: J) => [p.weeks, p.holidays, p.rows.length]), [[[1, 2], 1, 1], [[3, 3], 0, 1]]);
  eq(b.periods[0].rows[0].cells.map((c: J) => [c.subject, c.staff]), [["대수", "가상강사일"], ["대수", "가상강사이"]]);
  eq(b.periods[1].rows[0].cells[0].subject, "기하");
  const w = ok200(await W("cv", "timetableView", { term_id: I.term, view: "brief", week_id: I.wk["2주차"] }));
  eq(w.periods.length, 1); eq(w.todo.holidays.map((h: J) => h.note), ["가상 휴강"]);
  const d = ok200(await W("cv", "timetableView", { term_id: I.term, view: "detail", class_id: I.A }));
  eq(d.rows.map((r: J) => [r.on_date, r.kind, r.cells.map((c: J) => c.nth)]), [
    ["2026-09-05", "class", [1]], ["2026-09-12", "class", [2]], ["2026-09-13", "holiday", []], ["2026-09-19", "class", [1]]]);
  eq([d.rows[2].note, d.rows[1].week.label, d.can_edit], ["가상 휴강", "2주차", false]);
  eq(code(await W("cv", "timetableView", { term_id: I.term, view: "detail", month: "9월" })), [400, "bad_request"]);
}});

Deno.test({ name: "A4 진도: 반끼리 견주기·내 반, 이번 주, 칸 저장은 currSave(from)", ...opts, fn: async () => {
  ok200(await W("t1", "currSave", { week_id: I.wk["1주차"], class_id: I.A, subject_id: I.alg, field: "content", value: "가상 진도 1", from: "" }));
  ok200(await W("t1", "currSave", { week_id: I.wk["1주차"], class_id: I.A, subject_id: I.alg, field: "important", value: true, from: false }));
  const c = ok200(await W("cv", "planGrid", { term_id: I.term, view: "compare", subject_id: I.alg }));
  eq(c.cols.map((x: J) => x.label), ["가반", "나반"]);
  eq(c.cells.map((x: J) => [x.class_id, x.text, x.important, x.by]), [[I.A, "가상 진도 1", true, "가상t1"]]);
  eq(c.weeks.find((w: J) => w.now)?.label, "3주차", "오늘까지 마지막 수업의 주차");
  const k = ok200(await W("cv", "planGrid", { term_id: I.term, view: "class", class_id: I.B }));
  eq([k.cols.map((x: J) => x.label), k.cells.length], [["대수", "기하"], 0]);
  eq(code(await W("cv", "planGrid", { term_id: I.term, view: "compare" })), [400, "bad_request"], "과목을 골라야 함");
}});

Deno.test({ name: "A6 새학기 반 나누기: 다음 과정 반(정원)·겹침·지문·이력", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "course", name: "다음과정" }));
  const meta = ok200(await W("owner", "classMeta"));
  I.next = meta.courses.find((c: J) => c.name === "다음과정").id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.next, name: "봄" }));
  for (const n of ["W1", "W2"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.next, name: n }));
  const m2 = ok200(await W("owner", "classMeta"));
  const nc = m2.classes.filter((k: J) => k.course_id === I.next);
  I.W1 = nc.find((k: J) => k.name === "W1").id; I.W2 = nc.find((k: J) => k.name === "W2").id;
  I.nterm = m2.terms.find((t: J) => t.course_id === I.next).id;
  await sql`update class.classes set cap = 1 where id = ${I.W1}`;
  await sql`update class.terms set starts_on = '2027-03-01' where id = ${I.nterm}`;
  const base = { course_id: I.course, next_course_id: I.next, next_term_id: I.nterm };
  const open = ok200(await W("owner", "classBoard", { ...base, view: "next" }));
  eq([open.target.on_date, open.target.classes.map((k: J) => [k.name, k.cap, k.count]), open.rows.length], ["2027-03-01", [["W1", 1, 0], ["W2", null, 0]], 4]);
  eq(code(await W("t1", "nextPlace", { ...base, rows: [] })), [403, "forbidden"], "반 나누기는 관리 권한");
  eq(code(await W("owner", "nextPlace", { ...base, rows: [{ student_id: I.가학생, class_id: I.W1 }, { student_id: I.나학생, class_id: I.W1 }] })), [400, "class_full"]);
  eq(code(await W("owner", "nextPlace", { ...base, rows: [{ student_id: I.가학생, class_id: I.W1 }, { student_id: I.가학생, class_id: I.W2 }] })), [400, "bad_request"], "두 반 겹침");
  eq(code(await W("owner", "nextPlace", { ...base, rows: [{ student_id: I.가학생, class_id: I.A }] })), [400, "bad_request"], "다음 과정 반이 아님");
  const rows = [{ student_id: I.가학생, class_id: I.W1 }, { student_id: I.나학생, class_id: I.W2 }, { student_id: I.다학생, class_id: I.W2 }];
  const from = JSON.stringify(rows.map((r) => r.student_id).sort().map((s) => [s, null]));
  eq(ok200(await W("owner", "nextPlace", { ...base, rows, from })), { ok: true, made: 3, moved: 3 });
  eq(ok200(await W("owner", "nextPlace", { ...base, rows: [{ student_id: I.가학생, class_id: I.W2 }], from })).conflict, true, "연 뒤 바뀌었으면 덮지 않음");
  const after = ok200(await W("owner", "classBoard", { ...base, view: "next" }));
  eq(after.rows.filter((r: J) => r.next_class != null).map((r: J) => r.next_class).sort(), [I.W1, I.W2, I.W2].sort());
  const nb = ok200(await W("owner", "classBoard", { course_id: I.next, on_date: "2027-02-01" }));
  eq(nb.classes.map((k: J) => k.count), [0, 0], "학기 시작 전에는 아직 반에 없음");
  const nb2 = ok200(await W("owner", "classBoard", { course_id: I.next, on_date: "2027-03-01" }));
  eq(nb2.classes.map((k: J) => k.count), [1, 2]);
  eq(nb2.rows.find((r: J) => r.student.id === I.가학생).moves.map((x: J) => x.kind), ["새학기"]);
}});

// 같은 순간 저장(race.ts): 한 번만 들어가고 나머지는 409 또는 conflict 로 지금 값을 받는다. 줄 잠금(for update)·주의 잠금(advisory)이 순서를 지키므로 회 수는 3이면 충분(교착·5xx 는 틀이 막음)
Deno.test({ name: "같은 순간: 반 이동·휴회·복습 테스트·새학기 반 나누기 — 한 번만 들어감", ...opts, fn: async () => {
  const verOf = async (sid: string) => ok200(await W("owner", "classBoard", { course_id: I.course })).rows.find((r: J) => r.student.id === sid).ver;
  const moves = async (sid: string, course = I.course) => (await sql`select count(*)::int as n from class.class_moves where course_id = ${course} and student_id = ${sid}`)[0].n as number;
  let n0 = 0;
  await race(["classMove"], { rounds: 3, setup: async (i) => { n0 = await moves(I.가학생); return { v: await verOf(I.가학생), to: i % 2 ? I.A : I.B, on: `2026-11-0${i + 1}` }; },
    calls: same(2, (p: J) => W("owner", "classMove", { course_id: I.course, student_id: I.가학생, to_class: p.to, on_date: p.on, kind: "기타", from_ver: p.v })),
    statuses: [200, 409], check: async () => eq(await moves(I.가학생), n0 + 1) });
  await race(["classPause"], { rounds: 3, setup: async (i) => { n0 = await moves(I.나학생); return { v: await verOf(I.나학생), p: i % 2 === 0, on: `2026-11-1${i}` }; },
    calls: same(2, (p: J) => W("owner", "classPause", { course_id: I.course, student_id: I.나학생, paused: p.p, on_date: p.on, from_ver: p.v })),
    statuses: [200, 409], check: async () => eq(await moves(I.나학생), n0 + 1) });
  await race(["reviewSave"], { rounds: 3, setup: async (i) => ({ no: 1, score: 50 + i * 10, was: (await sql`select score::float as s, state from class.review_scores where student_id = ${I.다학생} and no = 1`)[0] ?? null }),
    calls: [0, 5].map((d) => (p: J) => W("owner", "reviewSave", { term_id: I.term, subject_id: I.alg, student_id: I.다학생, no: p.no, score: p.score + d, from: { score: p.was?.s ?? null, state: p.was?.state ?? "응시" } })),
    statuses: [200, 200], check: (rs: J[]) => eq(rs.filter((r) => r.json.conflict).length, 1, "하나는 지금 값을 받음") });
  const base = { course_id: I.course, next_course_id: I.next, next_term_id: I.nterm };
  await race(["nextPlace"], { rounds: 1, setup: async () => { n0 = await moves(I.라학생, I.next); return null; },
    calls: same(2, () => W("owner", "nextPlace", { ...base, rows: [{ student_id: I.라학생, class_id: I.W2 }], from: JSON.stringify([[I.라학생, null]]) })),
    statuses: [200, 200], check: async (rs: J[]) => { eq(await moves(I.라학생, I.next), n0 + 1); eq(rs.filter((r) => r.json.conflict).length, 1); } });
}});

Deno.test({ name: "끝: 연결 닫기", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); ok(true); } });
