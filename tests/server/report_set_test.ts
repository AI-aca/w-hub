// 학생 리포트 만들기(원장님 12-29, 0052 class.report_sets): 고른 범위(학기를 넘어도 됨) · 고른 모의고사 · 전체/반/학생. 모두 가상 자료.
//   1) 한 학기에서 첫 주 ~ 3회 시험 주, 모의고사 1~3회를 고르면 지금 1차 리포트와 숫자 · 글이 모두 같다(class_world.ts 학생 80명)
//   2) 학기를 넘는 범위 · 옮겨 온 횟수 · 한 학기에만 있는 과목은 손으로 셈한 값과 견준다
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok as assert } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { buildWorld, type World } from "./class_world.ts";
import { fill0052 } from "./fill_0052.ts";
import { race, watch } from "./race.ts";
import { testPort } from "../local/ports.mjs";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8103);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
for (const [k, v] of Object.entries({ SUPABASE_DB_URL: DB_URL, WHUB_GOOGLE_JWKS_URL: `http://localhost:${JWKS_PORT}/certs`, WHUB_GOOGLE_ISSUER: TEST_ISSUER, WHUB_GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
  WHUB_OWNER_EMAILS: "owner@test.kr", WHUB_ALLOWED_ORIGINS: "https://ai-aca.github.io" })) Deno.env.set(k, v);
serveJwks(JWKS_PORT);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
/** wait = 아직 승인 전인 계정(로그인 표가 없는 것이 맞음) */
const login = async (email: string, wait = false) => { const r = await call({ action: "login", credential: await googleToken({ email, name: email }) }); assert(wait || r.json.token, `login ${email}: ${r.status} ${JSON.stringify(r.json)}`); return r.json.token as string; };
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {}, I: Record<string, number> = {};
let w: World;
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok = async (p: Promise<{ status: number; json: J }>): Promise<J> => { const r = await p; eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const all = { target: "all", class_ids: [], student_ids: [] };
const kid = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;

Deno.test({ name: "준비: 가상 자료 · 계정", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const emails = Array.from({ length: 6 }, (_, i) => `gold_t${i + 1}@test.kr`);
  for (const e of emails) await login(e, true);
  w = await buildWorld(sql, emails);
  await fill0052(sql);
  for (const [who, role] of [["mgr", "admin"], ["tch", "editor"], ["viewer", "viewer"]]) {
    const email = `set_${who}@test.kr`;
    await login(email, true);
    await ok(call({ action: "userSave", token: T.owner, email, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role }, { workspace_id: "weiz", area: "class", role: who === "mgr" ? "admin" : "viewer" }] }));
    T[who] = await login(email);
  }
  // 과정 X: 1차(3주) · 2차(2주), 대수(두 학기) · 물리(1차에만), 반 A · B
  const one = async (q: Promise<J[]>) => (await q)[0].id as number;
  I.x = await one(sql`insert into class.courses (workspace_id, name, sort, school_year) values ('weiz', '가상 리포트 과정', 9, 2077) returning id::int as id` as unknown as Promise<J[]>);
  for (const [k, a, b] of [["t1", "2026-09-01", "2026-09-30"], ["t2", "2026-10-01", "2026-10-31"]]) I[k] = await one(sql`insert into class.terms (course_id, name, starts_on, ends_on) values (${I.x}, ${k === "t1" ? "1차" : "2차"}, ${a}, ${b}) returning id::int as id` as unknown as Promise<J[]>);
  for (const [k, n, c] of [["ma", "대수", "수학"], ["ph", "물리", "과학"]]) I[k] = await one(sql`insert into class.subjects (course_id, name, category) values (${I.x}, ${n}, ${c}) returning id::int as id` as unknown as Promise<J[]>);
  for (const k of ["A", "B"]) I[k] = await one(sql`insert into class.classes (course_id, name) values (${I.x}, ${`가상 ${k}반`}) returning id::int as id` as unknown as Promise<J[]>);
  const center = await one(sql`select id::int as id from org.centers where workspace_id = 'weiz' order by id limit 1` as unknown as Promise<J[]>);
  for (const [i, c] of [[1, "A"], [2, "A"], [3, "B"]] as const) {
    await sql`insert into people.students (id, workspace_id, name, name_no, center_id) values (${kid(i)}, 'weiz', ${`가상리포트${i}`}, 0, ${center})`;
    await sql`insert into class.enrollments (course_id, student_id, class_id, status) values (${I.x}, ${kid(i)}, ${I[c]}, 'active')`;
  }
  // 수업: [학기, 날, 주, 과목]. 기록은 학생 1 만 표시가 있고 나머지는 출석
  const L: [string, string, string, string, J][] = [["t1", "2026-09-05", "1주차", "ma", { att: "결석" }], ["t1", "2026-09-12", "2주차", "ma", { att: "지각" }], ["t1", "2026-09-13", "2주차", "ph", { book: true }],
    ["t1", "2026-09-19", "3주차", "ma", { beh: 2 }], ["t2", "2026-10-03", "1주차", "ma", { att: "결석" }], ["t2", "2026-10-10", "2주차", "ma", { book: true }]];
  for (const [t, d, wk, sb, r] of L) {
    const s = await one(sql`insert into class.sessions (term_id, on_date, start_t, end_t, kind, week_label) values (${I[t]}, ${d}, '10:00', '12:00', 'class', ${wk}) returning id::int as id` as unknown as Promise<J[]>);
    for (const c of ["A", "B"]) await sql`insert into class.session_cells (session_id, class_id, subject_id, note) values (${s}, ${I[c]}, ${I[sb]}, '')`;
    for (const [i, c] of [[1, "A"], [2, "A"], [3, "B"]] as const) await sql`insert into class.records ${sql({ session_id: s, class_id: I[c], student_id: kid(i), att: "출석", ...(i === 1 ? r : {}), updated_by: "" })}`;
  }
  await sql`insert into class.carried_counts (term_id, student_id, subject_id, abs, late, book, beh, updated_by) values (${I.t1}, ${kid(1)}, ${I.ma}, 3, 0, 0, 0, '')`;
  for (const n of [1, 2]) I[`m${n}`] = await one(sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config) values ('weiz', 'mock', 2077, ${n}, ${`가상 회차 ${n}`}, ${n === 1 ? "2026-09-12" : "2026-10-10"},
    ${sql.json({ conv: { math: "1.2", sci: "2/3" }, areas: { math: ["대수"], sci: ["물리"] } })}) returning id::int as id` as unknown as Promise<J[]>);
}});

Deno.test({ name: "한 학기 첫 주 ~ 3회 시험 주 · 모의고사 1~3회 = 지금 1차 리포트와 숫자 · 글이 모두 같음(80명) · 평가 · 관리 대상은 그대로", ...opts, fn: async () => {
  const term = w.terms[0];
  // 견주는 조건 맞추기: 3회 시험을 6주차 일요일로(그 주의 마지막 수업 날) · 복습 테스트에 수업 날을 붙임(날짜 없는 것은 범위 리포트가 뺌)
  const [r3] = await sql`select assessment_id::int as id from class.term_rounds where term_id = ${term} and no = 3`;
  await sql`update assess.assessments set date = '2025-04-06' where id = ${r3.id}`;
  await sql`update class.review_scores set session_id = ${w.sessions[0][0]} where term_id = ${term}`;
  // 가상 자료의 손으로 고친 총평 · 계획 · 발송 기록은 뺌(만든 리포트는 새 번호를 쓰므로 자동 글끼리 견준다)
  for (const tb of ["reports", "report_plans", "sends"]) await sql`delete from ${sql(`class.${tb}`)} where term_id = ${term}`;
  const ids = (await ok(W("viewer", "evalRounds", { term_id: term }))).rounds.filter((x: J) => x.no <= 3).map((x: J) => x.assessment_id);
  const look = async () => JSON.stringify([await ok(W("viewer", "focusData", { term_id: term })), ...(await Promise.all(w.classes[0].map((c) => ok(W("viewer", "evalClass", { term_id: term, class_id: c })))))]);
  const was = await look(), cur = [] as J[];
  for (const c of w.classes[0]) cur.push(await ok(W("viewer", "reportData", { term_id: term, class_id: c, k: 1 })));
  const L = await ok(W("viewer", "reportSets", { term_id: term })), wk = L.terms.find((x: J) => x.id === term).weeks;
  eq([wk[0].label, wk[5].label, wk[5].to, L.sets, L.next.name], ["1주차", "6주차", "2025-04-06", [], "1번째 리포트"]);
  const m = await ok(W("mgr", "reportSetSave", { term_id: term, name: "1차", mocks_only: false, from: { term_id: term, on: wk[0].from }, to: { term_id: term, on: wk[5].to }, mock_ids: ids, ...all }));
  eq([m.made.no, m.sets[0].label, m.sets[0].n, m.sets[0].classes.length], [1, "1주차 ~ 6주차", 80 - m.sets[0].classes.reduce((a: number, x: J) => a - x.n, 80), 4]);
  let n = 0;
  for (const [i, c] of w.classes[0].entries()) {
    const d = await ok(W("viewer", "reportData", { term_id: term, class_id: c, k: 1 }));
    eq(d.set.label, "1주차 ~ 6주차");
    const by = new Map(d.reports.map((r: J) => [r.student_id, r]));
    for (const r of cur[i].reports) {
      const { notes, care: _c, ...x } = by.get(r.student_id) as J, { care: _d, ...y } = r;
      eq(x, y, r.name); eq(notes.filter((z: string) => z.includes("넣지 않았습니다")), []); n++;
    }
    eq(d.cut, Object.fromEntries(Object.entries(cur[i].cut).filter(([k]) => Number(k) <= 3)), "커트라인");
  }
  eq(n > 60, true, `견준 학생 ${n}명`);
  console.log(`  견준 학생 ${n}명 — 차이 0`);
  eq(await look(), was, "평가 · 관리 대상 응답이 한 글자도 다르지 않음");
}});

const range = (a: string, ta: string, b: string, tb: string) => ({ from: { term_id: I[ta], on: a }, to: { term_id: I[tb], on: b } });
const rep = async (no: number, cls = "A", term = "t2") => { const d = await ok(W("viewer", "reportData", { term_id: I[term], class_id: I[cls], k: no })); return { d, r: d.reports.find((x: J) => x.student_id === kid(cls === "A" ? 1 : 3)) as J }; };
Deno.test({ name: "학기를 넘는 범위: 1차 2주차 ~ 2차 1주차 = 손셈 71.75 · 옮겨 온 횟수는 빼고 알림 · 1차에만 있던 과목 알림 · 처음 ~ 끝이면 옮겨 온 횟수도(65.5)", ...opts, fn: async () => {
  const first = (await ok(W("viewer", "reportSets", { term_id: I.t1 }))).next;
  eq(first, { name: "1번째 리포트", range: { from: { term_id: I.t1, on: "2026-09-05" }, to: { term_id: I.t2, on: "2026-10-10" } } }, "앞 리포트가 없으면 학기 첫 주 ~ 기록이 있는 마지막 주");
  const m = await ok(W("mgr", "reportSetSave", { term_id: I.t1, name: "가상 9월", mocks_only: false, ...range("2026-09-12", "t1", "2026-10-03", "t2"), mock_ids: [], ...all }));
  eq([m.made, m.sets[0].label, m.sets[0].term_id], [{ term_id: I.t2, no: 1 }, "1차 2주차 ~ 2차 1주차", I.t2], "끝 주의 학기에 저장");
  const { d, r } = await rep(1);
  // 대수: 결석 1(10/3) · 지각 1(9/12) · 태도 지적 2 → 출결 93 · 교재 100 · 태도 94 · 발표 0 (비율 5:5:5:5, 과제 · 테스트 · 모의 없음)
  const v = Object.fromEntries(r.bars.map((x: J) => [x.name, Math.round(x.v * 1e6) / 1e6]));
  eq([v.대수, v.물리], [(93 + 100 + 94 + 0) / 4, (100 + 95 + 100 + 0) / 4]);
  eq(r.notes, ["옮겨 온 횟수는 이 기간에 넣지 않았습니다.", "물리 수업은 1차에만 있어 그 기록으로 계산했습니다."]);
  eq(d.reports.find((x: J) => x.student_id === kid(2)).notes, ["물리 수업은 1차에만 있어 그 기록으로 계산했습니다."]);
  eq([r.kpi[0].v, r.mock, r.chart.rounds, r.chartNote], [null, [], [], "이 리포트에는 모의고사를 넣지 않았습니다."]);
  eq(r.summary.text.startsWith("가상리포트1 학생은 리포트 가상 9월 기간 최종 종합점수 "), true, r.summary.text);
  const next = (await ok(W("viewer", "reportSets", { term_id: I.t2 }))).next;
  eq(next.range, { from: { term_id: I.t2, on: "2026-10-10" }, to: { term_id: I.t2, on: "2026-10-10" } }, "앞 리포트의 끝 다음 주부터");
  await ok(W("mgr", "reportSetSave", { term_id: I.t2, name: "가상 전체", mocks_only: false, ...range("2026-09-05", "t1", "2026-10-10", "t2"), mock_ids: [], ...all }));
  const w2 = (await rep(2)).r;
  // 대수: 결석 2 + 옮겨 온 3 · 지각 1 · 교재 1 · 태도 2 → 출결 73 · 교재 95 · 태도 94 · 발표 0
  eq([Math.round(w2.bars.find((x: J) => x.name === "대수").v * 1e6) / 1e6, w2.carried, w2.notes], [(73 + 95 + 94 + 0) / 4, [{ name: "대수", abs: 3, late: 0, book: 0, beh: 0 }], ["물리 수업은 1차에만 있어 그 기록으로 계산했습니다."]]);
}});

Deno.test({ name: "대상: 반 · 학생만 골라도 반 평균 · 석차는 반 전체 · 같은 이름과 범위에 같은 학생이 두 번 들지 않음(다시 만들기 = 합침)", ...opts, fn: async () => {
  const base = { term_id: I.t2, name: "가상 대상", mocks_only: false, ...range("2026-10-03", "t2", "2026-10-10", "t2"), mock_ids: [I.m2] };
  const a = await ok(W("mgr", "reportSetSave", { ...base, target: "student", class_ids: [], student_ids: [kid(1)] })), no = a.made.no as number;
  eq([a.sets[0].n, a.sets[0].who, a.sets[0].classes.map((c: J) => c.n)], [1, ["가상리포트1"], [1]]);
  const { d, r } = await rep(no);
  eq([d.students.map((x: J) => x.student_id), r.n], [[kid(1)], 2], "한 명만 싣고 반 인원은 2명");
  eq((await rep(no, "B")).d.reports, []);
  const b = await ok(W("mgr", "reportSetSave", { ...base, target: "class", class_ids: [I.A], student_ids: [] }));
  eq([b.dup, b.sets], [{ no, term_id: I.t2, n: 1, total: 2 }, undefined], "묻기만 하고 쓰지 않음");
  const c = await ok(W("mgr", "reportSetSave", { ...base, mock_ids: [I.m1, I.m2], target: "class", class_ids: [I.B], student_ids: [] }));
  eq(c.made.no !== no, true, "겹치는 학생이 없으면 따로");
  const m = await ok(W("mgr", "reportSetSave", { ...base, mock_ids: [I.m1, I.m2], target: "class", class_ids: [I.A], student_ids: [], remake: true }));
  const s = m.sets.find((x: J) => x.no === no);
  eq([m.made.no, s.target, [...s.student_ids].sort(), s.mock_ids], [no, "student", [kid(1), kid(2)], [I.m1, I.m2]]);
  // 한도 · 권한 · 틀린 값
  eq((await W("tch", "reportSetSave", { ...base, ...all })).status, 403);
  eq((await W("viewer", "reportSetDelete", { term_id: I.t2, no, ver: 1 })).status, 403);
  for (const [bad, why] of [[{ name: " " }, "이름"], [{ target: "class", class_ids: [w.classes[0][0]] }, "다른 과정 반"], [{ target: "student", student_ids: [w.students[0]] }, "다른 과정 학생"], [{ target: "class", class_ids: [] }, "반 없음"],
    [range("2026-10-10", "t2", "2026-10-03", "t2"), "거꾸로"], [{ from: { term_id: w.terms[0], on: "2025-03-01" } }, "다른 과정 학기"], [{ mocks_only: true, mock_ids: [] }, "모의 없음"], [{ mock_ids: [999999] }, "없는 시험"]] as [J, string][])
    eq((await W("mgr", "reportSetSave", { ...base, ...all, ...bad })).status, 400, why);
}});

Deno.test({ name: "모의고사만(수업 기록 없이): 학기 평가에 든 시험도 고를 수 있음 · 뺀 회는 까닭을 가름", ...opts, fn: async () => {
  const m = await ok(W("mgr", "reportSetSave", { term_id: I.t2, name: "가상 진단", mocks_only: true, mock_ids: [I.m1], ...all }));
  const d = await ok(W("viewer", "reportData", { term_id: I.t2, class_id: I.A, k: m.made.no }));
  eq([d.nov, d.title, d.students.length, d.reports.length, d.set.mocks_only], [true, "9월 1차", 2, 0, true], "점수가 없으면 리포트 없음");
}});

Deno.test({ name: "범위 고치기: 끝 학기가 바뀌면 총평 · 실행 계획도 따라감 · 충돌 · 삭제는 고친 총평이 있으면 먼저 물음 · 번호를 다시 쓰지 않음", ...opts, fn: async () => {
  const L = async () => (await ok(W("viewer", "reportSets", { term_id: I.t2 }))).sets as J[];
  const s0 = (await L()).find((x) => x.name === "가상 9월")!;
  eq((await W("tch", "reportTextSave", { term_id: I.t2, student_id: kid(1), k: s0.no, body: "가상 총평", from: "" })).json.saved, true);
  await ok(W("tch", "reportPlanSave", { term_id: I.t2, student_id: kid(1), k: s0.no, line: 1, field: "title", value: "가상 계획", from: "" }));
  const base = { name: "가상 9월만", mocks_only: false, ...range("2026-09-12", "t1", "2026-09-19", "t1"), mock_ids: [I.m1], ...all };
  eq((await ok(W("mgr", "reportSetSave", { ...base, term_id: I.t2, no: s0.no, ver: 99 }))).conflict, true);
  const m = await ok(W("mgr", "reportSetSave", { ...base, term_id: I.t2, no: s0.no, ver: s0.ver })), no = m.made.no as number;
  eq(m.made.term_id, I.t1);
  const { r } = await rep(no, "A", "t1");
  eq([r.summary.text, r.summary.saved], ["가상 총평", true]);
  eq((await ok(W("viewer", "reportExtra", { term_id: I.t1, k: no }))).plans.map((p: J) => p.title), ["가상 계획"]);
  const s1 = (await L()).find((x) => x.name === "가상 9월만")!;
  eq([s1.edited, s1.label, s1.ver], [1, "2주차 ~ 3주차", 2]);
  eq((await ok(W("mgr", "reportSetDelete", { term_id: I.t1, no, ver: s1.ver }))).ask, 1);
  const x = await ok(W("mgr", "reportSetDelete", { term_id: I.t1, no, ver: s1.ver, sure: true }));
  eq(x.sets.some((z: J) => z.name === "가상 9월만"), false);
  eq((await sql`select count(*)::int as n from class.reports where term_id = ${I.t1} and k = ${no}`)[0].n, 0);
  eq((await ok(W("mgr", "reportSetDelete", { term_id: I.t1, no, ver: s1.ver }))).gone, true);
}});

Deno.test({ name: "동시: 같은 리포트를 둘이 만들면 하나만 · 같은 판을 둘이 고치거나 고치며 삭제하면 하나만 됨", ...opts, fn: async () => {
  const base = { term_id: I.t2, mocks_only: false, ...range("2026-10-03", "t2", "2026-10-10", "t2"), mock_ids: [], ...all };
  const mine = async (name: string) => ((await ok(W("viewer", "reportSets", { term_id: I.t2 }))).sets as J[]).filter((x) => x.name === name);
  await race(["reportSetSave"], { rounds: 6, ok: 2, calls: [0, 1].map(() => (i: number) => W("mgr", "reportSetSave", { ...base, name: `가상 동시 ${i}` })), setup: (i) => Promise.resolve(i),
    check: async (rs, i) => { eq([rs.filter((r) => r.json.made).length, rs.filter((r) => r.json.dup).length, (await mine(`가상 동시 ${i}`)).length], [1, 1, 1]); } });
  await race(["reportSetSave", "reportSetDelete"], { rounds: 6, ok: 2, setup: async (i) => (await mine(`가상 동시 ${i}`))[0],
    calls: [(s: J) => W("mgr", "reportSetSave", { ...base, name: s.name, mock_ids: [I.m1], no: s.no, ver: s.ver }), (s: J) => W("mgr", "reportSetDelete", { term_id: I.t2, no: s.no, ver: s.ver, sure: true })],
    check: async ([a, b], s) => { const L = await mine(s.name); eq([!!a.json.made, !!b.json.conflict, L.length], a.json.made ? [true, true, 1] : [false, false, 0]); if (L[0]) eq(L[0].mock_ids, [I.m1]); } });
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); } });
