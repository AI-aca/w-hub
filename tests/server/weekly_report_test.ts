// 커트라인·1지망·학생 리포트·모의고사 성적표·엑셀 백업 서버 시험 (로컬 Postgres :5433, db_reset 후)
// 숫자는 손으로 계산한 값: 만점 대수 40·물리 30(과목 기본 만점), 수학:과학 60:40 → 모의 종합 = 2×(수학%×0.6 + 과학%×0.4)
//   가 = 대수 40·물리 30 → 100%·100% → 200   나 = 20·15 → 50%·50% → 100   다 = 30·24 → 75%·80% → 154
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8094);
Deno.env.set("SUPABASE_DB_URL", Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres");
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const { handle } = await import("../../supabase/functions/api/handler.ts");

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
let owner = "", tch = "", viewer = "", onlyClass = "", mgr = "";
const I: J = {};
const near = (a: number, b: number, m: string) => eq(Math.abs(a - b) < 1e-9, true, `${m}: ${a} ≠ ${b}`);

Deno.test({ name: "준비: 모의 3주(토 수학·일 과학), 학생 3명, 모의 원점수", ...opts, fn: async () => {
  owner = await login("owner@test.kr");
  for (const e of ["t@test.kr", "v@test.kr", "c@test.kr", "a@test.kr"]) await login(e);
  await call({ action: "userSave", token: owner, email: "t@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "editor" }] });
  await call({ action: "userSave", token: owner, email: "v@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "viewer" }] });
  await call({ action: "userSave", token: owner, email: "c@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "editor" }] });
  await call({ action: "userSave", token: owner, email: "a@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "admin" }] });
  tch = await login("t@test.kr"); viewer = await login("v@test.kr"); onlyClass = await login("c@test.kr"); mgr = await login("a@test.kr");
  await W(owner, "classSetup", { kind: "course", name: "과정" });
  I.course = (await W(owner, "classMeta")).json.courses[0].id;
  await W(owner, "classSetup", { kind: "term", course_id: I.course, name: "1차", starts_on: "2026-09-01", ends_on: "2026-12-31" });
  await W(owner, "classSetup", { kind: "subject", course_id: I.course, name: "대수", category: "수학" });
  await W(owner, "classSetup", { kind: "subject", course_id: I.course, name: "물리", category: "과학" });
  await W(owner, "classSetup", { kind: "class", course_id: I.course, name: "A반" });
  await call({ action: "staffSave", token: owner, ws: "weiz", name: "김수학" });
  await call({ action: "staffSave", token: owner, ws: "weiz", name: "이과학" });
  const m = (await W(owner, "classMeta")).json;
  I.term = m.terms[0].id; I.A = m.classes[0].id;
  I.mathSub = m.subjects.find((s: J) => s.name === "대수").id; I.sciSub = m.subjects.find((s: J) => s.name === "물리").id;
  I.sMath = m.staff.find((s: J) => s.name === "김수학").id; I.sSci = m.staff.find((s: J) => s.name === "이과학").id;
  I.sess = [];
  for (const [i, d] of ["2026-09-05", "2026-09-19", "2026-10-03"].entries()) {
    const sat = (await W(owner, "sessionSave", { term_id: I.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, mock: true, cells: [{ class_id: I.A, subject_id: I.mathSub, staff_id: I.sMath }] })).json;
    const d2 = new Date(Date.parse(d + "T00:00:00Z") + 86400e3).toISOString().slice(0, 10);
    const sun = (await W(owner, "sessionSave", { term_id: I.term, on_date: d2, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, mock: true, cells: [{ class_id: I.A, subject_id: I.sciSub, staff_id: I.sSci }] })).json;
    I.sess.push({ math: sat.sessions.find((x: J) => x.on_date === d).id, sci: sun.sessions.find((x: J) => x.on_date === d2).id });
  }
  const base = { course_id: I.course, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 } };
  eq((await W(owner, "rulesSave", { ...base, mock_default: { [I.mathSub]: 40, [I.sciSub]: 30 } })).status, 200);
  const raw: Record<string, [number, number]> = { 가학생: [40, 30], 나학생: [20, 15], 다학생: [30, 24] };
  for (const n of Object.keys(raw)) {
    const s = (await W(owner, "studentSave", { name: n })).json;
    await W(owner, "rosterAdd", { course_id: I.course, student_ids: [s.id] });
    const r = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === s.id);
    await W(owner, "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: I.A });
    I[n] = s.id;
    for (const x of I.sess) {
      eq((await W(tch, "recordSave", { session_id: x.math, class_id: I.A, student_id: s.id, field: "mock", value: raw[n][0] })).status, 200);
      eq((await W(tch, "recordSave", { session_id: x.sci, class_id: I.A, student_id: s.id, field: "mock", value: raw[n][1] })).status, 200);
    }
  }
}});

Deno.test({ name: "커트라인: 관리 권한만, 0~200, 회차·그룹 검사, 빈 칸 저장", ...opts, fn: async () => {
  const put = (token: string, round: number, grp: number, value: unknown) => W(token, "cutSave", { term_id: I.term, round, grp, value });
  eq((await put(tch, 1, 0, 90)).status, 403, "입력 권한으로는 못 고침");
  eq((await put(viewer, 1, 0, 90)).status, 403);
  eq((await put(onlyClass, 1, 0, 90)).status, 403);
  for (const [r, g, v] of [[1, 0, 201], [1, 0, -1], [1, 0, "x"], [4, 0, 100], [0, 0, 100], [1, 4, 100], [1, -1, 100]] as [number, number, unknown][]) {
    eq((await put(owner, r, g, v)).status, 400, `${r}/${g}/${v}`);
  }
  eq((await put(owner, 1, 0, 90)).json.cut, { 1: { 0: 90 } });
  await put(owner, 2, 0, 110); await put(owner, 3, 0, 130);
  await put(owner, 1, 1, 160);
  const c = (await put(owner, 3, 1, "")).json.cut; // 빈 칸으로 저장 = 그 회차 줄은 있고 값은 없음
  eq(c, { 1: { 0: 90, 1: 160 }, 2: { 0: 110 }, 3: { 0: 130, 1: null } });
  eq((await put(owner, 1, 0, 95.25)).json.cut[1][0], 95.3, "소수 첫째 자리");
  await put(owner, 1, 0, 90);
}});

Deno.test({ name: "1·2지망: 입력 권한, 목록 학교만, 평가 결과에 판단이 붙음(손 계산)", ...opts, fn: async () => {
  const hp = (token: string, sid: string, field: string, value: string) => W(token, "hopeSave", { term_id: I.term, student_id: sid, field, value });
  eq((await hp(viewer, I["가학생"], "hope1", "서울과학고")).status, 403);
  eq((await hp(onlyClass, I["가학생"], "hope1", "서울과학고")).status, 403);
  eq((await hp(tch, I["가학생"], "hope1", "아무학교")).status, 400, "목록에 없는 학교");
  eq((await hp(tch, I["가학생"], "hope3", "서울과학고")).status, 400);
  eq((await hp(tch, "00000000-0000-0000-0000-000000000000", "hope1", "서울과학고")).status, 400, "수강생이 아님");
  eq((await hp(tch, I["가학생"], "hope1", "서울과학고")).json.value, "서울과학고");
  await hp(tch, I["나학생"], "hope1", "경기과학고"); await hp(tch, I["나학생"], "hope2", "인천과학예술영재학교");
  await hp(tch, I["다학생"], "hope1", "인천과학예술영재학교");
  const d = (await W(viewer, "evalClass", { term_id: I.term, class_id: I.A })).json;
  eq(d.groups, ["서울·경기·한과영", "인천·대구", "대전·세종", "광주"]);
  eq(d.cut[1], { 0: 90, 1: 160 });
  const by = (n: string) => d.rows.find((r: J) => r.student_id === I[n]);
  for (const [n, comp] of [["가학생", 200], ["나학생", 100], ["다학생", 154]] as [string, number][]) near(by(n).mockRecent, comp, n + " 모의 환산");
  // 그룹0 안전선 = (90+110+130)/3 = 110, 그룹1 = 160(1회만, 3회는 빈 칸), 그룹2·3 없음
  const g0 = by("가학생").adm[0];
  near(g0.cut, 110, "그룹0 안전선"); near(g0.m, 90, "가 차이"); eq(g0.pv, "안전"); eq(g0.rounds, [1, 2, 3]);
  eq(by("가학생").adm[1].rounds, [1], "빈 칸인 회차는 그 그룹에서 빠짐");
  eq([by("가학생").adm[2].cut, by("가학생").adm[2].pv], [null, null]);
  near(by("나학생").adm[0].m, -10, "나 차이"); eq(by("나학생").adm[0].pv, "근접", "−10 은 근접(경계)");
  near(by("나학생").adm[1].m, -60, "나 그룹1"); eq(by("나학생").adm[1].pv, "도전");
  near(by("다학생").adm[1].m, -6, "다 그룹1"); eq(by("다학생").adm[1].pv, "근접");
  // 1지망 판단: 지망 학교의 그룹 칸
  eq([by("가학생").h1.gname, by("가학생").h1.pv, by("나학생").h1.pv, by("다학생").h1.pv], ["서울·경기·한과영", "안전", "근접", "근접"]);
  // 우리 판단: 안전인 첫 그룹, 없으면 차이가 가장 큰 그룹
  eq([by("가학생").rec.gname, by("가학생").rec.pv], ["서울·경기·한과영", "안전"]);
  eq([by("나학생").rec.gname, by("나학생").rec.pv], ["서울·경기·한과영", "근접"]);
  eq((await W(onlyClass, "evalClass", { term_id: I.term, class_id: I.A })).status, 403);
  // 반 번호 없이(또는 글자로) 부르면 서버 오류(500)가 아니라 쉬운 말 400(품질 고치기 2차)
  for (const class_id of [undefined, "", "가"]) {
    const r = await W(viewer, "evalClass", { term_id: I.term, class_id });
    eq([r.status, r.json.error], [400, "반을 골라 주세요."], `class_id=${String(class_id)}`);
  }
  // 집중관리 반별 표에 1지망 판단
  const f = (await W(viewer, "focusData", { term_id: I.term, k: 1 })).json;
  const A = f.classes.find((c: J) => c.id === I.A);
  eq(A.focus.map((x: J) => [x.hope1, x.h1pv]), [["경기과학고", "근접"], ["인천과학예술영재학교", "근접"], ["서울과학고", "안전"]], "최종 낮은 순 + 1지망 판단");
}});

Deno.test({ name: "학생 리포트: 차수·성적표(평균·상위 %)·지원 가능·총평 저장", ...opts, fn: async () => {
  eq((await W(onlyClass, "reportData", { term_id: I.term, class_id: I.A })).status, 403);
  // 반 번호 없이(또는 글자로) 부르면 500 이 아니라 쉬운 말 400(evalClass 와 같음, PR #46 검수)
  for (const class_id of [undefined, "", "가"]) {
    const r = await W(viewer, "reportData", { term_id: I.term, class_id, k: 1 });
    eq([r.status, r.json.error], [400, "반을 골라 주세요."], `reportData class_id=${String(class_id)}`);
  }
  const d = (await W(viewer, "reportData", { term_id: I.term, class_id: I.A, k: 1 })).json;
  eq([d.wins.length, d.k, d.mockCount, d.reports.length], [1, 1, 3, 3]);
  eq(d.wins[0].upto, 3, "1차 = 모의 3회(3주차)까지");
  eq(d.schools.length, 8, "리포트 지원 가능 표의 학교 이름 줄용");
  const r = (n: string) => d.reports.find((x: J) => x.student_id === I[n]);
  const ga = r("가학생");
  eq([ga.rank, ga.n, ga.hope1, ga.hopeG], [1, 3, "서울과학고", [0, null]]);
  eq(ga.kpi.map((k: J) => k.l), ["실전특강 평가 환산 총점 (200)", "실전특강 평가 수학 (100)", "실전특강 평가 과학 (100 환산)", "최종 종합점수"]);
  near(ga.kpi[0].v, 200, "가 환산"); near(ga.kpi[0].c, (200 + 100 + 154) / 3, "반 평균 환산"); near(ga.kpi[1].v, 100, "가 수학");
  eq(ga.chart.rounds, [1, 2, 3]); eq(ga.chart.cut, [{ round: 1, value: 90 }, { round: 2, value: 110 }, { round: 3, value: 130 }], "1지망(그룹0) 안전선 선");
  eq(ga.summary.saved, false);
  eq(ga.summary.text.startsWith("가학생 학생은 리포트 1차 기간(실전특강 평가 1~3회차) 실전특강 평가 종합 평균 200.0점(200점 만점)으로 반 평균 151.3점보다 48.7점 높습니다. "), true, ga.summary.text);
  eq(ga.summary.text.includes("1지망(서울과학고)은 합격 안전선보다 90.0점 높아 '안전' 구간입니다."), true);
  eq(ga.care, null, "1차 리포트에는 사후관리 한 줄 없음");
  // 모의고사 성적표: 대수 원점수 40·20·30 → 평균 30, 상위 % = 석차 ÷ 3명 = 33.3, 100, 66.7(작을수록 잘함, 문서 61 1-5)
  eq(ga.mock.map((m: J) => [m.round, m.date]), [[1, "9/5"], [2, "9/19"], [3, "10/3"]]);
  const row = (n: string, label: string) => r(n).mock[0].rows.find((x: J) => x.label === label).c;
  eq([row("가학생", "대수").v, row("가학생", "대수").max, row("가학생", "대수").pct], [40, 40, 33.3]);
  eq([row("나학생", "대수").pct, row("다학생", "대수").pct, row("가학생", "대수").avg], [100, 66.7, 30]);
  eq([row("가학생", "수학 합계").v, row("가학생", "과학 합계").max, row("가학생", "총점").max, row("가학생", "총점").v], [40, 30, 70, 70]);
  near(ga.mock[0].conv.v, 200, "환산 총점"); eq(ga.mock[0].conv.pct, 33.3); near(ga.mock[0].conv.avg, (200 + 100 + 154) / 3, "환산 평균");
  eq(ga.adm.length, 4); eq(ga.rec, { gname: "서울·경기·한과영", pv: "안전" });
  eq(ga.plan.length >= 1 && ga.plan.every((p: J) => p.t && p.a && p.h && p.goal), true, "실행 계획");
  // 과목 종합(모의 %가 m 일 때) = (출결·교재·태도 100×5×3 + 적극성 0×5 + 모의 m×50) / 가중치 합 70 = (1500 + 50m) / 70
  const tot = (m: number) => (1500 + 50 * m) / 70;
  eq(ga.bars.map((b: J) => b.name), ["대수", "물리"]);
  near(ga.bars[0].v, tot(100), "가 대수 종합"); near(ga.bars[0].avg, (tot(100) + tot(50) + tot(75)) / 3, "대수 반 평균");
  near(ga.bars[1].avg, (tot(100) + tot(50) + tot(80)) / 3, "물리 반 평균");
  // 총평: 입력 권한만 저장, 빈 문안이면 자동 문안으로
  const save = (token: string, body: string) => W(token, "reportTextSave", { term_id: I.term, student_id: I["가학생"], k: 1, body });
  eq((await save(viewer, "고친 총평")).status, 403);
  eq((await save(tch, "고친 총평")).json.saved, true);
  const g2 = (await W(viewer, "reportData", { term_id: I.term, class_id: I.A, k: 1 })).json.reports.find((x: J) => x.student_id === I["가학생"]);
  eq([g2.summary.text, g2.summary.saved, g2.summary.auto === ga.summary.auto], ["고친 총평", true, true]);
  // 3000자 넘으면 몰래 자르지 않고 거절, 저장돼 있던 총평은 그대로(검수 L-2). 3000자는 저장됨
  const over = await save(tch, "가".repeat(3001));
  eq(over.status, 400); eq(String(over.json.error).includes("3000자"), true, "알림 문구");
  eq((await W(viewer, "reportData", { term_id: I.term, class_id: I.A, k: 1 })).json.reports.find((x: J) => x.student_id === I["가학생"]).summary.text, "고친 총평", "거절 때 저장본 유지");
  eq((await save(tch, "가".repeat(3000))).json.saved, true);
  eq((await save(tch, "")).json.saved, false);
  eq((await W(viewer, "reportData", { term_id: I.term, class_id: I.A, k: 1 })).json.reports.find((x: J) => x.student_id === I["가학생"]).summary.saved, false, "자동 문안으로 돌아감");
  eq((await W(tch, "reportTextSave", { term_id: I.term, student_id: I["가학생"], k: 10, body: "x" })).status, 400);
  eq((await W(tch, "reportData", { term_id: I.term, class_id: 999999, k: 1 })).status, 400);
}});

Deno.test({ name: "차수: 모의 3회 미만이면 없음, 6회면 2차에 지난 기간 사후관리 한 줄", ...opts, fn: async () => {
  await W(owner, "classSetup", { kind: "term", course_id: I.course, name: "2차", starts_on: "2027-01-01", ends_on: "2027-06-30" });
  const t2 = (await W(owner, "classMeta")).json.terms.find((t: J) => t.name === "2차").id;
  const e = (await W(viewer, "reportData", { term_id: t2, class_id: I.A })).json;
  eq([e.wins, e.reports, e.mockCount], [[], [], 0], "모의 회차가 없으면 차수 없음");
  eq((await W(viewer, "mockSheet", { term_id: t2 })).json.rounds, []);
  // 토요일 6주를 모두 모의로: 모의 3회째 1/16, 6회째 2/6 → 1차 기간 = 1/16 ~ 2/6 전
  const sats = ["2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30", "2027-02-06"];
  for (const [i, d] of sats.entries()) {
    const sat = (await W(owner, "sessionSave", { term_id: t2, on_date: d, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, mock: true, cells: [{ class_id: I.A, subject_id: I.mathSub, staff_id: I.sMath }] })).json;
    const d2 = new Date(Date.parse(d + "T00:00:00Z") + 86400e3).toISOString().slice(0, 10);
    const sun = (await W(owner, "sessionSave", { term_id: t2, on_date: d2, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, mock: true, cells: [{ class_id: I.A, subject_id: I.sciSub, staff_id: I.sSci }] })).json;
    await W(tch, "recordSave", { session_id: sat.sessions.find((x: J) => x.on_date === d).id, class_id: I.A, student_id: I["가학생"], field: "mock", value: 30 + i });
    await W(tch, "recordSave", { session_id: sun.sessions.find((x: J) => x.on_date === d2).id, class_id: I.A, student_id: I["가학생"], field: "mock", value: 20 });
  }
  const fu = (on_date: string, kind: string) => W(tch, "followupSave", { term_id: t2, student_id: I["가학생"], subject_id: I.mathSub, staff_id: I.sMath, on_date, kind, body: "기록" });
  for (const [d, k] of [["2027-01-20", "보충수업"], ["2027-01-25", "보충수업"], ["2027-01-30", "학부모 상담"], ["2027-02-10", "학생 상담"], ["2027-01-10", "기타"]]) eq((await fu(d, k)).status, 200);
  const d = (await W(viewer, "reportData", { term_id: t2, class_id: I.A, k: 2 })).json;
  eq([d.wins.map((w: J) => [w.k, w.label]), d.k, d.mockCount], [[[1, "1/16 ~ 2/6"], [2, "2/6 ~ 6/30"]], 2, 6]);
  const ga = d.reports.find((x: J) => x.student_id === I["가학생"]);
  eq(ga.care, "지난 리포트 이후(1/16 ~ 2/6) 학원에서 보충수업 2회, 학부모 상담 1회를 진행했습니다.", "1차 기간 안의 기록만(2/10·1/10 제외)");
  eq(ga.chart.rounds, [1, 2, 3, 4, 5, 6]);
  eq(ga.summary.text.startsWith("가학생 학생은 리포트 2차 기간(실전특강 평가 4~6회차)"), true);
  const d1 = (await W(viewer, "reportData", { term_id: t2, class_id: I.A, k: 1 })).json;
  eq(d1.reports.find((x: J) => x.student_id === I["가학생"]).care, null);
}});

Deno.test({ name: "모의고사 성적표: 회차·반 거르기, 석차", ...opts, fn: async () => {
  eq((await W(onlyClass, "mockSheet", { term_id: I.term })).status, 403);
  const d = (await W(viewer, "mockSheet", { term_id: I.term, round: 2 })).json;
  eq([d.round, d.rounds.map((x: J) => [x.round, x.has]), d.cnt, d.mx, d.sx], [2, [[1, true], [2, true], [3, true]], 3, 40, 30]);
  eq(d.convMax, { m: 120, s: 80 }, "환산 만점은 수학:과학 비율(60:40)에서 계산");
  eq(d.rows.map((x: J) => [x.rank, x.pconv]), [[1, 33.3], [2, 66.7], [3, 100]], "환산 총점 높은 순, 상위 % = 석차 ÷ 3");
  near(d.avg.conv, (200 + 154 + 100) / 3, "평균");
  eq(d.rows[0].v[I.mathSub], 40);
  eq((await W(viewer, "mockSheet", { term_id: I.term })).json.round, 3, "기본 = 원점수가 있는 마지막 회차");
  eq((await W(viewer, "mockSheet", { term_id: I.term, round: 1, class_id: 999999 })).json.rows, [], "다른 반");
}});

Deno.test({ name: "엑셀 백업 자료: 시트 6개, 연락처 없음, 권한(관리만)", ...opts, fn: async () => {
  // 결정 4(2026-11-29): 성적·실전특강 관리 권한만 받는다. 보기·입력 권한과 다른 구역 권한은 거절
  eq((await W(onlyClass, "weeklyBackup", { term_id: I.term })).status, 403, "수업 구역만");
  const vb = await W(viewer, "weeklyBackup", { term_id: I.term });
  eq(vb.status, 403, "보기 권한"); eq(vb.json.sheets, undefined, "거절 때 자료 없음");
  const eb = await W(tch, "weeklyBackup", { term_id: I.term });
  eq(eb.status, 403, "입력 권한"); eq(eb.json.sheets, undefined, "거절 때 자료 없음");
  eq((await W(mgr, "weeklyBackup", { term_id: I.term })).status, 200, "관리 권한");
  eq((await W(owner, "weeklyBackup", { term_id: I.term })).status, 200, "원장");
  // 연락처를 넣어 두고도 백업에는 안 나오는지
  const row = (await W(owner, "studentSave", { id: I["가학생"], name: "가학생", parent_phone: "010-1111-2222", student_phone: "010-3333-4444" })).json;
  void row;
  const d = (await W(mgr, "weeklyBackup", { term_id: I.term })).json;
  eq(d.sheets.map((s: J) => s.name), ["학생", "성적기록", "실전특강 평가", "사후관리", "커트라인", "실전특강 평가 만점"]);
  const sh = (n: string) => d.sheets.find((s: J) => s.name === n).rows;
  eq(sh("학생")[0], ["이름", "반", "센터", "학교", "입학연도", "1지망", "2지망", "비고"]);
  eq(sh("학생").length, 4);
  eq(JSON.stringify(d).includes("010-1111-2222") || JSON.stringify(d).includes("010-3333-4444"), false, "연락처는 백업에 넣지 않음");
  eq(sh("학생").find((r: J) => r[0] === "나학생").slice(5), ["경기과학고", "인천과학예술영재학교", ""]);
  eq(sh("성적기록").length, 1 + 18, "회차 3 × 학생 3 × 과목 2");
  // 칸을 전부 지워 값이 하나도 없는 기록 줄은 백업에 넣지 않는다(출석으로 둔갑 방지)
  const c1 = { session_id: I.sess[0].math, class_id: I.A, student_id: I["가학생"] };
  await W(tch, "recordSave", { ...c1, field: "mock", value: "" });
  const d2 = (await W(mgr, "weeklyBackup", { term_id: I.term })).json;
  eq(d2.sheets.find((s: J) => s.name === "성적기록").rows.length, 1 + 17, "값이 하나도 없는 줄은 뺌");
  await W(tch, "recordSave", { ...c1, field: "mock", value: 40 });
  await W(tch, "recordSave", { ...c1, field: "beh", value: 0 });
  await W(tch, "recordSave", { ...c1, field: "nt", value: 0 });
  const c2 = { session_id: I.sess[0].math, class_id: I.A, student_id: I["나학생"] };
  await W(tch, "recordSave", { ...c2, field: "beh", value: 1 }); // 태도 지적은 한 주 한 과목 1회까지(D3, 0038)
  const rec3 = (await W(mgr, "weeklyBackup", { term_id: I.term })).json.sheets.find((s: J) => s.name === "성적기록").rows;
  const rowOf = (n: string) => rec3.find((r: J) => r[0] === "1주 (실전특강 평가)" && r[3] === n && r[4] === "대수");
  eq(rowOf("가학생").slice(7, 9), ["", ""], "0 은 빈칸(원본과 같음)");
  eq(rowOf("나학생")[7], 1, "1 이상은 숫자");
  eq(sh("성적기록")[0].slice(0, 5), ["주차", "날짜", "반", "학생", "과목"]);
  eq(sh("성적기록")[1].slice(0, 6), ["1주 (실전특강 평가)", "2026-09-05", "A반", "가학생", "대수", "출석"]);
  eq(sh("실전특강 평가")[0].slice(0, 5), ["회차", "반", "학생", "대수", "물리"]);
  eq(sh("실전특강 평가").length, 1 + 9, "3회 × 3명");
  eq(sh("실전특강 평가")[1].slice(0, 5), ["1회", "A반", "가학생", 40, 30]);
  eq(sh("커트라인")[0], ["회차", "서울·경기·한과영", "인천·대구", "대전·세종", "광주"]);
  eq(sh("커트라인")[1], ["1회", 90, 160, "", ""]); eq(sh("커트라인")[3], ["3회", 130, "", "", ""]);
  eq(sh("실전특강 평가 만점")[1], ["1회", 40, 30]);
  eq(d.term, "1차");
}});

Deno.test({ name: "문서 61: '정수'처럼 어떤 회차에만 있는 과목 — 없는 회차도 합·환산이 비지 않음, 석차는 그 회차를 본 학생 모두(반을 골라도 같음)", ...opts, fn: async () => {
  await W(owner, "classSetup", { kind: "subject", course_id: I.course, name: "정수", category: "수학" });
  await W(owner, "classSetup", { kind: "class", course_id: I.course, name: "B반" });
  await W(owner, "classSetup", { kind: "term", course_id: I.course, name: "3차", starts_on: "2027-07-01", ends_on: "2027-12-31" });
  const m = (await W(owner, "classMeta")).json;
  const t3 = m.terms.find((t: J) => t.name === "3차").id, B = m.classes.find((c: J) => c.name === "B반").id, num = m.subjects.find((x: J) => x.name === "정수").id;
  const ra = (await W(owner, "studentSave", { name: "라학생" })).json.id;
  await W(owner, "rosterAdd", { course_id: I.course, student_ids: [ra] });
  const rr = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === ra);
  eq((await W(owner, "rosterSave", { course_id: I.course, student_id: ra, ver: rr.ver, class_id: B })).status, 200);
  Object.assign(I, { t3, B, num, ra });
  const mk = async (d: string, t: string, sub: number, wk: string) => {
    const r = (await W(owner, "sessionSave", { term_id: t3, on_date: d, start_t: t, end_t: "23:00", week_label: wk, mock: true, cells: [{ class_id: I.A, subject_id: sub }, { class_id: B, subject_id: sub }] })).json;
    return r.sessions.find((x: J) => x.on_date === d && x.start_t.startsWith(t)).id as number;
  };
  // 1회 = 대수·정수(토)·물리(일), 2회 = 대수(토)·물리(일) — 정수 없음
  const w1 = { alg: await mk("2027-07-03", "10:00", I.mathSub, "1주"), num: await mk("2027-07-03", "13:00", num, "1주"), phy: await mk("2027-07-04", "10:00", I.sciSub, "1주") };
  const w2 = { alg: await mk("2027-07-10", "10:00", I.mathSub, "2주"), phy: await mk("2027-07-11", "10:00", I.sciSub, "2주") };
  eq((await W(mgr, "mockMaxSave", { term_id: t3, session_id: w1.num, subject_id: num, max_score: 20 })).status, 200);
  const put = async (sess: number, sid: string, cls: number, v: number) => eq((await W(tch, "recordSave", { session_id: sess, class_id: cls, student_id: sid, field: "mock", value: v })).status, 200);
  const who: [string, number, number[]][] = [[I["가학생"], I.A, [40, 20, 30, 40, 30]], [I["나학생"], I.A, [20, 10, 15, 20, 15]], [ra, B, [30, 15, 24, 30, 24]]];
  for (const [sid, cls, v] of who) { await put(w1.alg, sid, cls, v[0]); await put(w1.num, sid, cls, v[1]); await put(w1.phy, sid, cls, v[2]); await put(w2.alg, sid, cls, v[3]); await put(w2.phy, sid, cls, v[4]); }
  const r1 = (await W(viewer, "mockSheet", { term_id: t3, round: 1 })).json;
  eq([r1.subjects.map((x: J) => x.name), r1.mx, r1.sx], [["대수", "물리", "정수"], 60, 30], "1회: 정수 있음 → 수학 만점 40 + 20(과목 순서 = 과정의 과목 순서)");
  const r2 = (await W(viewer, "mockSheet", { term_id: t3, round: 2 })).json;
  eq([r2.subjects.map((x: J) => x.name), r2.mx, r2.sx, r2.cnt], [["대수", "물리"], 40, 30, 3], "2회: 정수 없음 → 정수 열·만점을 빼고 계산(전에는 합이 비고 0명)");
  const by = (d: J, sid: string) => d.rows.find((x: J) => x.student_id === sid);
  eq([by(r2, I["가학생"]).ms, by(r2, I["가학생"]).tot, Math.round(by(r2, I["가학생"]).conv * 1e6) / 1e6], [40, 70, 200]);
  eq(r2.rows.map((x: J) => [x.rank, Math.round(x.conv * 1e6) / 1e6]), [[1, 200], [2, 154], [3, 100]], "환산: 라 = 30/40×120 + 24/30×80 = 154");
  const a2 = (await W(viewer, "mockSheet", { term_id: t3, round: 2, class_id: I.A })).json;
  eq([a2.rows.map((x: J) => [x.student_id === I["가학생"] ? "가" : "나", x.rank, x.pconv]), a2.cnt], [[["가", 1, by(r2, I["가학생"]).pconv], ["나", 3, by(r2, I["나학생"]).pconv]], 3], "A반만 골라도 석차·상위 %·응시자 수는 그 회차를 본 학생 모두(B반 라 포함)");
  const ev = (await W(viewer, "evalClass", { term_id: t3, class_id: I.A })).json;
  eq(ev.rows.find((x: J) => x.student_id === I["가학생"]).trend.map((t: J) => [t.round, Math.round(t.comp * 1e6) / 1e6]), [[1, 200], [2, 200]], "평가 대시보드 종합도 정수 없는 회차가 빠지지 않음");
}});

Deno.test({ name: "문서 61 1-3 반마다 과목(원장님 2026-12-06): A반만 정수를 본 3회 — B반 학생도 합계·환산·석차가 나옴, 석차는 모두 함께 환산 점수로", ...opts, fn: async () => {
  const { t3, B, num, ra } = I;
  const mk = async (d: string, t: string, sub: number, cls: number[]) => {
    const r = (await W(owner, "sessionSave", { term_id: t3, on_date: d, start_t: t, end_t: "23:00", week_label: "3주", mock: true, cells: cls.map((k) => ({ class_id: k, subject_id: sub })) })).json;
    return r.sessions.find((x: J) => x.on_date === d && x.start_t.startsWith(t)).id as number;
  };
  // 3회 = 대수(두 반)·정수(A반만)·물리(두 반)
  const w3 = { alg: await mk("2027-07-17", "10:00", I.mathSub, [I.A, B]), num: await mk("2027-07-17", "13:00", num, [I.A]), phy: await mk("2027-07-18", "10:00", I.sciSub, [I.A, B]) };
  eq((await W(mgr, "mockMaxSave", { term_id: t3, session_id: w3.num, subject_id: num, max_score: 20 })).status, 200);
  const put = async (sess: number, sid: string, cls: number, v: number) => eq((await W(tch, "recordSave", { session_id: sess, class_id: cls, student_id: sid, field: "mock", value: v })).status, 200);
  for (const [sid, v] of [[I["가학생"], [36, 16, 27]], [I["나학생"], [24, 12, 18]]] as [string, number[]][]) { await put(w3.alg, sid, I.A, v[0]); await put(w3.num, sid, I.A, v[1]); await put(w3.phy, sid, I.A, v[2]); }
  await put(w3.alg, ra, B, 32); await put(w3.phy, ra, B, 21);
  const r3 = (await W(viewer, "mockSheet", { term_id: t3, round: 3 })).json;
  const by = (sid: string) => r3.rows.find((x: J) => x.student_id === sid);
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  eq([r3.mixed, r3.groups], [{ m: true, s: false }, [{ class_name: "A반", subjects: ["대수", "물리", "정수"], mx: 60, sx: 30, hasM: true, hasS: true }, { class_name: "B반", subjects: ["대수", "물리"], mx: 40, sx: 30, hasM: true, hasS: true }]], "반마다 과목이 다른 회차 — 화면이 한 줄로 알림");
  eq([by(ra).ms, by(ra).mx, by(ra).tot, r6(by(ra).conv)], [32, 40, 53, 152], "B반 라: 대수만으로 수학 32/40 → 환산 96 + 56 = 152(전에는 빈칸)");
  eq([by(I["가학생"]).ms, by(I["가학생"]).mx, r6(by(I["가학생"]).conv), r6(by(I["나학생"]).conv)], [52, 60, 176, 120], "A반: 대수+정수 52/60 → 104 + 72 = 176, 나 = 72 + 48 = 120");
  eq([r3.cnt, r3.rows.map((x: J) => [x.rank, r6(x.conv)])], [3, [[1, 176], [2, 152], [3, 120]]], "석차는 세 명 모두 함께, 환산 점수로");
  eq([by(I["가학생"]).pms, by(ra).pms, by(I["나학생"]).pms, by(ra).pss], [33.3, 66.7, 100, 66.7], "수학 합계 상위 %는 만점 대비 백분율(86.7·80·60)로");
  eq([r3.avg.ms, r3.avg.tot, r3.avg.ss], [null, null, 22], "만점이 다른 수학 합계·총점 평균은 비움");
  const b3 = (await W(viewer, "mockSheet", { term_id: t3, round: 3, class_id: B })).json;
  eq([b3.rows.map((x: J) => [x.rank, x.pconv]), b3.cnt], [[[2, by(ra).pconv]], 3], "B반만 골라도 석차·인원은 모두 기준");
  // 모든 반이 같은 과목을 본 2회는 전과 같음(위 시험 값 그대로) + 알림 없음
  const r2 = (await W(viewer, "mockSheet", { term_id: t3, round: 2 })).json;
  eq([r2.mixed, r2.groups, r2.rows.map((x: J) => [x.rank, r6(x.conv), x.mx])], [{ m: false, s: false }, [], [[1, 200, 40], [2, 154, 40], [3, 100, 40]]]);
  // 학생 리포트 성적표: 3회 라의 수학 합계 만점 40
  const rp = (await W(viewer, "reportData", { term_id: t3, class_id: B, k: 1 })).json.reports.find((x: J) => x.student_id === ra);
  const t3r = rp.mock.find((x: J) => x.round === 3);
  const row = (l: string) => t3r.rows.find((x: J) => x.label === l).c;
  eq([row("수학 합계").v, row("수학 합계").max, row("수학 합계").pct, row("총점").max, row("정수").v], [32, 40, 66.7, 70, null], "리포트도 자기 반 만점(정수 줄은 1회에 B반도 봐서 남음, 3회 칸은 빈칸)");
  // 엑셀 백업에도 라의 3회 합계
  const bk = (await W(mgr, "weeklyBackup", { term_id: t3 })).json.sheets.find((x: J) => x.name === "실전특강 평가");
  const line = bk.rows.find((x: unknown[]) => x[0] === "3회" && x[1] === "B반");
  eq(line.slice(-6, -3), [32, 21, 53]);
}});
Deno.test({ name: "검수 M-1·M-2: 결시·반 옮김·만점 없는 과목 — 평가 대시보드와 성적표가 같은 학생·같은 회차에 같은 숫자", ...opts, fn: async () => {
  const { t3, B, num, ra } = I;
  const newStu = async (name: string, cls: number) => {
    const id = (await W(owner, "studentSave", { name })).json.id as string;
    await W(owner, "rosterAdd", { course_id: I.course, student_ids: [id] });
    const r = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === id);
    eq((await W(owner, "rosterSave", { course_id: I.course, student_id: id, ver: r.ver, class_id: cls })).status, 200);
    return id;
  };
  const ba = await newStu("바학생", I.A), ma = await newStu("마학생", B);
  I.ba = ba; I.ma = ma;
  const mk = async (d: string, t: string, sub: number, cls: number[], wk: string) => {
    const r = (await W(owner, "sessionSave", { term_id: t3, on_date: d, start_t: t, end_t: "23:00", week_label: wk, mock: true, cells: cls.map((k) => ({ class_id: k, subject_id: sub })) })).json;
    return r.sessions.find((x: J) => x.on_date === d && x.start_t.startsWith(t)).id as number;
  };
  const put = async (sess: number, sid: string, cls: number, v: number | null) => { if (v != null) eq((await W(tch, "recordSave", { session_id: sess, class_id: cls, student_id: sid, field: "mock", value: v })).status, 200); };
  // 4회 = 대수(두 반)·정수(A반만)·물리(두 반). 바(A반)는 정수 결시, 마는 B반으로 본 뒤 A반으로 옮김
  const w4 = { alg: await mk("2027-07-24", "10:00", I.mathSub, [I.A, B], "4주"), num: await mk("2027-07-24", "13:00", num, [I.A], "4주"), phy: await mk("2027-07-25", "10:00", I.sciSub, [I.A, B], "4주") };
  eq((await W(mgr, "mockMaxSave", { term_id: t3, session_id: w4.num, subject_id: num, max_score: 20 })).status, 200);
  const r4: [string, number, (number | null)[]][] = [[I["가학생"], I.A, [38, 18, 28]], [I["나학생"], I.A, [22, 11, 16]], [ba, I.A, [30, null, 25]], [ra, B, [33, null, 22]], [ma, B, [28, null, 20]]];
  for (const [sid, cls, v] of r4) { await put(w4.alg, sid, cls, v[0]); await put(w4.num, sid, cls, v[1]); await put(w4.phy, sid, cls, v[2]); }
  eq((await W(tch, "recordSave", { session_id: w4.num, class_id: I.A, student_id: ba, field: "att", value: "결석" })).status, 200); // 바는 정수 시험 결석(출결) → '안 봄'
  const rr = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === ma);
  eq((await W(owner, "rosterSave", { course_id: I.course, student_id: ma, ver: rr.ver, class_id: I.A })).status, 200);
  // 5회 = 대수(두 반)·기하(A반만, 만점 없음)·물리(두 반)
  await W(owner, "classSetup", { kind: "subject", course_id: I.course, name: "기하", category: "수학" });
  const geo = (await W(owner, "classMeta")).json.subjects.find((x: J) => x.name === "기하").id;
  const w5 = { alg: await mk("2027-07-31", "10:00", I.mathSub, [I.A, B], "5주"), geo: await mk("2027-07-31", "13:00", geo, [I.A], "5주"), phy: await mk("2027-08-01", "10:00", I.sciSub, [I.A, B], "5주") };
  const r5: [string, number, (number | null)[]][] = [[I["가학생"], I.A, [35, 10, 25]], [I["나학생"], I.A, [20, 8, 15]], [ba, I.A, [25, 9, 20]], [ma, I.A, [30, 12, 24]], [ra, B, [31, null, 23]]];
  for (const [sid, cls, v] of r5) { await put(w5.alg, sid, cls, v[0]); await put(w5.geo, sid, cls, v[1]); await put(w5.phy, sid, cls, v[2]); }
  const sheet = async (round: number) => (await W(viewer, "mockSheet", { term_id: t3, round })).json;
  const s4 = await sheet(4), s5 = await sheet(5);
  const conv = (d: J, sid: string) => d.rows.find((x: J) => x.student_id === sid)?.conv ?? null;
  const r6 = (v: number | null) => v == null ? v : Math.round(v * 1e6) / 1e6;
  eq(r6(conv(s4, ma)), r6(28 / 40 * 100 * 1.2 + 20 / 30 * 100 * 0.8), "M-1: 마는 4회를 B반으로 봄 → 지금 A반이어도 B반 과목(대수·물리)으로 합계·환산");
  eq(s4.rows.find((x: J) => x.student_id === ma).class_name, "A반", "표의 반 이름은 지금 반");
  const b4 = s4.rows.find((x: J) => x.student_id === ba);
  eq([b4.ms, b4.mx, b4.tot, b4.tx, r6(b4.conv), b4.miss, b4.part], [30, 40, 55, 70, r6(30 / 40 * 100 * 1.2 + 25 / 30 * 100 * 0.8), ["정수"], { m: true, s: false }], "바는 A반이 본 정수를 결시 → 본 과목(대수·물리)만으로 합계·환산·석차, '일부 과목'(원장님 2026-12-06)");
  eq(b4.rank != null && s4.cnt === 5, true, "결시생도 석차·인원에 들어감");
  eq([conv(s5, I["가학생"]), conv(s5, ma), r6(conv(s5, ra))], [null, null, r6(31 / 40 * 100 * 1.2 + 23 / 30 * 100 * 0.8)], "5회: A반은 만점 없는 기하 때문에 환산 없음, B반은 그대로");
  // 두 화면 값이 같음: 모든 반·모든 학생·1~5회
  const all = await Promise.all([1, 2, 3, 4, 5].map(sheet));
  let n = 0, hit = 0;
  for (const k of [I.A, B]) {
    const ev = (await W(viewer, "evalClass", { term_id: t3, class_id: k })).json;
    for (const row of ev.rows) for (const [i, sh] of all.entries()) {
      const t = row.trend.find((x: J) => x.round === i + 1);
      eq(t ? t.comp : null, conv(sh, row.student_id), `평가 대시보드 ${row.name} ${i + 1}회 = 성적표`);
      n++; if (t) hit++;
    }
  }
  eq([n, hit], [30, 15], "6명(A반 가·나·다·바·마, B반 라) × 5회, 값이 있는 칸 15 = 1~3회 9(가·나·라) + 4회 5(가·나·라·마·바) + 5회 1(라). 빈칸 15 = 이 학기 기록 없는 다 5, 바·마 1~3회 6, A반 5회 만점 없음 4");
  // 리포트 흐름(학생 리포트 KPI·차트)도 같은 추이
  const rp = (await W(viewer, "reportData", { term_id: t3, class_id: I.A, k: 1 })).json.reports.find((x: J) => x.student_id === I["가학생"]);
  eq(rp.chart.me.map((x: J) => [x.round, x.comp]), [1, 2, 3].map((m) => [m, conv(all[m - 1], I["가학생"])]));
}});
Deno.test({ name: "문서 61 1-3-3 본 과목만(원장님 2026-12-06): 6회 수학 전부 결시·과학 전부 결시·반마다 과목 다름 + 결시·전 과목 결시 — 성적표·평가 대시보드·리포트·엑셀 백업이 같은 값", ...opts, fn: async () => {
  const { t3, B, num, ra, ba, ma } = I;
  const mk = async (d: string, t: string, sub: number, cls: number[]) => {
    const r = (await W(owner, "sessionSave", { term_id: t3, on_date: d, start_t: t, end_t: "23:00", week_label: "6주", mock: true, cells: cls.map((k) => ({ class_id: k, subject_id: sub })) })).json;
    return r.sessions.find((x: J) => x.on_date === d && x.start_t.startsWith(t)).id as number;
  };
  // 6회 = 대수(두 반)·정수(A반만, 만점 20)·물리(두 반). 가 다 봄 · 나 수학 전부 결시 · 마(지금 A반) 정수·물리 결시 · 라(B반) 물리 결시 · 바 전 과목 결시
  const w6 = { alg: await mk("2027-08-07", "10:00", I.mathSub, [I.A, B]), num: await mk("2027-08-07", "13:00", num, [I.A]), phy: await mk("2027-08-08", "10:00", I.sciSub, [I.A, B]) };
  eq((await W(mgr, "mockMaxSave", { term_id: t3, session_id: w6.num, subject_id: num, max_score: 20 })).status, 200);
  const put = async (sess: number, sid: string, cls: number, v: number | null) => { if (v != null) eq((await W(tch, "recordSave", { session_id: sess, class_id: cls, student_id: sid, field: "mock", value: v })).status, 200); };
  const r6x: [string, number, (number | null)[]][] = [[I["가학생"], I.A, [36, 16, 27]], [I["나학생"], I.A, [null, null, 21]], [ma, I.A, [30, null, null]], [ra, B, [29, null, null]]];
  const off = async (sess: number, sid: string, cls: number) => eq((await W(tch, "recordSave", { session_id: sess, class_id: cls, student_id: sid, field: "att", value: "결석" })).status, 200);
  for (const [sid, cls, v] of r6x) for (const [j, sess] of [w6.alg, w6.num, w6.phy].entries()) {
    if (v[j] != null) await put(sess, sid, cls, v[j]);
    else if (!(cls === B && j === 1)) await off(sess, sid, cls); // 빈칸은 출결 '결석'(B반은 정수 수업이 없음)
  }
  for (const sess of [w6.alg, w6.num, w6.phy]) await off(sess, ba, I.A); // 바: 세 과목 모두 결석
  // B반 학생이 라 하나뿐이고 라가 물리를 결석해도, 결석 표시가 B반이 물리를 본 근거가 된다(반 과목 = 점수 또는 결석 표시가 있는 과목) → 라는 일부 과목, 대수 72.5% × 2 = 145
  const r6 = (v: number | null) => v == null ? v : Math.round(v * 1e6) / 1e6;
  const lone = (await W(viewer, "mockSheet", { term_id: t3, round: 6 })).json.rows.find((x: J) => x.student_id === ra);
  eq([lone.ms, lone.tot, r6(lone.conv), lone.miss], [29, 29, 145, ["물리"]], "반 전체가 결석한 과목도 '안 봄'(결석 표시 기준)");
  const sa = (await W(owner, "studentSave", { name: "사학생" })).json.id as string;
  await W(owner, "rosterAdd", { course_id: I.course, student_ids: [sa] });
  const sr = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === sa);
  eq((await W(owner, "rosterSave", { course_id: I.course, student_id: sa, ver: sr.ver, class_id: B })).status, 200);
  // 입력 도중(검수 M-1): 사의 대수만 넣고 물리는 아직(결석 아님) → '입력 전': 합계·환산·석차 없음, 다른 학생 등수에서도 빠짐, '입력 전' 목록
  await put(w6.alg, sa, B, 33);
  const mid = (await W(viewer, "mockSheet", { term_id: t3, round: 6 })).json, ms = mid.rows.find((x: J) => x.student_id === sa);
  eq([ms.ms, ms.ss, ms.tot, ms.conv, ms.rank, ms.wait, ms.wait_ids, ms.miss], [33, null, null, null, null, ["물리"], [I.sciSub], null], "사: 물리 입력 전");
  eq([mid.cnt, mid.waiting.map((x: J) => [x.name, x.subjects, x.row])], [4, [["다학생", ["대수", "물리", "정수"], false], ["사학생", ["물리"], true]]], "입력 전 2명: 점수가 하나도 없는 다(줄 없음)와 사. 바(모두 결석)는 아님, 석차 인원 4");
  eq(mid.rows.find((x: J) => x.student_id === ra).rank, 3, "라의 등수는 입력 전 학생을 빼고(가·마·라·나)");
  await put(w6.phy, sa, B, 24);
  const s6 = (await W(viewer, "mockSheet", { term_id: t3, round: 6 })).json;
  eq(s6.waiting.map((x: J) => x.name), ["다학생"], "사의 물리를 채우면 입력 전에서 빠짐");
  const by = (sid: string) => s6.rows.find((x: J) => x.student_id === sid);
  const g = (sid: string) => { const o = by(sid); return [o.ms, o.ss, o.tot, o.tx, r6(o.conv), o.rank, o.miss]; };
  eq(g(I["가학생"]), [52, 27, 79, 90, 176, 1, null], "다 봄: 104 + 72 = 176(전과 같은 식)");
  eq(g(sa), [33, 24, 57, 70, 163, 2, null], "사(B반) 다 봄: 82.5% × 1.2 = 99 + 80% × 0.8 = 64 → 163");
  eq(g(ma), [30, null, 30, 40, 150, 3, ["물리", "정수"]], "마: 정수·물리 결시 → 대수 30/40 = 75% × 2 = 150");
  eq(g(ra), [29, null, 29, 40, 145, 4, ["물리"]], "라(B반, 정수 없는 반): 물리 결시 → 대수 72.5% × 2 = 145");
  eq(g(I["나학생"]), [null, 21, 21, 30, 140, 5, ["대수", "정수"]], "나: 수학 전부 결시 → 물리 70% × 2 = 140");
  eq([by(ba), s6.cnt], [undefined, 5], "바: 전 과목 결시 → 성적표 줄 없음, 인원 5");
  eq([by(I["가학생"]).pms, by(sa).pms, by(ma).pms, by(ra).pms, by(I["나학생"]).pms], [25, 50, 75, 100, null], "수학 상위 %(반마다 과목 다름) = 백분율 86.7·82.5·75·72.5, 수학을 본 4명 중(나는 수학 없음)");
  eq([by(I["가학생"]).pss, by(sa).pss, by(I["나학생"]).pss, s6.avg.ss], [33.3, 66.7, 100, 24], "과학: 다 본 가·사·나끼리 원점수(나는 수학만 결시)");
  // 평가 대시보드(두 반)·리포트·엑셀 백업이 같은 값
  for (const k of [I.A, B]) {
    const ev = (await W(viewer, "evalClass", { term_id: t3, class_id: k })).json;
    for (const row of ev.rows) {
      const t = row.trend.find((x: J) => x.round === 6), o = by(row.student_id);
      eq(t ? t.comp : null, o ? o.conv : null, `평가 대시보드 ${row.name} 6회 = 성적표`);
    }
  }
  const evA = (await W(viewer, "evalClass", { term_id: t3, class_id: I.A })).json;
  const tn = evA.rows.find((x: J) => x.student_id === I["나학생"]).trend.find((x: J) => x.round === 6);
  eq([tn.math, r6(tn.sci), tn.part], [null, 70, ["대수", "정수"]], "수학을 통째로 안 본 회차는 대시보드 수학 백분율도 빈칸(평균에서 빠짐), '일부 과목' 표시용 과목 이름(검수 M-2)");
  eq(evA.rows.find((x: J) => x.student_id === I["나학생"]).mockPart, [6], "최근 3회 중 일부 과목 회차");
  eq(evA.rows.find((x: J) => x.student_id === I["가학생"]).mockPart, [], "다 본 학생은 없음");
  const rp = (await W(viewer, "reportData", { term_id: t3, class_id: I.A, k: 2 })).json.reports.find((x: J) => x.student_id === I["나학생"]);
  const m6 = rp.mock.find((x: J) => x.round === 6);
  eq([m6.miss, m6.conv.v, m6.rows.find((x: J) => x.label === "총점").c.max], [["대수", "정수"], by(I["나학생"]).conv, 30], "리포트 성적표: 6회 '일부 과목'(대수·정수), 총점 만점 30");
  const bk = (await W(mgr, "weeklyBackup", { term_id: t3 })).json.sheets.find((x: J) => x.name === "실전특강 평가");
  const line = bk.rows.find((x: unknown[]) => x[0] === "6회" && x[2] === "나학생");
  eq(line.slice(-6), ["", 21, 21, "", 56, 140], "엑셀 백업: 수학 합계 빈칸, 과학 21, 총점 21, 환산 과학 56, 환산 총점 140");
}});
Deno.test({ name: "정리", ...opts, fn: async () => { await jwks.shutdown(); } });
