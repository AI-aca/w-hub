// 학생 한 명 화면 탭 조회(studentScores · studentClass · studentAdmission)와 실전특강 수강 바뀐 내역(반 이동 W2반 → W3반) 서버 시험.
// 가상 자료만. 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
//   반 이동: 추가 → 이동 → 다시 이동 → 빼기 → 다시 수강, 두 사람 동시 저장, 반 이름 바꾼 뒤 옛 기록, 권한 없는 사람, 과정 단위 조회
//   탭 조회: 권한 조합(원장 / 센터 관리자 / 실전특강만 / 내신만 / 다른 센터 / 학생 영역 없음 / 입시 센터 밖), 기록 0건, 보관 학생, 안 열린 영역,
//            값이 각 영역 화면 조회(mockScoresOf · naesinQuery · evalClass · focusData · admList)와 같음
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { asReport } from "./as_report.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8098);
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
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string, name = email) => (await call({ action: "login", credential: await googleToken({ email, name }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {}, C: Record<string, number> = {}, S: Record<string, string> = {}, I: J = {};
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
const y = Number(today.slice(0, 4));
/** 오늘에서 n 일 뒤(음수 = 앞). 학기 · 지난 수업은 이것으로 만든다 — '올해 3월 7일'은 1월 1일부터 그날까지 앞날이다 */
const day = (n: number) => new Date(Date.parse(today + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const past = day(-30);

const m = (area: string, role: string, cids: number[] | null = null) => ({ workspace_id: "weiz", area, role, center_ids: cids });
const enr = async (sid: string) => ((await W(T.owner, "rosterList", { course_id: I.course })).json.rows as J[]).find((r) => r.student_id === sid)!;
const save = (tok: string, sid: string, e: J, b: J) => W(tok, "rosterSave", { course_id: I.course, student_id: sid, ver: e.ver, class_id: e.class_id, scores: e.scores, note: e.note, status: e.status, ...b });

Deno.test({ name: "준비: 영역 켜기(입시는 꺼 둠)·계정 권한 조합·학생·실전특강 과정(학기·반·과목·회차)·모의고사·내신 줄", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr", "원장");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) if (c.workspace_id === "weiz") C[c.name] = c.id;
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'scores_naesin', 'class', 'scores_weekly')`;
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  const songdo = [C["송도"]], cheongna = [C["청라"]];
  const users: [string, string, J[]][] = [
    ["cadm", "소라관리", [m("students", "admin", songdo), m("scores_naesin", "admin", songdo), m("scores_mock", "viewer"), m("class", "editor"), m("scores_weekly", "viewer"), m("admission", "viewer", songdo)]],
    ["cls", "실전강사", [m("students", "viewer"), m("class", "editor"), m("scores_weekly", "viewer")]],
    ["cls2", "실전강사둘", [m("students", "viewer"), m("class", "editor")]],
    ["nae", "내신강사", [m("students", "viewer"), m("scores_naesin", "viewer")]],
    ["oth", "다래관리", [m("students", "viewer", cheongna), m("scores_naesin", "viewer", cheongna), m("scores_mock", "viewer"), m("class", "viewer"), m("scores_weekly", "viewer"), m("admission", "viewer", cheongna)]],
    ["adx", "입시다래", [m("students", "viewer"), m("admission", "viewer", cheongna)]],
    ["clsv", "수업열람", [m("class", "viewer")]],
  ];
  for (const [u, name, ms] of users) {
    await login(`${u}@test.kr`, name);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`${u}@test.kr`, name);
  }
  for (const n of ["기록가", "기록영", "기록보"]) S[n] = ok200(await W(T.owner, "studentSave", { name: n, center_id: C["송도"] })).id;
  S.청라 = ok200(await W(T.owner, "studentSave", { name: "기록청", center_id: C["청라"] })).id;
  // 실전특강: 과정 · 오늘이 걸친 학기 · 반 W2·W3 · 과목 · 회차 하나
  ok200(await W(T.owner, "classSetup", { kind: "course", name: "2028 영재학교반" }));
  let meta = (await W(T.owner, "classMeta")).json;
  I.course = meta.courses[0].id;
  ok200(await W(T.owner, "classSetup", { kind: "term", course_id: I.course, name: "지난 학기", starts_on: day(-400), ends_on: day(-101) }));
  ok200(await W(T.owner, "classSetup", { kind: "term", course_id: I.course, name: "이번 학기", starts_on: day(-100), ends_on: day(100) }));
  ok200(await W(T.owner, "classSetup", { kind: "subject", course_id: I.course, name: "대수", category: "수학" }));
  for (const name of ["W2반", "W3반"]) ok200(await W(T.owner, "classSetup", { kind: "class", course_id: I.course, name }));
  meta = (await W(T.owner, "classMeta")).json;
  I.term = (meta.terms as J[]).find((t) => t.name === "이번 학기")!.id;
  I.sub = meta.subjects[0].id;
  I.W2 = (meta.classes as J[]).find((c) => c.name === "W2반")!.id;
  I.W3 = (meta.classes as J[]).find((c) => c.name === "W3반")!.id;
  const d = ok200(await W(T.owner, "sessionSave", { term_id: I.term, on_date: past, start_t: "18:30", end_t: "21:30", cells: [{ class_id: I.W2, subject_id: I.sub }, { class_id: I.W3, subject_id: I.sub }] }));
  I.sess = d.sessions[0].id;
  // 모의고사 하나에 기록가·기록보 응시
  I.mock = ok200(await W(T.owner, "mockCreate", { school_year: y + 2, round: 1, title: "가상 모의" })).id;
  ok200(await W(T.owner, "mockTakerAdd", { id: I.mock, student_ids: [S.기록가, S.기록보] }));
  // 내신: 소라·다래 과목과 시험, 기록가는 두 센터 시험에 줄이 있음(다래 줄은 소라만 보는 계정에게 안 보여야 함), 지운 줄은 안 보임
  for (const c of ["송도", "청라"]) ok200(await W(T.owner, "naesinSubjectSave", { center_id: C[c], name: "수학", layout: "basic" }));
  const [sc] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${C["송도"]}, '기록중', '중', 1) returning id::int as id`;
  const [sc2] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${C["청라"]}, '다래기록중', '중', 1) returning id::int as id`;
  const ex = async (c: string, sem: number, per: string) => ok200(await W(T.owner, "naesinExamEnsure", { center_id: C[c], school_year: y, semester: sem, period: per, subject: "수학" })).id as number;
  I.n1 = await ex("송도", 1, "중간"); I.n2 = await ex("송도", 1, "기말"); I.n3 = await ex("청라", 1, "중간");
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status) values
    (${I.n1}, ${S.기록가}, ${C["송도"]}, ${sc.id}, '중2', 88, '정상'),
    (${I.n2}, ${S.기록가}, ${C["송도"]}, ${sc.id}, '중2', 91, '정상'),
    (${I.n3}, ${S.기록가}, ${C["청라"]}, ${sc2.id}, '중2', 70, '정상'),
    (${I.n1}, ${S.기록보}, ${C["송도"]}, ${sc.id}, '중2', 60, '정상')`;
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, deleted_at, deleted_by) values
    (${I.n2}, ${S.기록보}, ${C["송도"]}, ${sc.id}, '중2', 1, '정상', now(), 'owner@test.kr')`;
}});

Deno.test({ name: "반 이동: 추가 → 이동 → 다시 이동 → 빼기 → 다시 수강, 바뀐 내역에 누가·과정·무엇에서 무엇으로(반은 그때 이름)", ...opts, fn: async () => {
  ok200(await W(T.cls, "rosterAdd", { course_id: I.course, student_ids: [S.기록가, S.기록보] }));
  ok200(await W(T.cls, "rosterAdd", { course_id: I.course, student_ids: [S.기록가] })); // 이미 있는 학생: 기록 안 남김
  ok200(await save(T.cls, S.기록가, await enr(S.기록가), { class_id: I.W2 }));
  ok200(await save(T.cadm, S.기록가, await enr(S.기록가), { class_id: I.W3 }));
  ok200(await save(T.cls, S.기록가, await enr(S.기록가), { status: "left" }));
  ok200(await save(T.cls, S.기록가, await enr(S.기록가), { status: "active", note: "다시 옴" }));
  ok200(await save(T.cls, S.기록보, await enr(S.기록보), { class_id: I.W2 }));
  const h = ok200(await W(T.clsv, "rosterHistory", { course_id: I.course })).rows as J[];
  const mine = h.filter((r) => r.student_id === S.기록가).reverse();
  eq(mine.map((r) => [r.what, r.by_name, r.course, r.changes]), [
    ["수강 추가", "실전강사", "2028 영재학교반", { 과정: ["", "2028 영재학교반"] }],
    ["반 이동", "실전강사", "2028 영재학교반", { 반: ["", "W2반"] }],
    ["반 이동", "소라관리", "2028 영재학교반", { 반: ["W2반", "W3반"] }],
    ["수강 빼기", "실전강사", "2028 영재학교반", { "수강 상태": ["수강 중", "그만둠"], "그만둔 날": ["", today] }],
    ["다시 수강", "실전강사", "2028 영재학교반", { "수강 상태": ["그만둠", "수강 중"], "다시 듣는 날": ["", today], 메모: ["", "다시 옴"] }],
  ]);
  eq(mine.every((r) => !("email" in r) && r.name === "기록가" && r.course_id === I.course), true, "사람은 이름만(이메일 안 보냄), 학생 이름·과정 번호");
  eq(h.filter((r) => r.student_id === S.기록보).length, 2, "기록보: 수강 추가 · 반 이동");
  // 학생 화면 바뀐 내역(studentGet): 수업 권한이 있으면 반 이동이 같은 목록에, 없으면 안 보임
  const g = ok200(await W(T.cls, "studentGet", { id: S.기록가 })).history as J[];
  const moves = g.filter((x) => x.area === "class");
  eq(moves.length, 5);
  eq([moves[2].action, moves[2].name, moves[2].email, moves[2].detail.course, moves[2].detail.changes], ["반 이동", "소라관리", "", "2028 영재학교반", { 반: ["W2반", "W3반"] }]);
  ok(g.some((x) => x.area === "students" && x.action === "학생 등록"), "기본 정보 기록도 그대로");
  eq((ok200(await W(T.nae, "studentGet", { id: S.기록가 })).history as J[]).filter((x) => x.area === "class").length, 0, "수업·성적 주말반 권한 없으면 반 이동 안 보임");
}});

Deno.test({ name: "반 이동: 두 사람이 같은 때 저장하면 하나만 저장·기록, 반 이름을 바꿔도 옛 기록은 그때 이름, 권한 없는 사람은 못 고치고 못 봄", ...opts, fn: async () => {
  const e = await enr(S.기록보);
  const [a] = (await race(["rosterSave"], { statuses: [200, 409], calls: [() => save(T.cls, S.기록보, e, { class_id: I.W3 }), () => save(T.cls2, S.기록보, e, { status: "left" })] })).last;
  const h = (ok200(await W(T.owner, "rosterHistory", { course_id: I.course })).rows as J[]).filter((r) => r.student_id === S.기록보);
  eq(h.length, 3, "저장된 한 건만 기록");
  const after = await enr(S.기록보);
  eq(a.status === 200 ? [after.class_id, after.status] : [after.class_id, after.status], a.status === 200 ? [I.W3, "active"] : [I.W2, "left"]);
  // 반 이름 바꾸기 → 옛 기록은 그대로 W2반, 새 이동은 새 이름
  ok200(await W(T.owner, "classSetup", { kind: "class", course_id: I.course, id: I.W2, name: "W2반(옛)" }));
  const back = await enr(S.기록보);
  ok200(await save(T.cls, S.기록보, back, { class_id: I.W2, status: "active" }));
  const h2 = (ok200(await W(T.owner, "rosterHistory", { course_id: I.course })).rows as J[]).filter((r) => r.student_id === S.기록보);
  eq(h2[h2.length - 2].changes.반, ["", "W2반"], "옛 기록은 그때 이름");
  ok(JSON.stringify(h2[0].changes).includes("W2반(옛)"), "새 기록은 바뀐 이름");
  // 권한 없는 사람
  eq((await save(T.clsv, S.기록보, await enr(S.기록보), { class_id: I.W3 })).status, 403, "수업 열람은 반을 못 바꿈");
  eq((await W(T.nae, "rosterHistory", { course_id: I.course })).status, 403, "수업 권한 없으면 과정 기록 못 봄");
  eq((await call({ action: "rosterHistory", token: T.owner, ws: "yonsei", course_id: I.course })).status, 403, "다른 작업공간");
  eq((await W(T.owner, "rosterHistory", { course_id: 999999 })).status, 404, "없는 과정");
  // 기록가는 W3반 수강 중인 상태로 둔다(평가 시험용)
  eq([(await enr(S.기록가)).class_id, (await enr(S.기록가)).status], [I.W3, "active"]);
}});

Deno.test({ name: "탭 조회 [성적]: 권한 조합마다 모의고사·내신이 보이고 안 보임, 값은 각 화면 조회와 같음", ...opts, fn: async () => {
  const sc = async (u: string, id = S.기록가) => await W(T[u], "studentScores", { id });
  const own = ok200(await sc("owner"));
  const mockScreen = ok200(await W(T.owner, "mockScoresOf", { student_ids: [S.기록가] }));
  eq(own.mock, { exams: mockScreen.exams, rows: mockScreen.rows }, "모의고사 = mockScoresOf 와 같은 값");
  eq(own.mock.exams[0].id, I.mock, "건너갈 시험 번호");
  eq(own.naesin.rows.map((r: J) => [r.center, r.period, r.score]).sort(), [["송도", "기말", 91], ["송도", "중간", 88], ["청라", "중간", 70]], "원장: 두 센터 내신 줄");
  // naesinQuery(내신 화면)와 같은 값
  const nq = (ok200(await W(T.owner, "naesinQuery", { center_id: C["송도"], subject: "수학", school_year: y })).rows as J[]).filter((r) => r.student_id === S.기록가);
  eq(nq.map((r) => [r.period, r.score, r.school_name, r.grade]).sort(), own.naesin.rows.filter((r: J) => r.center === "송도").map((r: J) => [r.period, r.score, r.school_name, r.grade]).sort());
  ok(own.naesin.rows.every((r: J) => r.exam_id && r.center_id && r.subject === "수학" && r.school_year === y), "건너갈 값(시험·센터·과목·학년도)");
  const cadm = ok200(await sc("cadm"));
  eq([cadm.mock != null, cadm.naesin.rows.map((r: J) => r.center).sort()], [true, ["송도", "송도"]], "센터 관리자(소라): 다래 내신 줄 빠짐");
  const cls = ok200(await sc("cls"));
  eq([cls.mock, cls.naesin], [null, null], "실전특강만: 성적 묶음 없음");
  const nae = ok200(await sc("nae"));
  eq([nae.mock, nae.naesin.rows.length], [null, 3], "내신만(전체 센터): 모의고사 없음, 내신 셋");
  eq((await sc("oth")).status, 403, "다른 센터 학생: 학생 화면부터 막힘");
  eq((await sc("clsv")).status, 403, "학생 영역 권한 없음");
  // 기록 0건 · 보관 학생 · 지운 줄 · 영역 꺼짐
  const zero = ok200(await sc("owner", S.기록영));
  eq([zero.mock, zero.naesin], [{ exams: [], rows: [] }, { rows: [] }], "기록 0건 = 빈 목록(없음 아님)");
  ok200(await W(T.owner, "studentArchive", { id: S.기록보 }));
  const arch = ok200(await sc("owner", S.기록보));
  eq([arch.mock.rows.length, arch.naesin.rows.map((r: J) => r.score)], [1, [60]], "보관 학생도 기록 보임, 지운 내신 줄은 빠짐");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'scores_mock'`;
  eq(ok200(await sc("cadm")).mock, null, "모의고사 영역 꺼짐: 원장 아닌 사람은 없음");
  ok(ok200(await sc("owner")).mock != null, "원장은 꺼진 영역도 봄(영역 액션과 같음)");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`;
  eq((await W(T.owner, "studentScores", { id: "x" })).status, 400, "틀린 학생 번호");
}});

Deno.test({ name: "탭 조회 [실전특강]: 과정·반·평가 요약(evalClass 와 같음)·집중관리(focusData 와 같음)·리포트, 권한 조합", ...opts, fn: async () => {
  // 평가 자료: 기록가(W3반)에게 회차 기록
  // 앞 기대: 지난 수업(past)의 W3 칸에 기록가 저장 = 200(반 이력이 없던 때 — 과정 수강생이면 받음).
  // 새 기대(총괄 결정 msg_1c12b0de1a7e): 칸 하나 저장도 그 수업 날 그 반 학생만. 기록가는 오늘 반편성 표에서 W2 → W3 으로 옮겨 지난 수업 날에는 W2 였다
  //   → 그날 W2 칸 = 200, 그날 W3 칸 = 거절(그날 반 이름을 같이 줌), 옮긴 날(오늘)부터의 W3 칸 = 200.
  //   까닭: 반 이력 규칙(짜임 6절)대로면 그 학생은 지난 수업 날에 W2 였고, 그날 W3 칸에 기록이 들어가면 원장님 기록표의 "주차마다 그 주 반" 계산과 어긋난다.
  const no = await W(T.owner, "recordSave", { session_id: I.sess, class_id: I.W3, student_id: S.기록가, field: "att", value: "출석" });
  eq([no.status, no.json.code, no.json.class_id, no.json.class_name, no.json.on_date], [400, "not_in_class", I.W2, "W2반(옛)", past], "그날 W3 칸 = 거절(그날 반 W2)");
  ok200(await W(T.owner, "recordSave", { session_id: I.sess, class_id: I.W2, student_id: S.기록가, field: "att", value: "출석" }));
  const nowS = (ok200(await W(T.owner, "sessionSave", { term_id: I.term, on_date: today, start_t: "18:30", end_t: "21:30", cells: [{ class_id: I.W3, subject_id: I.sub }] })).sessions as J[])
    .find((x) => x.on_date === today)!.id;
  const cell = { session_id: nowS, class_id: I.W3 };
  for (const [field, value] of [["att", "출석"], ["hw", "A"], ["test", 80]] as [string, unknown][]) ok200(await W(T.owner, "recordSave", { ...cell, student_id: S.기록가, field, value }));
  ok200(await asReport(sql, I.term, [1], () => W(T.owner, "reportTextSave", { term_id: I.term, student_id: S.기록가, k: 1, body: "가상 총평" })));
  const own = ok200(await W(T.owner, "studentClass", { id: S.기록가 }));
  eq(own.courses.length, 1);
  const c = own.courses[0];
  eq([c.course_id, c.course, c.class_id, c.class_name, c.status, c.now, c.term_id, c.term], [I.course, "2028 영재학교반", I.W3, "W3반", "active", true, I.term, "이번 학기"], "건너갈 값(과정·학기·반)");
  const ev = ok200(await W(T.owner, "evalClass", { term_id: I.term, class_id: I.W3 }));
  const row = (ev.rows as J[]).find((r) => r.student_id === S.기록가)!;
  ok(row.final != null, "평가 값이 있음");
  eq([c.weekly.eval.final, c.weekly.eval.rank, c.weekly.eval.avg, c.weekly.eval.n], [row.final, row.rank, ev.st.final, ev.st.n], "평가 = evalClass 와 같음");
  eq(c.weekly.eval.mock_n, row.trend.length, "모의고사 번수 = 그 학생이 본 회(학생 상세와 같음)");
  const fd = ok200(await W(T.owner, "focusData", { term_id: I.term }));
  const fc = (fd.classes as J[]).find((x) => x.id === I.W3)!;
  eq([c.weekly.focus.k, c.weekly.focus.in_focus], [fd.k, (fc.focus as J[]).some((x) => x.student_id === S.기록가)], "집중관리 = focusData 와 같음");
  eq(c.weekly.reports.map((r: J) => [r.term_id, r.k]), [[I.term, 1]], "저장된 리포트");
  const cls = ok200(await W(T.cls, "studentClass", { id: S.기록가 }));
  eq(cls.courses[0].weekly.eval.final, row.final, "실전특강 강사: 평가 보임");
  const cls2 = ok200(await W(T.cls2, "studentClass", { id: S.기록가 }));
  eq([cls2.courses[0].class_name, cls2.courses[0].weekly, cls2.see_eval], ["W3반", null, false], "수업 권한만: 과정·반은 보이고 평가는 없음");
  eq(ok200(await W(T.nae, "studentClass", { id: S.기록가 })).courses, null, "내신만: 실전특강 묶음 없음");
  eq((await W(T.oth, "studentClass", { id: S.기록가 })).status, 403, "다른 센터 학생");
  eq(ok200(await W(T.owner, "studentClass", { id: S.기록영 })).courses, [], "수강 0건 = 빈 목록");
  const arch = ok200(await W(T.owner, "studentClass", { id: S.기록보 })).courses[0];
  // 7-1절(새 과정 기본, 항목 186): 넣은 값이 하나도 없는 과목은 과목째 뺌 → 기록 없는 학생은 최종이 비어 있음(엑셀 방식에서는 20.0 이었음)
  const w2Ev = ok200(await W(T.owner, "evalClass", { term_id: I.term, class_id: I.W2 })), archEv = w2Ev.rows.find((r: J) => r.student_id === S.기록보);
  eq((w2Ev.rows as J[]).map((r) => r.student_id), [S.기록보], "W2반 평가 줄 = 기록보 혼자");
  eq([arch.now, arch.class_name, archEv?.final, archEv?.nrec, archEv?.rank, w2Ev.st.n, arch.weekly.eval, arch.weekly.focus.in_focus], [true, "W2반(옛)", null, 0, 0, 0, null, false],
    "보관 학생: 수강 줄 그대로(지금 이름). 기록이 없어 점수가 비고 '기록 없음'(nrec 0) — 석차 · 반 통계에서 빠지고 학생 화면 평가 요약도 없음(총괄 12-23). 집중관리 아님");
  ok200(await save(T.owner, S.기록보, await enr(S.기록보), { status: "left" }));
  const left = ok200(await W(T.owner, "studentClass", { id: S.기록보 })).courses[0];
  eq([left.weekly, left.now, left.status, "hope1" in left], [null, false, "left", false], "빠진 학생: 성적·주말반 화면에 안 보이는 줄이라 평가 묶음·지망 없음, 수강 줄은 보임(수업 화면)");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`;
  eq(ok200(await W(T.cls, "studentClass", { id: S.기록가 })).courses, null, "두 영역 다 꺼짐: 없음");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`;
}});

Deno.test({ name: "탭 조회 [입시]: 안 열린 영역은 없음, 등록 안 한 학생, 등록 학생 요약(admList 와 같음), 입시 센터 범위 밖", ...opts, fn: async () => {
  ok200(await W(T.owner, "studentTrackSave", { student_id: S.기록가, school_year: y + 2 }));
  eq(ok200(await W(T.cadm, "studentAdmission", { id: S.기록가 })).admission, null, "입시 영역이 안 열림: 없음");
  const own = ok200(await W(T.owner, "studentAdmission", { id: S.기록가 }));
  eq([own.admission.registered, own.admission.tracks.length, own.admission.tracks[0].school_year, own.admission.tracks[0].track_status], [true, 1, y + 2, "active"]);
  const al = ok200(await W(T.owner, "admList", { include_done: true })).rows.find((r: J) => r.student_id === S.기록가);
  const t0 = own.admission.tracks[0];
  eq([t0.track_id, t0.results.result_final, t0.last_diag, t0.files, t0.essay.status, t0.interview.sets], [al.track_id, al.result_final, al.last, al.files, "작성전", null], "admList·자소서·예상질문 요약과 같음");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  eq(ok200(await W(T.cadm, "studentAdmission", { id: S.기록가 })).admission.tracks.length, 1, "영역 열림: 소라 입시 권한은 봄");
  eq(ok200(await W(T.adx, "studentAdmission", { id: S.기록가 })).admission, null, "입시 권한이 다래만: 소라 학생 입시 없음");
  eq(ok200(await W(T.cls, "studentAdmission", { id: S.기록가 })).admission, null, "입시 권한 없음");
  eq(ok200(await W(T.owner, "studentAdmission", { id: S.기록영 })).admission, { registered: false, target: null, tracks: [] }, "등록 안 한 학생");
  eq((await call({ action: "studentAdmission", token: T.owner, ws: "yonsei", id: S.기록가 })).status, 404, "다른 작업공간의 학생 번호(7-A-2 로 B 입시가 열려도 A 학생은 없음)");
  // 목록 동작의 학생 거르기는 목록 권한·센터 범위 그대로
  eq((await W(T.adx, "admList", { student_id: S.기록가, include_done: true })).json.rows.length, 0);
  eq((await W(T.owner, "admList", { student_id: "x" })).status, 400);
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
}});

// ── PR #81 검수(R8kP3mN6vQ2wX9z) 고침 시험 ──

Deno.test({ name: "검수 높음-1·2: 수업·성적주말반 두 영역 — 권한(한쪽만·둘 다) × 열림(한쪽만·둘 다·둘 다 닫힘) 표 전부가 각 영역 자기 화면과 같음", ...opts, fn: async () => {
  // 기록가: 쓰는 과정 W3반 수강 중 + 닫은 과정에서 빠짐(줄 두 개). 1·2지망은 성적·주말반 화면(evalClass)에만 있는 칸
  ok200(await W(T.owner, "classSetup", { kind: "course", name: "닫은 가상과정" }));
  const closed = ((await W(T.owner, "classMeta")).json.courses as J[]).find((c) => c.name === "닫은 가상과정")!.id;
  ok200(await W(T.owner, "rosterAdd", { course_id: closed, student_ids: [S.기록가] }));
  const ce = ((await W(T.owner, "rosterList", { course_id: closed })).json.rows as J[])[0];
  ok200(await W(T.owner, "rosterSave", { course_id: closed, student_id: S.기록가, ver: ce.ver, class_id: null, scores: {}, note: "닫은 과정 메모", status: "left" }));
  ok200(await W(T.owner, "classSetup", { kind: "course", id: closed, name: "닫은 가상과정", active: false }));
  await sql`update class.enrollments set hope1 = '가상과학고', hope2 = '가상영재고' where student_id = ${S.기록가}`;
  const accts: [string, string[]][] = [["mC", ["class"]], ["mW", ["scores_weekly"]], ["mB", ["class", "scores_weekly"]]];
  for (const [u, areas] of accts) {
    await login(`${u}@test.kr`, u);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [m("students", "viewer"), ...areas.map((a) => m(a, "viewer"))] }));
    T[u] = await login(`${u}@test.kr`, u);
  }
  const rows: string[] = [];
  for (const [cr, wr] of [[true, true], [true, false], [false, true], [false, false]]) {
    await sql`update core.workspace_areas set ready = ${cr} where workspace_id = 'weiz' and area = 'class'`;
    await sql`update core.workspace_areas set ready = ${wr} where workspace_id = 'weiz' and area = 'scores_weekly'`;
    for (const [u, areas] of accts) {
      const seeC = areas.includes("class") && cr, seeW = areas.includes("scores_weekly") && wr;
      const tag = `${u} 수업${cr ? "열림" : "닫힘"} 주말반${wr ? "열림" : "닫힘"}`;
      // 영역 자기 화면
      eq((await W(T[u], "rosterHistory", { course_id: I.course })).status, seeC ? 200 : 403, `${tag}: rosterHistory`);
      eq((await W(T[u], "evalClass", { term_id: I.term, class_id: I.W3 })).status, seeW ? 200 : 403, `${tag}: evalClass`);
      // 학생 화면
      const hist = (ok200(await W(T[u], "studentGet", { id: S.기록가 })).history as J[]).filter((x) => x.area === "class");
      eq(hist.length > 0, seeC, `${tag}: 바뀐 내역의 수강 줄은 수업 화면을 볼 때만`);
      const sc = ok200(await W(T[u], "studentClass", { id: S.기록가 }));
      if (!seeC && !seeW) { eq(sc.courses, null, `${tag}: 없음`); rows.push(`${tag}: 없음`); continue; }
      eq(sc.see_eval, seeW, `${tag}: see_eval`);
      // 수업 화면은 모든 수강 줄(빠짐·닫은 과정 포함), 주말반 화면만이면 쓰는 반에 수강 중인 줄만
      eq(sc.courses.map((c: J) => c.course).sort(), seeC ? ["2028 영재학교반", "닫은 가상과정"] : ["2028 영재학교반"], `${tag}: 수강 줄`);
      for (const c of sc.courses as J[]) {
        const wv = seeW && c.status === "active" && c.class_id != null;
        eq(["hope1" in c, "hope2" in c], [wv, wv], `${tag} ${c.course}: 1·2지망은 주말반 화면에서 보이는 줄만`);
        eq(c.weekly != null, wv, `${tag} ${c.course}: 평가 묶음`);
      }
      rows.push(`${tag}: 줄 ${sc.courses.length}, 지망 ${sc.courses.some((c: J) => "hope1" in c)}, 수강 내역 ${hist.length}`);
    }
  }
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`;
  console.log(rows.join("\n"));
}});

Deno.test({ name: "검수 높음-3: rosterSave 를 같은 ver 로 동시에 저장하면 하나만 저장(다른 하나 409), 기록은 저장된 것과 맞음 — 10번", ...opts, fn: async () => {
  await race(["rosterSave"], {
    rounds: 10, statuses: [200, 409],
    warm: () => W(T.owner, "studentGet", { id: S.기록가 }), // 연결 3개를 미리 엶(동시에 돌게)
    setup: async (i) => { const e = await enr(S.기록가); return { i, e, to: e.class_id === I.W3 ? I.W2 : I.W3 }; },
    calls: [({ e, to }) => save(T.cls, S.기록가, e, { class_id: to }), ({ i, e }) => save(T.cls2, S.기록가, e, { note: `동시메모${i}` })],
    check: async ([a], { i, e, to }) => {
      const after = await enr(S.기록가);
      eq(after.ver, e.ver + 1, "ver 하나만 오름");
      const [last] = ok200(await W(T.owner, "rosterHistory", { course_id: I.course })).rows as J[];
      if (a.status === 200) eq([after.class_id, after.note, last.what], [to, e.note, "반 이동"], "반 이동만 저장·기록");
      else eq([after.class_id, after.note, last.changes.메모], [e.class_id, `동시메모${i}`, [e.note, `동시메모${i}`]], "메모만 저장·기록");
    },
  });
  // 기록가를 W3반 수강 중으로 되돌림
  const e = await enr(S.기록가);
  ok200(await save(T.owner, S.기록가, e, { class_id: I.W3, status: "active" }));
}});

Deno.test({ name: "검수 중간-1: 입시 권한 센터 밖 학생은 등록했든 안 했든 '없음'(입시 화면 admStudent 와 같이 등록 여부를 알리지 않음)", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  eq((await W(T.adx, "admStudent", { student_id: S.기록영 })).status, 404, "입시 화면: 미등록 소라 학생 없음");
  eq((await W(T.adx, "admStudent", { student_id: S.기록가 })).status, 404, "입시 화면: 등록 소라 학생 없음");
  eq(ok200(await W(T.adx, "studentAdmission", { id: S.기록영 })).admission, null, "학생 화면: 미등록 소라 학생도 없음");
  eq(ok200(await W(T.adx, "studentAdmission", { id: S.기록가 })).admission, null, "학생 화면: 등록 소라 학생 없음");
  eq(ok200(await W(T.cadm, "studentAdmission", { id: S.기록영 })).admission, { registered: false, target: null, tracks: [] }, "센터 안이면 미등록 안내");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
}});

Deno.test({ name: "검수 낮음-1: 입시 목록의 학생 거르기는 대문자 학생 번호도 같은 줄", ...opts, fn: async () => {
  for (const a of ["admList", "admEssayList", "admIqList"]) {
    const lo = ok200(await W(T.owner, a, { include_done: true, student_id: S.기록가 })).rows.length;
    const up = ok200(await W(T.owner, a, { include_done: true, student_id: S.기록가.toUpperCase() })).rows.length;
    eq([lo, up], [1, 1], a);
  }
}});

// ── 차례 4-3: 탭 상태 한 줄 요약(studentGet.summary — 원장님 결정: 탭 조회 셋을 다 부르지 않고 학생 기본 응답에) ──
Deno.test({ name: "탭 상태 요약: 계정·학생·입시 영역 열림마다 묶음 있음/없음이 탭 조회와 같고, 수·최근 줄이 탭 조회의 같은 줄에서 나옴", ...opts, fn: async () => {
  const rows: string[] = [];
  for (const open of [false, true]) {
    await sql`update core.workspace_areas set ready = ${open} where workspace_id = 'weiz' and area = 'admission'`;
    for (const u of ["owner", "cadm", "cls", "cls2", "nae", "adx"]) for (const n of ["기록가", "기록영", "기록보"]) {
      const tag = `입시${open ? "열림" : "닫힘"} ${u} ${n}`;
      const g = await W(T[u], "studentGet", { id: S[n] });
      if (g.status !== 200) { eq((await W(T[u], "studentScores", { id: S[n] })).status, g.status, `${tag}: 학생 화면 막힘이 같음`); rows.push(`${tag}: ${g.status}`); continue; }
      const sum = g.json.summary as J;
      const sc = ok200(await W(T[u], "studentScores", { id: S[n] })), cl = ok200(await W(T[u], "studentClass", { id: S[n] })), ad = ok200(await W(T[u], "studentAdmission", { id: S[n] }));
      // 볼 수 없는 묶음은 요약도 null(탭 조회와 같은 권한 검사)
      eq([sum.mock == null, sum.naesin == null, sum.class == null, sum.admission == null], [sc.mock == null, sc.naesin == null, cl.courses == null, ad.admission == null], `${tag}: 없음이 같음`);
      if (sum.mock) eq([sum.mock.n, sum.mock.last], [sc.mock.exams.length, sc.mock.exams[0]?.title ?? ""], `${tag}: 모의고사 수·최근`);
      if (sum.naesin) {
        const r0 = sc.naesin.rows[0];
        eq([sum.naesin.n, sum.naesin.last], [sc.naesin.rows.length, r0 ? { school_year: r0.school_year, semester: r0.semester, period: r0.period } : null], `${tag}: 내신 수·최근`);
      }
      if (sum.class) {
        const c0 = (cl.courses as J[]).find((c) => c.now);
        eq([sum.class.n, sum.class.now], [cl.courses.length, c0 ? c0.course + (c0.class_name ? ` · ${c0.class_name}` : "") : ""], `${tag}: 실전특강 수·지금 반`);
      }
      if (sum.admission) {
        eq([sum.admission.registered, sum.admission.tracks.length], [ad.admission.registered, ad.admission.tracks.length], `${tag}: 입시 등록`);
        (sum.admission.tracks as J[]).forEach((t, i) => {
          const a = ad.admission.tracks[i];
          eq([t.school_year, t.files, t.diag_at ? new Date(t.diag_at).getTime() : null, t.iq_sets > 0, t.essay_at ? new Date(t.essay_at).getTime() : null, t.result_final, t.target],
            [a.school_year, a.files, a.last_diag ? new Date(a.last_diag.created_at).getTime() : null, (Number(a.interview?.sets) || 0) > 0, a.essay?.last_at ? new Date(a.essay.last_at).getTime() : null, a.results.result_final ?? "", a.target_school ?? ""], `${tag}: 입시 줄 ${i}`);
        });
      }
      rows.push(`${tag}: 모의 ${sum.mock?.n ?? "-"} 내신 ${sum.naesin?.n ?? "-"} 실전 ${sum.class?.n ?? "-"} 입시 ${sum.admission ? sum.admission.tracks.length : "-"}`);
    }
  }
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  // 다른 센터 학생은 학생 화면부터 403(요약도 없음)
  eq((await W(T.oth, "studentGet", { id: S.기록가 })).status, 403);
  console.log(rows.join("\n"));
}});

Deno.test({ name: "정리", ...opts, fn: async () => {
  await sql.end();
  await jwks.shutdown();
}});
