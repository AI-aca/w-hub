// 커트라인·1지망·학생 리포트·모의고사 성적표·엑셀 백업 서버 시험 (로컬 Postgres :5433, db_reset 후)
// 숫자는 손으로 계산한 값: 시험 = 모의고사(원장님 확정 2026-12-19) 3회 — 모의고사 영역 꼴(과목 칸 대수 40점 · 물리 30점, 환산 비율 3 · 8/3 → 120 · 80)을
//   학기에 잇는다(termMockSave). 환산(200) = 수학%×120 + 과학%×80
//   가 = 대수 40·물리 30 → 100%·100% → 200   나 = 20·15 → 50%·50% → 100   다 = 30·24 → 75%·80% → 154
// 과목 종합(7절): 빈 항목 0점(안 본 테스트는 몫을 뺌), 모의 몫 = 회 환산 ÷ 2 의 평균(세 과목 같은 값). 시험 동작 자체의 시험은 class_exam_test.ts.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { SCHOOL_NAMES } from "../../supabase/functions/api/lib/weekly_admit.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { asReport } from "./as_report.ts";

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

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, onnotice: () => {} });
let mockNo = 0;
/** 가상 모의고사 한 회(모의고사 영역 꼴: 대수 40 한 문항 · 물리 30 한 문항)를 만들어 학기에 잇는다(관리 권한). 돌려줌 { id(학기 회차), aid, math, sci } — math·sci = 문항 번호 */
async function mkRound(term: number, on_date: string, no?: number): Promise<J> {
  const [{ id: aid }] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config)
    values ('weiz', 'mock', 2092, ${++mockNo}, ${`가상 모의 ${mockNo}`}, ${on_date}, ${sql.json({ conv: { math: "3", sci: "8/3" }, areas: { math: ["대수"], sci: ["물리"] } })}) returning id::int as id`;
  const [{ id: m }] = await sql`insert into assess.sections (assessment_id, key, name, sort) values (${aid}, 'math', '수학', 0) returning id::int as id`;
  const [{ id: c }] = await sql`insert into assess.sections (assessment_id, key, name, sort) values (${aid}, 'sci', '과학', 1) returning id::int as id`;
  const [{ id: math }] = await sql`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${aid}, ${m}, '1', '대수', 40, 0) returning id::int as id`;
  const [{ id: sci }] = await sql`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${aid}, ${c}, '1', '물리', 30, 1) returning id::int as id`;
  await sql`update class.courses set school_year = 2092 where id = (select course_id from class.terms where id = ${term})`; // 과정의 학년도가 맞아야 저절로 듦(0064)
  const r = await W(mgr, "termMockSave", { term_id: term, assessment_id: aid, ...(no ? { no } : {}) });
  eq(r.status, 200, JSON.stringify(r.json));
  return { id: r.json.id, aid, math, sci };
}
/** 모의고사 문항 점수 넣기(모의고사 영역 자료 — 시험 준비용으로 바로 넣음) */
async function score(_term: number, item: number, student_id: string, value: number) {
  const [{ aid, center }] = await sql`select i.assessment_id::int as aid, (select id::int from org.centers where workspace_id = 'weiz' order by id limit 1) as center from assess.items i where i.id = ${item}`;
  const [{ id: at }] = await sql`insert into assess.attempts (assessment_id, center_id, student_id) values (${aid}, ${center}, ${student_id})
    on conflict (assessment_id, student_id) where kind = 'mock' and student_id is not null do update set ver = assess.attempts.ver returning id::int as id`;
  await sql`insert into assess.item_scores (attempt_id, item_id, score) values (${at}, ${item}, ${value}) on conflict (attempt_id, item_id) do update set score = excluded.score`;
}

Deno.test({ name: "준비: 시험 3회(대수·물리 칸), 학생 3명, 시험 점수", ...opts, fn: async () => {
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
  I.rounds = [];
  for (const d of ["2026-09-05", "2026-09-19", "2026-10-03"]) I.rounds.push(await mkRound(I.term, d));
  const raw: Record<string, [number, number]> = { 가학생: [40, 30], 나학생: [20, 15], 다학생: [30, 24] };
  for (const n of Object.keys(raw)) {
    const s = (await W(owner, "studentSave", { name: n })).json;
    await W(owner, "rosterAdd", { course_id: I.course, student_ids: [s.id] });
    const r = (await W(owner, "rosterList", { course_id: I.course })).json.rows.find((x: J) => x.student_id === s.id);
    await W(owner, "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: I.A });
    I[n] = s.id;
    for (const x of I.rounds) { await score(I.term, x.math, s.id, raw[n][0]); await score(I.term, x.sci, s.id, raw[n][1]); }
  }
}});

Deno.test({ name: "(옛 입력 — 셈은 읽지 않음) 실전특강 커트라인 칸: 관리 권한만, 0~200, 회차·그룹 검사, 빈 칸 저장", ...opts, fn: async () => {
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
  // 커트라인 = 모의고사 커트라인 줄(assess.cutoffs, 총괄 결정 12-19). 학교마다 이름에 그 학교 글자가 든 줄 하나의 값(수학 + 과학, 둘 다 비면 total).
  //   1회: 서울·경기·한과영 90, 인천·대구·대전 160 / 2회: 서울·경기·한과영 110(total만) / 3회: 경기·한과영 130, '서울'이 두 줄 → 서울 = 커트라인 없음, 인천 150
  const cuts: [number, string, number | null, number | null, number | null][] = [
    [0, "서울, 경기, KSA", 60, 30, null], [0, "인천, 대구, 대전", 100, 60, null], [1, "서울, 경기, KSA", null, null, 110],
    [2, "서울, 경기, 한과영", 80, 50, null], [2, "서울, 인천", 90, 60, null]];
  for (const [i, [r, name, math, sci, total]] of cuts.entries()) await sql`insert into assess.cutoffs (assessment_id, name, math, sci, total, sort) values (${I.rounds[r].aid}, ${name}, ${math}, ${sci}, ${total}, ${i})`;
  const d = (await W(viewer, "evalClass", { term_id: I.term, class_id: I.A })).json;
  eq(d.groups, SCHOOL_NAMES, "줄 = 학교 8곳(SCHOOLS 차례)");
  eq([d.cut[1], d.cut[2][0], d.cut[3]], [{ 0: 90, 1: 90, 2: 90, 3: 160, 4: 160, 5: 160, 6: null, 7: null }, 110, { 0: null, 1: 130, 2: 130, 3: 150, 4: null, 5: null, 6: null, 7: null }], "옛 실전특강 칸(cutSave)은 읽지 않음");
  const by = (n: string) => d.rows.find((r: J) => r.student_id === I[n]);
  for (const [n, comp] of [["가학생", 200], ["나학생", 100], ["다학생", 154]] as [string, number][]) near(by(n).mockRecent, comp, n + " 모의 환산");
  // 서울 안전선 = (90+110)/2 = 100(3회는 줄이 둘 → 빠짐) · 경기 = (90+110+130)/3 = 110 · 인천 = (160+150)/2 = 155 · 대구 = 160(1회만) · 세종 = 없음
  const ga = by("가학생").adm;
  near(ga[0].cut, 100, "서울 안전선"); near(ga[0].m, 100, "가 차이"); eq([ga[0].pv, ga[0].rounds], ["안전", [1, 2]], "커트라인 없는 회는 그 학교에서 빠짐");
  eq([ga[1].rounds, ga[3].rounds, ga[4].rounds], [[1, 2, 3], [1, 3], [1]]); near(ga[3].cut, 155, "인천 안전선");
  eq([ga[6].cut, ga[6].pv, ga[6].m], [null, null, null], "맞는 줄이 없으면 커트라인 없음 · 판단 빈칸");
  near(by("나학생").adm[1].m, -10, "나 경기"); eq(by("나학생").adm[1].pv, "근접", "−10 은 근접(경계)");
  near(by("나학생").adm[3].m, -55, "나 인천"); eq(by("나학생").adm[3].pv, "도전");
  near(by("다학생").adm[3].m, -1, "다 인천"); eq(by("다학생").adm[3].pv, "근접");
  near(by("다학생").adm[4].m, -6, "다 대구"); eq(by("다학생").adm[4].pv, "근접");
  // 1지망 판단: 지망 학교 칸
  eq([by("가학생").h1.gname, by("가학생").h1.pv, by("나학생").h1.pv, by("다학생").h1.pv], ["서울과학고", "안전", "근접", "근접"]);
  // 우리 판단: 안전인 첫 학교, 없으면 차이가 가장 큰 학교
  eq([by("가학생").rec.gname, by("가학생").rec.pv], ["서울과학고", "안전"]);
  eq([by("나학생").rec.gname, by("나학생").rec.pv], ["서울과학고", "안전"], "나 서울 차이 0 = 안전");
  eq((await W(onlyClass, "evalClass", { term_id: I.term, class_id: I.A })).status, 403);
  // 반 번호 없이(또는 글자로) 부르면 서버 오류(500)가 아니라 쉬운 말 400(품질 고치기 2차)
  for (const class_id of [undefined, "", "가"]) {
    const r = await W(viewer, "evalClass", { term_id: I.term, class_id });
    eq([r.status, r.json.error], [400, "반을 골라 주세요."], `class_id=${String(class_id)}`);
  }
  // 집중관리 반별 표에 1지망 판단
  const f = (await W(viewer, "focusData", { term_id: I.term })).json;
  const A = f.classes.find((c: J) => c.id === I.A);
  // A반은 3명(5명 이하) → 반 평균보다 낮은 학생만(원장님 12-22 18번 — 예전에는 셋 다: 경기 근접 · 인천 근접 · 서울 안전)
  eq([A.n, A.focus.every((x: J) => x.score < x.avg)], [3, true], "작은 반: 평균 아래만");
  eq(A.focus.map((x: J) => [x.hope1, x.h1pv]), [["경기과학고", "근접"]], "최종 낮은 순 + 1지망 판단");
}});

Deno.test({ name: "안전 = 환산 총점과 수학 환산을 함께 넘을 때(모의고사 성적표와 같음): 평가 · 집중관리 · 리포트의 표 · 글 · 계획, 1지망이 없는 학생도 학교마다 같은 기준, 수학 커트라인을 비우면 총점만", ...opts, fn: async () => {
  // 나학생: 세 회 모두 환산 100(수학 60 + 과학 40). 서울 안전선 = (90 + 110) / 2 = 100 → 총점 차이 0. 1회 서울 줄의 합(90)은 그대로 두고 수학 몫만 바꾼다
  const line = (math: number | null, sci: number) => sql`update assess.cutoffs set math = ${math}, sci = ${sci} where assessment_id = ${I.rounds[0].aid} and name = '서울, 경기, KSA'`;
  const hope = async (now: string, was: string) => { const r = await W(tch, "hopeSave", { term_id: I.term, student_id: I["나학생"], field: "hope1", value: now, from: was }); eq(r.status, 200); };
  const ev = async () => (await W(viewer, "evalClass", { term_id: I.term, class_id: I.A })).json.rows.find((r: J) => r.student_id === I["나학생"]);
  const rep = async () => (await W(viewer, "reportData", { term_id: I.term, class_id: I.A, k: 1 })).json.reports.find((r: J) => r.student_id === I["나학생"]);
  const safe = { ev: await ev(), rep: await rep() };
  await hope("서울과학고", "경기과학고"); await line(70, 20);
  const a = await ev(), b = await rep(), short = { cut: 70, stu: 60, m: -10 };
  eq([safe.ev.adm[0].pv, safe.ev.adm[0].m, "math" in safe.ev.adm[0]], ["안전", 0, false], "수학 60 = 수학 안전선 60");
  eq([a.adm[0].pv, a.adm[0].m, a.adm[0].math, a.h1.pv, a.rec.gname, a.rec.pv], ["근접", 0, short, "근접", "서울과학고", "근접"], "총점 차이는 그대로 0");
  eq([b.adm[0].pv, b.adm[0].math, b.rec], ["근접", short, { gname: "서울과학고", pv: "근접" }]);
  eq([b.summary.auto.includes("1지망(서울과학고)은 환산 총점으로는 합격 안전선을 넘었지만 수학 환산이 10.0점 모자라 '근접' 구간입니다."), b.summary.auto.includes("'안전'")], [true, false], b.summary.auto);
  eq(b.chartNote.includes("수학 환산은 안전선 70.0점보다 10.0점 모자랍니다."), true, b.chartNote);
  const f = (await W(viewer, "focusData", { term_id: I.term })).json.classes.find((c: J) => c.id === I.A).focus.find((x: J) => x.student_id === I["나학생"]);
  eq([f.hope1, f.h1pv], ["서울과학고", "근접"], "집중관리도 같은 판단");
  // 평가 결과의 '합격선을 넘은 학생' 수: 총점 차이가 0 이어도 수학이 모자란 나학생은 세지 않고, 수학까지 넘으면 셈
  const passed = async () => (await W(viewer, "evalResult", { term_id: I.term, view: "class", class_id: I.A })).json.cards.hope_ok;
  const cnt = await passed(); await line(60, 30); eq(await passed(), cnt + 1, "수학까지 넘으면 한 명 더"); await line(70, 20); eq(await passed(), cnt);
  // 총점이 모자란 학교 · 다른 학생은 한 글자도 안 달라짐
  eq(a.adm.slice(1), safe.ev.adm.slice(1));
  // 1지망이 없는 학생: 학교마다의 판단과 우리 판단이 같은 기준, 1지망 칸만 빔
  await hope("", "서울과학고"); const n = await ev(), nr = await rep();
  eq([n.h1, n.adm, n.rec], [null, a.adm, a.rec]); eq([nr.adm, nr.rec, nr.summary.auto.includes("지망")], [b.adm, b.rec, false]);
  // 수학 커트라인을 적지 않은 시험은 총점만(2회는 처음부터 총점만 적은 줄)
  await line(null, 90); eq([(await ev()).adm[0].pv, (await rep()).rec], ["안전", { gname: "서울과학고", pv: "안전" }]);
  await line(60, 30); await hope("경기과학고", ""); eq([(await ev()).adm, (await rep()).adm], [safe.ev.adm, safe.rep.adm], "되돌림");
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
  eq(d.wins[0].upto, "2026-10-03", "1차 = 시험 3회 날까지");
  eq(d.schools.length, 8, "리포트 지원 가능 표의 학교 이름 줄용");
  const r = (n: string) => d.reports.find((x: J) => x.student_id === I[n]);
  const ga = r("가학생");
  eq([ga.rank, ga.n, ga.hope1, ga.hopeG], [1, 3, "서울과학고", [0, null]]);
  eq(ga.kpi.map((k: J) => k.l), ["모의고사 환산 총점 (200)", "모의고사 수학 (100)", "모의고사 과학 (100 환산)", "최종 종합점수"]);
  near(ga.kpi[0].v, 200, "가 환산"); near(ga.kpi[0].c, (200 + 100 + 154) / 3, "반 평균 환산"); near(ga.kpi[1].v, 100, "가 수학");
  eq(ga.chart.rounds, [1, 2, 3]); eq(ga.chart.cut, [{ round: 1, value: 90 }, { round: 2, value: 110 }], "1지망(서울) 안전선 선 — 3회는 커트라인 없음");
  eq(ga.summary.saved, false);
  eq(ga.summary.text.startsWith("가학생 학생은 리포트 1차 기간(모의고사 1~3회) 모의고사 종합 평균 200.0점(200점 만점)으로 반 평균 151.3점보다 48.7점 높습니다. "), true, ga.summary.text);
  eq(ga.summary.text.includes("1지망(서울과학고)은 합격 안전선보다 100.0점 높아 '안전' 구간입니다."), true);
  eq(ga.care, null, "1차 리포트에는 사후관리 한 줄 없음");
  // 모의고사 성적표: 대수 원점수 40·20·30 → 평균 30, 상위 % = 석차 ÷ 3명 = 33.3, 100, 66.7(작을수록 잘함, 문서 61 1-5)
  eq(ga.mock.map((m: J) => [m.round, m.date]), [[1, "2026-09-05"], [2, "2026-09-19"], [3, "2026-10-03"]]);
  const row = (n: string, label: string) => r(n).mock[0].rows.find((x: J) => x.label === label).c;
  eq([row("가학생", "대수").v, row("가학생", "대수").max, row("가학생", "대수").pct], [40, 40, 33.3]);
  eq([row("나학생", "대수").pct, row("다학생", "대수").pct, row("가학생", "대수").avg], [100, 66.7, 30]);
  eq([row("가학생", "수학 합계").v, row("가학생", "과학 합계").max, row("가학생", "총점").max, row("가학생", "총점").v], [40, 30, 70, 70]);
  near(ga.mock[0].conv.v, 200, "환산 총점"); eq(ga.mock[0].conv.pct, 33.3); near(ga.mock[0].conv.avg, (200 + 100 + 154) / 3, "환산 평균");
  eq(ga.adm.length, 8); eq(ga.rec, { gname: "서울과학고", pv: "안전" });
  eq(ga.plan.length >= 1 && ga.plan.every((p: J) => p.t && p.a && p.h && p.goal), true, "실행 계획");
  // 과목 종합(구성 정리 방식, 항목 186): 출결·교재·태도 100 × 5% 셋 + 발표 0 + 모의 m × 50%, 빈 과제 · 테스트는 빼고 남은 비율 70 으로 나눔
  //   모의 = 과목마다 원점수 ÷ 만점: 대수 가 40/40 · 나 20/40 · 다 30/40 = 100 · 50 · 75, 물리 30/30 · 15/30 · 24/30 = 100 · 50 · 80
  const tot = (m: number) => (15 + 0.5 * m) / 0.7;
  eq(ga.bars.map((b: J) => b.name), ["대수", "물리"]);
  near(ga.bars[0].v, tot(100), "가 대수 종합"); near(ga.bars[0].avg, (tot(100) + tot(50) + tot(75)) / 3, "대수 반 평균");
  near(ga.bars[1].avg, (tot(100) + tot(50) + tot(80)) / 3, "물리 반 평균(모의 몫은 과목마다)");
  // 총평: 입력 권한만 저장, 빈 문안이면 자동 문안으로
  const save = (token: string, body: string) => asReport(sql, I.term, [1], () => W(token, "reportTextSave", { term_id: I.term, student_id: I["가학생"], k: 1, body }));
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
  eq((await W(tch, "reportTextSave", { term_id: I.term, student_id: I["가학생"], k: 10000, body: "x" })).status, 400);
  eq((await W(tch, "reportData", { term_id: I.term, class_id: 999999, k: 1 })).status, 400);
}});

Deno.test({ name: "리포트의 종합 점수: 테스트를 하나도 안 봤으면 엑셀 기록표 방식도 0점이 아니라 그 몫을 뺌(원장님 12-31)", ...opts, fn: async () => {
  const was = (await W(owner, "rulesGet", { course_id: I.course })).json.rules as J, put = async (o: J) => eq((await W(owner, "rulesSave", { ...was, course_id: I.course, ...o })).status, 200);
  await put({ mock_mode: "avg", act_mode: "grade", test_mode: "review" });
  const d = (await W(viewer, "reportData", { term_id: I.term, class_id: I.A, k: 1 })).json, r1 = (x: number) => Math.round(x * 10) / 10;
  // 손셈(가중치 5 · 5 · 5 · 과제 10 · 발표 5 · 테스트 20 · 모의 50): 출결 · 교재 · 태도 15 + 빈 과제 B 6 + 발표 0 + 모의(환산 ÷ 2) × 0.5 → ÷ 80 × 100
  //   가 (21 + 50) ÷ 80 = 88.75(테스트를 0점으로 세면 71) · 나 (21 + 25) ÷ 80 = 57.5 · 다 (21 + 38.5) ÷ 80 = 74.375 · 반 평균 73.54
  eq(["가학생", "나학생", "다학생"].map((n) => { const x = d.reports.find((y: J) => y.student_id === I[n]), k = x.kpi.at(-1); return [k.l, r1(k.v), r1(k.c), x.rank, x.habit?.test ?? null]; }),
    [["최종 종합점수", 88.8, 73.5, 1, null], ["최종 종합점수", 57.5, 73.5, 3, null], ["최종 종합점수", 74.4, 73.5, 2, null]]);
  await put({});
}});

Deno.test({ name: "차수: 모의 3회 미만이면 없음, 6회면 2차에 지난 기간 사후관리 한 줄", ...opts, fn: async () => {
  await W(owner, "classSetup", { kind: "term", course_id: I.course, name: "2차", starts_on: "2027-01-01", ends_on: "2027-06-30" });
  const t2 = (await W(owner, "classMeta")).json.terms.find((t: J) => t.name === "2차").id;
  // 2차 평가는 2차 기간(1월부터) 안에 본 시험만 모은다(0059) — 1차 때 본 시험은 들어가지 않는다
  eq((await W(viewer, "evalRounds", { term_id: t2 })).json.rounds, [], "2차 기간에 본 시험이 아직 없음");
  const e = (await W(viewer, "reportData", { term_id: t2, class_id: I.A })).json;
  eq([e.wins, e.reports, e.mockCount], [[], [], 0], "모의 회차가 없으면 차수 없음");
  eq((await W(viewer, "mockSheet", { term_id: t2 })).json.rounds, []);
  // 토요일 6주에 시험 6회: 3회째 1/16, 6회째 2/6 → 1차 기간 = 1/16 ~ 2/6 전
  const sats = ["2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30", "2027-02-06"];
  for (const [i, d] of sats.entries()) {
    await W(owner, "sessionSave", { term_id: t2, on_date: d, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, cells: [{ class_id: I.A, subject_id: I.mathSub, staff_id: I.sMath }] });
    const x = await mkRound(t2, d, i + 1);
    await score(t2, x.math, I["가학생"], 30 + i); await score(t2, x.sci, I["가학생"], 20);
  }
  const fu = (on_date: string, kind: string) => W(tch, "followupSave", { term_id: t2, student_id: I["가학생"], subject_id: I.mathSub, staff_id: I.sMath, on_date, kind, body: "기록" });
  for (const [d, k] of [["2027-01-20", "보충수업"], ["2027-01-25", "보충수업"], ["2027-01-30", "학부모 상담"], ["2027-02-10", "학생 상담"], ["2027-01-10", "기타"]]) eq((await fu(d, k)).status, 200);
  const d = (await W(viewer, "reportData", { term_id: t2, class_id: I.A, k: 2 })).json;
  eq([d.wins.map((w: J) => [w.k, w.label]), d.k, d.mockCount], [[[1, "1/16 ~ 2/6"], [2, "2/6 ~ 6/30"]], 2, 6]);
  eq((await W(viewer, "reportData", { term_id: t2, class_id: I.A })).json.k, 2, "기간을 고르지 않으면 점수가 들어온 가장 최근 기간(전에는 늘 1차)");
  const ga = d.reports.find((x: J) => x.student_id === I["가학생"]);
  eq(ga.care, "지난 리포트 이후(1/16 ~ 2/6) 학원에서 보충수업 2회, 학부모 상담 1회를 진행했습니다.", "1차 기간 안의 기록만(2/10·1/10 제외)");
  eq(ga.chart.rounds, [1, 2, 3, 4, 5, 6]);
  eq(ga.summary.text.startsWith("가학생 학생은 리포트 2차 기간(모의고사 4~6회)"), true);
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
  eq(d.subjects.map((x: J) => x.name), ["대수", "물리"], "열 = 그 회 시험 칸");
  eq(d.rows[0].v[d.subjects[0].id], 40);
  eq((await W(viewer, "mockSheet", { term_id: I.term })).json.round, 3, "기본 = 원점수가 있는 마지막 회차");
  eq((await W(viewer, "mockSheet", { term_id: I.term, round: 1, class_id: 999999 })).json.rows, [], "다른 반");
}});

Deno.test({ name: "엑셀 백업 자료: 시트 7개, 연락처 없음, 권한(관리만)", ...opts, fn: async () => {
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
  eq(d.sheets.map((s: J) => s.name), ["학생", "성적기록", "복습 테스트", "모의고사", "조치 기록", "커트라인", "모의고사 만점"]);
  const sh = (n: string) => d.sheets.find((s: J) => s.name === n).rows;
  eq(sh("학생")[0], ["이름", "반", "센터", "학교", "입학 연도", "1지망", "2지망", "비고", "상태"]);
  eq(sh("학생").length, 4);
  eq(JSON.stringify(d).includes("010-1111-2222") || JSON.stringify(d).includes("010-3333-4444"), false, "연락처는 백업에 넣지 않음");
  eq(sh("학생").find((r: J) => r[0] === "나학생").slice(5), ["경기과학고", "인천과학예술영재학교", "", "수강"]);
  eq(sh("성적기록").length, 1, "주간 기록이 없으면 머리 줄만(시험 점수는 따로)");
  // 칸을 넣고 지워 값이 하나도 없는 기록 줄은 백업에 넣지 않는다(출석으로 둔갑 방지). 0 은 빈칸, 1 이상은 숫자
  const c1 = { session_id: I.sess[0].math, class_id: I.A, student_id: I["가학생"] };
  await W(tch, "recordSave", { ...c1, field: "hw", value: "B" });
  await W(tch, "recordSave", { ...c1, field: "hw", value: "" });
  eq((await W(mgr, "weeklyBackup", { term_id: I.term })).json.sheets.find((s: J) => s.name === "성적기록").rows.length, 1, "값이 하나도 없는 줄은 뺌");
  await W(tch, "recordSave", { ...c1, field: "att", value: "지각" });
  await W(tch, "recordSave", { ...c1, field: "nt", value: 0 });
  const c2 = { session_id: I.sess[0].math, class_id: I.A, student_id: I["나학생"] };
  await W(tch, "recordSave", { ...c2, field: "beh", value: 1 });
  const rec3 = (await W(mgr, "weeklyBackup", { term_id: I.term })).json.sheets.find((s: J) => s.name === "성적기록").rows;
  eq(rec3[0], ["주차", "날짜", "반", "학생", "학교", "과목", "출결", "교재 미지참", "태도 지적", "노트 미흡", "과제", "발표(0~5점)", "발표 횟수", "테스트"]);
  const rowOf = (n: string) => rec3.find((r: J) => r[0] === "1주" && r[3] === n && r[5] === "대수");
  eq(rowOf("가학생").toSpliced(4, 1).slice(0, 9), ["1주", "2026-09-05", "A반", "가학생", "대수", "지각", "", "", ""], "0 은 빈칸(원본과 같음)");
  eq(rowOf("나학생").slice(6, 9), ["출석", "", 1], "빈 출결 = 출석, 1 이상은 숫자");
  // 새 셈의 두 칸(발표 횟수 · 테스트)만 넣은 줄도 빠지지 않는다. 테스트 0점은 0, 안 본 것은 빈칸
  const only = async (n: string, field: string, value: number) => eq((await W(tch, "recordSave", { session_id: I.sess[1].math, class_id: I.A, student_id: I[n], field, value })).status, 200, `${n} ${field}`);
  await only("가학생", "act", 3); await only("나학생", "test", 0); await only("다학생", "test", 87.5);
  const rec4 = (await W(mgr, "weeklyBackup", { term_id: I.term })).json.sheets.find((s: J) => s.name === "성적기록").rows;
  eq(["가학생", "나학생", "다학생"].map((n) => rec4.find((r: J) => r[0] === "2주" && r[3] === n)?.slice(6)),
    [["출석", "", "", "", "B", "", 3, ""], ["출석", "", "", "", "B", "", "", 0], ["출석", "", "", "", "B", "", "", 87.5]], "안 넣은 과제는 B · 발표만 · 테스트 0점만 · 테스트만 넣은 줄");
  // 복습 테스트 점수는 '복습 테스트' 시트에(성적기록의 '테스트' 칸과 다른 값)
  const rev = async (n: string, no: number, v: J) => eq((await W(tch, "reviewSave", { term_id: I.term, subject_id: I.mathSub, student_id: I[n], no, ...v })).status, 200, `${n} 복습 ${no}차`);
  await rev("가학생", 1, { score: 82.5 }); await rev("가학생", 2, { score: 91 }); await rev("나학생", 1, { state: "미응시" });
  const revRows = (await W(mgr, "weeklyBackup", { term_id: I.term })).json.sheets.find((s: J) => s.name === "복습 테스트").rows as unknown[][];
  eq(revRows.slice(1).map((r) => [r[0], r[1], r[3], r[5], r[6]]), [["대수", 1, "가학생", 82.5, "응시"], ["대수", 2, "가학생", 91, "응시"], ["대수", 1, "나학생", "", "안 봄"]], "복습 테스트 시트");
  await rev("가학생", 2, { state: "빼기" });
  const cutRow = (await W(mgr, "weeklyBackup", { term_id: I.term })).json.sheets.find((s: J) => s.name === "복습 테스트").rows.find((r: J) => r[1] === 2);
  eq([cutRow[5], cutRow[6]], [91, "평균에서 뺌"], "빼기로 둔 점수도 엑셀에 그대로 · 평균에서 뺀 것을 함께 적음");
  await rev("가학생", 2, { state: "응시" });
  eq(sh("복습 테스트")[0], ["과목", "회", "반", "학생", "학교", "점수", "응시"]);
  const ex = sh("모의고사");
  eq(ex[0].slice(0, 7), ["회차", "날짜", "반", "학생", "학교", "대수", "물리"]);
  eq(ex.length, 1 + 9, "3회 × 3명");
  eq(ex.find((r: J) => r[0] === "1회" && r[3] === "가학생").toSpliced(4, 1).slice(0, 6), ["1회", "2026-09-05", "A반", "가학생", 40, 30]);
  eq(sh("커트라인")[0], ["회차", ...SCHOOL_NAMES]);
  eq(sh("커트라인")[1], ["1회", 90, 90, 90, 160, 160, 160, "", ""]); eq(sh("커트라인")[3], ["3회", "", 130, 130, 150, "", "", "", ""], "학교 단위 · 커트라인 없음은 빈칸");
  eq(sh("모의고사 만점")[0], ["회차", "날짜", "대수", "물리"]);
  eq(sh("모의고사 만점")[1], ["1회", "2026-09-05", 40, 30]);
  eq(d.term, "1차");
}});

// 뒤 학기의 회차 번호는 1부터가 아니다(0059 뒤로 앞 학기에 본 시험이 빠짐). 저장한 기간이 없으면 3회씩은 번호(3k-2~3k)가 아니라 그 학기 시험의 차례로 끊는다
Deno.test({ name: "회차가 4부터 시작하는 학기(저장한 기간 없음): 1차 리포트에 그 학기의 첫 세 시험 · 번호가 비어도 차례대로 · 1부터인 학기는 그대로", ...opts, fn: async () => {
  await W(owner, "classSetup", { kind: "term", course_id: I.course, name: "3차", starts_on: "2027-07-01", ends_on: "2027-12-31" });
  const t3 = (await W(owner, "classMeta")).json.terms.find((t: J) => t.name === "3차").id;
  const nos = [4, 5, 6, 7, 9, 10], at = async (term_id: number, k: number) => (await W(viewer, "reportData", { term_id, class_id: I.A, k })).json;
  for (const [i, no] of nos.entries()) {
    const x = await mkRound(t3, `2027-07-${String(3 + i * 4).padStart(2, "0")}`, no);
    await score(t3, x.math, I["가학생"], 20 + i); await score(t3, x.sci, I["가학생"], 15);
  }
  const first = (await W(viewer, "reportPeriods", { term_id: t3 })).json;
  eq([first.saved, first.periods.map((p: J) => p.rounds)], [false, [[4, 5, 6], [7, 9, 10]]]);
  for (const [k, R, say] of [[1, [4, 5, 6], "4~6"], [2, [7, 9, 10], "7·9·10"]] as [number, number[], string][]) {
    const d = await at(t3, k), ga = d.reports.find((x: J) => x.student_id === I["가학생"]);
    eq([d.k, d.wins[k - 1].upto, d.reports.length, ga.mock.map((m: J) => m.round), [ga.chart.from, ga.chart.to]], [k, k === 1 ? "2027-07-11" : "2027-07-23", 1, R, [R[0], R[2]]], `${k}차 성적표에 든 회차`);
    eq(ga.summary.auto.startsWith(`가학생 학생은 리포트 ${k}차 기간(모의고사 ${say}회) 모의고사 종합 평균 `), true, ga.summary.auto);
    eq(ga.chartNote.startsWith(`${say}회 모의고사 환산 총점은 `), true, ga.chartNote);
  }
  const d1 = await at(I.term, 1);
  eq([d1.reports.length, d1.reports[0].mock.map((m: J) => m.round)], [3, [1, 2, 3]], "번호가 1부터인 학기는 그대로");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
