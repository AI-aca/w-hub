// 실전특강 시험 = 모의고사(원장님 확정 2026-12-19) 서버 시험 (로컬 Postgres, db_reset 후). 짜임 문서 3절·4절·6절, 부록 A7·A8.
// 점수는 모의고사 영역(assess.*)에만 있다 — 여기서는 가상 모의고사를 그 꼴로 넣고(문항 · 응시 줄 · 문항 점수), 실전특강 쪽은 회차 잇기(term_mocks) · 빼기(mock_skips)만 한다.
// 회차 잇기·고치기·풀기 · 빼기 · 시험 날의 반(모의고사 날짜, 비면 학기 칸 날짜) · 특강 밖 응시자 · 결과 세 보기 · 모의고사 영역은 그대로 · 같이 쓰기(race).
// 숫자는 손으로 계산한 값. 과목 칸 = 대수 40(20점 2문항) · 기하 30 · 조합 30 / 물리 30 · 화학 30, 환산 1.2 · 4/3 → 수학 120 · 과학 80.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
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
const near = (a: number | null | undefined, b: number, m: string) => ok(a != null && Math.abs(a - b) < 1e-9, `${m}: ${a} ≠ ${b}`);
const I: J = {};
/** 가상 모의고사 한 회(모의고사 영역 꼴). sc: 학생 → [대수1, 대수2, 기하, 조합, 물리, 화학](빈칸 null) */
async function mkMock(round: number, date: string | null, sc: Record<string, (number | null)[]>) {
  const [{ id }] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config)
    values ('weiz', 'mock', 2091, ${round}, ${`가상 모의 ${round}회`}, ${date}, ${sql.json({ conv: { math: "1.2", sci: "4/3" }, areas: { math: ["대수", "기하", "조합"], sci: ["물리", "화학"] } })}) returning id::int as id`;
  const [{ id: m }] = await sql`insert into assess.sections (assessment_id, key, name, sort) values (${id}, 'math', '수학', 0) returning id::int as id`;
  const [{ id: sc0 }] = await sql`insert into assess.sections (assessment_id, key, name, sort) values (${id}, 'sci', '과학', 1) returning id::int as id`;
  const its: number[] = [];
  for (const [k, [sec, no, area, max]] of ([[m, "1", "대수", 20], [m, "2", "대수", 20], [m, "3", "기하", 30], [m, "4", "조합", 30], [sc0, "1", "물리", 30], [sc0, "2", "화학", 30]] as [number, string, string, number][]).entries()) {
    its.push((await sql`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${id}, ${sec}, ${no}, ${area}, ${max}, ${k}) returning id::int as id`)[0].id as number);
  }
  const center = (await sql`select id::int as id from org.centers where workspace_id = 'weiz' order by id limit 1`)[0].id as number;
  for (const [sid, v] of Object.entries(sc)) {
    const [{ id: a }] = await sql`insert into assess.attempts (assessment_id, center_id, student_id) values (${id}, ${center}, ${sid}) returning id::int as id`;
    for (const [k, x] of v.entries()) if (x != null) await sql`insert into assess.item_scores (attempt_id, item_id, score) values (${a}, ${its[k]}, ${x})`;
  }
  return id;
}
/** 모의고사 영역의 자료 지문(점수 · 응시 줄 · 시험 줄) — 실전특강 쪽 동작이 건드리지 않았는지 본다 */
const mockPrint = async () => (await sql`select (select coalesce(string_agg(attempt_id || ':' || item_id || ':' || score, ',' order by attempt_id, item_id), '') from assess.item_scores) as sc,
  (select coalesce(string_agg(id || ':' || status || ':' || ver, ',' order by id), '') from assess.attempts) as at,
  (select coalesce(string_agg(id || ':' || status || ':' || ver || ':' || coalesce(date::text, ''), ',' order by id), '') from assess.assessments) as ex`)[0];
const rounds = async () => ok200(await W("viewer", "evalRounds", { term_id: I.term })).rounds as J[];
const sheet = async (no: number, class_id?: number) => ok200(await W("viewer", "evalScores", { term_id: I.term, round_no: no, class_id })).sheet as J;
const rowOf = (s: J, sid: string) => s.rows.find((r: J) => r.student.student_id === sid);

Deno.test({ name: "준비: 과정·반 둘·과목·학생(수강 4 + 특강 밖 1)·권한", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const a of ["class", "scores_weekly"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${a}`;
  for (const [u, role] of [["mgr", "admin"], ["tch", "editor"], ["viewer", "viewer"]] as [string, string][]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role }, { workspace_id: "weiz", area: "scores_weekly", role }] }));
    T[u] = await login(`${u}@test.kr`);
  }
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 과정" }));
  I.course = ok200(await W("owner", "classMeta")).courses[0].id;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: I.course, name: "1차", starts_on: "2026-09-01", ends_on: "2026-12-31" }));
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: I.course, name: "대수", category: "수학" }));
  for (const n of ["A반", "B반"]) ok200(await W("owner", "classSetup", { kind: "class", course_id: I.course, name: n }));
  const m = ok200(await W("owner", "classMeta"));
  I.term = m.terms[0].id; I.sub = m.subjects[0].id; I.A = m.classes[0].id; I.B = m.classes[1].id;
  ok200(await W("owner", "sessionSave", { term_id: I.term, on_date: "2026-09-05", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: I.A, subject_id: I.sub }, { class_id: I.B, subject_id: I.sub }] }));
  for (const [n, cls] of [["가", I.A], ["나", I.A], ["다", I.A], ["라", I.B]] as [string, number][]) {
    const s = ok200(await W("owner", "studentSave", { name: `가상${n}` }));
    ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [s.id] }));
    const r = ok200(await W("owner", "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === s.id);
    ok200(await W("owner", "rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: cls }));
    I[n] = s.id;
  }
  I.밖 = ok200(await W("owner", "studentSave", { name: "가상밖" })).id; // 수강 등록 없음(응시자 전체 석차 회차용)
  // 라: 10-01 에 B반 → A반(승급). 시험 1회(09-12)는 B반, 2회(10-10)는 A반
  await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${I.course}, ${I.라}, '2026-10-01', ${I.B}, ${I.A}, '승급')`;
  await sql`update class.enrollments set class_id = ${I.A} where course_id = ${I.course} and student_id = ${I.라}`;
}});

Deno.test({ name: "회차 잇기: 관리 권한만 · 다음 번호 · 날짜 없는 모의고사는 학기 칸 날짜 필수 · 같은 모의고사 두 번 거절 · 석차 기준", ...opts, fn: async () => {
  // 1회(09-12, 날짜 있음): 가 = 대수 40 + 기하 20 + 조합 20 = 80 · 물리 15 · 화학 빈칸 → 80×1.2 + 15/60×80 = 116. 나 = 같은 점수(같은 석차).
  //   다 = 수학 다 빈칸(안 본 회) · 물리 30. 라 = 수학 50 · 과학 60 → 60 + 80 = 140(그 날 B반). 밖 = 수강 밖 수학 90 · 과학 60 → 108 + 80 = 188.
  I.m1 = await mkMock(1, "2026-09-12", { [I.가]: [20, 20, 20, 20, 15, null], [I.나]: [20, 20, 20, 20, 15, null], [I.다]: [null, null, null, null, 30, null],
    [I.라]: [10, 10, 15, 15, 30, 30], [I.밖]: [20, 20, 25, 25, 30, 30] });
  // 2회(날짜 빈칸 — 학기 칸 날짜 10-10 을 씀, 라는 그 날 A반): 가 = 수학 100 · 과학 0 → 120. 라 = 수학 40 · 과학 30 → 48 + 40 = 88
  I.m2 = await mkMock(2, null, { [I.가]: [20, 20, 30, 30, 0, 0], [I.라]: [10, 10, 10, 10, 15, 15] });
  const before = await mockPrint();
  const empty = ok200(await W("viewer", "evalRounds", { term_id: I.term }));
  eq([empty.rounds, empty.next.no, empty.mocks.map((x: J) => x.id).includes(I.m1)], [[], 1, true], "이을 수 있는 모의고사 목록");
  eq((await W("tch", "termMockSave", { term_id: I.term, assessment_id: I.m1 })).status, 403, "입력 권한으로는 잇지 못함");
  eq((await W("mgr", "termMockSave", { term_id: I.term, assessment_id: I.m1, rank_basis: "x" })).status, 400, "석차 기준");
  eq((await W("mgr", "termMockSave", { term_id: I.term, assessment_id: 999999 })).status, 404, "없는 모의고사");
  const r1 = ok200(await W("mgr", "termMockSave", { term_id: I.term, assessment_id: I.m1 }));
  eq(r1.no, 1);
  eq((await W("mgr", "termMockSave", { term_id: I.term, assessment_id: I.m1 })).status, 400, "같은 모의고사 두 번");
  eq((await W("mgr", "termMockSave", { term_id: I.term, assessment_id: I.m2 })).status, 400, "날짜 없는 모의고사는 학기 칸 날짜가 있어야");
  eq((await W("mgr", "termMockSave", { term_id: I.term, assessment_id: I.m2, no: 1, on_date: "2026-10-10" })).status, 400, "1회가 이미 있음");
  const r2 = ok200(await W("mgr", "termMockSave", { term_id: I.term, assessment_id: I.m2, on_date: "2026-10-10" }));
  eq(r2.no, 2);
  I.r1 = r1.id; I.r2 = r2.id;
  const rs = await rounds();
  eq(rs.map((x) => [x.no, x.on_date, x.mock_date, x.own_date, x.rank_basis, x.parts.map((p: J) => `${p.label}${p.max_score}`).join(",")]),
    [[1, "2026-09-12", "2026-09-12", null, "course", "대수40,기하30,조합30,물리30,화학30"], [2, "2026-10-10", null, "2026-10-10", "course", "대수40,기하30,조합30,물리30,화학30"]]);
  eq(await mockPrint(), before, "모의고사 영역 자료는 그대로");
}});

Deno.test({ name: "회차 표 · 셈: 안 본 과목 = 0점(수학도 — 원장님 12-29) · 같은 점수 같은 석차 · 시험 날의 반 · 특강 밖 응시자", ...opts, fn: async () => {
  const s1 = await sheet(1);
  near(rowOf(s1, I.가).conv, 116, "가 116"); near(rowOf(s1, I.나).conv, 116, "나 116"); near(rowOf(s1, I.라).conv, 140, "라 140");
  eq([rowOf(s1, I.라).rank, rowOf(s1, I.가).rank, rowOf(s1, I.나).rank, rowOf(s1, I.다).rank, s1.cnt], [1, 2, 2, 4, 4]);
  near(rowOf(s1, I.다).conv, 40, "다 = 물리 30만: 수학 0 + 30/60 × 80");
  eq([rowOf(s1, I.밖).out, rowOf(s1, I.밖).rank, rowOf(s1, I.라).class_id, rowOf(s1, I.가).state, rowOf(s1, I.다).state], [true, null, I.B, "응시", "응시"], "수강 밖은 석차 밖, 라는 그 날 B반");
  eq((await sheet(1, I.B)).rows.map((r: J) => r.student.student_id), [I.라], "반 거름 = 시험 날의 반");
  const s2 = await sheet(2);
  near(rowOf(s2, I.가).conv, 120, "가 2회 120"); near(rowOf(s2, I.라).conv, 88, "라 2회 88");
  eq([rowOf(s2, I.라).class_id, rowOf(s2, I.나).state, rowOf(s2, I.나).conv], [I.A, "미응시", null], "2회 날짜 = 학기 칸 10-10 → 라 A반, 나는 응시 줄 없음");
  // 평가 모의 몫(기록표 AJ = 본 회 환산 합 ÷ 2 ÷ 본 회 수): 가 = (116 + 120) / 2 / 2 = 59, 라 = (140 + 88) / 2 / 2 = 57, 나 = 116 / 2 / 1 = 58
  const ev = ok200(await W("viewer", "evalClass", { term_id: I.term, class_id: I.A }));
  const m100 = (sid: string) => ev.rows.find((r: J) => r.student_id === sid).mock100;
  near(m100(I.가), 59, "가 모의 몫"); near(m100(I.라), 57, "라 모의 몫"); near(m100(I.나), 58, "나 모의 몫"); near(m100(I.다), 20, "다 = 40 / 2, 안 본 2회는 뺌");
}});

Deno.test({ name: "환산 비율이 잘못 저장된 시험(0 · 글): 원점수는 그대로, 평가 · 결과 · 리포트가 환산 · 석차를 내지 않고 까닭을 보냄 · 비율을 고치면 되돌아옴", ...opts, fn: async () => {
  const ev = async () => ok200(await W("viewer", "evalClass", { term_id: I.term, class_id: I.A })), rep = async () => ok200(await W("viewer", "reportData", { term_id: I.term, class_id: I.A, k: 1 }));
  const conv = async (math: string) => await sql`update assess.assessments set config = jsonb_set(config, '{conv,math}', to_jsonb(${math}::text)) where id = ${I.m2}`;
  await sql`insert into class.report_periods (term_id, no, name, mock_ids) values (${I.term}, 1, ${"가상 기간"}, ${[I.m1, I.m2]})`; // 회차가 셋보다 적으면 기간을 정해야 리포트가 나온다
  const ev0 = await ev(), rep0 = await rep();
  ok(rep0.reports.length, "리포트가 있음");
  eq([ev0.rounds.some((x: J) => "bad" in x), "bad_rounds" in rep0], [false, false], "바른 비율이면 칸이 없음(응답이 전과 같음)");
  for (const math of ["0", "글"]) {
    await conv(math);
    const why = [`수학 "${math}"`], s2 = await sheet(2);
    eq([rowOf(s2, I.가).math_sum, rowOf(s2, I.가).conv, rowOf(s2, I.가).rank, s2.avg_conv, s2.cnt], [100, null, null, null, 0], "회차 표: 합계는 있고 환산 · 석차는 없음");
    const rs = await rounds();
    eq([rs[1].taken, rs[1].avg_conv, rs[1].bad, rs[0].bad], [2, null, why, undefined], "본 학생 수는 그대로");
    const e = await ev(), of = (sid: string) => e.rows.find((r: J) => r.student_id === sid);
    eq(e.rounds.map((x: J) => x.bad), [undefined, why]);
    near(of(I.가).mock100, 58, "가 = 바른 1회만 116 / 2"); near(of(I.라).mock100, 70, "라 = 140 / 2");
    eq([of(I.가).trend.map((t: J) => t.round), 2 in of(I.가).raw, 2 in of(I.나).raw], [[1], true, false], "추이에 없음 · 본 학생만 성적표 칸");
    const p = await rep(), r = p.reports.find((x: J) => x.student_id === I.가), n = p.reports.find((x: J) => x.student_id === I.나);
    eq(p.bad_rounds, [{ name: "2회", bad: why }]);
    near(r.kpi[0].v, 116, "환산 평균 = 1회만");
    eq([r.mock[1].round, r.mock[1].bad, r.mock[1].conv.v, r.mock[1].rows.at(-1).c.v], [2, true, null, 100], "성적표: 원점수는 있고 환산은 비움");
    eq([r.chart.gap, n.chart.gap], [[{ round: 2, t: "비율 오류" }], [{ round: 2, t: "미응시" }]], "본 학생은 비율 오류, 안 본 학생은 미응시");
    ok(r.chartNote.includes("2회는 환산 비율이 잘못돼(비율 오류)"), r.chartNote);
    const mk = ok200(await W("viewer", "evalResult", { term_id: I.term, view: "mock", on_date: "2026-12-01" }));
    eq([mk.rounds[1].bad, mk.rows.find((x: J) => x.student.student_id === I.가).by[2]], [why, { conv: null, rank: null }]);
  }
  // 그 회만 넣은 리포트: 본 학생은 비율 때문에, 안 본 학생은 안 봐서 리포트가 없다
  await sql`update class.report_periods set mock_ids = ${[I.m2]} where term_id = ${I.term}`;
  const lone = (await rep()).students as J[];
  eq([I.가, I.나].map((id) => { const x = lone.find((s) => s.student_id === id)!; return [x.has, x.none]; }), [[false, "ratio"], [false, "absent"]]);
  await sql`update class.report_periods set mock_ids = ${[I.m1, I.m2]} where term_id = ${I.term}`;
  await conv("1.2");
  eq([await ev(), await rep()], [ev0, rep0], "고치면 전과 같은 값");
  await sql`delete from class.report_periods where term_id = ${I.term}`;
}});

Deno.test({ name: "환산 만점이 200 이 아닌 시험(200 을 넘음 · 못 미침): 평가 · 리포트 · 리포트 만들기가 그 회의 만점을 보냄 · 안전선 셈은 그대로 · 고치면 칸이 없어짐", ...opts, fn: async () => {
  const ev = async () => ok200(await W("viewer", "evalClass", { term_id: I.term, class_id: I.A })), rep = async () => ok200(await W("viewer", "reportData", { term_id: I.term, class_id: I.A, k: 1 }));
  const sets = async () => (ok200(await W("viewer", "reportSets", { term_id: I.term })).mocks as J[]).find((m) => m.id === I.m2)!;
  const conv = async (sci: string) => await sql`update assess.assessments set config = jsonb_set(config, '{conv,sci}', to_jsonb(${sci}::text)) where id = ${I.m2}`;
  await sql`insert into class.report_periods (term_id, no, name, mock_ids) values (${I.term}, 1, ${"가상 기간"}, ${[I.m1, I.m2]})`;
  const ev0 = await ev(), rep0 = await rep(), of = (p: J) => p.reports.find((x: J) => x.student_id === I.가);
  eq([ev0.rounds.some((x: J) => "full" in x), "odd_rounds" in rep0, "full" in of(rep0).chart, "full" in await sets()], [false, false, false, false], "200 이면 칸이 없음(응답이 전과 같음)");
  for (const [sci, full] of [["1", 180], ["2", 240]] as const) { // 수학 100 × 1.2 + 과학 60 × 비율
    await conv(sci);
    const e = await ev(), p = await rep(), r = of(p);
    eq([e.rounds.map((x: J) => x.full), (await sets()).full, p.odd_rounds], [[undefined, full], full, [{ name: "2회", full }]], `${full}`);
    eq([r.mock.map((m: J) => m.conv.max), r.chart.full, r.kpi[0].l], [[200, full], { 2: full }, `모의고사 환산 총점 (만점 200 · ${full})`], "회마다 제 만점");
    ok(r.summary.auto.includes(`(만점 1회 200점, 2회 ${full}점)`), r.summary.auto);
    eq(r.adm.map((a: J) => [a.cut, a.rounds]), of(rep0).adm.map((a: J) => [a.cut, a.rounds]), "안전선은 그대로");
  }
  await conv("4/3");
  eq([await ev(), await rep()], [ev0, rep0], "고치면 전과 같은 값");
  await sql`delete from class.report_periods where term_id = ${I.term}`;
}});

Deno.test({ name: "빼기: 입력 권한 · 수강생만 · 그 회를 그 학생 셈에서 뺌 · 끄면 되돌아옴 · 모의고사 영역은 그대로", ...opts, fn: async () => {
  const before = await mockPrint();
  eq((await W("viewer", "mockSkipSave", { term_id: I.term, mock_id: I.r1, student_id: I.가, skip: true })).status, 403, "열람 권한");
  eq((await W("tch", "mockSkipSave", { term_id: I.term, mock_id: I.r1, student_id: I.밖, skip: true })).status, 400, "수강생이 아님");
  eq((await W("tch", "mockSkipSave", { term_id: I.term, mock_id: I.r1, student_id: I.가, skip: "y" })).status, 400, "켬·끔만");
  eq((await W("tch", "mockSkipSave", { term_id: I.term, mock_id: I.r1, student_id: I.가, skip: true, reason: "ㄱ".repeat(101) })).status, 400, "까닭 101자는 자르지 않고 거절");
  // 옛 모양 빼기 기록(학생 · 회차 id · 까닭 없음 · 객체가 아닌 detail)이 있어도 읽다가 깨지지 않음(총괄 결정 12-22)
  await sql`insert into core.audit_log (email, workspace_id, area, action, detail) values (${"owner@test.kr"}, ${"weiz"}, ${"scores_weekly"}, ${"모의고사 빼기"}, ${sql.json({ term: I.term, round: 1, skip: true })}), (${"owner@test.kr"}, ${"weiz"}, ${"scores_weekly"}, ${"모의고사 빼기"}, ${sql.json("옛 모양")})`;
  ok200(await W("tch", "mockSkipSave", { term_id: I.term, mock_id: I.r1, student_id: I.가, skip: true, reason: `  시험 날 결석(가상)${"ㄱ".repeat(89)}  ` }));
  let s1 = await sheet(1);
  eq([rowOf(s1, I.가).state, rowOf(s1, I.가).rank, rowOf(s1, I.나).rank, s1.cnt, (await rounds())[0].skipped], ["빼기", null, 2, 3, 1], "남은 셋 = 라 · 나 · 다(과학만)");
  const ev = ok200(await W("viewer", "evalClass", { term_id: I.term, class_id: I.A }));
  near(ev.rows.find((r: J) => r.student_id === I.가).mock100, 60, "가 = 2회만(120 / 2 / 1)");
  // 평가 자료의 빼기 · 까닭(앞뒤 빈칸 지움 · 100자 그대로) · 뺀 분 · 바뀐 내역(학생 · 회 · 까닭)
  const sk = (ev.skips as J[]).filter((x) => x.student_id === I.가);
  eq([sk.length, sk[0].mock_id, sk[0].reason.length, sk[0].reason.startsWith("시험 날 결석(가상)")], [1, I.r1, 100, true], "evalClass skips");
  eq(typeof ev.mock_mode, "string", "셈 방식");
  const lg = ok200(await W("viewer", "classLog", { term_id: I.term, screen: "dash" })).rows as J[];
  const k = lg.filter((x) => x.target === "mock_skip");
  eq([k[0].kind_ko, k[0].student_id, k[0].label, k[0].field_ko.startsWith("까닭: 시험 날 결석(가상)")], ["빼기", I.가, "1회", true], "바뀐 내역 맨 위 = 이 빼기");
  ok(k.some((x) => x.student_id == null && x.field_ko === "까닭 없음" && x.label === "1회"), "옛 모양 기록은 학생 · 까닭 없이");
  ok200(await W("tch", "mockSkipSave", { term_id: I.term, mock_id: I.r1, student_id: I.가, skip: false }));
  s1 = await sheet(1);
  eq([rowOf(s1, I.가).state, rowOf(s1, I.가).rank, s1.cnt], ["응시", 2, 4]);
  eq(await mockPrint(), before, "모의고사 영역 자료는 그대로(응시 줄 상태도)");
}});

Deno.test({ name: "결과 · 석차 기준 응시자 전체 · 회차 번호 바꾸기 · 평가에서 빼기 · 다시 넣기(점수 · 학생 빼기 · 석차 기준은 남음)", ...opts, fn: async () => {
  const x = (await rounds())[0];
  eq((await W("mgr", "termMockSave", { term_id: I.term, id: I.r1, ver: x.ver + 9, assessment_id: I.m1 })).status, 409, "낡은 ver");
  ok200(await W("mgr", "termMockSave", { term_id: I.term, id: I.r1, ver: x.ver, assessment_id: I.m1, rank_basis: "all" }));
  const s1 = await sheet(1);
  eq([rowOf(s1, I.밖).rank, rowOf(s1, I.라).rank, s1.cnt], [1, 2, 5], "응시자 전체 → 밖도 석차");
  const mk = ok200(await W("viewer", "evalResult", { term_id: I.term, view: "mock", on_date: "2026-12-01" }));
  eq(mk.rounds.map((r: J) => r.no), [1, 2]);
  eq(mk.rows[0].student.student_id, I.가, "합계 석차 1 = 가(116 + 120 = 236)");
  const out = mk.rows.find((r: J) => r.student.student_id === I.밖);
  near(out.sum, 188, "밖 = 1회만 188"); eq([out.out, out.class_id], [true, null], "특강 밖 응시자 표시");
  const y = (await rounds())[0];
  ok200(await W("mgr", "termMockSave", { term_id: I.term, id: I.r1, ver: y.ver, no: 5, assessment_id: I.m1, rank_basis: "all" }));
  const before = await mockPrint();
  const z = (await rounds()).find((r) => r.no === 5)!;
  ok200(await W("mgr", "termMockDelete", { term_id: I.term, id: z.id, ver: z.ver }));
  eq((await rounds()).map((r) => r.no), [2], "빼면 이 학기 회차에서 빠짐");
  eq(await mockPrint(), before, "모의고사 점수는 그대로");
  I.r1 = ok200(await W("mgr", "termMockSave", { term_id: I.term, no: 1, assessment_id: I.m1 })).id; // 다시 넣음(아래 같이 쓰기 시험용)
  const back = (await rounds())[0];
  eq([back.no, back.rank_basis], [1, "all"], "다시 넣으면 석차 기준 그대로");
  eq((await W("mgr", "termMockDelete", { term_id: I.term, assessment_id: I.m1, ver: back.ver + 1 })).status, 409, "낡은 ver 로는 빼지 못함");
  eq((await W("tch", "termMockDelete", { term_id: I.term, assessment_id: I.m1, ver: back.ver })).status, 403, "입력 권한으로는 빼지 못함");
}});

Deno.test({ name: "같이 쓰기: 빼기 켜기 둘 · 빼기와 풀기 · 새 회차 번호 둘", ...opts, fn: async () => {
  // 빼기 켜기 둘: 둘 다 성공하고 줄은 하나(on conflict do nothing)
  await race(["mockSkipSave"], { rounds: 10, ok: 2,
    setup: async () => { await sql`delete from class.course_mock_skips`; },
    calls: same(2, () => W("tch", "mockSkipSave", { term_id: I.term, mock_id: I.r1, student_id: I.나, skip: true })),
    check: async () => eq((await sql`select count(*)::int as n from class.course_mock_skips`)[0].n, 1),
  });
  // 학생 빼기와 시험 빼기: 시험 빼기가 먼저면 학생 빼기는 404(없는 회차), 학생 빼기가 먼저면 둘 다 되고 그 줄은 남음(다시 넣으면 그대로)
  await race(["termMockDelete", "mockSkipSave"], { rounds: 10,
    setup: async () => {
      await sql`delete from class.course_mocks where course_id = ${I.course} and no = 9`;
      const m = await mkMock(90 + Math.floor(Math.random() * 9), "2026-11-07", { [I.가]: [20, 20, 20, 20, 15, 15] }).catch(async () => (await sql`select id::int as id from assess.assessments where school_year = 2091 and round >= 90 order by id desc limit 1`)[0].id as number);
      const r = ok200(await W("mgr", "termMockSave", { term_id: I.term, no: 9, assessment_id: m }));
      return { id: r.id, ver: r.ver };
    },
    calls: [(x: J) => W("mgr", "termMockDelete", { term_id: I.term, id: x.id, ver: x.ver }), (x: J) => W("tch", "mockSkipSave", { term_id: I.term, mock_id: x.id, student_id: I.가, skip: true })],
    check: async (rs: J[]) => {
      eq(rs[0].status, 200);
      ok([200, 404].includes(rs[1].status), String(rs[1].status));
      eq((await rounds()).some((r) => r.no === 9), false);
    },
  });
  // 새 회차 번호 둘(같은 학기 · 다른 모의고사): 번호가 겹치지 않는다
  await race(["termMockSave"], { rounds: 6, ok: 2,
    setup: async (i: number) => {
      await sql`delete from class.course_mocks where course_id = ${I.course} and assessment_id not in (${I.m1}, ${I.m2})`;
      return [await mkMock(70 + i * 2, "2026-11-14", {}), await mkMock(71 + i * 2, "2026-11-21", {})];
    },
    calls: [(m: number[]) => W("mgr", "termMockSave", { term_id: I.term, assessment_id: m[0] }), (m: number[]) => W("mgr", "termMockSave", { term_id: I.term, assessment_id: m[1] })],
    check: (rs: J[]) => eq(new Set(rs.map((r) => r.json.no)).size, 2),
  });
}});

Deno.test({ name: "평가의 모의 몫(과목마다): 과목 생물 = 영역 생명과학 — 이름이 달라도 그 과목 점수가 들어감 · 설정이 볼 영역 이름(classUsage areas)", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "course", name: "이름 과정" }));
  const pick = async (k: string) => ok200(await W("owner", "classMeta"))[k].filter((x: J) => x.course_id === c);
  const c = ok200(await W("owner", "classMeta")).courses.find((x: J) => x.name === "이름 과정").id as number;
  ok200(await W("owner", "classSetup", { kind: "term", course_id: c, name: "1차", starts_on: "2026-09-01", ends_on: "2026-12-31" }));
  for (const [name, category] of [["대수", "수학"], ["생물", "과학"], ["화학", "과학"]]) ok200(await W("owner", "classSetup", { kind: "subject", course_id: c, name, category }));
  ok200(await W("owner", "classSetup", { kind: "class", course_id: c, name: "C반" }));
  const term = (await pick("terms"))[0].id, cls = (await pick("classes"))[0].id, sub = Object.fromEntries((await pick("subjects")).map((s: J) => [s.name, s.id]));
  const sess = ok200(await W("owner", "sessionSave", { term_id: term, on_date: "2026-09-05", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: cls, subject_id: sub.대수 }] })).sessions[0].id;
  await sql`insert into class.sessions (term_id, on_date, start_t, week_label) values (${term}, '2026-09-06', '10:00', '1주차'), (${term}, '2026-09-07', '10:00', '1주차')`;
  await sql`insert into class.session_cells (session_id, class_id, subject_id) select id, ${cls}, case on_date when '2026-09-06' then ${sub.생물}::bigint else ${sub.화학}::bigint end from class.sessions where term_id = ${term} and id <> ${sess}`;
  for (const s of [I.가, I.나]) await sql`insert into class.enrollments (course_id, student_id, class_id, status) values (${c}, ${s}, ${cls}, 'active')`;
  const mock = async (round: number, bio: string) => {
    const id = await mkMock(round, "2026-09-12", { [I.가]: [20, 20, 30, 30, 24, 15], [I.나]: [10, 10, 15, 15, 9, 15] });
    await sql`update assess.items set area = ${bio} where assessment_id = ${id} and area = '물리'`;
    await sql`update assess.assessments set config = ${sql.json({ conv: { math: "1.2", sci: "4/3" }, areas: { math: ["대수", "기하", "조합"], sci: [bio, "화학"] } })} where id = ${id}`;
    return id;
  };
  const m = await mock(31, "생명과학");
  ok200(await W("mgr", "termMockSave", { term_id: term, assessment_id: m }));
  const r0 = ok200(await W("mgr", "rulesGet", { course_id: c })).rules;
  ok200(await W("mgr", "rulesSave", { course_id: c, ...r0, mock_mode: "subject" }));
  const ev = ok200(await W("viewer", "evalClass", { term_id: term, class_id: cls }));
  const of = (sid: string) => ev.rows.find((r: J) => r.student_id === sid).comp;
  eq([of(I.가)[sub.생물].mock, of(I.나)[sub.생물].mock, of(I.가)[sub.화학].mock], [80, 30, 50], "생물 = 생명과학 24/30 · 9/30");
  eq(ev.mock_miss, []);
  eq(ok200(await W("mgr", "classUsage", { course_id: c })).areas.map((a: J) => [a.term_id, a.cat, a.area]), [[term, "과학", "생명과학"], [term, "과학", "화학"], [term, "수학", "기하"], [term, "수학", "대수"], [term, "수학", "조합"]]);
  // 맞는 이름이 없으면 그 과목에는 시험 점수가 안 들어감(넣은 값이 하나도 없는 과목은 셈에서 과목째 빠짐)
  await sql`update assess.items set area = '생태' where assessment_id = ${m} and area = '생명과학'`;
  const no = ok200(await W("viewer", "evalClass", { term_id: term, class_id: cls })).rows.find((r: J) => r.student_id === I.가).comp;
  eq([no[sub.생물], no[sub.화학].mock], [undefined, 50]);
}});

Deno.test({ name: "학년도 자동 목록(원장님 12-29): 과정의 학년도를 정하면 그 학년도 시험이 체크된 채 보이고 그 학기 기간 안에 본 시험만 들어감(12-31) · 빼면 모든 학기에서 빠짐 · 끝난 학기는 뒤 시험으로 안 바뀜 · 날짜 없는 시험은 목록에만", ...opts, fn: async () => {
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 학년도 과정" }));
  const c = ok200(await W("owner", "classMeta")).courses.find((x: J) => x.name === "가상 학년도 과정").id as number;
  for (const [name, a, b] of [["1차", "2030-03-01", "2030-06-30"], ["2차", "2030-07-01", "2030-12-31"]]) ok200(await W("owner", "classSetup", { kind: "term", course_id: c, name, starts_on: a, ends_on: b }));
  const [t1, t2] = ok200(await W("owner", "classMeta")).terms.filter((x: J) => x.course_id === c).map((x: J) => x.id) as number[];
  ok200(await W("owner", "classSetup", { kind: "subject", course_id: c, name: "대수", category: "수학" }));
  ok200(await W("owner", "classSetup", { kind: "class", course_id: c, name: "가상반" }));
  const cls = ok200(await W("owner", "classMeta")).classes.find((x: J) => x.course_id === c).id as number;
  await sql`insert into class.enrollments (course_id, student_id, class_id, status) values (${c}, ${I.가}, ${cls}, 'active')`;
  const mk = async (round: number, date: string | null, score: boolean) => { const id = await mkMock(round, date, { [I.가]: score ? [20, 20, 30, 30, 30, 30] : [null, null, null, null, null, null] }); await sql`update assess.assessments set school_year = 2031 where id = ${id}`; return id; };
  const m1 = await mk(51, "2030-04-06", true), m2 = await mk(52, "2030-08-03", true), m3 = await mk(53, null, false);
  const at = async (term_id: number) => { const x = ok200(await W("viewer", "evalRounds", { term_id })); return { year: x.year, rounds: (x.rounds as J[]).map((r) => [r.no, r.assessment_id]), list: (x.year_mocks as J[]).map((r) => [r.assessment_id, r.on, r.no, r.has]), raw: x.year_mocks as J[] }; };
  eq([(await at(t1)).year, (await at(t1)).list], [null, []], "학년도를 모르면 빈 목록");
  const set = (value: unknown, from: unknown, who = "owner") => W(who, "setupCell", { kind: "course", id: c, field: "school_year", value, from });
  for (const v of [1999, 2101, 2030.5, "이천"]) eq((await set(v, null)).status, 400, `학년도 ${v}`);
  eq((await set(2031, null, "tch")).status, 403, "관리 권한만");
  ok200(await set(2031, null));
  eq(await at(t1).then((x) => [x.year, x.rounds, x.list]), [2031, [[51, m1]], [[m1, true, 51, true], [m2, true, null, true], [m3, true, null, false]]], "1차 = 1차가 끝나는 날까지 본 시험만");
  eq((await at(t2)).rounds, [[52, m2]], "2차 = 2차 기간에 본 시험만(1차에 본 1회는 안 들어감)");
  const early = async (term_id: number) => (await at(term_id)).raw.map((r) => r.early);
  eq([await early(t1), await early(t2)], [[null, null, null], [{ starts_on: "2030-07-01", next: "1차" }, null, null]], "시작 전에 본 시험은 어느 학기 것인지");
  // 이 학기가 끝난 뒤 시험(late): 1차에서 2회 = 2차에 들어감 · 2차에서는 없음. 어느 학기보다 뒤면 들어갈 학기가 없음(null). 손으로 넣어 둔 시험은 뒤에 봤어도 late 가 아님
  const late = async (term_id: number) => (await at(term_id)).raw.map((r) => [r.assessment_id, r.late]), E1 = "2030-06-30", E2 = "2030-12-31";
  eq([await late(t1), await late(t2)], [[[m1, null], [m2, { ends_on: E1, next: "2차" }], [m3, null]], [[m1, null], [m2, null], [m3, null]]], "들어갈 학기");
  await sql`update assess.assessments set date = '2031-01-04' where id = ${m2}`;
  eq([(await late(t1))[1][1], (await late(t2))[1][1]], [{ ends_on: E1, next: null }, { ends_on: E2, next: null }], "들어갈 학기가 아직 없음");
  await sql`update assess.assessments set date = '2030-12-31' where id = ${m2}`;
  eq([(await late(t1))[1][1], (await late(t2))[1][1], (await at(t2)).rounds.length], [{ ends_on: E1, next: "2차" }, null, 1], "끝나는 날 당일은 들어감");
  await sql`update assess.assessments set date = '2030-07-01' where id = ${m2}`;
  eq([(await late(t1))[1][1], (await early(t2))[1], (await at(t2)).rounds], [{ ends_on: E1, next: "2차" }, null, [[52, m2]]], "시작하는 날 당일은 들어감");
  // 학기와 학기 사이에 본 시험은 어느 학기에도 안 들어가고 그렇다고 적는다. 시작 날이 빈 학기는 끝 날만 본다
  await sql`update class.terms set starts_on = '2030-07-08' where id = ${t2}`;
  eq([(await at(t1)).rounds, (await at(t2)).rounds, (await late(t1))[1][1], (await early(t2))[1]], [[[51, m1]], [], { ends_on: E1, next: null }, { starts_on: "2030-07-08", next: null }], "학기 사이");
  await sql`update class.terms set starts_on = null where id = ${t2}`;
  eq((await at(t2)).rounds, [[51, m1], [52, m2]], "시작 날이 없는 학기");
  await sql`update class.terms set starts_on = '2030-07-01' where id = ${t2}`;
  await sql`insert into class.term_mocks (term_id, assessment_id, no) values (${t1}, ${m2}, 52)`;
  eq([(await late(t1))[1][1], (await at(t1)).list[1][2]], [null, 52], "손으로 넣어 둔 시험은 이 학기에 들어감");
  await sql`delete from class.term_mocks where term_id = ${t1} and assessment_id = ${m2}`;
  await sql`update assess.assessments set date = '2030-08-03' where id = ${m2}`;
  const mock100 = async (term_id: number) => ok200(await W("viewer", "evalClass", { term_id, class_id: cls })).rows[0]?.mock100;
  const was = [await mock100(t1), await mock100(t2)];
  near(was[0], 100, "1차 = 만점 한 회"); near(was[1], 100, "2차 = 만점 두 회");
  // 학생 빼기는 과정 것: 2차에서 빼면 1차의 같은 시험에서도 빠지고, 시험을 뺐다 다시 넣어도 남는다
  //   (두 학기에 같은 시험이 있게 1회를 2차에 손으로 이어 둔다 — 손으로 이은 시험은 기간 밖이어도 그 학기에 들어감)
  await sql`insert into class.term_mocks (term_id, assessment_id, no) values (${t2}, ${m1}, 51)`;
  eq([(await at(t2)).rounds, (await early(t2))[0]], [[[51, m1], [52, m2]], null], "손으로 이은 앞 학기 시험은 그대로");
  const idIn = async (term_id: number) => (ok200(await W("viewer", "evalRounds", { term_id })).rounds as J[]).find((r) => r.assessment_id === m1)!.id;
  const id1 = await idIn(t2);
  ok200(await W("tch", "mockSkipSave", { term_id: t2, mock_id: id1, student_id: I.가, skip: true, reason: "가상 까닭" }));
  const sk = ok200(await W("viewer", "evalClass", { term_id: t1, class_id: cls })).skips as J[];
  eq(sk.map((x) => [x.student_id, x.reason]), [[I.가, "가상 까닭"]], "1차 화면에도 까닭과 함께");
  await sql`delete from class.term_mocks where term_id = ${t2} and assessment_id = ${m1}`;
  // 시험 빼기(어느 학기에서 해도 과정 전체)
  const v0 = (await at(t1)).raw.find((x) => x.assessment_id === m1)!.ver;
  eq(v0, 0, "손대지 않은 시험은 줄이 없음");
  ok200(await W("mgr", "termMockDelete", { term_id: t1, assessment_id: m1, ver: v0 }));
  eq([(await at(t1)).rounds, (await at(t2)).rounds, (await at(t2)).list[0]], [[], [[52, m2]], [m1, false, null, true]], "빼면 두 학기에서 빠지고 목록에는 남음");
  ok200(await W("mgr", "termMockSave", { term_id: t2, assessment_id: m1, ver: 1 }));
  eq([(await at(t1)).rounds, (ok200(await W("viewer", "evalClass", { term_id: t1, class_id: cls })).skips as J[]).length], [[[51, m1]], 1], "다시 넣으면 학생 빼기도 그대로");
  ok200(await W("tch", "mockSkipSave", { term_id: t1, mock_id: await idIn(t1), student_id: I.가, skip: false }));
  eq([await mock100(t1), await mock100(t2)], was, "되돌리면 값도 그대로");
  // 뒤에 새로 생긴 시험: 체크된 채 2차에만 들어가고, 끝난 1차 값은 그대로
  const e1 = JSON.stringify(ok200(await W("viewer", "evalClass", { term_id: t1, class_id: cls })));
  const m4 = await mk(54, "2030-10-05", true);
  eq([(await at(t2)).rounds, JSON.stringify(ok200(await W("viewer", "evalClass", { term_id: t1, class_id: cls }))) === e1], [[[52, m2], [54, m4]], true]);
  // 0055: 모의 종합 반영을 끈 시험은 저절로 들어가지 않음 · 체크하면 들어감 · 체크가 반영 값보다 먼저 · 반영을 켜면 저절로 들어감
  const before5 = await at(t2), m5 = await mk(55, "2030-10-12", true), onOff = async (v: boolean, id = m5) => { await sql`update assess.assessments set in_mock_total = ${v} where id = ${id}`; };
  await onOff(false);
  const five = async (term_id: number) => { const x = await at(term_id), r = x.raw.find((y) => y.assessment_id === m5)!; return [r.on, r.total_off ?? false, r.no, r.ver, x.rounds.some(([, id]) => id === m5)]; };
  const inSets = async () => (ok200(await W("viewer", "reportSets", { term_id: t2 })).mocks as J[]).find((m) => m.id === m5)?.on;
  eq([await five(t2), await inSets(), (await at(t2)).rounds], [[false, true, null, 0, false], false, before5.rounds], "끈 시험: 목록에는 체크되지 않은 채, 평가 회차는 그대로 · 리포트 만들기에서도 처음에 고르지 않음");
  await onOff(true);
  eq([await five(t2), await inSets()], [[true, false, 55, 0, true], true], "반영을 켜면 저절로 들어감");
  await onOff(false);
  ok200(await W("mgr", "termMockSave", { term_id: t2, assessment_id: m5, ver: 0 }));
  eq(await five(t2), [true, true, 55, 1, true], "끈 채로 체크하면 들어감");
  ok200(await W("mgr", "termMockDelete", { term_id: t2, assessment_id: m5, ver: 1 }));
  await onOff(true);
  eq(await five(t2), [false, false, null, 2, false], "체크를 풀어 두면 반영을 켜도 들어가지 않음");
  await onOff(false, m1);
  eq((await at(t2)).rounds, before5.rounds, "전에 손으로 체크해 둔 시험은 반영을 꺼도 그대로");
  await onOff(true, m1);
  // 체크칸을 건드리지 않고 석차 기준 · 해설 날 · 번호만 고치면 넣기 값은 빈 채 → 그 뒤에도 종합 반영을 끄면 빠지고 켜면 들어감. 체크칸을 누르면 그때부터 체크가 먼저
  const m6 = await mk(56, "2030-10-19", true), M6 = { term_id: t2, assessment_id: m6 };
  const six = async () => { const x = await at(t2), r = x.raw.find((y) => y.assessment_id === m6)!, [d] = await sql`select included, rank_basis from class.course_mocks where course_id = ${c} and assessment_id = ${m6}`; return [d.included, d.rank_basis, r.on, r.ver, x.rounds.some(([, id]) => id === m6)]; };
  ok200(await W("mgr", "termMockSave", { ...M6, ver: 0, rank_basis: "all" }));
  eq(await six(), [null, "all", true, 1, true], "석차 기준만 고침");
  const id6 = (ok200(await W("viewer", "evalRounds", { term_id: t2 })).rounds as J[]).find((r) => r.assessment_id === m6)!.id;
  ok200(await W("mgr", "termMockSave", { ...M6, id: id6, ver: 1, review_on: "2030-10-20" }));
  ok200(await W("mgr", "termMockSave", { ...M6, id: id6, ver: 2, no: 60 }));
  eq(await six(), [null, "all", true, 3, true], "해설 날 · 번호만 고침");
  await onOff(false, m6);
  eq(await six(), [null, "all", false, 3, false], "반영을 끄면 빠짐(고쳐 둔 석차 기준은 남음)");
  await onOff(true, m6);
  eq(await six(), [null, "all", true, 3, true], "다시 켜면 들어감");
  ok200(await W("mgr", "termMockDelete", { ...M6, ver: 3 }));
  eq(await six(), [false, "all", false, 4, false], "넣기 값이 빈 시험도 체크를 풀 수 있음");
  ok200(await W("mgr", "termMockSave", { ...M6, ver: 4 }));
  ok200(await W("mgr", "termMockSave", { ...M6, ver: 5, rank_basis: "course" }));
  await onOff(false, m6);
  eq(await six(), [true, "course", true, 6, true], "직접 체크한 시험은 그 뒤에 석차 기준을 고쳐도 · 반영을 꺼도 그대로");
  // 기간에 본 시험이 한 회도 없는 학기: 기록표 방식(빈 항목 0점)이어도 모의 몫을 빼고 셈(원장님 12-31). 앞날로 잡아 둔 시험만 있어도 같고, 시험 날이 지났으면 전과 같이 0점
  ok200(await W("owner", "rulesSave", { course_id: c, weights: { att: 5, book: 5, beh: 10, hw: 15, act: 5, test: 25, mock: 35 }, cat_weights: { 수학: 60, 과학: 40 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 0,
    alert: { drop: 15, gap: 20, rep: 2, days: 7 }, mock_default: {}, mock_mode: "avg", act_mode: "grade", test_mode: "review" }));
  const [{ id: t3 }] = await sql`insert into class.terms (course_id, name, starts_on, ends_on, sort) values (${c}, '3차', '2031-01-01', '2031-06-30', 3) returning id::int as id`;
  const sj = ok200(await W("owner", "classMeta")).subjects.find((x: J) => x.course_id === c).id as number;
  await sql`insert into class.review_scores (term_id, subject_id, student_id, no, score, state, class_id) values (${t3}, ${sj}, ${I.가}, 1, 80, '응시', ${cls})`;
  await sql`insert into class.carried_counts (term_id, subject_id, student_id, abs, late, book, beh) values (${t3}, ${sj}, ${I.가}, 1, 0, 0, 0)`;
  const mockOf = async () => { const d = ok200(await W("viewer", "evalClass", { term_id: t3, class_id: cls })), r = (d.rows as J[]).find((x) => x.student_id === I.가)!; return [d.rounds.length, r.comp[sj].mock, r.comp[sj].off.includes("mock")]; };
  eq(await mockOf(), [0, null, true], "시험 없는 학기");
  const far = await mk(57, "2031-02-01", false);
  eq(await mockOf(), [1, null, true], "앞날 시험만");
  await sql`update assess.assessments set date = '2031-01-02' where id = ${far}`;
  await sql`update class.terms set starts_on = '2020-01-01', ends_on = '2020-12-31' where id = ${t3}`;
  await sql`update assess.assessments set date = '2020-02-01' where id = ${far}`;
  eq((await mockOf())[1], 0, "시험 날이 지났는데 점수가 없으면 전과 같이 0점(빈 항목)");
  // 학년도를 비우면 과정 이름 앞 네 자리
  ok200(await set(null, 2031));
  for (const [name, year] of [["2031 가상 이름 과정", 2031], ["2031학년도가상", 2031], ["가상 2031", null], ["20312 가상", null]] as const) {
    ok200(await W("owner", "setupCell", { kind: "course", id: c, field: "name", value: name }));
    eq((await at(t1)).year, year, name);
  }
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
