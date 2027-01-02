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
import { mergeDay } from "../../supabase/functions/api/lib/report_merge.ts";
import { type Copy, copyChanged } from "../../supabase/functions/api/lib/report_copy.ts";
import { goneText } from "../../supabase/functions/api/lib/report_gone.ts";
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
/** 삭제한(감춘) 리포트를 정말 삭제(관리): 먼저 물은 수를 받아 그 수로 다시 보낸다. 돌려줌 = 물은 수 */
const purge = async (term_id: number, no: number, ver: number): Promise<J> => {
  const a = (await ok(W("mgr", "reportSetPurge", { term_id, no, ver }))).ask as J;
  eq((await ok(W("mgr", "reportSetPurge", { term_id, no, ver, seen: `${a.n}|${a.texts}|${a.plans}` }))).ask, undefined);
  return a;
};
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
  // 과정 학생 한 명(B반)이 두 회를 봄 — 과정 학생의 점수가 있어야 리포트에 고를 수 있음(0064). A반 학생은 안 봄
  for (const n of [1, 2]) {
    const sec = await one(sql`insert into assess.sections (assessment_id, key, name, sort) values (${I[`m${n}`]}, 'math', '수학', 0) returning id::int as id` as unknown as Promise<J[]>);
    const item = await one(sql`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${I[`m${n}`]}, ${sec}, '1', '대수', 100, 0) returning id::int as id` as unknown as Promise<J[]>);
    const at = await one(sql`insert into assess.attempts (assessment_id, center_id, student_id) values (${I[`m${n}`]}, ${center}, ${kid(3)}) returning id::int as id` as unknown as Promise<J[]>);
    await sql`insert into assess.item_scores (attempt_id, item_id, score, updated_by) values (${at}, ${item}, 70, '')`;
  }
}});

Deno.test({ name: "두 학기 모의고사의 회차 번호: 학기마다 1회부터 세어 겹치면 학년도 회차 번호로, 그것도 겹치면 시험 날 차례로(종이의 흐름 글이 시험 본 차례대로)", ...opts, fn: async () => {
  const { pickedMocks } = await import("../../supabase/functions/api/lib/report_range.ts");
  const nos = async () => (await pickedMocks(sql as never, "weiz", { id: I.t2, course_id: I.x }, [I.m2, I.m1])).map((x) => [x.m.assessment_id, x.m.no]);
  eq(await nos(), [[I.m1, 1], [I.m2, 2]], "번호를 손으로 정하지 않음");
  await sql`insert into class.term_mocks (term_id, assessment_id, no) values (${I.t2}, ${I.m2}, 1)`;
  try {
    eq((await sql`select no::int as no from class.term_rounds where term_id = ${I.t2} and assessment_id = ${I.m2}`)[0].no, 1, "2차에서는 1회");
    eq(await nos(), [[I.m1, 1], [I.m2, 2]], "앞 학기 1회와 겹침 → 학년도 회차");
    await sql`update assess.assessments set school_year = 2078, round = 1 where id = ${I.m2}`;
    eq(await nos(), [[I.m1, 1], [I.m2, 2]], "학년도 회차도 겹침 → 시험 날 차례");
  } finally { await sql`delete from class.term_mocks where term_id = ${I.t2} and assessment_id = ${I.m2}`; await sql`update assess.assessments set school_year = 2077, round = 2 where id = ${I.m2}`; }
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
Deno.test({ name: "학기를 넘는 범위: 1차 2주차 ~ 2차 1주차 = 손셈 61.17 · 옮겨 온 횟수는 빼고 알림 · 1차에만 있던 과목 알림 · 처음 ~ 끝이면 옮겨 온 횟수도(55.67)", ...opts, fn: async () => {
  const first = (await ok(W("viewer", "reportSets", { term_id: I.t1 }))).next;
  eq(first, { name: "1번째 리포트", range: { from: { term_id: I.t1, on: "2026-09-05", week: "1주차" }, to: { term_id: I.t1, on: "2026-09-19", week: "3주차" } } }, "앞 리포트가 없으면 학기 첫 주 ~ 그 학기에서 기록이 있는 마지막 주(2차에 기록이 있어도)");
  // 앞 리포트가 1차 끝까지면 시작 · 끝 모두 2차
  await ok(W("mgr", "reportSetSave", { term_id: I.t1, name: "가상 1차 끝까지", mocks_only: false, ...range("2026-09-05", "t1", "2026-09-19", "t1"), mock_ids: [], ...all }));
  for (const t of ["t1", "t2"]) eq((await ok(W("viewer", "reportSets", { term_id: I[t] }))).next.range, { from: { term_id: I.t2, on: "2026-10-03", week: "1주차" }, to: { term_id: I.t2, on: "2026-10-10", week: "2주차" } }, `${t} 에서 엶`);
  await sql`delete from class.report_sets where term_id = ${I.t1} and name = '가상 1차 끝까지'`;
  // 창의 '끝 주에 반이 없는 학생' 수: 주마다 그 주 끝 날의 반
  const S1 = await ok(W("viewer", "reportSets", { term_id: I.t1 })); eq(S1.terms.flatMap((x: J) => x.weeks).every((x: J) => x.cls.length === S1.roll.length), true);
  // 학생 목록 = 저장할 때의 명단과 같은 날: 2차 첫날부터 반이 없는 학생은 1차 마지막 주에는 있고 2차 주에는 없음 → 그 주들로 '학생 골라' 만든 명단과 같음
  const [mv] = await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${I.x}, ${kid(2)}, '2026-10-01', ${I.A}, null, '기타') returning id`;
  const S2 = await ok(W("viewer", "reportSets", { term_id: I.t1 })), j = S2.roll.findIndex((x: J) => x.id === kid(2)), wk = (t: string, on: string) => S2.terms.find((x: J) => x.id === I[t]).weeks.find((x: J) => x.to === on);
  eq([S2.roll[j].name, wk("t1", "2026-09-19").cls[j], wk("t2", "2026-10-03").cls[j]], ["가상리포트2", I.A, null]);
  const pick2 = { mocks_only: false, mock_ids: [], target: "student", class_ids: [], student_ids: [kid(1), kid(2)] };
  for (const [name, r, t, want] of [["가상 고름 1차", range("2026-09-05", "t1", "2026-09-19", "t1"), "t1", [kid(1), kid(2)]], ["가상 고름 2차", range("2026-09-05", "t1", "2026-10-03", "t2"), "t2", [kid(1)]]] as const) {
    const x = await ok(W("mgr", "reportSetSave", { term_id: I.t1, name, ...r, ...pick2 }));
    eq([...x.sets.find((s: J) => s.name === name).student_ids].sort(), want, name);
    const seen = x.terms.find((z: J) => z.id === I[t]).weeks.find((z: J) => z.to === r.to.on);
    eq(want, pick2.student_ids.filter((id) => seen.cls[x.roll.findIndex((k: J) => k.id === id)] != null), `${name}: 목록과 명단이 같음`);
  }
  await sql`delete from class.report_sets where name in ('가상 고름 1차', '가상 고름 2차')`; await sql`delete from class.class_moves where id = ${mv.id}`;
  await sql`update class.terms set report_last_no = 0 where id = ${I.t2}`;
  const m = await ok(W("mgr", "reportSetSave", { term_id: I.t1, name: "가상 9월", mocks_only: false, ...range("2026-09-12", "t1", "2026-10-03", "t2"), mock_ids: [], ...all }));
  eq([m.made, m.sets[0].label, m.sets[0].term_id], [{ term_id: I.t2, no: 1 }, "1차 2주차 ~ 2차 1주차", I.t2], "끝 주의 학기에 저장");
  const { d, r } = await rep(1);
  // 대수: 결석 1(10/3) · 지각 1(9/12) · 태도 지적 2 → 출결 93 · 교재 100 · 태도 94 · 발표 0 · 과제 40(안 넣은 두 번은 B 3점, 결석한 날은 D 0점 → 평균 2 × 20) (비율 5:5:5:5:10, 테스트 · 모의 없음)
  const v = Object.fromEntries(r.bars.map((x: J) => [x.name, Math.round(x.v * 1e6) / 1e6]));
  eq([v.대수, v.물리], [(93 * 5 + 100 * 5 + 94 * 5 + 0 + 40 * 10) / 30, (100 * 5 + 95 * 5 + 100 * 5 + 0 + 60 * 10) / 30].map((x) => Math.round(x * 1e6) / 1e6));
  eq(r.notes, ["옮겨 온 횟수는 이 기간에 넣지 않았습니다.", "물리 수업은 1차에만 있어 그 기록으로 계산했습니다."]);
  eq(d.reports.find((x: J) => x.student_id === kid(2)).notes, ["물리 수업은 1차에만 있어 그 기록으로 계산했습니다."]);
  eq([r.kpi[0].v, r.mock, r.chart.rounds, r.chartNote], [null, [], [], "이 리포트에는 모의고사를 넣지 않았습니다."]);
  eq(r.summary.text.startsWith("가상리포트1 학생은 리포트 가상 9월 기간 최종 종합점수 "), true, r.summary.text);
  const next = (await ok(W("viewer", "reportSets", { term_id: I.t2 }))).next;
  eq(next.range, { from: { term_id: I.t2, on: "2026-10-10", week: "2주차" }, to: { term_id: I.t2, on: "2026-10-10", week: "2주차" } }, "앞 리포트의 끝 다음 주부터");
  await ok(W("mgr", "reportSetSave", { term_id: I.t2, name: "가상 전체", mocks_only: false, ...range("2026-09-05", "t1", "2026-10-10", "t2"), mock_ids: [], ...all }));
  const w2 = (await rep(2)).r;
  // 대수: 결석 2 + 옮겨 온 3 · 지각 1 · 교재 1 · 태도 2 → 출결 73 · 교재 95 · 태도 94 · 발표 0 · 과제 36(다섯 번 가운데 결석 2번 D, 셋은 B)
  eq([Math.round(w2.bars.find((x: J) => x.name === "대수").v * 1e6) / 1e6, w2.carried, w2.notes], [Math.round((73 * 5 + 95 * 5 + 94 * 5 + 0 + 36 * 10) / 30 * 1e6) / 1e6, [{ name: "대수", abs: 3, late: 0, book: 0, beh: 0 }], ["물리 수업은 1차에만 있어 그 기록으로 계산했습니다."]]);
}});

Deno.test({ name: "리포트의 선생님 = 고른 범위 안에서 맡은 분: 범위 밖 선생님은 붙지 않음 · 범위 안에서 바뀌면 두 분 · 1차에만 있던 과목도 그 선생님", ...opts, fn: async () => {
  const st = async (name: string) => String((await sql`insert into org.staff (workspace_id, name) values ('weiz', ${name}) returning id::text as id`)[0].id);
  const [a, b, c, p] = [await st("가상앞강사"), await st("가상새강사"), await st("가상이차강사"), await st("가상물리강사")];
  const put = async (d: string, id: string | null) => { await sql`update class.session_cells set staff_id = ${id} where class_id = ${I.A} and session_id in (select s.id from class.sessions s join class.terms t on t.id = s.term_id where t.course_id = ${I.x} and s.on_date = ${d})`; };
  for (const [d, id] of [["2026-09-05", a], ["2026-09-12", b], ["2026-09-13", p], ["2026-09-19", b], ["2026-10-03", c], ["2026-10-10", c]]) await put(d, id);
  const { tchOf, spanOf } = await import("../../supabase/functions/api/lib/report_calc.ts");
  // deno-lint-ignore no-explicit-any
  const who = async (terms: number[], from: string, to: string) => { const f = await tchOf(sql as any, terms, I.A, from, to); return [f(I.ma), f(I.ph)]; };
  eq(await who([I.t1], "2026-09-12", "2026-09-19"), ["가상새강사", "가상물리강사"], "9/5 의 앞 선생님은 붙지 않음");
  eq(await who([I.t1], "2026-09-05", "2026-09-19"), ["가상앞강사 · 가상새강사", "가상물리강사"], "범위 안에서 바뀜");
  eq(await who([I.t1, I.t2], "2026-09-12", "2026-10-03"), ["가상새강사 · 가상이차강사", "가상물리강사"], "학기를 넘으면 두 학기 모두");
  eq(await who([I.t2], "2026-10-10", "2026-10-10"), ["가상이차강사", "담당"], "그 학기에 없는 과목");
  eq([spanOf([{ k: 1, upto: "2026-09-12" }, { k: 2, upto: "2026-10-03" }] as never, { upto: "2026-10-03" } as never), spanOf([], { upto: "2026-09-12" } as never)], [["2026-09-13", "2026-10-03"], ["0000-01-01", "2026-09-12"]], "저장된 기간의 범위");
  // 화면이 받는 글(실행 계획)에도: 1번째 리포트 = 9/12 ~ 10/3 — 9/5 만 맡은 선생님 이름이 없음
  const txt = JSON.stringify((await rep(1)).d.reports);
  eq(txt.includes("가상앞강사"), false);
  for (const d of ["2026-09-05", "2026-09-12", "2026-09-13", "2026-09-19", "2026-10-03", "2026-10-10"]) await put(d, null);
}});

Deno.test({ name: "대상: 반 · 학생만 골라도 반 평균 · 석차는 반 전체 · 같은 이름과 범위에 같은 학생이 두 번 들지 않음(합치기)", ...opts, fn: async () => {
  const base = { term_id: I.t2, name: "가상 대상", mocks_only: false, ...range("2026-10-03", "t2", "2026-10-10", "t2"), mock_ids: [I.m2] };
  const a = await ok(W("mgr", "reportSetSave", { ...base, target: "student", class_ids: [], student_ids: [kid(1)] })), no = a.made.no as number;
  eq([a.sets[0].n, a.sets[0].who, a.sets[0].classes.map((c: J) => c.n)], [1, ["가상리포트1"], [1]]);
  const { d, r } = await rep(no);
  eq([d.students.map((x: J) => x.student_id), r.n], [[kid(1)], 2], "한 명만 싣고 반 인원은 2명");
  eq((await rep(no, "B")).d.reports, []);
  const b = await ok(W("mgr", "reportSetSave", { ...base, target: "class", class_ids: [I.A], student_ids: [] }));
  eq([b.need_ack, a.need_ack], [true, undefined], "되묻는 답은 저장 안 됨 표시(need_ack)");
  eq([b.dup, b.sets], [{ again: false, total: 2, in: 1, rest: 1, merged: 2, day: "2026-10-10", lost: 0, changed: 0, fresh: 0, over: 0, sum: "2026-10-10|0|0|0|0", sets: [{ no, ver: 1, n: 1, both: 1, mocks: false, classes: ["가상 A반"] }] }, undefined], "묻기만 하고 쓰지 않음");
  const c = await ok(W("mgr", "reportSetSave", { ...base, mock_ids: [I.m1, I.m2], target: "class", class_ids: [I.B], student_ids: [] }));
  eq(c.made.no !== no, true, "겹치는 학생이 없으면 따로");
  const m = await ok(W("mgr", "reportSetSave", { ...base, mock_ids: [I.m1, I.m2], target: "class", class_ids: [I.A], student_ids: [], how: "merge", seen: [{ no, ver: 1 }] }));
  const s = m.sets.find((x: J) => x.no === no);
  eq([m.made.no, s.target, [...s.student_ids].sort(), s.mock_ids], [no, "student", [kid(1), kid(2)], [I.m1, I.m2]]);
  // 한도 · 권한 · 틀린 값
  eq((await W("viewer", "reportSetSave", { ...base, ...all })).status, 403);
  eq((await W("viewer", "reportSetDelete", { term_id: I.t2, no, ver: 1 })).status, 403);
  // 입력 권한이면 만들기 · 고치기 · 삭제 모두(원장님 12-30)
  const own = { ...base, name: "가상 입력 권한", ...all }, e1 = (await ok(W("tch", "reportSetSave", own))).made, e2 = (await ok(W("tch", "reportSetSave", { ...own, name: "가상 입력 권한 고침", term_id: e1.term_id, no: e1.no, ver: 1 }))).made;
  eq([e2.no, (await ok(W("tch", "reportSetDelete", { term_id: e2.term_id, no: e2.no, ver: 2 }))).sets.some((x: J) => x.name.startsWith("가상 입력 권한"))], [e1.no, false]);
  for (const [bad, why] of [[{ name: " " }, "이름"], [{ target: "class", class_ids: [w.classes[0][0]] }, "다른 과정 반"], [{ target: "student", student_ids: [w.students[0]] }, "다른 과정 학생"], [{ target: "class", class_ids: [] }, "반 없음"],
    [range("2026-10-10", "t2", "2026-10-03", "t2"), "거꾸로"], [{ from: { term_id: w.terms[0], on: "2025-03-01" } }, "다른 과정 학기"], [{ mocks_only: true, mock_ids: [] }, "모의 없음"], [{ mock_ids: [999999] }, "없는 시험"]] as [J, string][])
    eq((await W("mgr", "reportSetSave", { ...base, ...all, ...bad })).status, 400, why);
}});

Deno.test({ name: "검수 4 · 5: 가반 것 · 나반 것이 따로 있을 때 전체로 만들면 둘 다 보여 주고, 합치면 하나 · 따로면 겹치지 않는 학생만 · 그사이 고친 리포트는 덮지 않고 다시 물음", ...opts, fn: async () => {
  const base = { term_id: I.t2, name: "가상 겹침", mocks_only: false, ...range("2026-10-03", "t2", "2026-10-10", "t2"), mock_ids: [I.m1] };
  const mk = async (x: J) => await ok(W("mgr", "reportSetSave", { ...base, ...x })), L = async () => ((await ok(W("viewer", "reportSets", { term_id: I.t2 }))).sets as J[]).filter((x) => x.name === base.name).sort((x, y) => x.no - y.no);
  const one = (await mk({ target: "student", class_ids: [], student_ids: [kid(1)] })).made.no, two = (await mk({ target: "class", class_ids: [I.B], student_ids: [] })).made.no;
  await ok(W("mgr", "reportPlanSave", { term_id: I.t2, student_id: kid(3), k: two, line: 1, field: "title", value: "가상 나반 계획", from: "" }));
  await ok(W("mgr", "reportTextSave", { term_id: I.t2, student_id: kid(3), k: two, body: "가상 나반 총평", from: "" }));
  const q = (await mk({ ...all, mock_ids: [I.m2] })).dup;
  eq([q.total, q.in, q.rest, q.merged, q.sets.map((s: J) => [s.no, s.n, s.both, s.mocks, s.classes])], [3, 2, 1, 3, [[one, 1, 1, true, ["가상 A반"]], [two, 1, 1, true, ["가상 B반"]]]], "겹치는 것 모두 · 실제 사람 수");
  // 묻는 사이 다른 분이 나반 것의 모의고사를 고침 → 쓰지 않고 다시 물음
  const was = q.sets.map((s: J) => ({ no: s.no, ver: s.ver })), s2 = (await L())[1];
  await ok(W("mgr", "reportSetSave", { ...base, term_id: I.t2, no: two, ver: s2.ver, mock_ids: [I.m1, I.m2], target: "class", class_ids: [I.B], student_ids: [] }));
  for (const how of ["merge", "apart"]) { const r = await mk({ ...all, mock_ids: [I.m2], how, seen: was }); eq([r.made, r.dup.again, r.dup.sets[1].ver], [undefined, true, 2], how); }
  eq((await L()).map((s) => s.mock_ids), [[I.m1], [I.m1, I.m2]], "고친 모의고사가 그대로");
  // 따로: 겹치지 않는 학생 2 만 새로
  const now = [{ no: one, ver: 1 }, { no: two, ver: 2 }], ap = (await mk({ ...all, mock_ids: [I.m2], how: "apart", seen: now })).made.no;
  eq((await L()).map((s) => [s.no, s.student_ids]), [[one, [kid(1)]], [two, [kid(3)]], [ap, [kid(2)]]]);
  // 합치기: 셋이 하나로 · 고친 글이 따라옴
  const r = await mk({ ...all, mock_ids: [I.m2], how: "merge", seen: [...now, { no: ap, ver: 1 }] }), s = (await L());
  eq([r.made.no, s.length, s[0].target, s[0].n, s[0].mock_ids, s[0].edited], [one, 1, "all", 3, [I.m2], 1]);
  eq([(await rep(one, "B")).r.summary.text, (await ok(W("viewer", "reportExtra", { term_id: I.t2, k: one }))).plans.map((p: J) => p.title)], ["가상 나반 총평", ["가상 나반 계획"]]);
}});

Deno.test({ name: "검수 1: 만든 뒤 반을 옮기거나 그만두거나 새로 들어와도 그 리포트의 학생 · 반은 그대로(모의고사만 · 수업 범위) · 대상을 바꿔 저장하면 다시 뽑음", ...opts, fn: async () => {
  await sql`insert into people.students (id, workspace_id, name, name_no, center_id) select ${kid(9)}, 'weiz', '가상리포트9', 0, center_id from people.students where id = ${kid(1)}`;
  const x = { term_id: I.t2, target: "class", class_ids: [I.A], student_ids: [] }, wk = range("2026-10-03", "t2", "2026-10-10", "t2");
  const a = (await ok(W("mgr", "reportSetSave", { ...x, name: "가상 명단 모의", mocks_only: true, mock_ids: [I.m1] }))).made.no, b = (await ok(W("mgr", "reportSetSave", { ...x, name: "가상 명단 수업", mocks_only: false, ...wk, mock_ids: [] }))).made.no;
  const who = async (no: number) => await Promise.all(["A", "B"].map(async (c) => (await rep(no, c)).d.students.map((s: J) => s.student_id).sort()));
  const was = [await who(a), await who(b), JSON.stringify((await rep(b)).r)];
  eq(was.slice(0, 2), [[[kid(1), kid(2)], []], [[kid(1), kid(2)], []]]);
  // 학생 2 는 그만둠, 학생 3(B반)이 A반으로, 학생 9 가 새로 A반에(모두 반 이력 없이 지금 반이 바뀐 꼴 — 가장 나쁜 경우)
  await sql`update class.enrollments set status = 'left' where course_id = ${I.x} and student_id = ${kid(2)}`;
  await sql`update class.enrollments set class_id = ${I.A} where course_id = ${I.x} and student_id = ${kid(3)}`;
  await sql`insert into class.enrollments (course_id, student_id, class_id, status) values (${I.x}, ${kid(9)}, ${I.A}, 'active')`;
  eq([await who(a), await who(b)], was.slice(0, 2), "사람이 그대로");
  const set = async (n: string) => ((await ok(W("viewer", "reportSets", { term_id: I.t2 }))).sets as J[]).find((s) => s.name === n)!;
  eq([(await set("가상 명단 모의")).n, (await set("가상 명단 수업")).n], [2, 2]);
  // 이름만 고치면 명단 그대로 · 대상을 바꾸면 지금 사람으로
  const s0 = await set("가상 명단 수업");
  await ok(W("mgr", "reportSetSave", { ...x, term_id: I.t2, no: b, ver: s0.ver, name: "가상 명단 새 이름", mocks_only: false, ...wk, mock_ids: [I.m2] }));
  eq((await set("가상 명단 새 이름")).student_ids, [kid(1), kid(2)]);
  await ok(W("mgr", "reportSetSave", { ...x, ...all, term_id: I.t2, no: b, ver: s0.ver + 1, name: "가상 명단 새 이름", mocks_only: false, ...wk, mock_ids: [I.m2] }));
  eq((await set("가상 명단 새 이름")).student_ids, [kid(1), kid(3), kid(9)]);
  await sql`update class.enrollments set status = 'active' where course_id = ${I.x} and student_id = ${kid(2)}`;
  await sql`update class.enrollments set class_id = ${I.B} where course_id = ${I.x} and student_id = ${kid(3)}`;
  await sql`delete from class.enrollments where course_id = ${I.x} and student_id = ${kid(9)}`;
  eq(JSON.stringify((await rep(a)).d.students.map((s: J) => s.student_id)), JSON.stringify([kid(1), kid(2)]));
}});

Deno.test({ name: "합치기와 글: 명단에서 빠졌던 학생이 다시 들어오면 옛 총평 · 실행 계획이 살아남 · 글이 둘인 학생은 몇 명인지 먼저 묻고, 안 쓰는 글도 DB 에 남음", ...opts, fn: async () => {
  const base = { term_id: I.t2, name: "가상 옛 글", mocks_only: false, ...range("2026-10-03", "t2", "2026-10-10", "t2"), mock_ids: [I.m1] };
  const mk = async (x: J) => await ok(W("mgr", "reportSetSave", { ...base, ...x })), only = (...n: number[]) => ({ target: "student", class_ids: [], student_ids: n.map(kid) });
  const write = async (no: number, n: number, body: string) => await ok(W("mgr", "reportTextSave", { term_id: I.t2, student_id: kid(n), k: no, body, from: "" }));
  // 첫 리포트: 학생 1 · 3 → 3 의 글을 쓰고 명단에서 뺌. 둘째: 학생 2 · 3 → 둘 다 글을 쓰고 2 를 뺌
  const one = (await mk(only(1, 3))).made.no as number;
  await write(one, 3, "가상 첫째 글");
  await mk({ ...only(1), no: one, ver: 1 });
  const two = (await mk(only(2, 3))).made.no as number;
  await write(two, 2, "가상 빠진 글"); await write(two, 3, "가상 둘째 글");
  await ok(W("mgr", "reportPlanSave", { term_id: I.t2, student_id: kid(2), k: two, line: 1, field: "title", value: "가상 빠진 계획", from: "" }));
  await sql`insert into class.sends (term_id, student_id, kind, k, sent_on, updated_by) values (${I.t2}, ${kid(2)}, 'report', ${two}, '2026-10-11', 'x@test.kr')`;
  await mk({ ...only(3), no: two, ver: 1 });
  const seen = [{ no: one, ver: 2 }, { no: two, ver: 2 }], q = (await mk(all)).dup;
  eq([q.sets.map((s: J) => ({ no: s.no, ver: s.ver })), q.merged, q.over, q.lost, q.changed], [seen, 3, 1, 0, 0]);
  // 몇 명인지 보지 않은 답 · 옛 답은 쓰지 않고 다시 물음
  for (const sum of [undefined, "2026-10-10|0|0|0|0"]) { const r = await mk({ ...all, how: "merge", seen, sum }); eq([r.made, r.dup.again, r.dup.over], [undefined, true, 1]); }
  eq((await mk({ ...all, how: "merge", seen, sum: q.sum })).made.no, one);
  const text = async (n: number, cls: string) => (await rep(one, cls)).d.reports.find((x: J) => x.student_id === kid(n)).summary.text;
  eq([await text(2, "A"), await text(3, "B")], ["가상 빠진 글", "가상 둘째 글"], "다시 든 학생의 옛 글 · 글이 둘이면 지금 든 리포트의 글");
  eq((await ok(W("viewer", "reportExtra", { term_id: I.t2, k: one }))).plans.map((p: J) => [p.student_id, p.title]), [[kid(2), "가상 빠진 계획"]]);
  eq((await sql`select k::int as k, body from class.reports where term_id = ${I.t2} and student_id = ${kid(3)} and k = any(${[one, two]}::int[]) order by k`).map((x) => [x.k, x.body]), [[one, "가상 둘째 글"], [two, "가상 첫째 글"]], "안 쓰는 글도 지우지 않음");
  eq((await sql`select k::int as k, sent_on::text as d from class.sends where term_id = ${I.t2} and kind = 'report' and student_id = ${kid(2)} and k = any(${[one, two]}::int[])`).map((x) => [x.k, x.d]), [[one, "2026-10-11"]], "다시 든 학생의 보낸 날도 따라옴");
  // 다른 학기로 옮겼다가 되돌려도 숨은 글이 같이 다님(옛 학기에 남으면 그 학기를 지울 수 없음)
  const left = async (term: number, ks: number[]) => (await sql`select (select count(*)::int from class.reports where term_id = ${term} and k = any(${ks}::int[])) + (select count(*)::int from class.report_plans where term_id = ${term} and k = any(${ks}::int[])) + (select count(*)::int from class.sends where term_id = ${term} and kind = 'report' and k = any(${ks}::int[])) as n`)[0].n as number;
  const bodies = async (term: number) => (await sql`select body from class.reports where term_id = ${term} and body = any(${["가상 첫째 글", "가상 둘째 글", "가상 빠진 글"]}::text[]) order by body`).map((x) => x.body);
  const verOf = async (no: number) => ((await ok(W("viewer", "reportSets", { term_id: I.t2 }))).sets as J[]).find((x) => x.name === base.name && x.no === no)!.ver as number;
  const there = (await mk({ ...all, ...range("2026-09-12", "t1", "2026-09-19", "t1"), no: one, ver: await verOf(one) })).made;
  eq([there.term_id, await left(I.t2, [one, two]), (await bodies(I.t1)).length, (await bodies(I.t2)).length], [I.t1, 0, 3, 0], "옮기면 옛 학기에 하나도 안 남음");
  const back = (await ok(W("mgr", "reportSetSave", { ...base, ...all, term_id: I.t1, no: there.no, ver: await verOf(there.no) }))).made, home = back.no as number;
  eq([back.term_id, (await bodies(I.t1)).length, (await bodies(I.t2)).length], [I.t2, 0, 3], "되돌려도 셋 다 따라옴");
  // 합친 리포트를 삭제하면(감춤) 글은 모두 남고, 정말 삭제하면 숨어 있던 글까지 함께 지움(남으면 화면에 없는 글 때문에 학기를 지울 수 없음)
  const s = (await ok(W("viewer", "reportSets", { term_id: I.t2 }))).sets.find((x: J) => x.no === home && x.term_id === I.t2);
  await ok(W("tch", "reportSetDelete", { term_id: I.t2, no: home, ver: s.ver }));
  eq((await bodies(I.t2)).length, 3, "감추기만 하면 글은 그대로");
  eq((await purge(I.t2, home, s.ver + 1)).n, 2, "글이 있는 학생 2 · 3");
  eq([await bodies(I.t2), (await sql`select count(*)::int as n from class.report_plans where term_id = ${I.t2} and title = '가상 빠진 계획'`)[0].n], [[], 0]);
}});

Deno.test("삭제할 때 남기는 글: 학생마다 한 줄 · 쓴 사람 · 빈 칸은 뺌 · 합칠 때 안 보이게 된 글도 표시해 함께", () => {
  const r = (w: "text" | "plan", sid: string, k: number, x: J = {}) => ({ w, k, sid, line: 0, body: "", title: "", academy: "", home: "", goal: "", by: "가상쓴이", ...x }) as Parameters<typeof goneText>[0][number];
  eq(goneText([r("text", "a", 3, { body: "총평 글" }), r("plan", "a", 3, { line: 2, title: "제목 글", goal: "목표 글", by: "" }), r("text", "b", 1, { body: "숨은 글" })], 3), [
    { student_id: "a", texts: 1, plans: 1, text: "[총평 · 쓴 사람 가상쓴이] 총평 글\n[실행 계획 2 · 쓴 사람 이름 없음] 제목: 제목 글 / 목표: 목표 글" },
    { student_id: "b", texts: 1, plans: 0, text: "[총평 · 쓴 사람 가상쓴이 · 합칠 때 안 보이게 된 글] 숨은 글" }]);
});

Deno.test("합칠 때 반을 보는 날의 수: 새로 드는 학생이 그 뒤 반을 옮겼으면 센다 · 그날 반이 없어 빠지는 학생은 달라지는 수에 넣지 않음", () => {
  const cls: Record<string, Record<string, number>> = { "12-20": { a: 1, b: 1, c: 3, d: 3 }, "12-29": { a: 1, b: 1, c: 1, d: 2, e: 2 } };
  const at = (d: string) => Object.entries(cls[d]).map(([sid, c]) => ({ sid, cls: c }));
  const K = { on: at, of: (s: { student_ids: string[] }, d: string) => at(d).filter((k) => s.student_ids.includes(k.sid)) } as unknown as Parameters<typeof mergeDay>[0];
  const hit = (day: string, ...kids: string[]) => ({ s: {}, kids, day }) as unknown as Parameters<typeof mergeDay>[1][number];
  eq(mergeDay(K, [hit("12-20", "a", "b", "x")], ["a", "b", "c", "x"], "12-29"), { day: "12-20", lost: 1, changed: 0, fresh: 1 }, "c 는 12-20 의 반으로 들어감 · x 는 어느 날에도 반이 없음");
  eq(mergeDay(K, [hit("12-20", "a", "b")], ["a", "b", "c", "d", "e"], "12-29"), { day: "12-29", lost: 0, changed: 2, fresh: 0 }, "e 가 빠지지 않는 날이 먼저");
});

Deno.test({ name: "합치기와 반을 보는 날: 이미 있던 리포트의 반이 가장 덜 달라지는 날을 씀 · 그래도 달라지면 몇 명인지 묻고, 그날 반이 없는 학생이 적은 쪽이 먼저", ...opts, fn: async () => {
  const base = { term_id: I.t2, mocks_only: false, ...range("2026-10-03", "t2", "2026-10-10", "t2"), mock_ids: [I.m1] };
  const mk = async (name: string, x: J) => await ok(W("mgr", "reportSetSave", { ...base, name, ...x })), only = (...n: number[]) => ({ target: "student", class_ids: [], student_ids: n.map(kid) });
  const dayIs = async (no: number, d: string) => { await sql`update class.report_sets set class_on = ${d} where term_id = ${I.t2} and no = ${no}`; };
  const saved = async (no: number) => (await sql`select class_on::text as d from class.report_sets where term_id = ${I.t2} and no = ${no}`)[0].d;
  // 학생 2 가 10월 5일에 A반 → B반. 첫 리포트(1 · 2)는 옮기기 전 날에 만든 것
  await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${I.x}, ${kid(2)}, '2026-10-05', ${I.A}, ${I.B}, '기타')`;
  await sql`update class.enrollments set class_id = ${I.B} where course_id = ${I.x} and student_id = ${kid(2)}`;
  const go = async (name: string, other: boolean) => {
    const a = (await mk(name, only(1, 2))).made.no as number; await dayIs(a, "2026-10-04");
    if (other) await mk(name, only(3));
    const q = (await mk(name, all)).dup;
    return { a, q, r: await mk(name, { ...all, how: "merge", seen: q.sets.map((s: J) => ({ no: s.no, ver: s.ver })) }), sum: q.sum as string };
  };
  // 이미 있던 것이 하나면 그 날을 그대로 써 아무도 달라지지 않음(묻지 않고 합침)
  const x = await go("가상 반 날", false);
  eq([x.q.day, x.q.lost, x.q.changed, x.r.made?.no, await saved(x.a)], ["2026-10-04", 0, 0, x.a, "2026-10-04"]);
  // 날이 다른 둘을 합치면: 10일 = 학생 1 · 2 가 달라짐, 4일 = 학생 3 만 달라짐 → 4일. 1명을 묻는 창에 적고, 그 답이 와야 합침
  const y = await go("가상 반 날 둘", true);
  eq([y.q.day, y.q.lost, y.q.changed, y.r.made, y.r.dup?.again, await saved(y.a)], ["2026-10-04", 0, 1, undefined, true, "2026-10-04"]);
  const done = await mk("가상 반 날 둘", { ...all, how: "merge", seen: y.q.sets.map((s: J) => ({ no: s.no, ver: s.ver })), sum: y.sum });
  eq([done.made.no, await saved(y.a), done.sets.find((s: J) => s.no === y.a).n], [y.a, "2026-10-04", 3]);
  // 이미 있던 리포트(1 · 3)는 그대로 두고 새로 드는 학생 2 가 옛 반으로 들어가면 그 수를 묻고, 답이 와야 합침
  const f1 = (await mk("가상 반 날 넷", only(1, 3))).made.no as number; await dayIs(f1, "2026-10-04");
  const fq = (await mk("가상 반 날 넷", all)).dup, fs = { ...all, how: "merge", seen: fq.sets.map((s: J) => ({ no: s.no, ver: s.ver })) };
  eq([fq.day, fq.lost, fq.changed, fq.fresh], ["2026-10-04", 0, 0, 1]);
  eq([(await mk("가상 반 날 넷", fs)).dup?.again, (await mk("가상 반 날 넷", { ...fs, sum: fq.sum })).made?.no], [true, f1]);
  // 7일에 들어온 학생 9: 4일에는 반이 없어 빠지므로, 달라지는 학생이 있어도 모두 나오는 10일
  await sql`insert into class.enrollments (course_id, student_id, class_id, status) values (${I.x}, ${kid(9)}, ${I.A}, 'active')`;
  await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${I.x}, ${kid(9)}, '2026-10-07', null, ${I.A}, '입반')`;
  const z = await go("가상 반 날 셋", false);
  eq([z.q.day, z.q.lost, z.q.changed, z.q.merged, z.r.dup?.again], ["2026-10-10", 0, 2, 4, true]);
  await sql`delete from class.class_moves where course_id = ${I.x}`;
  await sql`delete from class.enrollments where course_id = ${I.x} and student_id = ${kid(9)}`;
  await sql`update class.enrollments set class_id = ${I.A} where course_id = ${I.x} and student_id = ${kid(2)}`;
}});

Deno.test({ name: "학기에 묶인 것 수에 만든 리포트도 듦(저장된 학기 · 시작 주가 있는 학기 둘 다) → 학기를 지우지 않고 알림", ...opts, fn: async () => {
  const mk = async (n: string) => (await sql`insert into class.terms (course_id, name) values (${I.x}, ${n}) returning id::int as id`)[0].id as number, a = await mk("가상 묶임 1"), b = await mk("가상 묶임 2");
  await sql`insert into class.report_sets (term_id, no, name, mocks_only, from_term_id, from_on, to_on, mock_ids, target, class_ids, student_ids, class_on, created_by, updated_by) values (${b}, 1, '가상 묶임', false, ${a}, '2026-11-01', '2026-11-08', '{}', 'student', '{}', ${[kid(1)]}::uuid[], '2026-11-08', '', '')`;
  const terms = (await ok(W("owner", "classUsage", { course_id: I.x }))).terms as J[];
  eq([a, b].map((id) => terms.find((x) => x.id === id)!.text), ["만든 리포트 1", "만든 리포트 1"]);
  for (const id of [a, b]) { const r = await W("owner", "classSetup", { kind: "term", course_id: I.x, id, remove: true }); eq([r.status, String(r.json.error).includes("만든 리포트 1")], [400, true], JSON.stringify(r.json)); }
  await sql`delete from class.report_sets where term_id = ${b}`;
  await sql`delete from class.terms where id = any(${[a, b]}::bigint[])`;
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
  eq([s1.edited, s1.texts, s1.plans, s1.sent, s1.label, s1.ver], [1, 1, 1, 0, "2주차 ~ 3주차", 2]);
  // 삭제(입력 권한) = 감추기: 목록 · 열기에서 빠지고 글은 남음. 되살리기 · 정말 삭제 · 삭제한 목록은 관리 권한만
  const x = await ok(W("tch", "reportSetDelete", { term_id: I.t1, no, ver: s1.ver }));
  eq([x.ask, x.sets.some((z: J) => z.name === "가상 9월만")], [undefined, false]);
  for (const act of ["reportTrash", "reportSetRestore", "reportSetPurge"]) for (const who of ["viewer", "tch"]) eq((await W(who, act, { term_id: I.t1, no, ver: s1.ver + 1 })).status, 403, `${who} ${act}`);
  const bin = async () => (await ok(W("mgr", "reportTrash", { term_id: I.t2 }))).trash as J[], z0 = (await bin()).find((z) => z.no === no && z.term_id === I.t1)!;
  eq([z0.name, z0.ver, z0.deleted_on != null, String(z0.label).endsWith("2주차 ~ 3주차")], ["가상 9월만", s1.ver + 1, true, true]);
  eq((await ok(W("viewer", "reportExtra", { term_id: I.t1, k: no }))).plans, [], "감춘 리포트의 실행 계획은 번호로 불러도 안 나옴");
  eq(JSON.stringify((await ok(W("viewer", "reportData", { term_id: I.t1, class_id: I.A, k: no }))).reports ?? []).includes("가상 총평"), false, "총평도");
  // 되살리면 글이 그대로
  eq((await ok(W("mgr", "reportSetRestore", { term_id: I.t1, no, ver: s1.ver }))).conflict, true);
  eq((await ok(W("mgr", "reportSetRestore", { term_id: I.t1, no, ver: s1.ver + 1 }))).name, "가상 9월만");
  eq((await rep(no, "A", "t1")).r.summary.text, "가상 총평");
  const s2 = (await L()).find((z) => z.name === "가상 9월만")!;
  eq([s2.no, s2.edited, s2.texts, s2.plans, s2.ver, s2.student_ids], [no, 1, 1, 1, s1.ver + 2, s1.student_ids]);
  // 정말 삭제: 글이 몇 건인지 묻고, 그 수가 아니면 지우지 않고 다시 물음. 감추지 않은 리포트는 정말 삭제할 수 없음
  eq((await ok(W("mgr", "reportSetPurge", { term_id: I.t1, no, ver: s2.ver, seen: "1|1|1" }))).gone, true);
  await ok(W("tch", "reportPlanSave", { term_id: I.t1, student_id: kid(1), k: no, line: 2, field: "title", value: "가상 계획 둘", from: "" }));
  await ok(W("tch", "reportSetDelete", { term_id: I.t1, no, ver: s2.ver }));
  for (const seen of [undefined, "1|1|1"]) { const r = await ok(W("mgr", "reportSetPurge", { term_id: I.t1, no, ver: s2.ver + 1, seen })); eq([r.ask, r.need_ack], [{ n: 1, texts: 1, plans: 2 }, true]); }
  eq((await purge(I.t1, no, s2.ver + 1)).n, 1);
  eq((await bin()).some((z) => z.no === no && z.term_id === I.t1), false);
  // 지워진 글 전체가 바뀐 내역에 학생마다 한 줄로(쓴 사람과 함께) · 실행 계획은 저장할 때도 앞뒤 글이 남음
  const H = (await ok(W("viewer", "classLog", { course_id: I.x, screen: "report" }))).rows as J[], d0 = H.find((h) => h.field === "all")!;
  eq([d0.kind_ko, d0.target_ko, d0.field_ko, d0.label, d0.student_id, d0.after_ko, d0.can_undo], ["삭제", "학생 리포트", "총평 · 실행 계획", "가상 9월만", kid(1), "빈칸", false]);
  for (const t of ["[총평 · 쓴 사람 ", "가상 총평", "[실행 계획 1 · ", "제목: 가상 계획", "[실행 계획 2 · ", "가상 계획 둘"]) eq(String(d0.before_ko).includes(t), true, `${t}: ${d0.before_ko}`);
  eq(H.filter((h) => ["hide", "back", "purge"].includes(h.field) && h.label === "가상 9월만").map((h) => [h.field_ko, h.kind_ko, h.can_undo]), [["리포트 정말 삭제", "삭제", false], ["리포트", "삭제", false], ["리포트 되살림", "추가", false], ["리포트", "삭제", false]]);
  const p2 = H.find((h) => h.field === "p2_title")!;
  eq([p2.field_ko, p2.before_ko, p2.after_ko, p2.kind_ko], ["실행 계획 2 제목", "빈칸", "가상 계획 둘", "고침"]);
  eq((await sql`select count(*)::int as n from class.reports where term_id = ${I.t1} and k = ${no}`)[0].n, 0);
  eq((await ok(W("mgr", "reportSetDelete", { term_id: I.t1, no, ver: s1.ver }))).gone, true);
  eq((await ok(W("mgr", "reportSetRestore", { term_id: I.t1, no, ver: s1.ver }))).gone, true, "정말 삭제한 것은 되살릴 수 없음");
  // 검수 2: 지운 리포트 · 없는 번호에는 총평도 실행 계획도 저장되지 않고 까닭을 알림
  for (const k of [no, 777, 0]) {
    const R = [await W("tch", "reportTextSave", { term_id: I.t1, student_id: kid(1), k, body: "가상 늦은 총평", from: "" }), await W("tch", "reportPlanSave", { term_id: I.t1, student_id: kid(1), k, line: 1, field: "goal", value: "가상 늦은 계획", from: "" })];
    eq(R.map((z) => [z.status, String(z.json.error).startsWith("이 리포트는 지워졌거나 바뀌었습니다.")]), [[400, true], [400, true]], `번호 ${k}`);
  }
  eq((await sql`select (select count(*) from class.reports where term_id = ${I.t1})::int as a, (select count(*) from class.report_plans where term_id = ${I.t1})::int as b`)[0], { a: 0, b: 0 });
  // 검수 3: 가장 큰 번호를 지우고 새로 만들어도 지운 번호를 다시 쓰지 않음
  const mk = async () => (await ok(W("mgr", "reportSetSave", { ...base, term_id: I.t1, name: "가상 번호" }))).made.no as number, n1 = await mk();
  eq(n1 > no, true, "앞에서 지운 번호보다 큼");
  await ok(W("mgr", "reportSetDelete", { term_id: I.t1, no: n1, ver: 1 }));
  const n2 = await mk();
  eq(n2, n1 + 1);
  // 작은 것: 옛 화면의 '리포트 기간 저장'은 이미 내준 번호에 새로 쓰지 않음
  const p = await W("owner", "reportPeriodSave", { term_id: I.t1, from: [], periods: [{ no: n2, name: "가상 옛 기간", ids: [I.m1] }] });
  eq([p.status, String(p.json.error).includes("[리포트 만들기]")], [400, true], JSON.stringify(p.json));
  await ok(W("mgr", "reportSetDelete", { term_id: I.t1, no: n2, ver: 1 }));
}});

Deno.test({ name: "되살릴 때 이름 · 범위가 같은 새 리포트와 학생이 겹치면: 묻고, 이름을 바꿔 따로 되살림(글이 섞이지 않음) · 학기 셈에서 감춘 것을 뺌 · 학기를 지우면 글은 바뀐 내역에", ...opts, fn: async () => {
  const base = { term_id: I.t2, name: "가상 되살림", mocks_only: false, ...range("2026-10-03", "t2", "2026-10-10", "t2"), mock_ids: [], ...all };
  const mk = async (b: J = {}) => (await ok(W("tch", "reportSetSave", { ...base, ...b }))).made.no as number;
  const write = (k: number, body: string) => ok(W("tch", "reportTextSave", { term_id: I.t2, student_id: kid(1), k, body, from: "" }));
  const one = await mk(); await write(one, "가상 먼저 글");
  await ok(W("tch", "reportSetDelete", { term_id: I.t2, no: one, ver: 1 }));
  const two = await mk(); await write(two, "가상 나중 글"); // 감춘 것과는 겹침을 묻지 않음
  eq(two > one, true);
  const { dup: d, need_ack } = await ok(W("mgr", "reportSetRestore", { term_id: I.t2, no: one, ver: 2 }));
  eq([d.name, d.n > 0, need_ack], ["가상 되살림 (되살림)", true, true]);
  eq((await ok(W("mgr", "reportSetRestore", { term_id: I.t2, no: one, ver: 2, name: "아무 이름" }))).dup.name, d.name, "물은 이름이 아니면 다시 물음");
  eq((await ok(W("mgr", "reportSetRestore", { term_id: I.t2, no: one, ver: 2, name: d.name }))).name, d.name);
  const L = (await ok(W("viewer", "reportSets", { term_id: I.t2 }))).sets as J[];
  eq(L.filter((x) => String(x.name).startsWith("가상 되살림")).map((x) => [x.no, x.name]).sort((a, b) => a[0] - b[0]), [[one, d.name], [two, "가상 되살림"]]);
  eq([(await rep(one, "A")).r.summary.text, (await rep(two, "A")).r.summary.text], ["가상 먼저 글", "가상 나중 글"]);
  for (const [no, ver] of [[one, 3], [two, 1]]) { await ok(W("tch", "reportSetDelete", { term_id: I.t2, no, ver })); await purge(I.t2, no, ver + 1); }
  // 감춘 리포트만 있는 학기: 묶인 자료로 세지 않아 지울 수 있고, 지울 때 글은 바뀐 내역에 남음
  const [{ id: tz }] = await sql`insert into class.terms (course_id, name, starts_on, ends_on) values (${I.x}, '가상 빈 학기', '2027-01-01', '2027-02-01') returning id::int as id`;
  await sql`insert into class.report_sets (term_id, no, name, mocks_only, target, student_ids, deleted_at, deleted_by) values (${tz}, 1, '가상 감춘 것', true, 'student', ${[kid(1)]}::uuid[], now(), '')`;
  await sql`insert into class.reports (term_id, student_id, k, body, updated_by) values (${tz}, ${kid(1)}, 1, '가상 감춘 글', '')`;
  eq((await ok(W("owner", "classUsage", { course_id: I.x }))).terms.find((x: J) => x.id === tz).text, "");
  // 보낸 기록은 리포트를 감추거나 정말 삭제해도 남으므로 학기를 지우지 않고, 까닭에 삭제한 리포트의 것이라고 적음. 안내장의 보낸 기록은 전과 같은 이름
  const use = async () => (await ok(W("owner", "classUsage", { course_id: I.x }))).terms.find((x: J) => x.id === tz).text;
  await sql`insert into class.report_sets (term_id, no, name, mocks_only, target, student_ids, deleted_at, deleted_by) values (${tz}, 2, '가상 보낸 것', true, 'student', ${[kid(1)]}::uuid[], now(), '')`;
  await sql`insert into class.sends (term_id, student_id, kind, k, note, updated_by) values (${tz}, ${kid(1)}, 'report', 2, '가상', ''), (${tz}, ${kid(1)}, 'letter', 0, '가상', '')`;
  eq(await use(), "보낸 날 기록 1 · 삭제한 리포트의 보낸 날 기록 1");
  await purge(tz, 2, 1);
  eq(await use(), "보낸 날 기록 1 · 삭제한 리포트의 보낸 날 기록 1", "정말 삭제한 뒤에도 같은 이름");
  const no1 = await W("owner", "classSetup", { kind: "term", course_id: I.x, id: tz, remove: true });
  eq([no1.status, String(no1.json.error).includes("삭제한 리포트의 보낸 날 기록 1")], [400, true]);
  await sql`delete from class.sends where term_id = ${tz}`;
  const del = await W("owner", "classSetup", { kind: "term", course_id: I.x, id: tz, remove: true });
  eq(del.status, 200, JSON.stringify(del.json).slice(0, 200));
  eq(String((await sql`select before::text as b from class.change_log where term_id = ${tz} and field = 'all'`)[0].b).includes("가상 감춘 글"), true);
}});

Deno.test({ name: "0053 처음 값 = 그 학기에 있는 가장 큰 번호 · 다시 실행해도 같음 · 더 큰 값은 줄지 않음", ...opts, fn: async () => {
  const run = async () => { await sql.unsafe(await Deno.readTextFile(new URL("../../supabase/migrations/0053_report_roster.sql", import.meta.url))); return (await sql`select report_last_no::int as n from class.terms where id = ${I.t1}`)[0].n; };
  const [{ n: last }] = await sql`select report_last_no::int as n from class.terms where id = ${I.t1}`;
  eq(await run(), last, "내준 번호가 줄지 않음");
  await sql`insert into class.sends (term_id, student_id, kind, k, note, updated_by) values (${I.t1}, ${kid(1)}, 'report', 41, '가상', '')`;
  eq([await run(), await run()], [41, 41], "보낸 기록의 번호까지");
  await sql`delete from class.sends where term_id = ${I.t1} and k = 41`;
}});

Deno.test({ name: "동시: 같은 리포트를 둘이 만들면 하나만 · 같은 판을 둘이 고치거나 고치며 삭제하면 하나만 됨", ...opts, fn: async () => {
  const base = { term_id: I.t2, mocks_only: false, ...range("2026-10-03", "t2", "2026-10-10", "t2"), mock_ids: [], ...all };
  const mine = async (name: string) => ((await ok(W("viewer", "reportSets", { term_id: I.t2 }))).sets as J[]).filter((x) => x.name === name);
  await race(["reportSetSave"], { rounds: 6, ok: 2, calls: [0, 1].map(() => (i: number) => W("mgr", "reportSetSave", { ...base, name: `가상 동시 ${i}` })), setup: (i) => Promise.resolve(i),
    check: async (rs, i) => { eq([rs.filter((r) => r.json.made).length, rs.filter((r) => r.json.dup).length, (await mine(`가상 동시 ${i}`)).length], [1, 1, 1]); } });
  // 총평 저장과 삭제가 겹치면: 저장이 거절되거나, 저장된 뒤 함께 감춰짐 — 저장됐다고 나온 글은 남아 있음(되살리면 보임)
  const T2 = async (i: number) => (await ok(W("mgr", "reportSetSave", { ...base, name: `가상 지움 ${i}` }))).made.no as number;
  await race(["reportTextSave", "reportSetDelete"], { rounds: 6, setup: T2, calls: [(no: number) => W("tch", "reportTextSave", { term_id: I.t2, student_id: kid(1), k: no, body: "가상 겹친 총평", from: "" }), (no: number) => W("mgr", "reportSetDelete", { term_id: I.t2, no, ver: 1 })],
    check: async ([txt], no) => { eq((await sql`select count(*)::int as n from class.reports where term_id = ${I.t2} and k = ${no}`)[0].n, txt.json.saved ? 1 : 0); } });
  // 되살리기와 정말 삭제가 겹치면 하나만 됨: 되살렸으면 글이 남고, 지웠으면 글도 리포트도 없음
  await race(["reportSetRestore", "reportSetPurge"], { rounds: 6, ok: 2, setup: async (i) => { const no = await T2(100 + i); await ok(W("tch", "reportTextSave", { term_id: I.t2, student_id: kid(1), k: no, body: "가상 글", from: "" })); await ok(W("tch", "reportSetDelete", { term_id: I.t2, no, ver: 1 })); return no; },
    calls: [(no: number) => W("mgr", "reportSetRestore", { term_id: I.t2, no, ver: 2 }), (no: number) => W("mgr", "reportSetPurge", { term_id: I.t2, no, ver: 2, seen: "1|1|0" })],
    check: async ([a, b], no) => {
      const back = !!a.json.name, [q] = await sql`select (select count(*)::int from class.reports where term_id = ${I.t2} and k = ${no}) as texts, (select count(*)::int from class.report_sets where term_id = ${I.t2} and no = ${no} and deleted_at is null) as sets`;
      eq([q.texts, q.sets, !!b.json.gone, !!a.json.gone], back ? [1, 1, true, false] : [0, 0, false, true]);
    } });
  // 총평 저장과 합치기가 겹치면: 없어지는 번호에 쓴 글이 저장됐다고 나왔으면 합친 리포트에서 보여야 함 — 옛 번호에 남지 않음
  const T3 = async (i: number) => {
    const b = { ...base, name: `가상 합침 ${i}` }, mk = async (n: number) => (await ok(W("mgr", "reportSetSave", { ...b, target: "student", class_ids: [], student_ids: [kid(n)] }))).made.no as number;
    const one = await mk(1), two = await mk(2);
    return { b, one, two };
  };
  await race(["reportTextSave", "reportSetSave"], { rounds: 8, setup: T3, calls: [(s: J) => W("tch", "reportTextSave", { term_id: I.t2, student_id: kid(2), k: s.two, body: "가상 겹친 총평", from: "" }),
    (s: J) => W("mgr", "reportSetSave", { ...s.b, how: "merge", seen: [{ no: s.one, ver: 1 }, { no: s.two, ver: 1 }] })],
    check: async ([txt, m], s) => {
      eq(m.json.made?.no, s.one, JSON.stringify(m.json));
      eq((await sql`select k::int as k from class.reports where term_id = ${I.t2} and k = any(${[s.one, s.two]}::int[])`).map((x) => x.k), txt.json.saved ? [s.one] : [], `총평 응답 ${txt.status}`);
    } });
  await race(["reportSetSave", "reportSetDelete"], { rounds: 6, ok: 2, setup: async (i) => (await mine(`가상 동시 ${i}`))[0],
    calls: [(s: J) => W("mgr", "reportSetSave", { ...base, name: s.name, mock_ids: [I.m1], no: s.no, ver: s.ver }), (s: J) => W("mgr", "reportSetDelete", { term_id: I.t2, no: s.no, ver: s.ver, sure: true })],
    check: async ([a, b], s) => { const L = await mine(s.name); eq([!!a.json.made, !!b.json.conflict, L.length], a.json.made ? [true, true, 1] : [false, false, 0]); if (L[0]) eq(L[0].mock_ids, [I.m1]); } });
}});

// ---- 범위 = 주의 이름(0062, 총괄 결정 12-31): 만든 뒤 시간표 · 시험 · 반이 바뀌어도 ----
const Y: J = {};
/** 과정 Y: 1차 세 주(9/5 · 9/12 · 9/19) · 2차 한 주(10/3), 가 · 나반, 학생 11(가) · 12(나). 테스트 점수 = 60 · 70 · 80 · 90 */
const seedY = async (): Promise<void> => {
  const one = async (q: unknown) => (await (q as Promise<J[]>))[0].id as number;
  Y.c = await one(sql`insert into class.courses (workspace_id, name, sort, school_year) values ('weiz', '가상 주 이름 과정', 10, 2078) returning id::int as id`);
  for (const [k, n, a, b] of [["t1", "1차", "2026-09-01", "2026-09-30"], ["t2", "2차", "2026-10-01", "2026-10-31"]]) Y[k] = await one(sql`insert into class.terms (course_id, name, starts_on, ends_on) values (${Y.c}, ${n}, ${a}, ${b}) returning id::int as id`);
  Y.ma = await one(sql`insert into class.subjects (course_id, name, category) values (${Y.c}, '대수', '수학') returning id::int as id`);
  for (const k of ["가", "나"]) Y[k] = await one(sql`insert into class.classes (course_id, name) values (${Y.c}, ${`가상 ${k}반`}) returning id::int as id`);
  for (const [n, k] of [[11, "가"], [12, "나"]] as const) {
    await sql`insert into people.students (id, workspace_id, name, name_no, center_id) select ${kid(n)}, 'weiz', ${`가상주이름${n}`}, 0, id from org.centers where workspace_id = 'weiz' order by id limit 1`;
    await sql`insert into class.enrollments (course_id, student_id, class_id, status) values (${Y.c}, ${kid(n)}, ${Y[k]}, 'active')`;
  }
  for (const [t, d, wk, v] of [["t1", "2026-09-05", "1주차", 60], ["t1", "2026-09-12", "2주차", 70], ["t1", "2026-09-19", "3주차", 80], ["t2", "2026-10-03", "1주차", 90]] as const) Y[`${t}${wk}`] = await lesson(Y[t], d, wk, v);
  for (const n of [1, 2]) Y[`m${n}`] = await one(sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config) values ('weiz', 'mock', 2078, ${n}, ${`가상 주 회차 ${n}`}, '2026-09-12', ${sql.json({ conv: { math: "1.2", sci: "2/3" }, areas: { math: ["대수"], sci: ["물리"] } })}) returning id::int as id`);
};
/** 수업 하나(두 반)와 두 학생의 테스트 점수를 서버 동작으로 넣는다 */
const lesson = async (term: number, on: string, week: string, test: number): Promise<number> => {
  const x = await ok(W("mgr", "sessionSave", { term_id: term, on_date: on, start_t: "10:00", end_t: "12:00", week_label: week, cells: ["가", "나"].map((k) => ({ class_id: Y[k], subject_id: Y.ma, staff_id: null })) }));
  const id = (x.sessions as J[]).find((s) => s.on_date === on)!.id as number;
  for (const [n, k] of [[11, "가"], [12, "나"]] as const) await ok(W("mgr", "recordSave", { session_id: id, class_id: Y[k], student_id: kid(n), field: "test", value: test }));
  return id;
};
const sesY = async (term: number, id: number, b: J): Promise<void> => {
  const [s] = await sql`select on_date::text as on_date, start_t, end_t, week_label, ver::int as ver from class.sessions where id = ${id}`;
  await ok(W("mgr", "sessionSave", { term_id: term, id, ...s, ...b }));
};
const setsY = async (name?: string) => ((await ok(W("viewer", "reportSets", { term_id: Y.t1 }))).sets as J[]).filter((s) => !name || s.name === name);
const mkY = (b: J) => W("mgr", "reportSetSave", { term_id: Y.t1, mocks_only: false, mock_ids: [], ...all, ...b });
const ptY = (t: string, on: string, week?: string) => ({ term_id: Y[t], on, ...(week ? { week } : {}) });

Deno.test({ name: "범위 = 주의 이름: 만든 뒤 시작 주 · 끝 주의 수업 날을 옮기거나 더해도 그 주의 기록이 모두 들어감 · 이름만 고쳐도 범위와 명단이 그대로 · 같은 범위로 또 만들면 물음", ...opts, fn: async () => {
  await seedY();
  const m = await ok(mkY({ name: "가상 주", from: ptY("t1", "2026-09-12", "2주차"), to: ptY("t1", "2026-09-19", "3주차") }));
  const s0 = (await setsY("가상 주"))[0];
  eq([m.made.term_id, s0.label, s0.from_week, s0.to_week, s0.from_on, s0.to_on], [Y.t1, "2주차 ~ 3주차", "2주차", "3주차", "2026-09-12", "2026-09-19"]);
  const data = async (s: J) => { const d = await ok(W("viewer", "reportData", { term_id: s.term_id, class_id: Y.가, k: s.no })); return JSON.stringify(d.reports.map((r: J) => [r.bars, r.kpi, r.notes])); };
  const same = async (why: string) => { // 지금 같은 주로 새로 만든 것과 값이 같은지 견준 뒤 지운다
    const w = ((await ok(W("viewer", "reportSets", { term_id: Y.t1 }))).terms as J[]).find((x) => x.id === Y.t1)!.weeks as J[], a = w.find((x) => x.label === "2주차")!, b = w.find((x) => x.label === "3주차")!;
    const x = (await ok(mkY({ name: "가상 견줌", from: ptY("t1", a.from, "2주차"), to: ptY("t1", b.to, "3주차") }))).made as J, now = (await setsY("가상 주"))[0];
    eq(await data(now), await data(x), why); eq([now.label, now.from_on, now.to_on], ["2주차 ~ 3주차", a.from, b.to], why);
    await ok(W("mgr", "reportSetDelete", { ...x, ver: 1 }));
  };
  const was = await data(s0);
  await sesY(Y.t1, Y.t12주차, { on_date: "2026-09-11" }); eq(await data(s0), was, "시작 주의 날을 하루 당겨도 값이 그대로"); await same("시작 주의 날을 당김");
  await sesY(Y.t1, Y.t13주차, { on_date: "2026-09-22" }); eq(await data(s0), was, "끝 주의 날을 뒤로 옮겨도 값이 그대로"); await same("끝 주의 날을 뒤로 옮김");
  await lesson(Y.t1, "2026-09-10", "2주차", 10); await lesson(Y.t1, "2026-09-24", "3주차", 20);
  eq(await data(s0) === was, false, "더한 수업의 기록이 들어감"); await same("시작 주 앞 · 끝 주 뒤에 수업을 더함");
  // 이름만 고침: 범위 · 명단 그대로. 창을 연 사이 날이 옮겨졌어도 주 이름으로 찾음(on 은 옛 날)
  const s1 = (await setsY("가상 주"))[0], e = await ok(mkY({ no: s1.no, ver: s1.ver, name: "가상 주 고침", from: ptY("t1", "2026-09-01", "2주차"), to: ptY("t1", "2026-09-30", "3주차") }));
  const s2 = (e.sets as J[]).find((x) => x.name === "가상 주 고침")!;
  eq([s2.label, s2.from_on, s2.to_on, s2.class_on, s2.student_ids], ["2주차 ~ 3주차", "2026-09-10", "2026-09-24", s1.class_on, s1.student_ids]);
  // 같은 이름 · 같은 주로 또 만들면(날은 그사이 달라졌음) 묻는다
  await sesY(Y.t1, Y.t12주차, { on_date: "2026-09-09" });
  eq((await ok(mkY({ name: "가상 주 고침", from: ptY("t1", "2026-09-09", "2주차"), to: ptY("t1", "2026-09-24", "3주차") }))).dup?.in, 2, "이미 있다고 물음");
}});

Deno.test({ name: "주차 이름을 바꾸면 리포트도 새 이름을 따라감(시간표 · 진도 두 길) · 이미 있던 다른 주로 옮기거나 회차를 없애면 따라가지 않고 '없어진 주'로 알림 · 0062 처음 채우기", ...opts, fn: async () => {
  const at = async () => (await setsY("가상 주 고침"))[0], v0 = await at();
  const two = (await sql`select id::int as id from class.sessions where term_id = ${Y.t1} and week_label = '2주차' order by on_date`).map((x) => x.id as number);
  await sesY(Y.t1, two[0], { week_label: "둘째 주" }); // 이 회차만 — 2주차가 아직 남아 있음
  eq([(await at()).from_week, (await at()).from_gone], ["2주차", false]);
  await sesY(Y.t1, two[0], { week_label: "2주차" });
  await sesY(Y.t1, two[0], { week_label: "둘째 주", rename_week: true });
  let s = await at(); eq([s.label, s.from_week, s.from_on, s.ver], ["둘째 주 ~ 3주차", "둘째 주", v0.from_on, v0.ver], "시간표에서 같이 바꾸기");
  const wid = (await sql`select id::int as id from class.weeks where term_id = ${Y.t1} and category = '수학' and label = '3주차'`)[0].id as number;
  await ok(W("mgr", "weekSave", { term_id: Y.t1, id: wid, category: "수학", label: "셋째 주" }));
  s = await at(); eq([s.label, s.to_week, s.to_gone], ["둘째 주 ~ 셋째 주", "셋째 주", false], "진도에서 바꾸기");
  // 이름이 빈 회차(날짜가 곧 주): 날을 옮기면 따라감
  const lone = await lesson(Y.t2, "2026-10-17", "", 50);
  await ok(mkY({ term_id: Y.t2, name: "가상 빈 주", from: ptY("t2", "2026-10-17", "2026-10-17"), to: ptY("t2", "2026-10-17", "2026-10-17") }));
  await sesY(Y.t2, lone, { on_date: "2026-10-18" });
  const b0 = (await setsY("가상 빈 주"))[0]; eq([b0.from_on, b0.to_on, b0.from_gone, b0.label], ["2026-10-18", "2026-10-18", false, "2026-10-18"]);
  // 있던 다른 주로 옮김 = 없어진 주. 저장된 날짜로 보고, 고칠 때 옛 날로 보내면 거절(맨 첫 주로 바뀌지 않음)
  await sesY(Y.t2, lone, { week_label: "1주차", on_date: "2026-10-20" });
  const b1 = (await setsY("가상 빈 주"))[0]; eq([b1.from_gone, b1.to_gone, b1.from_on, b1.from_week], [true, true, "2026-10-17", "2026-10-18"]);
  eq((await mkY({ term_id: Y.t2, no: b1.no, ver: b1.ver, name: "가상 빈 주", from: null, to: null })).json.error, "시작 주를 골라 주세요.");
  // 0062 처음 채우기: 이름이 빈 줄만, 저장된 날짜가 든 주로. 두 번 돌려도 같음 · 다른 칸은 그대로
  const file = await Deno.readTextFile(new URL("../../supabase/migrations/0062_report_weeks.sql", import.meta.url));
  await sql`update class.report_sets set from_week = null, to_week = null where term_id = ${Y.t1} and no = ${s.no}`;
  const rows = () => sql`select * from class.report_sets order by term_id, no`.then((x) => JSON.stringify(x));
  const old = await at(); eq([old.label, old.from_on], ["둘째 주 ~ 셋째 주", s.from_on], "이름이 비어도 저장된 날이 든 주로 봄");
  await sql.unsafe(file); const once = await rows(); await sql.unsafe(file); eq(await rows(), once, "두 번 돌려도 같음");
  s = await at(); eq([s.from_week, s.to_week, s.ver], ["둘째 주", "셋째 주", v0.ver]);
  const none = await sql`select name from class.report_sets where not mocks_only and (from_week is null or to_week is null)`; eq(none.map((x) => x.name), [], "채우지 못한 리포트");
}});

Deno.test({ name: "지운 시험이 든 리포트: 이름을 고칠 수 있고 지운 시험을 그대로 두거나 뺄 수 있음 · 다른 리포트에 새로 넣는 것은 막힘 · 학년도를 고친 시험은 이름이 보임", ...opts, fn: async () => {
  const wk = { from: ptY("t2", "2026-10-03", "1주차"), to: ptY("t2", "2026-10-03", "1주차") };
  // 과정 학생의 점수가 있어야 새로 고를 수 있음(0064)
  for (const m of [Y.m1, Y.m2]) await sql`with sec as (insert into assess.sections (assessment_id, key, name, sort) values (${m}, 'math', '수학', 0) returning id),
      item as (insert into assess.items (assessment_id, section_id, no, area, max, sort) select ${m}, id, '1', '대수', 100, 0 from sec returning id),
      att as (insert into assess.attempts (assessment_id, center_id, student_id) select ${m}, center_id, id from people.students where id = ${kid(11)} returning id)
    insert into assess.item_scores (attempt_id, item_id, score, updated_by) select att.id, item.id, 70, '' from att, item`;
  await ok(mkY({ name: "가상 지운 시험", ...wk, mock_ids: [Y.m1, Y.m2] }));
  await sql`update assess.assessments set status = 'deleted' where id = ${Y.m1}`; await sql`update assess.assessments set school_year = 2050 where id = ${Y.m2}`;
  const L = await ok(W("viewer", "reportSets", { term_id: Y.t1 })), s = (L.sets as J[]).find((x) => x.name === "가상 지운 시험")!;
  eq([s.mock_ids, (L.mocks as J[]).filter((m) => [Y.m1, Y.m2].includes(m.id)).map((m) => [m.id, m.other, m.on, m.year])], [[Y.m1, Y.m2], [[Y.m2, true, false, 2050]]]);
  const a = await ok(mkY({ term_id: Y.t2, no: s.no, ver: s.ver, name: "가상 지운 시험 고침", ...wk, mock_ids: s.mock_ids })), s1 = (a.sets as J[]).find((x) => x.no === s.no && x.term_id === Y.t2)!;
  eq([s1.name, s1.mock_ids], ["가상 지운 시험 고침", [Y.m1, Y.m2]], "그대로 두고 이름만");
  const b = await ok(mkY({ term_id: Y.t2, no: s.no, ver: s1.ver, name: s1.name, ...wk, mock_ids: [Y.m2] }));
  const s2 = (b.sets as J[]).find((x) => x.no === s.no && x.term_id === Y.t2)!; eq(s2.mock_ids, [Y.m2], "빼기");
  eq((await mkY({ term_id: Y.t2, no: s.no, ver: s2.ver, name: s1.name, ...wk, mock_ids: [Y.m1, Y.m2] })).status, 400, "뺀 뒤에는 다시 넣지 못함");
  eq((await mkY({ name: "가상 새 리포트", ...wk, mock_ids: [Y.m1] })).status, 400, "새 리포트에는 못 넣음");
}});

Deno.test({ name: "총평 · 실행 계획은 리포트에 보이는 반의 선생님이 고침: 만든 뒤 반을 옮긴 학생", ...opts, fn: async () => {
  const wk = { from: ptY("t2", "2026-10-03", "1주차"), to: ptY("t2", "2026-10-03", "1주차") };
  await sql`update class.sessions set week_label = '지난 주' where term_id = ${Y.t2} and on_date > '2026-10-03'`; // 끝 주 = 10/3 하루
  const no = (await ok(mkY({ name: "가상 반 옮김", ...wk }))).made.no as number;
  const who = async (k: string): Promise<void> => { // 입력 권한 선생님(tch)이 2차에 k 반만 맡음
    await sql`delete from org.staff where workspace_id = 'weiz' and email = 'set_tch@test.kr'`;
    const [st] = await sql`insert into org.staff (workspace_id, name, email) values ('weiz', '가상담당', 'set_tch@test.kr') returning id`;
    await sql`update class.session_cells c set staff_id = case when c.class_id = ${Y[k]} then ${st.id}::uuid end from class.sessions s where s.id = c.session_id and s.term_id = ${Y.t2}`;
  };
  const text = (body: string, from = "") => W("tch", "reportTextSave", { term_id: Y.t2, student_id: kid(11), k: no, body, from });
  const plan = (value: string) => W("tch", "reportPlanSave", { term_id: Y.t2, student_id: kid(11), k: no, line: 1, field: "title", value });
  // 학생 11 을 10/10 에 나반으로 옮김 → 리포트(반을 보는 날 10/3)에는 가반 장에 그대로
  await sql`update class.enrollments set class_id = ${Y.나} where course_id = ${Y.c} and student_id = ${kid(11)}`;
  await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${Y.c}, ${kid(11)}, '2026-10-10', ${Y.가}, ${Y.나}, '기타')`;
  const page = async (k: string) => ((await ok(W("viewer", "reportData", { term_id: Y.t2, class_id: Y[k], k: no }))).students as J[]).some((x) => x.student_id === kid(11));
  eq([await page("가"), await page("나")], [true, false], "가반 장에 보임");
  await who("나"); eq([(await text("가상 나반 선생님 글")).status, (await plan("가상")).status], [403, 403], "지금 반(나) 선생님은 못 고침");
  await who("가"); eq([(await text("가상 가반 선생님 글")).status, (await plan("가상 계획")).status], [200, 200], "보이는 반(가) 선생님이 고침");
  await sql`update class.session_cells c set staff_id = null from class.sessions s where s.id = c.session_id and s.term_id = ${Y.t2}`;
  await sql`delete from org.staff where workspace_id = 'weiz' and email = 'set_tch@test.kr'`;
}});

Deno.test({ name: "모의고사를 하나도 넣지 않은 리포트: 평가 화면과 같은 점수(모의고사 몫을 빼고 셈, 총괄 결정 12-31) · 넣으면 전과 같이 안 본 학생 0점", ...opts, fn: async () => {
  const wk = (await ok(W("viewer", "reportSets", { term_id: I.t1 }))).terms.find((x: J) => x.id === I.t1).weeks as J[];
  // 이 학기 평가에 드는 모의고사를 모두 뺌(모의 종합 반영을 끔) — 1차에 본 모의고사가 없는 학기
  await sql`update assess.assessments set in_mock_total = false where id in (select assessment_id from class.term_rounds where term_id = ${I.t1})`;
  await ok(W("owner", "rulesSave", { course_id: I.x, term_id: I.t1, weights: { att: 5, book: 5, beh: 10, hw: 15, act: 5, test: 25, mock: 35 }, cat_weights: { 수학: 60, 과학: 40 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 0,
    alert: { drop: 15, gap: 20, rep: 2, days: 7 }, mock_default: {}, mock_mode: "avg", act_mode: "grade", test_mode: "review" }));
  const mk = async (name: string, mock_ids: number[]) => (await ok(W("mgr", "reportSetSave", { term_id: I.t1, name, mocks_only: false, from: { term_id: I.t1, on: wk[0].from }, to: { term_id: I.t1, on: wk[wk.length - 1].to }, mock_ids, ...all }))).made.no as number;
  const e = await ok(W("viewer", "evalClass", { term_id: I.t1, class_id: I.A })), d = await ok(W("viewer", "reportData", { term_id: I.t1, class_id: I.A, k: await mk("가상 모의 없음", []) }));
  const last = (r: J) => r.kpi.find((x: J) => x.l === "최종 종합점수") as J;
  eq([e.rows.length, d.reports.length, d.mock_off], [2, 2, true]);
  for (const r of d.reports as J[]) {
    const x = (e.rows as J[]).find((y) => y.student_id === r.student_id)!;
    eq(x.comp[I.ma].mock, null, "평가도 모의고사 몫을 뺌"); assert(x.final > 0);
    eq([last(r).v, last(r).c, r.rank, r.bars.map((b: J) => [b.v, b.avg])], [x.final, e.st.final, x.rank, e.subjects.map((s: J) => [x.sub[s.id], e.st.sub[s.id]])], `${r.name} 평가 = 리포트`);
  }
  // 모의고사를 넣은 리포트는 전과 같다: 안 본 학생의 몫은 0점
  const m = await ok(W("viewer", "reportData", { term_id: I.t1, class_id: I.A, k: await mk("가상 모의 넣음", [I.m1]) }));
  eq([m.mock_off, m.mockCount], [undefined, 1]);
}});

// ---- 보낸 때의 값(0063, 원장님 12-31 "보낸 때의 값을 남긴다 (지금 값도 함께 보임)") ----
Deno.test({ name: "보낸 때의 종이: 보낸 날을 적는 순간 담김 · 값이 같으면 표시 없음 · 과제 D → A · 총평 · 실행 계획 · 주차 이름 · 반 이름이 바뀌면 표시가 뜨고 담긴 것은 그대로 · 지웠다 다시 적으면 새로 담음", ...opts, fn: async () => {
  const ses = Y.t21주차 as number, hw = (value: string) => ok(W("mgr", "recordSave", { session_id: ses, class_id: Y.가, student_id: kid(13), field: "hw", value }));
  // 학생 13 · 14(가반)를 새로 넣고 만든다
  for (const n of [13, 14]) {
    await sql`insert into people.students (id, workspace_id, name, name_no, center_id) select ${kid(n)}, 'weiz', ${`가상보냄${n}`}, 0, id from org.centers where workspace_id = 'weiz' order by id limit 1`;
    await sql`insert into class.enrollments (course_id, student_id, class_id, status) values (${Y.c}, ${kid(n)}, ${Y.가}, 'active')`;
    await ok(W("mgr", "recordSave", { session_id: ses, class_id: Y.가, student_id: kid(n), field: "test", value: 70 + n }));
  }
  await hw("D");
  const no = (await ok(mkY({ term_id: Y.t2, name: "가상 보낸 것", from: ptY("t2", "2026-10-03", "1주차"), to: ptY("t2", "2026-10-03", "1주차"), mock_ids: [], target: "student", student_ids: [kid(13), kid(14)] }))).made.no as number;
  const at = { term_id: Y.t2, student_id: kid(13), kind: "report", k: no }, send = (value: string, from: string, more: J = {}) => ok(W("mgr", "sendSave", { ...at, field: "sent_on", value, from, ...more }));
  const page = async () => await ok(W("viewer", "reportData", { term_id: Y.t2, class_id: Y.가, k: no })), kept = async () => await ok(W("viewer", "reportSentPaper", { term_id: Y.t2, student_id: kid(13), k: no }));
  const now = async () => ((await page()).reports as J[]).find((x) => x.student_id === kid(13))!, hwOf = (r: J) => r.habit.hw as number, marks = async () => { const d = await page(); return [d.sent_changed, d.sent_gone]; };
  await ok(W("mgr", "reportPlanSave", { term_id: Y.t2, student_id: kid(13), k: no, line: 1, field: "home", value: "가상 집에서" }));
  await ok(W("mgr", "reportTextSave", { term_id: Y.t2, student_id: kid(13), k: no, body: "가상 손 총평", from: "" }));
  eq((await W("viewer", "reportSentPaper", { term_id: Y.t2, student_id: kid(13), k: no })).status, 404, "보내기 전에는 없음");
  await send("2026-10-05", "");
  const r0 = await now(), c0 = await kept(), p0 = c0.paper as J;
  eq([c0.sent_on, p0.cls, p0.d.set.label, p0.d.periods[0].name, p0.r.summary, p0.r.plan[0].h], ["2026-10-05", "가상 가반", "1주차", "가상 보낸 것", { text: "가상 손 총평" }, "가상 집에서"]);
  const { summary: _a, plan: _b, ...rest } = r0, { summary: _c, plan: _d, ...was } = p0.r; eq(was, JSON.parse(JSON.stringify(rest)), "종이에 찍히는 값이 그때 화면과 같음");
  eq(await marks(), [undefined, undefined], "값이 같으면 아무 표시도 없음");
  // 하나씩 바꾸고 되돌리면 표시가 뜨고 없어짐. 담긴 것은 그대로
  const flips = async (why: string, go: () => Promise<unknown>, back: () => Promise<unknown>) => {
    await go(); eq(await marks(), [[kid(13)], undefined], `${why} → 달라짐`); eq((await kept()).paper, p0, `${why}: 담긴 것은 그대로`);
    await back(); eq(await marks(), [undefined, undefined], `${why}: 되돌리면 표시 없음`);
  };
  await flips("과제 D → A", async () => { await hw("A"); eq(hwOf(await now()) > hwOf(p0.r), true, "지금 값은 바뀜"); }, () => hw("D"));
  await flips("총평", () => ok(W("mgr", "reportTextSave", { term_id: Y.t2, student_id: kid(13), k: no, body: "가상 고친 총평", from: "가상 손 총평" })), () => ok(W("mgr", "reportTextSave", { term_id: Y.t2, student_id: kid(13), k: no, body: "가상 손 총평", from: "가상 고친 총평" })));
  await flips("실행 계획", () => ok(W("mgr", "reportPlanSave", { term_id: Y.t2, student_id: kid(13), k: no, line: 1, field: "home", value: "가상 다른 집" })), () => ok(W("mgr", "reportPlanSave", { term_id: Y.t2, student_id: kid(13), k: no, line: 1, field: "home", value: "가상 집에서" })));
  await flips("주차 이름", () => sesY(Y.t2, ses, { week_label: "첫 주" }), () => sesY(Y.t2, ses, { week_label: "1주차" }));
  await flips("반 이름", () => sql`update class.classes set name = '가상 새 이름' where id = ${Y.가}`, () => sql`update class.classes set name = '가상 가반' where id = ${Y.가}`);
  // 과학 반이 다르면(0060) 머리의 반 글이 달라짐. 번호가 아니라 글로 담겨 반 이름을 바꿔도 담긴 것은 그대로
  const sci = async (on: boolean) => {
    await sql`update class.courses set split_sci = ${on} where id = ${Y.c}`; await sql`update class.enrollments set sci_class_id = ${on ? Y.나 : null} where course_id = ${Y.c} and student_id = ${kid(13)}`;
    if (on) await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind, track) values (${Y.c}, ${kid(13)}, '2026-10-01', ${Y.가}, ${Y.나}, '기타', '과학')`;
    else await sql`delete from class.class_moves where course_id = ${Y.c} and student_id = ${kid(13)} and track = '과학'`;
    await (on ? sql`insert into class.subjects (course_id, name, category) values (${Y.c}, '가상 물리', '과학')` : sql`delete from class.subjects where course_id = ${Y.c} and name = '가상 물리'`); // 과학 과목이 있어야 과학 반을 본다
  };
  await flips("과학 반", () => sci(true), () => sci(false));
  await sci(true); await send("", "2026-10-05"); await send("2026-10-05", "");
  const two = (await kept()).paper as J; eq([two.cls, "sci_class_id" in two.r, await marks()], ["수학 가상 가반 · 과학 가상 나반", false, [undefined, undefined]], "과학 반을 글로 담음");
  await sci(false); eq(await marks(), [[kid(13)], undefined]); await send("", "2026-10-05"); await send("2026-10-05", ""); eq((await kept()).paper, p0, "처음 값으로");
  // 보낸 날의 날짜만 고치면 담긴 것 그대로, 비우면 같이 비고, 다시 적으면 그때 값으로 새로
  await hw("A"); await send("2026-10-06", "2026-10-05"); eq([(await kept()).paper, await marks()], [p0, [[kid(13)], undefined]], "날짜만 고침");
  await send("", "2026-10-06"); eq([(await W("viewer", "reportSentPaper", { term_id: Y.t2, student_id: kid(13), k: no })).status, await marks()], [404, [undefined, undefined]], "비움");
  await send("2026-10-07", ""); const p1 = (await kept()).paper as J;
  eq([hwOf(p1.r), hwOf(p1.r) > hwOf(p0.r), await marks()], [hwOf(await now()), true, [undefined, undefined]], "다시 적으면 지금 값");
  // 메모만 적은 줄 · 담긴 것이 없는 옛 줄 · 안내장 줄에는 없음
  await ok(W("mgr", "sendSave", { ...at, student_id: kid(14), field: "note", value: "가상 메모", from: "" }));
  await ok(W("mgr", "sendSave", { term_id: Y.t2, student_id: kid(14), kind: "letter", k: 0, field: "sent_on", value: "2026-10-05", from: "" }));
  eq((await sql`select count(*)::int as n from class.sends where student_id = ${kid(14)} and paper is not null`)[0].n, 0);
  await sql`update class.sends set sent_on = '2026-10-05' where term_id = ${Y.t2} and student_id = ${kid(14)} and kind = 'report' and k = ${no}`;
  await ok(W("mgr", "recordSave", { session_id: ses, class_id: Y.가, student_id: kid(14), field: "hw", value: "D" })); eq(await marks(), [[kid(13)], undefined], "담긴 것이 없는 14 는 표시 없음 · 13 은 같은 반 학생의 과제로 종이의 반 평균이 달라짐");
}});

Deno.test({ name: "보낸 때의 종이와 석차 기준: 기준 칸이 생기기 전에 보낸 종이는 값이 같으면 표시 없음 · 그 뒤에 보낸 것은 기준이 바뀌면(종이의 풀이 글이 달라짐) 표시", fn: () => {
  const paper = (basis?: string, v = 150): Copy => ({ v: 1, class_id: 1, cls: "가상 가반", course: "가상 과정", term: "가상 학기", d: { k: 1, nov: false, set: null, periods: [] }, r: { summary: { text: "가상" }, plan: [], mock: [{ round: 1, date: "2026-03-07", rows: [], conv: { v, max: 200, avg: 140, pct: 50 }, miss: null, ...(basis ? { basis } : {}) }] } });
  eq([copyChanged(paper(), paper("course")), copyChanged(paper(), paper("all")), copyChanged(paper(), paper("course", 151))], [false, false, true], "칸이 없던 종이는 값으로만");
  eq([copyChanged(paper("course"), paper("course")), copyChanged(paper("course"), paper("all"))], [false, true], "칸이 있는 종이는 기준까지");
  // 안전선의 뜻을 적은 글만 바뀐 것(01-03)은 '값이 달라짐'이 아님 · 판단이 바뀐 것은 달라짐
  const note = (v: 1 | 2, why: string, m = "+3.0", adm: J[] = []): Copy => { const c = paper("course"); return { ...c, v, r: { ...c.r, adm, chartNote: `가상 1지망 가상고의 합격 안전선(${why})과의 차이는 ${m}점입니다.` } }; }, was = "합격률 80% 이상", now = "최근 5개년 2단계 지필 통과 실적 기준";
  eq([copyChanged(note(1, was), note(2, now)), copyChanged(note(1, was), note(2, now, "+4.0")), copyChanged(note(1, was, "+3.0", [{ m: 3, pv: "안전" }]), note(2, now, "+3.0", [{ m: 3, pv: "근접", math: { cut: 96, stu: 90, m: -6 } }]))], [false, true, true], "안전선 뜻 글");
}});

/** 이름 · 범위가 같은 리포트 둘(학생 13 것 · 14 것)을 만들고 14 에게 보낸 날을 적은 뒤 하나로 합친다. 보낸 기록은 남는 번호로 옮겨 가고, 담긴 종이에는 옛 번호가 남는다 */
const sentThenMerged = async (name: string) => {
  const b = { term_id: Y.t2, name, from: ptY("t2", "2026-10-03", "1주차"), to: ptY("t2", "2026-10-03", "1주차"), mock_ids: [], target: "student" }, one = async (n: number) => (await ok(mkY({ ...b, student_ids: [kid(n)] }))).made.no as number;
  const a = await one(13), z = await one(14);
  await ok(W("mgr", "sendSave", { term_id: Y.t2, student_id: kid(14), kind: "report", k: z, field: "sent_on", value: "2026-10-05", from: "" }));
  eq((await ok(mkY({ ...b, student_ids: [kid(13), kid(14)], how: "merge", seen: [{ no: a, ver: 1 }, { no: z, ver: 1 }] }))).made.no, a);
  const paper = (await ok(W("viewer", "reportSentPaper", { term_id: Y.t2, student_id: kid(14), k: a }))).paper as J; eq([paper.d.k, paper.d.periods[0].no], [z, z], "담긴 종이의 번호는 옛것");
  return { page: async () => await ok(W("viewer", "reportData", { term_id: Y.t2, class_id: Y.가, k: a })), was: paper.r as J };
};
const hw14 = (value: string) => ok(W("mgr", "recordSave", { session_id: Y.t21주차, class_id: Y.가, student_id: kid(14), field: "hw", value }));

Deno.test({ name: "보낸 때의 종이와 합치기: 범위가 같은 리포트 둘을 합쳐 번호만 바뀌면(값이 같으면) '보낸 뒤 값이 달라짐'이 뜨지 않음", ...opts, fn: async () => {
  const { page, was } = await sentThenMerged("가상 합친 뒤 같음"), d = await page(), { summary: _s, plan: _p, ...now } = (d.reports as J[]).find((x) => x.student_id === kid(14))!, { summary: _t, plan: _q, ...old } = was;
  eq(old, JSON.parse(JSON.stringify(now)), "값은 그대로"); eq([d.sent_changed, d.sent_gone], [undefined, undefined]);
}});

Deno.test({ name: "보낸 때의 종이와 합치기: 합친 뒤 값이나 리포트 이름이 달라지면 '보낸 뒤 값이 달라짐'이 뜨고, 되돌리면 없어짐", ...opts, fn: async () => {
  const { page } = await sentThenMerged("가상 합친 뒤 다름"), marks = async () => (await page()).sent_changed;
  await hw14("A"); eq(await marks(), [kid(14)], "과제 D → A"); await hw14("D"); eq(await marks(), undefined);
  const nm = (a: string, b: string) => sql`update class.report_sets set name = ${b} where term_id = ${Y.t2} and name = ${a}`;
  await nm("가상 합친 뒤 다름", "가상 새 이름"); eq(await marks(), [kid(14)], "종이에 찍히는 리포트 이름"); await nm("가상 새 이름", "가상 합친 뒤 다름"); eq(await marks(), undefined);
}});

Deno.test({ name: "보낸 때의 종이: 학생이 반을 옮겨 이 반의 리포트에 없게 되어도 볼 수 있음 · 감춘 리포트의 것은 주지 않음 · 권한", ...opts, fn: async () => {
  const x = (await ok(mkY({ term_id: Y.t2, name: "가상 보낸 범위", from: ptY("t2", "2026-10-03", "1주차"), to: ptY("t2", "2026-10-03", "1주차"), mock_ids: [], target: "student", student_ids: [kid(13), kid(14)] }))).made as J;
  await ok(W("mgr", "sendSave", { term_id: Y.t2, student_id: kid(13), kind: "report", k: x.no, field: "sent_on", value: "2026-10-05", from: "" }));
  // 리포트의 날(10/3)보다 앞 날짜로 반을 옮김 → 나반 장으로 감: 가반에서는 '없는 학생', 나반에서는 '달라짐'
  await sql`update class.enrollments set class_id = ${Y.나} where course_id = ${Y.c} and student_id = ${kid(13)}`;
  await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${Y.c}, ${kid(13)}, '2026-10-01', ${Y.가}, ${Y.나}, '기타')`;
  const page = async (k: string) => { const d = await ok(W("viewer", "reportData", { term_id: Y.t2, class_id: Y[k], k: x.no })); return [d.sent_changed, d.sent_gone]; };
  eq([await page("가"), await page("나")], [[undefined, [{ student_id: kid(13), name: "가상보냄13" }]], [[kid(13)], undefined]]);
  const see = (u: string) => W(u, "reportSentPaper", { term_id: Y.t2, student_id: kid(13), k: x.no });
  eq([(await see("viewer")).json.paper.cls, (await see("tch")).status], ["가상 가반", 200], "볼 수 있는 계정이면 누구나");
  const s = (await setsY("가상 보낸 범위"))[0];
  await ok(W("mgr", "reportSetDelete", { term_id: Y.t2, no: x.no, ver: s.ver })); eq((await see("viewer")).status, 404, "감춘 리포트");
  await ok(W("mgr", "reportSetRestore", { term_id: Y.t2, no: x.no, ver: s.ver + 1 })); eq((await see("viewer")).status, 200, "되살리면 그대로");
}});

Deno.test({ name: "리포트가 없는 학생(기록 없음): 만든 리포트에는 보낸 날을 새로 적지 못함 · 메모는 됨 · 기록이 생기면 적고, 그 뒤 기록이 지워져도 고치고 지울 수 있음", ...opts, fn: async () => {
  const ses = Y.t21주차 as number, id = kid(15), rec = (value: string) => ok(W("mgr", "recordSave", { session_id: ses, class_id: Y.가, student_id: id, field: "att", value }));
  await sql`insert into people.students (id, workspace_id, name, name_no, center_id) select ${id}, 'weiz', '가상없음15', 0, id from org.centers where workspace_id = 'weiz' order by id limit 1`;
  await sql`insert into class.enrollments (course_id, student_id, class_id, status) values (${Y.c}, ${id}, ${Y.가}, 'active')`;
  const no = (await ok(mkY({ term_id: Y.t2, name: "가상 없음 리포트", from: ptY("t2", "2026-10-03", "1주차"), to: ptY("t2", "2026-10-03", "1주차"), mock_ids: [], target: "student", student_ids: [id] }))).made.no as number;
  const send = (field: string, value: string, from: string) => W("mgr", "sendSave", { term_id: Y.t2, student_id: id, kind: "report", k: no, field, value, from });
  const r = await send("sent_on", "2026-10-05", "");
  eq([r.status, r.json.error], [400, "이 학생은 기록이 없어 리포트가 없습니다. 보낸 날을 적지 않았습니다."], JSON.stringify(r.json));
  eq((await sql`select 1 from class.sends where student_id = ${id}`).length, 0, "아무것도 적히지 않음");
  await ok(send("note", "가상 메모", ""));
  await rec("출석"); await ok(send("sent_on", "2026-10-05", ""));
  await rec(""); await ok(send("sent_on", "2026-10-06", "2026-10-05")); await ok(send("sent_on", "", "2026-10-06"));
  eq((await send("sent_on", "2026-10-07", "")).status, 400, "비운 뒤에는 다시 못 적음");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); } });
