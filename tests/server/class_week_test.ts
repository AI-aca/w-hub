// 실전특강 주간 기록 읽기 서버 시험 (로컬 Postgres, db_reset 후). 짜임 문서 1절 · 8-2 · 부록 A1(weekSheet) · A2(weekItemGrid) · A3(weekStatus).
// 학기 주차(수학 진도 주차) ↔ 수업 줄 이어 붙이기 · 명단 = 그 수업 날 그 반(반 이력) · 옮겨 온 주 · 휴회 · 적극성 등급 · 태도 횟수 · 학기 점수 = 평가 계산 · 내 칸.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
import { watch } from "./race.ts";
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
const sheet = async (u: string, cls: number, wk: number, sub = I.alg) => ok200(await W(u, "weekSheet", { term_id: I.term, class_id: cls, subject_id: sub, week_id: wk }));
const grid = async (item: string, cls = I.A) => ok200(await W("viewer", "weekItemGrid", { term_id: I.term, class_id: cls, subject_id: I.alg, item }));
const names = (d: J) => d.rows.map((r: J) => r.student.name);
const rowOf = (d: J, sid: string) => d.rows.find((r: J) => r.student.id === sid);
const rec = (u: string, ses: number, cls: number, sid: string, field: string, value: unknown) =>
  W(u, "recordSave", { session_id: ses, class_id: cls, student_id: sid, field, value });

Deno.test({ name: "준비: 반 둘 · 대수 수업 세 주(주차 표는 수업 저장이 같이 만듦) · 학생 넷(라는 09-10 B → A, 다는 09-15 휴회) · 담당 강사", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const a of ["class", "scores_weekly"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${a}`;
  for (const [u, role] of [["tch", "editor"], ["viewer", "viewer"]] as [string, string][]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role }, { workspace_id: "weiz", area: "scores_weekly", role }] }));
    T[u] = await login(`${u}@test.kr`);
  }
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "가상강사", email: "tch@test.kr" }));
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 과정" }));
  I.course = ok200(await W("owner", "classMeta")).courses[0].id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "1차", starts_on: "2026-09-01", ends_on: "2026-12-31" }));
  for (const n of ["대수", "기하"]) ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.course, name: n, category: "수학" }));
  for (const n of ["A반", "B반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.course, name: n }));
  const m = ok200(await W("owner", "classMeta"));
  I.term = m.terms[0].id; I.alg = m.subjects[0].id; I.geo = m.subjects[1].id; I.A = m.classes[0].id; I.B = m.classes[1].id;
  I.staff = m.staff.find((s: J) => s.name === "가상강사").id;
  const mk = async (d: string, label: string, cells: J[]) => ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: label, cells }))
    .sessions.find((x: J) => x.on_date === d).id as number;
  I.s1 = await mk("2026-09-05", "1주차", [{ class_id: I.A, subject_id: I.alg, staff_id: I.staff }, { class_id: I.B, subject_id: I.alg }]);
  I.s2 = await mk("2026-09-12", "2주차", [{ class_id: I.A, subject_id: I.alg, staff_id: I.staff }, { class_id: I.B, subject_id: I.alg }]);
  I.s3 = await mk("2026-09-19", "3주차", [{ class_id: I.A, subject_id: I.alg, staff_id: I.staff }]);
  // 수업 저장이 같은 이름의 진도 주차(수학 줄)를 같이 만든다(총괄 결정 12-21 — timetable.ts ensureWeek). 4주차는 수업 없이 진도에서만 더함
  eq((await sql`select label from class.weeks where term_id = ${I.term} and category = '수학' order by no`).map((r) => r.label), ["1주차", "2주차", "3주차"], "수업 저장이 진도 주차를 같이 만듦");
  ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학", label: "4주차" }));
  ok200(await W("owner", "weekSave", { term_id: I.term, category: "과학", label: "1주차" }));
  const wk = await sql`select id::int as id, label from class.weeks where term_id = ${I.term} and category = '수학' order by no`;
  [I.w1, I.w2, I.w3, I.w4] = wk.map((w) => w.id);
  eq((await sql`select week_id::int as w from class.sessions where term_id = ${I.term} order by on_date`).map((r) => r.w), [I.w1, I.w2, I.w3], "같은 이름 수업이 붙음");
  for (const [n, cls] of [["가", I.A], ["나", I.A], ["다", I.A], ["라", I.B]] as [string, number][]) {
    const s = ok200(await W("owner", "studentSave", { name: `가상${n}` }));
    ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [s.id] }));
    const r = ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === s.id);
    ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: cls }));
    I[n] = s.id;
  }
  const ver = async (sid: string) => (await sql`select ver::int as v from class.enrollments where course_id = ${I.course} and student_id = ${sid}`)[0].v;
  ok200(await W("owner", "classMove", { course_id: I.course, student_id: I.라, to_class: I.A, on_date: "2026-09-10", kind: "승급", note: "", from_ver: await ver(I.라) }));
  ok200(await W("owner", "classPause", { course_id: I.course, student_id: I.다, paused: true, on_date: "2026-09-15", note: "", from_ver: await ver(I.다) }));
}});

Deno.test({ name: "이번 주(weekSheet): 명단 = 그 수업 날 그 반 · 옮겨 온 주 · 휴회 · 빈 주 · 주차 검사", ...opts, fn: async () => {
  const a1 = await sheet("viewer", I.A, I.w1);
  eq(names(a1), ["가상가", "가상나", "가상다"], "09-05 에 라는 아직 B반");
  eq([a1.week.label, a1.week.from, a1.week.to, a1.cell.session_id, a1.cell.staff_id], ["1주차", "2026-09-05", "2026-09-05", I.s1, I.staff]);
  eq(rowOf(a1, I.가), { student: { id: I.가, name: "가상가", name_no: rowOf(a1, I.가).student.name_no, center_id: null, school_name: "" }, from_week: null, paused: false,
    att: null, book: null, beh: null, nt: null, hw: null, act_g: null, act: null, test: null, ver: 0 });
  eq(a1.fill, { done: 0, total: 3 });
  eq("review_next" in a1, false, "다음 차수 빈 칸은 없음(테스트 칸 하나, 12-31)");
  eq(names(await sheet("viewer", I.B, I.w1)), ["가상라"]);
  const a2 = await sheet("viewer", I.A, I.w2);
  eq(names(a2), ["가상가", "가상나", "가상다", "가상라"]);
  eq(rowOf(a2, I.라).from_week, 2, "09-10 에 옮겨 와 2주차부터");
  eq(names(await sheet("viewer", I.B, I.w2)), [], "옮긴 뒤 B반에 없음");
  const a3 = await sheet("viewer", I.A, I.w3);
  eq([rowOf(a3, I.다).paused, rowOf(a3, I.가).paused, a3.fill.total], [true, false, 3], "휴회는 줄은 두고 채움 셈에서 뺌");
  const a4 = await sheet("viewer", I.A, I.w4);
  eq([a4.cell, a4.more_cells, a4.review], [null, [], []], "수업 없는 주 → cell null(빈 화면)");
  eq((await sheet("viewer", I.B, I.w3)).cell, null, "B반은 3주차 수업 없음");
  const sciW = (await sql`select id::int as id from class.weeks where term_id = ${I.term} and category = '과학'`)[0].id;
  eq((await W("viewer", "weekSheet", { term_id: I.term, class_id: I.A, subject_id: I.alg, week_id: sciW })).status, 400, "학기 주차 = 수학 줄만");
  eq((await W("viewer", "weekSheet", { term_id: I.term, class_id: 999999, subject_id: I.alg, week_id: I.w1 })).status, 400, "이 과정 반 아님");
  eq((await W("viewer", "weekSheet", { term_id: I.term, class_id: I.A, subject_id: 999999, week_id: I.w1 })).status, 400, "이 과정 과목 아님");
}});

Deno.test({ name: "저장: 적극성 A~C · 태도 횟수 · 칸 하나도 붙여넣기도 그 수업 날 그 반 명단(붙여넣기는 휴회 뺌)", ...opts, fn: async () => {
  eq(ok200(await rec("tch", I.s1, I.A, I.가, "act_g", "A")).value, "A");
  eq((await rec("tch", I.s1, I.A, I.가, "act_g", "D")).status, 400, "적극성은 A~C");
  eq(ok200(await rec("tch", I.s1, I.A, I.나, "beh", 1)).value, 1);
  for (const v of [51, 0.5, -1]) eq((await rec("tch", I.s1, I.A, I.나, "beh", v)).status, 400, `태도 ${v}(횟수 0~50 — 총괄 결정 12-20)`);
  eq(ok200(await rec("tch", I.s1, I.A, I.나, "beh", 0)).value, 0, "0 은 받음");
  ok200(await rec("tch", I.s1, I.A, I.나, "beh", 1));
  const no = await rec("owner", I.s1, I.A, I.라, "att", "지각");
  eq([no.status, no.json.code, no.json.class_id, no.json.class_name, no.json.on_date], [400, "not_in_class", I.B, "B반", "2026-09-05"], "09-05 에 라는 B반(그날 반을 같이 줌)");
  ok200(await rec("owner", I.s1, I.B, I.라, "att", "지각"));
  ok200(await rec("owner", I.s2, I.A, I.라, "act_g", "C"));
  eq(ok200(await W("tch", "recordSave", { session_id: I.s1, class_id: I.A, student_id: I.가, field: "act_g", value: "B", from: "A" })).value, "B", "from 확인도 적극성에");
  eq((await W("tch", "recordSave", { session_id: I.s1, class_id: I.A, student_id: I.가, field: "act_g", value: "C", from: "A" })).status, 409);
  eq((await W("tch", "recordsPaste", { session_id: I.s1, class_id: I.A, field: "act_g", rows: [{ student_id: I.가, value: "A" }, { student_id: I.라, value: "A" }] })).status, 400, "그날 다른 반 학생 섞임");
  ok200(await W("tch", "recordsPaste", { session_id: I.s1, class_id: I.A, field: "act_g", rows: [{ student_id: I.가, value: "A" }, { student_id: I.다, value: "B" }] }));
  eq((await W("tch", "recordsPaste", { session_id: I.s3, class_id: I.A, field: "hw", rows: [{ student_id: I.다, value: "A" }] })).status, 400, "그날 휴회 학생은 붙여넣기에서 뺌");
  const a1 = await sheet("viewer", I.A, I.w1);
  eq([rowOf(a1, I.가).act_g, rowOf(a1, I.나).beh, rowOf(a1, I.다).act_g, a1.fill], ["A", 1, "B", { done: 3, total: 3 }]);
  eq((await rec("tch", I.s1, I.B, I.라, "att", "결석")).status, 403, "담당 강사는 자기 칸만");
}});

Deno.test({ name: "내 칸 · 고칠 수 있음: 담당 강사 · 원장 · 열람", ...opts, fn: async () => {
  const t = await sheet("tch", I.A, I.w1), tb = await sheet("tch", I.B, I.w1), o = await sheet("owner", I.B, I.w1), v = await sheet("viewer", I.A, I.w1);
  eq([t.mine, t.can_edit, tb.mine, tb.can_edit, o.mine, o.can_edit, v.mine, v.can_edit], [true, true, false, false, false, true, false, false]);
}});

Deno.test({ name: "항목별(weekItemGrid): 학생 × 주차 · 그 주 그 반이었는가 · 휴회 · 학기 점수 = 평가 계산 · 복습 차수", ...opts, fn: async () => {
  eq((await sheet("viewer", I.A, I.w1)).modes, { act: "count", test: "week", hw_scale: { A: 100, B: 60, C: 20, D: 0 }, act_pt: 5, own: false }, "규칙 줄이 없는 과정의 기본 = 발표 횟수 · 위클리테스트(항목 186)");
  // 아래는 등급 · 복습 테스트 칸의 시험 — 과정 설정에 엑셀 기록표 방식을 적어 둔다(빈 발표 · 모의 0점)
  const d0 = ok200(await W("owner", "rulesGet", { course_id: I.course })).rules;
  ok200(await W("owner", "rulesSave", { course_id: I.course, ...d0, weights: { att: 5, book: 5, beh: 10, hw: 15, act: 5, test: 25, mock: 35 }, note_penalty: 0, mock_mode: "avg", act_mode: "grade", test_mode: "review" }));
  const g = await grid("act_g");
  eq(g.weeks.map((w: J) => [w.week.label, w.session_id]), [["1주차", I.s1], ["2주차", I.s2], ["3주차", I.s3], ["4주차", null]]);
  eq(names(g), ["가상가", "가상나", "가상다", "가상라"]);
  eq(rowOf(g, I.라).member, [false, true, true, false], "1주차는 B반, 수업 없는 4주차는 잠금");
  eq(rowOf(g, I.다).paused, [false, false, true, false]);
  eq([rowOf(g, I.가).values, rowOf(g, I.가).score], [["A", null, null, null], 100], "A 한 칸 = 5 × 20");
  eq([rowOf(g, I.라).values, rowOf(g, I.라).score], [[null, "C", null, null], 20]);
  eq(rowOf(g, I.나).score, 0, "넣은 칸이 없으면 0");
  eq(rowOf(g, I.가).vers.map((x: number) => x > 0), [true, false, false, false]);
  const b = await grid("beh");
  eq([rowOf(b, I.나).values, rowOf(b, I.나).score], [[1, null, null, null], 97], "지적 한 주 = 100 − 3");
  const ev = ok200(await W("viewer", "evalClass", { term_id: I.term, class_id: I.A, on_date: "2026-09-20" }));
  const er = ev.rows.find((r: J) => r.student_id === I.나);
  eq(er.comp[I.alg].attitude, rowOf(b, I.나).score, "결과 화면 계산과 같은 숫자");
  eq(names(await grid("act_g", I.B)), ["가상라"], "한 주라도 B반이었던 학생");
  ok200(await W("tch", "reviewSave", { term_id: I.term, subject_id: I.alg, student_id: I.가, no: 1, score: 80, state: "응시", session_id: I.s1 }));
  const r = await grid("review");
  eq([r.review_n, rowOf(r, I.가).values, rowOf(r, I.가).states, rowOf(r, I.가).sessions, rowOf(r, I.가).score], [2, [80, null], ["응시", "응시"], [I.s1, null], 80]);
  const a1 = await sheet("viewer", I.A, I.w1);
  eq(a1.review.map((x: J) => [x.no, x.rows.map((y: J) => [y.student_id, y.score, y.state])]), [[1, [[I.가, 80, "응시"]]]], "이 수업 칸에서 본 차수");
  eq([rowOf(a1, I.가).test, rowOf(a1, I.나).test], [80, null], "그 수업의 테스트 칸에 보임");
  const w2a = await sheet("viewer", I.A, I.w2);
  eq([w2a.review, rowOf(w2a, I.가).test], [[], null], "다른 주의 테스트 칸은 빈칸");
  const st2 = async () => (ok200(await W("viewer", "weekStatus", { term_id: I.term })).cells as J[]).find((c) => c.week_id === I.w2 && c.class_id === I.A)!.done;
  eq([w2a.fill.done, await st2()], [1, 1], "복습 전: 2주차 A반 입력 = 라(기록) 하나");
  ok200(await W("tch", "reviewSave", { term_id: I.term, subject_id: I.alg, student_id: I.가, no: 2, score: 70, state: "응시", session_id: I.s2 }));
  const w2b = await sheet("viewer", I.A, I.w2);
  eq([w2b.review.map((x: J) => x.no), rowOf(w2b, I.가).test], [[2], 70]);
  eq([w2b.fill.done, await st2()], [2, 2], "복습 점수만 넣은 가도 '입력'으로 셈(주간 입력 아래 글 · 입력 현황 같은 셈)");
  eq((await W("viewer", "weekItemGrid", { term_id: I.term, class_id: I.A, subject_id: I.alg, item: "mock" })).status, 400, "항목 검사");
}});

Deno.test({ name: "입력 현황(weekStatus): 주차 × 반·과목 n/m · 내 칸만", ...opts, fn: async () => {
  const s = ok200(await W("owner", "weekStatus", { term_id: I.term }));
  eq(s.weeks.map((w: J) => w.label), ["1주차", "2주차", "3주차", "4주차"]);
  eq(s.cols, [{ class_id: I.A, subject_id: I.alg, staff_id: I.staff }, { class_id: I.B, subject_id: I.alg, staff_id: null }]);
  const at = (w: number, k: number) => s.cells.find((c: J) => c.week_id === w && c.class_id === k);
  eq([at(I.w1, I.A).done, at(I.w1, I.A).total], [3, 3]);
  eq([at(I.w1, I.B).done, at(I.w1, I.B).total], [1, 1]);
  eq([at(I.w2, I.A).done, at(I.w2, I.A).total], [2, 4], "라가 옮겨 와 넷 · 입력 = 라(기록) + 가(앞 시험의 복습 2차만)");
  eq([at(I.w3, I.A).total, at(I.w2, I.B).total, at(I.w3, I.B)], [3, 0, undefined], "휴회 뺌 · 수업 없는 칸은 없음");
  const m = ok200(await W("tch", "weekStatus", { term_id: I.term, mine: true }));
  eq([m.me_staff, m.cols.length, m.cells.every((c: J) => c.class_id === I.A)], [I.staff, 1, true]);
}});

Deno.test({ name: "주차 이름을 바꿔도 수업이 그 주차에 붙어 있음(틀21), 되돌려도 그대로", ...opts, fn: async () => {
  ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학", id: I.w3, label: "3주" }));
  eq((await sheet("viewer", I.A, I.w3)).cell.session_id, I.s3);
  ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학", id: I.w3, label: "3주차" }));
  eq((await sheet("viewer", I.A, I.w3)).cell.session_id, I.s3);
}});

Deno.test({ name: "옮긴 날짜 바로잡기: 바로잡음 → 지난 날짜로 다시 옮김 → 그날 새 반 칸 저장 됨(총괄 결정 msg_1c12b0de1a7e)", ...opts, fn: async () => {
  const ver = async (sid: string) => (await sql`select ver::int as v from class.enrollments where course_id = ${I.course} and student_id = ${sid}`)[0].v;
  eq((await rec("owner", I.s1, I.A, I.라, "hw", "A")).json.code, "not_in_class", "09-10 승급이라 09-05 A반 칸은 아직 막힘");
  const fix = ok200(await W("owner", "classMove", { course_id: I.course, student_id: I.라, kind: "바로잡음", note: "날짜 잘못", from_ver: await ver(I.라) }));
  eq([fix.class_id, fix.move.fixes != null], [I.B, true], "바로잡음: 옛 반(B)으로");
  ok200(await W("owner", "classMove", { course_id: I.course, student_id: I.라, to_class: I.A, on_date: "2026-09-01", kind: "승급", note: "", from_ver: await ver(I.라) }));
  eq(ok200(await rec("owner", I.s1, I.A, I.라, "hw", "A")).value, "A", "09-01 로 다시 옮기면 09-05 A반 칸 저장 됨");
  eq((await rec("owner", I.s1, I.B, I.라, "hw", "A")).json.class_name, "A반", "그날 B반 칸은 이제 막힘(그날 반 = A반)");
}});

Deno.test({ name: "셈 방식에 맞춘 칸(총괄 결정 12-20): 발표 횟수 · 수업마다 테스트 · 과제 환산 — 앞에서 적어 둔 0~5점 · 복습에서 바꿈", ...opts, fn: async () => {
  const s0 = await sheet("viewer", I.A, I.w2);
  eq(s0.modes, { act: "grade", test: "review", hw_scale: { A: 100, B: 60, C: 20, D: 0 }, act_pt: 5, own: false }, "과정에 적어 둔 엑셀 기록표 방식");
  eq(ok200(await W("viewer", "weekStatus", { term_id: I.term })).modes.test, "review");
  const cur = ok200(await W("owner", "rulesGet", { course_id: I.course })).rules;
  const body = { course_id: I.course, weights: cur.weights, hw_scale: { A: 100, B: 70, C: 30, D: 0 }, note_penalty: cur.note_penalty, alert: cur.alert, mock_default: cur.mock_default, cat_weights: cur.cat_weights };
  ok200(await W("owner", "rulesSave", { ...body, act_mode: "count", test_mode: "week" }));
  eq(ok200(await rec("owner", I.s2, I.A, I.가, "act", 3)).value, 3);
  eq(ok200(await rec("owner", I.s2, I.A, I.가, "test", 85)).value, 85);
  eq(ok200(await rec("owner", I.s2, I.A, I.가, "beh", 2)).value, 2, "태도 지적은 횟수(총괄 결정 12-20)");
  const s1 = await sheet("viewer", I.A, I.w2);
  eq(s1.modes, { act: "count", test: "week", hw_scale: { A: 100, B: 70, C: 30, D: 0 }, act_pt: 5, own: false });
  eq([rowOf(s1, I.가).act, rowOf(s1, I.가).test, rowOf(s1, I.가).beh], [3, 85, 2]);
  const ga = await grid("act"), gt = await grid("test");
  eq([rowOf(ga, I.가).values[1], rowOf(ga, I.가).score], [3, 15], "발표 3회 × 5");
  eq([rowOf(gt, I.가).values[1], rowOf(gt, I.가).score], [85, 85], "넣은 테스트 칸 평균(빈칸 뺌)");
  eq(ga.modes.act, "count");
  // 과목 경보(총괄 결정 12-19): test_mode week 면 수업마다 테스트 칸이 차례대로 떨어질 때 '테스트 n회 연속 하락'
  for (const [ses, v] of [[I.s1, 90], [I.s2, 80], [I.s3, 60]] as [number, number][]) ok200(await rec("owner", ses, I.A, I.가, "test", v));
  const al = ok200(await W("owner", "alertsTerm", { term_id: I.term })).alerts as J[];
  const ta = al.filter((x) => x.student_id === I.가 && x.rs.some((r: J) => r.t === "test"));
  eq(ta.map((x) => x.rs.find((r: J) => r.t === "test").x), ["테스트 2회 연속 하락 (90 → 80 → 60)"]);
  // 되돌림: 셈 방식을 바꿔도 넣은 값은 그대로(보이지만 않음)
  ok200(await W("owner", "rulesSave", { ...body, hw_scale: cur.hw_scale, act_mode: "grade", test_mode: "review" }));
  const s2 = await sheet("viewer", I.A, I.w2);
  eq([s2.modes.act, s2.modes.test, rowOf(s2, I.가).act, rowOf(s2, I.가).test], ["grade", "review", 3, 70], "발표 3 은 0~5점의 3, 테스트는 그 수업 날짜가 붙은 복습 2차 점수");
}});

Deno.test({ name: "1차도 2차와 같은 칸(원장님 답 12-31): 전에 든 A · B · C 는 5 · 3 · 1 로 읽기만 하고, 고친 칸만 숫자로 · 0~5 · 되돌리기 · 붙여넣기 · 날짜 붙은 복습 점수는 테스트 칸에서 고침", ...opts, fn: async () => {
  const raw = async (ses: number, st: string) => (await sql`select act_g, act, test::float as test from class.records where session_id = ${ses} and student_id = ${st}`)[0];
  const score = async (item: string, st: string) => rowOf(await grid(item), st).score;
  const put = (ses: number, st: string, field: string, value: unknown, from: unknown) => W("owner", "recordSave", { session_id: ses, class_id: I.A, student_id: st, field, value, from });
  await sql`delete from class.records where session_id = any(${[I.s1, I.s2, I.s3]}) and student_id = any(${[I.가, I.나]})`;
  await sql`insert into class.records (session_id, class_id, student_id, act_g, updated_by) values (${I.s1}, ${I.A}, ${I.가}, 'A', ''), (${I.s2}, ${I.A}, ${I.가}, 'C', '')`;
  eq([rowOf(await sheet("viewer", I.A, I.w1), I.가).act, rowOf(await grid("act"), I.가).values, await score("act", I.가)], [5, [5, 1, null, null], 60], "글자는 숫자로 보이고 점수는 (5 + 1) ÷ 2 × 20");
  eq([await raw(I.s1, I.가), await raw(I.s2, I.가)], [{ act_g: "A", act: null, test: null }, { act_g: "C", act: null, test: null }], "저장된 글자는 그대로");
  eq([(await put(I.s1, I.가, "act", 6, 5)).status, (await put(I.s1, I.가, "act", 2.5, 5)).status, (await put(I.s1, I.가, "act", 4, 3)).json.code], [400, 400, "cell_conflict"], "0~5 정수만 · 보던 값이 다르면 막음");
  eq(ok200(await put(I.s1, I.가, "act", 5, 5)).value, 5);
  eq((await raw(I.s1, I.가)).act_g, "A", "같은 값을 다시 넣으면 저장된 글자 그대로");
  ok200(await put(I.s1, I.가, "act", 4, 5));
  eq([await raw(I.s1, I.가), await score("act", I.가)], [{ act_g: null, act: 4, test: null }, 50], "고친 칸은 새 숫자 하나만: (4 + 1) ÷ 2 × 20");
  const L = (ok200(await W("owner", "classLog", { term_id: I.term, target: "record" })).rows as J[])[0];
  eq([L.field_ko, L.before_ko, L.after_ko, L.can_undo], ["발표", "5", "4", true], "바뀐 내역도 숫자");
  ok200(await W("owner", "classUndo", { log_id: L.id }));
  eq([rowOf(await sheet("viewer", I.A, I.w1), I.가).act, await score("act", I.가)], [5, 60], "되돌리면 앞 점수 그대로");
  ok200(await put(I.s2, I.가, "act", null, 1));
  eq([await raw(I.s2, I.가), await score("act", I.가)], [{ act_g: null, act: null, test: null }, 100], "지우면 빈칸(글자가 다시 나타나지 않음)");
  const paste = (field: string, rows: J[]) => W("owner", "recordsPaste", { session_id: I.s2, class_id: I.A, field, rows });
  eq((await paste("act", [{ student_id: I.가, value: 6, from: null }])).status, 400);
  ok200(await paste("act", [{ student_id: I.가, value: 0, from: null }, { student_id: I.나, value: 3, from: null }]));
  eq([await score("act", I.가), await score("act", I.나)], [50, 60], "넣은 0 은 0점으로 셈");
  // 날짜 붙은 복습 점수(가: 1차 80 = 1주차, 2차 70 = 2주차)
  eq([rowOf(await grid("test"), I.가).values, await score("test", I.가)], [[80, 70, null, null], 75]);
  ok200(await put(I.s3, I.가, "test", 90, null));
  eq([rowOf(await grid("test"), I.가).values, await score("test", I.가)], [[80, 70, 90, null], 80], "주간 점수와 같은 무게로 평균");
  eq((await put(I.s1, I.가, "test", 60, 70)).json.code, "cell_conflict");
  ok200(await put(I.s1, I.가, "test", 60, 80));
  const rv = async () => await sql`select no::int as no, score::float as score, state, session_id::int as s from class.review_scores where student_id = ${I.가} and subject_id = ${I.alg} order by no`.then((x) => x.map((r) => ({ ...r })));
  eq([await rv(), (await raw(I.s1, I.가)).test], [[{ no: 1, score: 60, state: "응시", s: I.s1 }, { no: 2, score: 70, state: "응시", s: I.s2 }], null], "복습 줄을 고치고 주간 기록에는 겹쳐 넣지 않음");
  ok200(await paste("test", [{ student_id: I.가, value: 95, from: 70 }, { student_id: I.나, value: 50, from: null }]));
  eq([(await rv())[1].score, (await raw(I.s2, I.가)).test, (await raw(I.s2, I.나)).test], [95, null, 50], "붙여넣기도 같음");
  await sql`update class.review_scores set score = null, state = '미응시' where student_id = ${I.가} and subject_id = ${I.alg} and no = 1`;
  const m = rowOf(await sheet("viewer", I.A, I.w1), I.가);
  eq([m.test, "test_state" in m], [null, false], "안 본 것은 빈칸(표시 글 없음)");
  ok200(await put(I.s1, I.가, "test", 80, null));
  eq((await rv())[0], { no: 1, score: 80, state: "응시", s: I.s1 }, "점수를 넣으면 응시로");
}});

Deno.test({ name: "복습 점수도 바뀐 내역에(전수조사 26번): 테스트 칸 · 붙여넣기 · 복습 표에서 고친 것 모두 남고, 날짜 붙은 것은 그 점수로 되돌림 · 날짜 없는 것은 보기만 · 셈에 두 번 들지 않음", ...opts, fn: async () => {
  const logs = async () => ok200(await W("owner", "classLog", { term_id: I.term, screen: "input", class_id: I.A })).rows as J[];
  const top = async () => { const [l] = await logs(); return [l.field_ko, l.kind_ko, l.before_ko, l.after_ko, l.can_undo]; };
  const rv = async (no: number) => (await sql`select score::float as score from class.review_scores where student_id = ${I.가} and subject_id = ${I.alg} and no = ${no}`)[0]?.score ?? null;
  const own = async (ses: number) => (await sql`select test::float as test from class.records where session_id = ${ses} and student_id = ${I.가}`)[0]?.test ?? null;
  const put = (value: unknown, from: unknown) => rec1({ value, from });
  const rec1 = async (b: J) => ok200(await W("owner", "recordSave", { session_id: I.s1, class_id: I.A, student_id: I.가, field: "test", ...b }));
  const undo = async () => ok200(await W("owner", "classUndo", { log_id: (await logs())[0].id }));
  await put(66, 80);
  eq(await top(), ["테스트", "고침", "80", "66", true]);
  const n = (await logs()).length;
  await put(66, 66); eq((await logs()).length, n, "같은 값은 남기지 않음");
  eq([(await undo()).value, await rv(1), await own(I.s1)], [80, 80, null], "되돌리면 복습 점수가 돌아오고 주간 기록에 겹쳐 넣지 않음");
  eq(await top(), ["테스트", "되돌리기", "66", "80", true]);
  await undo(); eq(await rv(1), 66, "되돌린 것을 다시 되돌림");
  ok200(await W("owner", "recordsPaste", { session_id: I.s2, class_id: I.A, field: "test", rows: [{ student_id: I.가, value: 88, from: 95 }] }));
  eq(await top(), ["테스트", "붙여넣기", "95", "88", true]);
  await undo(); eq([await rv(2), await own(I.s2)], [95, null]);
  // 복습 표에서: 날짜가 붙은 차수는 그 수업의 테스트 칸으로
  ok200(await W("owner", "reviewSave", { term_id: I.term, subject_id: I.alg, student_id: I.가, no: 1, score: 77, from: { score: 66 } }));
  eq(await top(), ["테스트", "고침", "66", "77", true]);
  const old = (await logs())[0].id;
  await put(78, 77);
  eq((await W("owner", "classUndo", { log_id: old })).json.code, "not_latest", "그 뒤 테스트 칸에서 고쳤으면 막음");
  await undo(); eq(await rv(1), 77);
  // 다른 길로 바뀐 값이면 막음
  await sql`update class.review_scores set score = 11 where student_id = ${I.가} and subject_id = ${I.alg} and no = 1`;
  eq([(await logs())[0].can_undo, (await W("owner", "classUndo", { log_id: (await logs())[0].id })).json.code], [false, "cell_conflict"]);
  // 날짜가 없는 차수: 보기만
  await sql`update class.review_scores set session_id = null where student_id = ${I.가} and subject_id = ${I.alg} and no = 2`;
  ok200(await W("owner", "reviewSave", { term_id: I.term, subject_id: I.alg, student_id: I.가, no: 2, score: 60, from: { score: 95 } }));
  eq(await top(), ["복습 2회", "고침", "95", "60", false]);
  eq((await W("owner", "classUndo", { log_id: (await logs())[0].id })).status, 400);
  ok200(await W("owner", "reviewPaste", { term_id: I.term, subject_id: I.alg, no: 2, rows: [{ student_id: I.가, score: 61 }] }));
  eq(await top(), ["복습 2회", "붙여넣기", "60", "61", false]);
  await sql`update class.review_scores set score = 80 where student_id = ${I.가} and subject_id = ${I.alg} and no = 1`;
  await sql`update class.review_scores set score = 95, session_id = ${I.s2} where student_id = ${I.가} and subject_id = ${I.alg} and no = 2`;
}});

Deno.test({ name: "홈 '성적 미입력' = 입력 현황과 같은 셈(총괄 결정 12-26): 복습만 넣어도 입력 · 그 수업 날 학생에서 휴회 뺌 · 시작한 수업부터(수요일 · 토요일 · 시각 없음)", ...opts, fn: async () => {
  // 날짜를 고정: 홈을 부르는 동안만 서버의 '지금'을 옮긴다(어느 날 돌려도 같음)
  const real = Date.now;
  const homeAt = async (at: string) => {
    Date.now = () => Date.parse(`${at}:00+09:00`);
    try {
      const h = ok200(await call({ action: "homeData", token: T.owner, ws: "weiz" }));
      return Number((h.cards as J[]).find((c) => c.key === "weekly_missing")!.value);
    } finally { Date.now = real; }
  };
  const mk = async (d: string, start_t: string, label: string, cls: number) => ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: d, start_t, end_t: "", week_label: label, cells: [{ class_id: cls, subject_id: I.geo }] }))
    .sessions.find((x: J) => x.on_date === d).id as number;
  const ver = async (sid: string) => (await sql`select ver::int as v from class.enrollments where course_id = ${I.course} and student_id = ${sid}`)[0].v;
  /** 같은 수업을 세 조회가 같게: 입력 현황 칸 · 수업마다 줄 · 주간 입력 아래 글 */
  const fill = async (ses: number, cls: number) => {
    const c = (ok200(await W("owner", "weekStatus", { term_id: I.term })).cells as J[]).find((x) => x.session_id === ses && x.class_id === cls)!;
    const r = (ok200(await W("owner", "weeklyStatus", { term_id: I.term })).rows as J[]).find((x) => x.session_id === ses && x.class_id === cls)!;
    eq([r.filled, r.total], [c.done, c.total], "수업마다 줄 = 입력 현황 칸");
    eq((await sheet("owner", cls, c.week_id, I.geo)).fill, { done: c.done, total: c.total }, "주간 입력 = 입력 현황 칸");
    return [c.done, c.total];
  };
  const b = await homeAt("2026-10-06T12:00");
  // 수요일 17:00 수업: 시작 시각이 지나야 셈
  const x = await mk("2026-10-07", "17:00", "5주차", I.A);
  eq([await homeAt("2026-10-07T09:00"), await homeAt("2026-10-07T16:59"), await homeAt("2026-10-07T17:00"), await homeAt("2026-10-08T00:10")], [b, b, b + 1, b + 1], "수요일: 시작 전에는 아님");
  // 복습 테스트 점수만 넣음 → 입력한 것
  ok200(await W("owner", "reviewSave", { term_id: I.term, subject_id: I.geo, student_id: I.가, no: 1, score: 90, state: "응시", session_id: x }));
  eq((await fill(x, I.A))[0], 1);
  eq(await homeAt("2026-10-08T12:00"), b, "복습만 넣어도 홈에서 빠짐");
  // 토요일 18:30, B반: 수업 날에는 아무도 없었고 나는 다음 날 옮겨 옴 → 지금 B반이어도 세지 않음
  const y = await mk("2026-10-10", "18:30", "6주차", I.B);
  ok200(await W("owner", "classMove", { course_id: I.course, student_id: I.나, to_class: I.B, on_date: "2026-10-11", kind: "하락", note: "", from_ver: await ver(I.나) }));
  eq(await fill(y, I.B), [0, 0]);
  eq(await homeAt("2026-10-12T12:00"), b, "수업 날의 반 학생이 없으면 미입력 아님");
  // 다음 토요일 18:30: 나 한 명 — 아침에는 아님, 시작하면 셈. 그 전에 휴회면 다시 빠짐
  const z = await mk("2026-10-17", "18:30", "7주차", I.B);
  eq(await fill(z, I.B), [0, 1]);
  eq([await homeAt("2026-10-17T08:00"), await homeAt("2026-10-17T18:29"), await homeAt("2026-10-17T18:30")], [b, b, b + 1], "토요일 18:30: 아침에는 아님");
  ok200(await W("owner", "classPause", { course_id: I.course, student_id: I.나, paused: true, on_date: "2026-10-15", note: "", from_ver: await ver(I.나) }));
  eq(await fill(z, I.B), [0, 0]);
  eq(await homeAt("2026-10-17T19:00"), b, "그날 휴회 학생뿐이면 미입력 아님");
  // 지금은 휴회여도 휴회 전 수업은 그날 학생으로 셈
  const w = await mk("2026-10-14", "17:00", "8주차", I.B);
  eq(await fill(w, I.B), [0, 1]);
  eq(await homeAt("2026-10-14T18:00"), b + 1, "휴회 전날 수업");
  // 시작 시각이 없는 수업은 그날 0시부터
  await mk("2026-10-21", "", "9주차", I.A);
  eq([await homeAt("2026-10-20T23:59"), await homeAt("2026-10-21T00:00")], [b + 1, b + 2], "시각이 없으면 그날부터");
}});

Deno.test({ name: "정할 것이 남은 수업(총괄 결정 12-26): 주차 · 과목이 없는 수업은 미입력이 아니라 따로 한 묶음 = 입력 현황 안내 수 · 숨긴 반은 안 셈 · 시간표 입력 권한만", ...opts, fn: async () => {
  const real = Date.now;
  /** 토요일 밤으로 고정한 홈: [미입력 수, 정할 것 수, 줄] · 입력 현황 안내 수가 늘 같음 */
  const at = async (u = "owner", when = "2026-11-28T22:00") => {
    Date.now = () => Date.parse(`${when}:00+09:00`);
    try {
      const h = ok200(await call({ action: "homeData", token: T[u], ws: "weiz" })), t = (h.todos as J[]).find((x) => x.key === "class_todo");
      return { miss: Number((h.cards as J[]).find((c) => c.key === "weekly_missing")!.value), n: Number(t?.total ?? 0), items: (t?.items ?? []) as J[], more: t?.more };
    } finally { Date.now = real; }
  };
  const todo = async () => ok200(await W("owner", "weekStatus", { term_id: I.term })).todo;
  const save = async (b: J) => ok200(await W("owner", "sessionSave", { term_id: I.term, start_t: "18:30", end_t: "", ...b })).sessions.find((x: J) => x.on_date === b.on_date && x.start_t === (b.start_t ?? "18:30"));
  const b0 = await at();
  eq([b0.n, await todo()], [0, { n: 0, week: 0, subject: 0 }], "모두 정해진 학기: 묶음 없음");
  // ① 주차 이름을 비운 수업(토) → 미입력 그대로, 정할 것 1
  const x = await save({ on_date: "2026-11-21", week_label: "", cells: [{ class_id: I.A, subject_id: I.geo }] });
  let h = await at();
  eq([h.miss, h.n, await todo()], [b0.miss, 1, { n: 1, week: 1, subject: 0 }]);
  eq(h.items[0], { text: "11-21 (토) 18:30", sub: "가상 과정 · 주차 없음", go: { menu: "class", screen: "detail", params: { term_id: I.term, todo: 1, id: x.id } } });
  eq(h.more, { menu: "class", screen: "detail", params: { term_id: I.term, todo: 1 } });
  // ② 과목을 정하지 않은 반 칸(수). 같은 수업의 과목을 정한 반은 지금처럼 미입력으로 셈
  const y = await save({ on_date: "2026-11-25", week_label: "12주차", cells: [{ class_id: I.A, subject_id: I.geo }, { class_id: I.B, subject_id: null, note: "가상 메모" }] });
  h = await at();
  eq([h.miss, h.n, await todo()], [b0.miss + 1, 2, { n: 2, week: 1, subject: 1 }]);
  eq([h.items[0].text, h.items[0].sub], ["11-25 (수) 18:30", "가상 과정 · 과목 없음(B반)"], "최근 날짜부터");
  // 주차도 과목도 없으면 한 수업 = 한 줄
  await save({ on_date: "2026-11-26", week_label: "", cells: [{ class_id: I.A, subject_id: null, note: "가상" }] });
  h = await at();
  eq([h.miss, h.n, h.items[0].sub, await todo()], [b0.miss + 1, 3, "가상 과정 · 주차 없음 · 과목 없음(A반)", { n: 3, week: 2, subject: 2 }]);
  // ③ 숨긴 반: 미입력도 정할 것도 아님(정해진 수업 · 정하지 않은 수업 모두)
  ok200(await W("owner", "classSetup", { kind: "class", course_id: I.course, name: "가상숨김반" }));
  const k = (ok200(await W("owner", "classMeta")).classes as J[]).find((c) => c.name === "가상숨김반")!.id;
  const s = ok200(await W("owner", "studentSave", { name: "가상숨김학생" }));
  ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [s.id] }));
  const r = ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((q: J) => q.student_id === s.id);
  ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: k }));
  await save({ on_date: "2026-11-27", week_label: "13주차", cells: [{ class_id: k, subject_id: I.geo }] });
  await save({ on_date: "2026-11-28", week_label: "", cells: [{ class_id: k, subject_id: null, note: "가상" }] });
  h = await at();
  eq([h.miss, h.n], [b0.miss + 2, 4], "숨기기 전");
  await sql`update class.classes set active = false where id = ${k}`;
  h = await at();
  eq([h.miss, h.n, await todo()], [b0.miss + 1, 3, { n: 3, week: 2, subject: 2 }], "숨긴 뒤");
  // 권한: 시간표를 고칠 수 없는 계정(열람)에게는 묶음이 없음. 수업 입력 권한이면 있음
  eq([(await at("viewer")).n, (await at("tch")).n], [0, 3]);
  // 정하면 미입력으로 옮겨 감: 이름만 넣기 · 진도에서 주차를 지워 떨어진 수업은 그대로 저장해도 이어짐
  await save({ id: x.id, ver: x.ver, on_date: "2026-11-21", week_label: "11주차" });
  h = await at();
  eq([h.miss, h.n], [b0.miss + 2, 2]);
  const w = (await sql`select id::int as id from class.weeks where term_id = ${I.term} and category = '수학' and label = '12주차'`)[0].id;
  ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학", id: w, remove: true }));
  h = await at();
  eq([h.miss, h.n, h.items.find((i) => i.go.params.id === y.id)!.sub], [b0.miss + 1, 2, "가상 과정 · 주차 없음 · 과목 없음(B반)"], "진도에서 주차를 지움");
  const y2 = (ok200(await W("owner", "classTerm", { term_id: I.term })).sessions as J[]).find((q) => q.id === y.id)!;
  await save({ id: y.id, ver: y2.ver, on_date: y2.on_date, week_label: "12주차" });
  eq([(await at()).miss, (await todo()).week], [b0.miss + 2, 1], "같은 이름으로 다시 저장 → 이어짐");
}});

Deno.test({ name: "홈 할 일은 지금 학기 것만(원장님 12-29): 2차가 시작하면 1차에 밀린 줄 · 경보 · 관리 대상 · 정할 것이 모두 빠지고 2차 것만 셈 · 2차가 끝난 뒤에도 1차로 돌아가지 않음", ...opts, fn: async () => {
  const KEYS = ["weekly_missing", "weekly_alerts", "weekly_focus", "class_todo"], real = Date.now;
  /** 그때의 홈: 세 카드와 실전특강 할 일(답하지 않은 특이사항 · 요청은 학기를 가리지 않으므로 뺌 — 원장님 12-31) */
  const at = async (when: string) => {
    Date.now = () => Date.parse(`${when}:00+09:00`);
    try {
      const h = ok200(await W("owner", "homeData")), w = ok200(await W("owner", "homeWeekly"));
      const cards = (h.cards as J[]).filter((c) => KEYS.includes(c.key)), todos = (h.todos as J[]).filter((x) => KEYS.includes(x.key));
      eq((w.cards as J[]).filter((c) => KEYS.includes(c.key)).map((c) => [c.key, c.value]), cards.map((c) => [c.key, c.value]), "따로 받는 길(homeWeekly)도 같음");
      const go = [...cards, ...todos.flatMap((x) => [{ go: x.more }, ...x.items])].map((x) => x.go.params.term_id as number);
      return { miss: cards.find((c) => c.key === "weekly_missing")!.value as number, keys: todos.map((x) => x.key as string), terms: [...new Set(go)] };
    } finally { Date.now = real; }
  };
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "2차", starts_on: "2027-01-01", ends_on: "2027-02-28" }));
  const t2 = (ok200(await W("owner", "classMeta")).terms as J[]).find((t) => t.name === "2차")!.id as number;
  try {
    const a = await at("2026-12-31T23:59");
    eq([a.miss > 0, a.keys.includes("weekly_missing"), a.keys.includes("class_todo"), a.terms], [true, true, true, [I.term]], "1차의 마지막 날: 1차에 밀린 것이 있음");
    eq(await at("2027-01-01T00:00"), { miss: 0, keys: [], terms: [t2] }, "2차의 첫날: 1차에 밀린 것은 하나도 없음");
    ok200(await W("owner", "sessionSave", { term_id: t2, on_date: "2027-01-09", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: I.A, subject_id: I.geo }] }));
    ok200(await W("owner", "sessionSave", { term_id: t2, on_date: "2027-01-16", start_t: "10:00", end_t: "12:00", week_label: "", cells: [{ class_id: I.A, subject_id: I.geo }] }));
    const b = await at("2027-01-16T12:00");
    eq([b.miss, b.keys.includes("weekly_missing"), b.keys.includes("class_todo"), b.terms], [1, true, true, [t2]], "2차의 것만");
    eq((await at("2027-03-15T12:00")).terms, [t2], "2차가 끝난 뒤(다음 학기 없음)");
  } finally {
    await sql`delete from class.sessions where term_id = ${t2}`; await sql`delete from class.weeks where term_id = ${t2}`; await sql`delete from class.terms where id = ${t2}`;
  }
}});

Deno.test({ name: "학기 도중 선생님이 바뀜(3주차부터 새 강사): 입력 현황은 주마다 그때 선생님 · 과목 하위 3명은 새 선생님만 · '내 담당' 계정 판정은 그대로", ...opts, fn: async () => {
  const s2 = String((await sql`insert into org.staff (workspace_id, name) values ('weiz', '가상새강사') returning id::text as id`)[0].id);
  await sql`update class.session_cells set staff_id = ${s2} where class_id = ${I.A} and subject_id = ${I.alg} and session_id in (select id from class.sessions where term_id = ${I.term} and on_date >= '2026-09-19')`;
  const s = ok200(await W("owner", "weekStatus", { term_id: I.term })), at = (w: number) => (s.cells as J[]).find((c) => c.week_id === w && c.class_id === I.A && c.subject_id === I.alg)!.staff_ids;
  eq([at(I.w1), at(I.w2), at(I.w3)], [[I.staff], [I.staff], [s2]], "전 주는 앞 선생님");
  eq((s.cols as J[]).find((c) => c.class_id === I.A && c.subject_id === I.alg)!.staff_id, s2);
  const f = ok200(await W("tch", "focusData", { term_id: I.term })).classes.find((c: J) => c.id === I.A);
  eq((f.subjects as J[]).filter((x) => x.subject_id === I.alg).map((x) => x.staff_id), [s2], "앞 선생님 묶음 없음(같은 학생이 두 번 나오지 않음)");
  const a = ok200(await W("tch", "alertsTerm", { term_id: I.term }));
  eq((a.assign as J[]).filter((x) => x.class_id === I.A && x.subject_id === I.alg).map((x) => x.staff_id).sort(), [I.staff, s2].sort(), "교사 고르기 목록에는 두 분 모두");
  eq((a.alerts as J[]).filter((x) => x.class_id === I.A && x.subject_id === I.alg && (x.st === "wait" || x.st === "over") && x.staff_id === I.staff), [], "남은 경보가 앞 선생님에게 없음");
  const home = ok200(await W("tch", "homeData", {}));
  eq(JSON.stringify(home).includes('"error"'), false);
}});

Deno.test({ name: "넣었다가 모두 비운 학생 = 아무것도 안 넣은 학생: 기록 없음 · 점수와 석차가 넣기 전 그대로(같은 수업에 다른 학생 기록이 있어도 과제 B 를 채우지 않음) — 두 셈 방식", ...opts, fn: async () => {
  const join = async (name: string) => {
    const id = ok200(await W("owner", "studentSave", { name })).id as string;
    ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [id] }));
    const r = ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === id);
    ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: id, ver: r.ver, class_id: I.B }));
    return id;
  };
  const id = await join("가상비움"), side = await join("가상옆자리");
  ok200(await rec("owner", I.s1, I.B, side, "att", "출석")); // 같은 수업에 다른 학생의 기록 = 빈 과제가 B 로 읽히는 수업
  const put = async (field: string, value: unknown) => ok200(await rec("owner", I.s1, I.B, id, field, value));
  const me = async () => { const x = ok200(await W("viewer", "evalClass", { term_id: I.term, class_id: I.B, on_date: "2026-09-20" })).rows.find((y: J) => y.student_id === id); return { nrec: x.nrec, rank: x.rank, comp: x.comp[I.alg] ?? null, final: x.final }; };
  const d0 = ok200(await W("owner", "rulesGet", { course_id: I.course })).rules;
  const ways = [{ mock_mode: "subject", act_mode: "count", test_mode: "week" }, { mock_mode: "avg", act_mode: "grade", test_mode: "review" }];
  const use = async (way: J) => { ok200(await W("owner", "rulesSave", { course_id: I.course, ...d0, ...way })); return me(); };
  const before = [await use(ways[0]), await use(ways[1])];
  deepStrictEqual(before.map((x) => [x.nrec, x.rank]), [[0, 0], [0, 0]], "넣기 전 = 기록 없음 · 석차 없음");
  deepStrictEqual([before[0].comp, before[0].final], [null, null], "기본 방식은 점수도 없음");
  // 복습 80점만 있는 학생(총괄 결정 01-01): 복습으로 세는 학기에서는 석차에 드니 빈 과제도 B — 최종이 출석 하나를 더 넣은 뒤와 같다. 수업마다의 테스트로 세는 학기에서는 석차에 들지 않아 채우지 않는다
  const rv = async (score: number | null) => ok200(await W("owner", "reviewSave", { term_id: I.term, subject_id: I.alg, student_id: id, no: 1, score, state: "응시", session_id: I.s1 }));
  await rv(80);
  deepStrictEqual(await use(ways[0]), before[0], "week: 복습 점수만으로는 기록 없음");
  const only = await use(ways[1]);
  deepStrictEqual([only.rank > 0, only.comp.homework, only.comp.test, Math.round(only.final * 10) / 10], [true, d0.hw_scale.B, 80, 73.9], "review: 대수 49 ÷ 65 = 75.4 · 테스트를 안 본 기하 29 ÷ 40 = 72.5");
  ok200(await rec("owner", I.s1, I.B, side, "att", ""));
  deepStrictEqual((await me()).final, only.final, "그 반에 주간 기록이 한 수업도 없어도 과제 B 한 번으로 셈");
  ok200(await rec("owner", I.s1, I.B, side, "att", "출석"));
  await put("att", "출석");
  deepStrictEqual((await me()).final, only.final, "출석 하나를 더 넣어도 같은 점수(빈 출결은 이미 출석)");
  await rv(null); await put("att", "");
  deepStrictEqual([await use(ways[0]), await use(ways[1])], before, "복습 점수도 지우면 넣기 전과 같음(점수 없이 응시로 남은 줄은 기록이 아님)");
  await put("att", "출석");
  for (const way of ways) { const x = await use(way); deepStrictEqual([x.nrec, x.rank > 0, x.comp.homework], [1, true, d0.hw_scale.B], way.test_mode + ": 하나라도 있으면 빈 과제는 B"); }
  await put("hw", "C"); await put("att", ""); await put("hw", "");
  const [left] = await sql`select count(*)::int as n from class.records where student_id = ${id}`;
  deepStrictEqual(left.n, 1, "빈 줄은 남아 있다");
  for (const [k, way] of ways.entries()) deepStrictEqual(await use(way), before[k], way.test_mode + ": 모두 비우면 넣기 전과 같음");
}});

Deno.test({ name: "주차 삭제: 그 주의 수업과 점수는 지워지지 않고 '주차 없음'으로 남음(묻는 창의 글 그대로)", ...opts, fn: async () => {
  const s = ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2026-12-05", start_t: "18:00", end_t: "21:00", week_label: "가상 지울주", mock: false, cells: [{ class_id: I.A, subject_id: I.alg, staff_id: I.staff }] })).sessions.find((x: J) => x.on_date === "2026-12-05").id as number;
  const wk = (await sql`select id::int as id from class.weeks where term_id = ${I.term} and category = '수학' and label = '가상 지울주'`)[0].id as number;
  for (const k of [I.가, I.라]) ok200(await rec("owner", s, I.A, k, "beh", 1));
  ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학", id: wk, remove: true }));
  eq([(await sql`select week_id from class.sessions where id = ${s}`)[0].week_id, (await sql`select count(*)::int as n from class.records where session_id = ${s} and beh = 1`)[0].n], [null, 2]);
}});

Deno.test({ name: "주차 삭제: 화면이 본 이름 · 글(반:과목:판)과 달라졌으면 지우지 않고 409, 지금 값으로 다시 보내면 삭제. 보내지 않는 옛 화면은 전처럼 삭제", ...opts, fn: async () => {
  const term = () => W("owner", "classTerm", { term_id: I.term }).then(ok200), add = async (label: string) => (ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학", label })).weeks as J[]).find((x) => x.label === label)!.id as number;
  const m = ok200(await W("owner", "classMeta")), t0 = (m.terms as J[]).find((x) => x.id === I.term)!;
  const cls = (m.classes as J[]).find((x) => x.course_id === t0.course_id)!.id, sub = (m.subjects as J[]).find((x) => x.course_id === t0.course_id && x.category === "수학")!.id;
  const id = await add("지움 41주차"), put = (value: string, from: string) => W("owner", "currSave", { week_id: id, subject_id: sub, class_id: cls, field: "content", value, from }).then(ok200);
  const drop = (b: J) => W("owner", "weekSave", { term_id: I.term, category: "수학", id, remove: true, ...b }), left = async () => ((await term()).weeks as J[]).some((x) => x.id === id);
  const seen = async () => ((await term()).curriculum as J[]).filter((x) => x.week_id === id && x.content).map((x) => `${x.class_id}:${x.subject_id}:${x.ver}`);
  await put("첫 글", "");
  const no = async (b: J, why: string) => { const r = await drop(b); eq([r.status, r.json.code, String(r.json.error).startsWith("그사이 다른 분이"), await left()], [409, "conflict", true, true], why); };
  await no({ seen: [] }, "못 본 글이 있음");
  const was = await seen();
  await put("고친 글", "첫 글");
  await no({ seen: was }, "글이 고쳐짐");
  await no({ seen: await seen(), from: "옛 이름" }, "이름이 바뀜");
  ok200(await drop({ seen: await seen(), from: "지움 41주차" }));
  eq(await left(), false);
  eq((await drop({ seen: [] })).status, 404, "이미 삭제됨");
  const old = await add("지움 42주차");
  ok200(await W("owner", "currSave", { week_id: old, subject_id: sub, class_id: cls, field: "content", value: "글", from: "" }));
  ok200(await W("owner", "weekSave", { term_id: I.term, category: "수학", id: old, remove: true }));
} });

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
