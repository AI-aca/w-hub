// 첫 화면(홈) 조회 homeData — 사람마다 카드 4개가 무엇인지, 숫자마다 그 화면 조회가 주는 값과 같은지, 닫힌 영역·다른 센터·0건·속도.
// 화면 값은 그 화면이 부르는 액션(weeklyStatus·alertsTerm·focusData·mockList·naesinBoot/naesinExamList·anaList·studentList·admList·userList)을
// 부르고, 화면(web)이 거기서 숫자를 고르는 규칙대로 시험 안에서 다시 세어 비교한다.
// 가상 자료만. 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
import { studentYearCounts } from "./year_counts.ts";
import { thisSchoolYear } from "../../supabase/functions/api/lib/naesin_calc.ts";
import { mockSchoolYear, pickYear } from "../../supabase/functions/api/lib/year_pick.ts";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8099);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const { handle } = await import("../../supabase/functions/api/handler.ts");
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
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const home = async (u: string, ws = "weiz", center?: number) => ok200(await call({ action: "homeData", token: T[u], ws, ...(center ? { center } : {}) }));
const T: Record<string, string> = {}, C: Record<string, number> = {}, I: J = {};
const m = (area: string, role: string, cids: number[] | null = null, ws = "weiz") => ({ workspace_id: ws, area, role, center_ids: cids });
const ready = async (area: string, on: boolean, ws = "weiz") => { await sql`update core.workspace_areas set ready = ${on} where workspace_id = ${ws} and area = ${area}`; };
const kst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const Y = Number(kst().slice(0, 4));
/** 내신 · 기출 자료의 해 = 학교 학년도(3월에 넘어감). 1 · 2월에는 Y − 1 */
const NY = thisSchoolYear();
const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** 오늘에서 n 일 뒤(음수 = 앞). 학기 · 수업 날은 달력 해가 아니라 이것으로 만든다 — 1 · 2월에 돌리면 '올해' 안에 지난 수업이 없다 */
const day = (n: number) => ymd(new Date(Date.parse(kst() + "T00:00:00Z") + n * 864e5));
const card = (h: J, key: string): J => (h.cards as J[]).find((c) => c.key === key) ?? { value: "(카드 없음)", note: "", go: null, key: "" };
const todoOf = (h: J, key: string): J => (h.todos as J[]).find((x) => x.key === key) ?? { total: -1, items: [] };

/** 이어서 하기 내신 줄의 갈 곳 = 그 시험을 여는 데 드는 값 전부(찾기 시험 여덟째: 번호만 주면 화면이 다른 시험을 열었다) */
let N1: J = {};
Deno.test({ name: "준비: 영역·계정(원장·센터 관리자·담당 강사·내신만·모의만·작업공간 B·권한 없음·승인 대기)·가상 자료 수천 줄", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr", "원장");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[`${c.workspace_id}:${c.name}`] = c.id;
  const SD = C["weiz:송도"], CN = C["weiz:청라"];
  const YS = Object.entries(C).find(([k]) => k.startsWith("yonsei:"))![1];
  for (const a of ["students", "scores_mock", "scores_naesin", "scores_weekly", "class", "analysis"]) await ready(a, true);
  await ready("admission", false);
  for (const a of ["students", "scores_naesin", "analysis"]) await ready(a, true, "yonsei");
  const users: [string, string, J[]][] = [
    ["cadm", "소라관리", [m("students", "admin", [SD]), m("scores_naesin", "admin", [SD]), m("analysis", "admin", [SD]), m("scores_weekly", "admin"), m("class", "editor"), m("scores_mock", "viewer"), m("admission", "admin", [SD])]],
    ["tw", "담당강사", [m("scores_weekly", "editor"), m("class", "viewer"), m("students", "viewer")]],
    ["nae", "내신만", [m("scores_naesin", "editor", [SD])]],
    ["mk", "모의만", [m("scores_mock", "viewer")]],
    ["ys", "B선생", [m("students", "editor", null, "yonsei"), m("scores_naesin", "editor", null, "yonsei"), m("analysis", "editor", null, "yonsei")]],
    ["none", "권한없음", []],
  ];
  for (const [u, name, ms] of users) {
    await login(`${u}@test.kr`, name);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`${u}@test.kr`, name);
  }
  for (const u of ["wait1", "wait2"]) await login(`${u}@test.kr`, `대기${u}`); // 승인 대기 2개

  // 학생 2,000명(소라 1,500 · 다래 500) + 작업공간 B 30명
  await sql`insert into people.students (workspace_id, name, center_id) select 'weiz', '가상' || lpad(g::text, 4, '0'), case when g <= 1500 then ${SD}::bigint else ${CN}::bigint end from generate_series(1, 2000) g`;
  await sql`insert into people.students (workspace_id, name, center_id) select 'yonsei', 'B가상' || g, ${YS}::bigint from generate_series(1, 30) g`;
  const sids = (await sql`select id::text as id from people.students where workspace_id = 'weiz' and center_id = ${SD} order by name`).map((r) => r.id as string);

  // 실전특강: 과정·이번 학기·반 6·과목 3·강사 2(하나는 tw 계정과 연결)·지난 12회 + 앞으로 2회·수강생 300·기록 수천
  ok200(await W(T.owner, "classSetup", { kind: "course", name: "가상 영재반" }));
  I.course = (await W(T.owner, "classMeta")).json.courses[0].id;
  ok200(await W(T.owner, "classSetup", { kind: "term", course_id: I.course, name: "이번 학기", starts_on: day(-100), ends_on: day(40) }));
  for (const [n, c] of [["대수", "수학"], ["기하", "수학"], ["물리", "과학"]]) ok200(await W(T.owner, "classSetup", { kind: "subject", course_id: I.course, name: n, category: c }));
  for (let k = 1; k <= 6; k++) ok200(await W(T.owner, "classSetup", { kind: "class", course_id: I.course, name: `W${k}반` }));
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "담당강사", email: "tw@test.kr" }));
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "다른강사" }));
  const meta = (await W(T.owner, "classMeta")).json;
  I.term = meta.terms[0].id;
  const cls = (meta.classes as J[]).map((c) => c.id as number), subs = (meta.subjects as J[]).map((s) => s.id as number);
  const tw = (meta.staff as J[]).find((s) => s.name === "담당강사")!.id, oth = (meta.staff as J[]).find((s) => s.name === "다른강사")!.id;
  // 시작 00:00 = 오늘 수업도 늘 '시작한 수업'(홈은 시작 시각이 지난 수업부터 미입력으로 셈 — 아침에 돌려도 같은 결과)
  const dates = Array.from({ length: 14 }, (_, i) => day((i - 12) * 7)); // 지난 12회(오늘 포함 여부 상관없이 과거) + 앞으로 2회
  for (const [i, d] of dates.entries()) {
    const [s] = await sql`insert into class.sessions (term_id, on_date, start_t, end_t, week_label, mock) values (${I.term}, ${d}, '00:00', '03:00', ${`${i + 1}주`}, ${i % 3 === 2}) returning id::int as id`;
  // 진도(수학 줄) 주차에 이어진 수업 — 이어지지 않으면 '미입력'이 아니라 '정할 것이 남은 수업'으로 센다
    const [wk] = await sql`insert into class.weeks (term_id, category, no, label) values (${I.term}, '수학', ${i + 1}, ${`${i + 1}주`}) returning id`;
    await sql`update class.sessions set week_id = ${wk.id} where id = ${s.id}`;
    for (const [k, c] of cls.entries()) await sql`insert into class.session_cells (session_id, class_id, subject_id, staff_id) values (${s.id}, ${c}, ${subs[k % 3]}, ${k < 2 ? tw : oth})`;
  }
  for (const [i, sid] of sids.slice(0, 300).entries()) await sql`insert into class.enrollments (course_id, student_id, class_id) values (${I.course}, ${sid}, ${cls[i % 6]})`;
  // 기록: 지난 회차 모두, 단 가장 최근 지난 회차의 W1·W3 칸은 비움(미입력), W5 칸은 몇 명만(일부)
  await sql`insert into class.records (session_id, class_id, student_id, att, hw, test, mock)
    select s.id, e.class_id, e.student_id, '출석', (array['A','B','C','D'])[1 + (abs(hashtext(e.student_id::text || s.id)) % 4)],
           40 + abs(hashtext(s.id || e.student_id::text)) % 60, case when s.mock then 20 + abs(hashtext(e.student_id::text || 'm' || s.id)) % 80 end
    from class.sessions s join class.session_cells c on c.session_id = s.id join class.enrollments e on e.class_id = c.class_id and e.course_id = ${I.course}
    where s.term_id = ${I.term} and s.on_date <= ${kst()}::date`;
  const [last] = await sql`select id::int as id from class.sessions where term_id = ${I.term} and on_date <= ${kst()}::date order by on_date desc limit 1`;
  await sql`delete from class.records where session_id = ${last.id} and class_id = any(${[cls[0], cls[2]]})`;
  await sql`delete from class.records where session_id = ${last.id} and class_id = ${cls[4]} and student_id not in (select student_id from class.records where session_id = ${last.id} and class_id = ${cls[4]} limit 3)`;
  I.last = last.id; I.cls = cls;

  // 모의고사: 올해+1 학년도 1·2차(2차가 처음 열리는 시험), 응시 120 · 80
  I.m1 = ok200(await W(T.owner, "mockCreate", { school_year: Y + 1, round: 1, title: "가상 모의 1" })).id;
  I.m2 = ok200(await W(T.owner, "mockCreate", { school_year: Y + 1, round: 2, title: "가상 모의 2" })).id;
  ok200(await W(T.owner, "mockTakerAdd", { id: I.m1, student_ids: sids.slice(0, 120) }));
  ok200(await W(T.owner, "mockTakerAdd", { id: I.m2, student_ids: sids.slice(0, 80) }));

  // 내신: 소라·다래 시험과 줄(소라 400 + 지운 줄 5, 다래 100), 기출 분석(소라 3, 다래 2, 지난해 1)
  for (const c of [SD, CN]) ok200(await W(T.owner, "naesinSubjectSave", { center_id: c, name: "수학", layout: "basic" }));
  ok200(await W(T.owner, "naesinSubjectSave", { center_id: SD, name: "과학", layout: "basic" }));
  const [sc] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${SD}, '가상중', '중', 1) returning id::int as id`;
  const [sc2] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${CN}, '다래가상중', '중', 1) returning id::int as id`;
  const ex = async (c: number, sem: number, per: string, subject = "수학") => ok200(await W(T.owner, "naesinExamEnsure", { center_id: c, school_year: NY, semester: sem, period: per, subject })).id as number;
  const n1 = await ex(SD, 1, "중간"), n2 = await ex(SD, 2, "기말", "과학"), n3 = await ex(CN, 1, "중간");
  const all = (await sql`select id::text as id, center_id::int as c from people.students where workspace_id = 'weiz' order by name`) as unknown as { id: string; c: number }[];
  const sdS = all.filter((x) => x.c === SD), cnS = all.filter((x) => x.c === CN);
  for (const [e, list, school, score] of [[n1, sdS.slice(0, 300), sc.id, true], [n2, sdS.slice(300, 400), sc.id, false], [n3, cnS.slice(0, 100), sc2.id, true]] as [number, { id: string }[], number, boolean][])
    await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status)
              select ${e}, x::uuid, ${school === sc.id ? SD : CN}, ${school}, '중2', ${score ? 77 : null}, '정상' from unnest(${list.map((s) => s.id)}::text[]) x`;
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, deleted_at, deleted_by)
            select ${n1}, x::uuid, ${SD}, ${sc.id}, '중2', 1, '정상', now(), 'owner@test.kr' from unnest(${sdS.slice(400, 405).map((s) => s.id)}::text[]) x`;
  const paper = (school: number, year: number, subject: string, grade: number, sem: number, per: string) =>
    sql`insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period) values ('weiz', ${school}, ${year}, ${subject}, ${grade}, ${sem}, ${per})`;
  await paper(sc.id, NY, "수학", 1, 1, "중간"); await paper(sc.id, NY, "수학", 2, 1, "중간"); await paper(sc.id, NY, "과학", 1, 2, "기말");
  await paper(sc2.id, NY, "수학", 1, 1, "중간"); await paper(sc2.id, NY, "수학", 3, 1, "기말"); await paper(sc.id, NY - 1, "수학", 1, 1, "중간");

  // 입시(영재학교·과학고): 소라 20명 등록(그중 6명 진단 완료 · 18명 생기부 파일 있음 → 진단 전 12, 생기부 없음 2) + 다래 5명(파일 있음)
  for (const s of [...sdS.slice(1000, 1020), ...cnS.slice(200, 205)]) await sql`insert into people.student_tracks (student_id, track, school_year) values (${s.id}::uuid, 'sci', ${Y + 2})`;
  for (const s of sdS.slice(1000, 1006)) await sql`insert into admission.diagnoses (student_id, stage) values (${s.id}::uuid, 'A')`;
  for (const s of [...sdS.slice(1000, 1018), ...cnS.slice(200, 205)]) await sql`insert into admission.record_files (student_id, stage, file_name, parsed_text) values (${s.id}::uuid, 'A', '가상.pdf', '가상 생기부 글 ' || (select name || ' ' || school_name from people.students where id = ${s.id}::uuid))`;

  // 작업공간 B: 내신 과목·시험 줄 10, 기출 1
  ok200(await W(T.owner, "naesinSubjectSave", { center_id: YS, name: "영어", layout: "basic" }, "yonsei"));
  const [ysc] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('yonsei', ${YS}, 'B가상중', '중', 1) returning id::int as id`;
  const ye = ok200(await W(T.owner, "naesinExamEnsure", { center_id: YS, school_year: NY, semester: 1, period: "중간", subject: "영어" }, "yonsei")).id;
  const yst = (await sql`select id::text as id from people.students where workspace_id = 'yonsei' limit 10`).map((r) => r.id as string);
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status) select ${ye}, x::uuid, ${YS}, ${ysc.id}, '중2', 90, '정상' from unnest(${yst}::text[]) x`;
  await sql`insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period) values ('yonsei', ${ysc.id}, ${NY}, '영어', 1, 1, '중간')`;
  I.SD = SD; I.CN = CN; I.YS = YS; I.sdS = sdS; I.cnS = cnS; I.n1 = n1; N1 = { exam_id: n1, center_id: SD, school_year: NY, subject: "수학", exam: "1-중간" }; I.n2 = n2; I.sc = sc.id; I.sc2 = sc2.id; I.oth = oth;
}});

// ---- 화면 규칙으로 센 값(시험 안에서): 화면(web)이 액션 결과에서 숫자를 고르는 방법을 그대로 따라 한다 ----
const mineOf = (d: J) => d.me_staff && (d.assign as J[]).some((x) => x.staff_id === d.me_staff) ? d.me_staff : null; // class/alerts.ts mine
// 카드 숫자 = 그 카드를 눌러 간 화면이 처음 보여 주는 숫자(총괄 결정, docs/홈화면_조회.md 3절 표):
//   과목 경보 = 왼쪽 메뉴 숫자(alertBadge, 누구든 강사로 연결·담당이면 내 것). 입력 현황·집중관리 = 원장·실전특강 관리자는 전체, 편집까지만인 담당 강사는 내 칸.
const WADMIN = new Set(["owner", "cadm"]);
async function screenWeekly(u: string) {
  const term = ok200(await W(T[u], "classTerm", { term_id: I.term }));
  const st = ok200(await W(T[u], "weeklyStatus", { term_id: I.term })).rows as J[];
  const al = ok200(await W(T[u], "alertsTerm", { term_id: I.term }));
  const fd = ok200(await W(T[u], "focusData", { term_id: I.term }));
  const badge = mineOf(al), me = WADMIN.has(u) ? null : badge, now = kst();
  const at = new Map(st.map((r) => [`${r.session_id}:${r.class_id}`, r]));
  let none = 0, part = 0;
  for (const s of (term.sessions as J[]).filter((x) => x.kind === "class" && x.cells.length)) if (s.on_date <= now) for (const c of s.cells as J[]) { // class/status.ts
    if (me && c.staff_id !== me) continue;
    const r = at.get(`${s.id}:${c.class_id}`);
    if (!r || !r.total) continue;
    if (r.filled >= r.total) continue; else if (r.filled) part++; else none++;
  }
  const open = (al.alerts as J[]).filter((a) => (a.st === "wait" || a.st === "over") && (!badge || a.staff_id === badge)).length; // alertBadge
  let fn = 0, fp = 0;
  for (const c of fd.classes as J[]) {
    if (me) for (const s of (c.subjects as J[]).filter((x) => x.staff_id === me)) for (const i of s.items as J[]) { fn++; if (!(fd.follows as J[]).some((f) => f.student_id === i.student_id && f.subject_id === s.subject_id)) fp++; }
    else for (const i of c.focus as J[]) { fn++; if (!(fd.follows as J[]).some((f) => f.student_id === i.student_id)) fp++; }
  }
  return { none, part, open, fn, fp, mine: !!me, badge: !!badge };
}
async function screenMock(u: string) { // scores/view.ts: 학년도 = pickYear(지금 모의고사 학년도, 시험 학년도), 그 학년도의 가장 큰 차수, 왼쪽 목록의 'n명'
  const list = ok200(await W(T[u], "mockList")).rows as J[];
  const year = pickYear(mockSchoolYear(), list.map((e) => e.school_year));
  const ex = list.filter((e) => e.school_year === year).sort((a, b) => b.round - a.round)[0];
  return { id: ex?.id, takers: ex?.takers ?? 0 };
}
async function screenNaesin(u: string, ws = "weiz") { // scores/naesin/view.ts: 학년도 = pickYear(올해, boot.filled), 센터마다 시험 목록의 rows 합 — 고를 수 있는(사용 중) 과목만(state.ts subjectsOf)
  const b = ok200(await W(T[u], "naesinBoot", { area: "scores_naesin" }, ws));
  const year = pickYear(NY, b.filled as number[]);
  let n = 0;
  for (const c of b.centers as J[]) {
    const subs = (b.subjects as J[]).filter((x) => x.center_id === c.id && x.active).map((x) => x.name);
    for (const e of ok200(await W(T[u], "naesinExamList", { center_id: c.id, school_year: year }, ws)).exams as J[]) if (subs.includes(e.subject)) n += e.rows;
  }
  return n;
}
async function screenAnalysis(u: string, ws = "weiz") { // analysis/view.ts: 학년도 = pickYear(올해, boot.filled), 센터 × 사용 중 과목(activeSubjects)마다 anaList 합
  const b = ok200(await W(T[u], "naesinBoot", { area: "analysis" }, ws));
  const year = pickYear(NY, b.filled as number[]);
  let n = 0;
  for (const c of b.centers as J[]) for (const s of (b.subjects as J[]).filter((x) => x.center_id === c.id && x.active))
    n += (ok200(await W(T[u], "anaList", { center_id: c.id, subject: s.name, school_year: year }, ws)).papers as J[]).length;
  return n;
}
async function screenStudents(u: string, ws = "weiz") { // students/tracks.ts FIRST_YEAR = 전체(보관 빼고)
  return (ok200(await W(T[u], "studentList", {}, ws)).rows as J[]).filter((r) => r.status === "active").length;
}
async function screenAdmission(u: string) { // admission/view.ts: 관리 중 전체(학생마다 한 줄)의 '진단 전'(생기부 파일이 있고 진단이 없는 학생 — PR #150 검수 높음 1)
  const rows = ok200(await W(T[u], "admList")).rows as J[];
  const seen = new Set<string>(), base = rows.filter((r) => !seen.has(r.student_id) && !!seen.add(r.student_id));
  return base.filter((r) => !r.last && r.files > 0).length;
}

Deno.test({ name: "모의고사 카드: 지난 학년도와 지금 모의고사 학년도 시험이 다 있으면 지금 학년도(8월에 넘어감)", ...opts, fn: async () => {
  const now = mockSchoolYear(), ids: number[] = [];
  for (const y of [now - 1, now, now + 1]) ids.push((await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title) values ('weiz', 'mock', ${y}, 77, ${`가상 ${y}`}) returning id::int as id`)[0].id);
  const c = card(await home("mk"), "mock");
  eq([c.go.params.id, c.note], [ids[1], `전체 센터 · ${now}학년도 77차 · 가상 ${now}`]);
  await sql`delete from assess.assessments where id = any(${ids}::bigint[])`;
}});

Deno.test({ name: "사람마다 카드 4개(정해진 차례에서 볼 수 있는 앞 4개) — 원장·센터 관리자·담당 강사·내신만·모의만·작업공간 B·권한 없음", ...opts, fn: async () => {
  const keys = async (u: string, ws = "weiz") => ((await home(u, ws)).cards as J[]).map((c) => c.key);
  // 4장 자르기는 할 일 카드(승인 대기 · 실전특강 셋 · 입시)를 빼고 셈(항목 117 총괄 결정 msg_b381a217f346 — 전에는 원장만 모의고사 카드가 잘림)
  eq(await keys("owner"), ["pending", "weekly_missing", "weekly_alerts", "weekly_focus", "mock", "naesin", "analysis", "students"], "원장");
  eq(await keys("cadm"), ["weekly_missing", "weekly_alerts", "weekly_focus", "mock", "naesin", "analysis", "students"], "센터 관리자(입시 닫힘)");
  eq(await keys("tw"), ["weekly_missing", "weekly_alerts", "weekly_focus", "students"], "담당 강사");
  eq(await keys("nae"), ["naesin"], "내신만");
  eq(await keys("mk"), ["mock"], "모의고사만");
  eq(await keys("ys", "yonsei"), ["naesin", "analysis", "students"], "작업공간 B 선생님(센터 고르기 없음)");
  eq(await keys("owner", "yonsei"), ["pending", "naesin", "analysis", "students"], "작업공간 B 원장");
  const n = await home("none");
  eq([n.cards, n.todos, n.recent], [[], [], []], "권한 하나도 없는 승인 계정: 모두 빈 목록");
  eq((await call({ action: "homeData", token: T.none, ws: "nope" })).status, 404, "없는 작업공간");
  eq((await call({ action: "homeData", ws: "weiz" })).status, 401, "로그인 없이");
}});

Deno.test({ name: "숫자마다 그 화면 조회가 주는 값과 같음(실전특강 3·모의·내신·기출·학생·승인 대기)", ...opts, fn: async () => {
  for (const u of ["owner", "cadm", "tw"]) {
    const h = await home(u), s = await screenWeekly(u);
    eq([card(h, "weekly_missing").value, card(h, "weekly_alerts").value, card(h, "weekly_focus").value], [s.none, s.open, s.fn], `${u} 실전특강 숫자`);
    ok(card(h, "weekly_missing").note.includes(`일부만 ${s.part}`), `${u} 일부만`);
    ok(card(h, "weekly_focus").note.includes(`조치 전 ${s.fp}`), `${u} 조치 전`);
    eq(s.mine, u === "tw", `${u} 내 담당 여부`);
    eq(card(h, "weekly_alerts").go.params.view, s.badge ? "teacher" : "all", `${u} 과목 경보 카드가 여는 보기(누름 점검 #10)`);
    eq(card(h, "weekly_focus").go.params.view, s.mine ? "teacher" : "class", `${u} 집중관리 카드가 여는 보기(같은 꼴 2)`);
    eq([card(h, "weekly_alerts").go.params.f, card(h, "weekly_missing").go.params.only], [s.badge ? "open" : undefined, s.mine ? "1" : "0"], `${u} 홈이 센 범위(처리할 상태·내 칸만)를 주소에 실음`);
  }
  const ow = await screenWeekly("owner"), t = await screenWeekly("tw");
  eq(ow.none, 2, "가상 자료: 최근 회차 W1·W3 두 칸 미입력"); eq(t.none, 1, "담당 강사는 맡은 W1 칸만"); ok(ow.part >= 1);
  ok(ow.open > 0 && ow.fn > 0, "경보·집중관리가 실제로 생겼음(0 만 비교하지 않음)");
  const todo = (await home("tw")).todos as J[];
  eq(todo.filter((x) => x.view).map((x) => x.key), [], "실전특강 입력 권한 → 실전특강 할 일은 모두 할 일(H3)");
  eq(todoOf({ todos: todo }, "weekly_missing").title, "주간 기록 안 쓴 수업", "할 일 제목 = 카드 이름(H7)");
  eq(todoOf({ todos: todo }, "weekly_missing").items[0].go, { menu: "class", screen: "input", params: { term_id: I.term, session_id: I.last, class_id: I.cls[0] } }, "할 일: 그 반·과목·회차 성적 입력으로 바로");

  const mk = await screenMock("mk"), hm = card(await home("mk"), "mock");
  eq([hm.value, hm.go.params.id], [mk.takers, mk.id], "모의고사: 처음 열리는 시험(가장 큰 차수)·응시 인원"); eq(mk.takers, 80);
  ok(hm.note.startsWith("전체 센터 · ") && hm.basis === "전체 센터", "모의고사 덧글: 센터로 나뉘지 않는 수라고 적음");
  eq(card(await home("nae"), "naesin").value, await screenNaesin("nae"), "내신만 계정 내신");
  eq(card(await home("nae"), "naesin").value, 400, "소라만: 소라 줄 400(지운 줄·다래 줄 빼고)");
  eq(card(await home("ys", "yonsei"), "naesin").value, await screenNaesin("ys", "yonsei"), "작업공간 B 내신");
  eq(card(await home("ys", "yonsei"), "analysis").value, await screenAnalysis("ys", "yonsei"), "작업공간 B 기출");
  eq(card(await home("ys", "yonsei"), "students").value, await screenStudents("ys", "yonsei"), "작업공간 B 학생");
  eq(card(await home("tw"), "students").value, await screenStudents("tw"), "학생(전체 연도·전체 센터)");
  const users = ok200(await call({ action: "userList", token: T.owner })).users as J[];
  eq(card(await home("owner"), "pending").value, users.filter((x) => x.status === "pending").length, "승인 대기 = 계정 화면");
  const pt = todoOf(await home("owner"), "pending");
  eq(pt.items.map((x: J) => x.text).sort(), ["대기wait1", "대기wait2"], "승인 대기 할 일: 계정 이름(이메일 없음)");
  ok(!JSON.stringify(pt).includes("@"), "이메일을 주지 않음");
}});

Deno.test({ name: "센터 관리자: 기출·학생·입시(열리면)는 담당 센터만, 다른 센터 자료는 세지 않음", ...opts, fn: async () => {
  // 카드는 앞 4개뿐이라 실전특강·모의를 닫아 뒤 카드를 앞으로 꺼낸다(닫힌 영역 카드는 없음도 같이 본다)
  await ready("scores_weekly", false); await ready("scores_mock", false); await ready("admission", true);
  const h = await home("cadm");
  eq((h.cards as J[]).map((c) => c.key), ["naesin", "analysis", "students", "admission"], "닫힌 실전특강·모의고사 카드 없음, 입시가 열리면 입시 카드");
  eq(card(h, "naesin").value, await screenNaesin("cadm"));
  eq(card(h, "analysis").value, await screenAnalysis("cadm")); eq(card(h, "analysis").value, 3, "소라 올해 3건(다래·지난해 빼고)");
  eq(card(h, "students").value, await screenStudents("cadm"));
  eq(card(h, "admission").value, await screenAdmission("cadm")); eq(card(h, "admission").value, 12, "소라 20명 중 진단 전 12(진단 6·생기부 없음 2·다래 5명 빼고)");
  const at = todoOf(h, "admission");
  eq([at.total, at.items.length], [12, 8], "진단 전 할 일: 최대 8줄(화면은 5줄 + 빈 곳만큼) + 모두 보기");
  eq(card(await home("owner"), "pending").key, "pending");
  eq(((await home("owner")).cards as J[]).map((c) => c.key), ["pending", "naesin", "analysis", "students", "admission"], "원장도 닫힌 영역 카드 없음(메뉴와 같음) · 할 일 카드(입시)는 4장 셈 밖");
  eq((await home("mk")).cards, [], "모의만인데 모의고사가 닫힘 = 카드 없음");
  await ready("scores_weekly", true); await ready("scores_mock", true); await ready("admission", false);
  eq((await home("cadm")).todos.some((x: J) => x.key === "admission"), false, "입시 닫히면 입시 할 일 없음");
}});

Deno.test({ name: "경보 · 관리 대상 줄: 이름이 같은 두 학생은 이름 뒤에 가른 글(학교)이 붙어 서로 다르게 보임(홈 낱말 2026-12-30)", ...opts, fn: async () => {
  const items = todoOf(await home("owner"), "weekly_alerts").items as J[], a = String(items[0].go.params.s);
  const [me] = await sql`select name, school_name from people.students where id = ${a}::uuid`;
  const [b] = await sql`select s.id::text as id, s.name, s.school_name from people.students s join class.enrollments e on e.student_id = s.id join class.terms t on t.course_id = e.course_id where t.id = ${I.term} and s.id <> ${a}::uuid order by s.id limit 1`;
  eq(items[0].text.startsWith(`${me.name} · `), true, "이름이 하나뿐이면 이름만");
  for (const x of items) ok(/^(\d+일 (지남|남음)|오늘까지) · \S/.test(x.sub) && !/조치 전/.test(x.sub), `며칠이 먼저, 제목과 겹치는 말 없음: ${x.sub}`);
  for (const x of todoOf(await home("owner"), "weekly_focus").items as J[]) ok(x.sub && !/조치 전/.test(x.sub), `관리 대상 줄 = 반 이름만: ${x.sub}`);
  await sql`update people.students set name = ${me.name}, school_name = '가상다른중' where id = ${b.id}::uuid`;
  try {
    const t = String((todoOf(await home("owner"), "weekly_alerts").items as J[]).find((x) => x.go.params.s === a)!.text);
    ok(t.startsWith(`${me.name} (`), `가른 글이 붙음: ${t}`);
  } finally { await sql`update people.students set name = ${b.name}, school_name = ${b.school_name} where id = ${b.id}::uuid`; }
}});
Deno.test({ name: "3차 점검 C-1: '생기부 · 진단할 학생'은 진단(입시 admin)을 할 수 있을 때만 할 일 — 입시 editor 는 현황(보기만), 수·줄은 그대로", ...opts, fn: async () => {
  await ready("admission", true);
  await login("aed@test.kr", "가상입시입력");
  ok200(await call({ action: "userSave", token: T.owner, email: "aed@test.kr", status: "approved", memberships: [m("admission", "editor", [I.SD as number])] }));
  T.aed = await login("aed@test.kr", "가상입시입력");
  const [ed, ad, ow] = [todoOf(await home("aed"), "admission"), todoOf(await home("cadm"), "admission"), todoOf(await home("owner"), "admission")];
  eq([ed.total, ed.items], [ad.total, ad.items], "같은 센터 editor 와 관리자: 수·줄 같음");
  eq(ed.view, true, "입시 editor: 진단 전 = 현황(보기만)");
  eq([ad.view, ow.view], [undefined, undefined], "입시 관리자·원장: 지금 바로 할 일 그대로");
  for (const t of (await home("aed")).todos as J[]) if (t.key.startsWith("adm_")) eq(t.view, undefined, `입시 editor: ${t.key} 는 editor 일이라 할 일 그대로`);
  await ready("admission", false);
}});

Deno.test({ name: "0 건도 카드로 주고, 할 일은 있을 때만", ...opts, fn: async () => {
  // 모의고사가 하나도 없으면 0 과 '시험 없음'
  await sql`update assess.assessments set status = 'deleted' where kind = 'mock'`;
  const c = card(await home("mk"), "mock");
  eq([c.value, c.go], [0, { menu: "mock" }]); ok(c.note.includes("시험 없음") && c.note.startsWith("전체 센터 · "));
  await sql`update assess.assessments set status = 'active' where kind = 'mock'`;
  // 승인 대기가 없으면 카드는 0, 할 일 묶음은 없음
  await sql`update core.users set status = 'approved' where status = 'pending'`;
  const h = await home("owner");
  eq(card(h, "pending").value, 0); eq((h.todos as J[]).some((x) => x.key === "pending"), false);
}});

Deno.test({ name: "이어서 하기: 내가 최근 고친 것 3건, 그 영역이 지금도 열려 있고 권한이 있을 때만", ...opts, fn: async () => {
  const s = I.sdS as { id: string }[];
  const ver = ok200(await W(T.cadm, "studentGet", { id: s[0].id })).student.ver;
  ok200(await W(T.cadm, "studentSave", { id: s[0].id, ver, name: "가상0001", center_id: I.SD, memo: "가상 메모" }));
  ok200(await W(T.cadm, "naesinSubjectSave", { center_id: I.SD, name: "국어", layout: "basic" })); // 대상 없는 기록(건너뜀)
  const sh = ok200(await W(T.cadm, "naesinExamGet", { center_id: I.SD, school_year: NY, semester: 1, period: "중간", subject: "수학" }));
  ok200(await W(T.cadm, "naesinCell", { id: sh.exam.id, attempt_id: sh.rows[0].id, field: "score", value: 50, from: sh.rows[0].score }));
  const r = (await home("cadm")).recent as J[];
  eq(r.map((x) => x.go.menu), ["naesin", "students"], "최근 것부터: 내신 성적 입력 → 학생");
  eq(r[1].go, { menu: "students", params: { id: s[0].id } });
  ok(!JSON.stringify(r).includes("@"));
  await ready("scores_naesin", false);
  eq(((await home("cadm")).recent as J[]).map((x) => x.go.menu), ["students"], "닫힌 영역(내신)은 빠짐");
  await ready("scores_naesin", true);
}});

// ---- 검수 K9pR 되살린 방법(고치기 전에는 실패, 고친 뒤 통과) ----
const recentOf = async (u: string) => (await home(u)).recent as J[];
const addUser = async (u: string, name: string, ms: J[]) => {
  await login(`${u}@test.kr`, name);
  ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: ms }));
  T[u] = await login(`${u}@test.kr`, name);
};
const setMs = async (u: string, ms: J[]) => { ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: ms })); };
const logAs = (u: string, area: string, action: string, detail: J, ago = "0 seconds") =>
  sql`insert into core.audit_log (at, email, workspace_id, area, action, detail) values (now() - ${ago}::interval, ${`${u}@test.kr`}, 'weiz', ${area}, ${action}, ${sql.json(detail)})`;
const clearLogs = async (u: string) => {
  await sql`delete from core.audit_log where email = ${`${u}@test.kr`}`;
  await sql`delete from assess.attempt_log where email = ${`${u}@test.kr`}`;
};

Deno.test({ name: "높음-1: 다른 표의 번호(내신 과목 번호)가 모의고사·내신 시험 번호와 겹쳐도 이어서 하기에 안 나옴", ...opts, fn: async () => {
  await addUser("nadm", "내신관리", [m("scores_naesin", "admin", [I.SD])]);
  ok200(await W(T.nadm, "naesinSubjectSave", { center_id: I.SD, name: "사회", layout: "basic" }));
  const [lg] = await sql`select id from core.audit_log where email = 'nadm@test.kr' and action = '내신 과목 저장' order by id desc limit 1`;
  // 과목 번호가 우연히 모의고사 번호와 같을 때(검수 재현 1~3): 모의 권한 없음·모의 닫힘
  await sql`update core.audit_log set detail = detail || jsonb_build_object('id', ${I.m2}::int) where id = ${lg.id}`;
  await ready("scores_mock", false);
  eq(await recentOf("nadm"), [], "닫히고 권한 없는 모의고사가 나오면 안 됨");
  await ready("scores_mock", true);
  eq(await recentOf("nadm"), [], "열려 있어도 모의 권한 없음");
  // 과목 번호가 담당 센터 내신 시험 번호와 같을 때: 엉뚱한 시험에 '내신 과목 저장'이 붙으면 안 됨
  await sql`update core.audit_log set detail = detail || jsonb_build_object('id', ${I.n1}::int) where id = ${lg.id}`;
  eq(await recentOf("nadm"), [], "대상이 시험이 아닌 동작은 건너뜀");
  // 시험 번호를 다루는 동작이어도 종류가 다르면(내신 영역 기록이 모의 시험 번호) 안 나옴
  await logAs("nadm", "scores_naesin", "내신 성적 붙여넣기", { id: I.m2 });
  eq(await recentOf("nadm"), [], "내신 기록의 번호는 내신 시험만(kind 조건)");
  await logAs("nadm", "scores_naesin", "내신 성적 붙여넣기", { id: I.n1 });
  eq((await recentOf("nadm")).map((x) => x.go), [{ menu: "naesin", screen: "input", params: N1 }], "진짜 내신 시험 기록은 나옴");
}});

Deno.test({ name: "높음-2: 기출 분석 — 센터 범위가 줄면 다른 센터 시험·지운 시험·대상 없는 설정 기록은 안 나옴, 번호 없는 옛 기록은 글자로 찾음", ...opts, fn: async () => {
  await addUser("ana", "기출관리", [m("analysis", "admin", [I.SD, I.CN])]);
  const q = [{ no: "1", content: "가상 문항" }];
  const key = (school: number, grade: number, sem: number, period: string) => ({ school_id: school, school_year: NY, grade, semester: sem, period, subject: "수학" });
  ok200(await W(T.ana, "anaSave", { ...key(I.sc2, 2, 2, "중간"), questions: q })); // ① 다래 학교 기출 저장
  ok200(await W(T.ana, "anaSave", { ...key(I.sc, 3, 1, "중간"), questions: q })); // ② 소라 저장 후 삭제
  ok200(await W(T.ana, "anaDelete", key(I.sc, 3, 1, "중간")));
  ok200(await W(T.ana, "anaCenterSave", { center_id: I.CN, display_name: "가상 학원" })); // ③ 대상 없는 설정
  await logAs("ana", "analysis", "문항 분석 선택 목록 저장", { kind: "unit", subject: "수학", level: "중", n: 1 }); // 대상 없는 설정(원장·전체 관리만 저장 가능해 기록만)
  await logAs("ana", "analysis", "존칭·오타 분석", { items: 1, chars: 10 }); // 고치지 않은 기록
  let r = await recentOf("ana");
  eq(r.map((x) => [x.did, x.what]), [["문항 분석 저장", `${NY}학년도 다래가상중 2학년 2학기 중간 수학`]], "지운 시험·대상 없는 기록은 건너뛰고, 있는 시험만");
  eq([r[0].head, r[0].sub], ["다래가상중 2학년 수학", `${NY} 2학기 중간`], "기출: 화면 첫 줄 = 학교·학년·과목, 둘째 줄 앞 = 학년도·학기·시험(항목 117 총괄 061139 A — what 은 그대로)");
  await setMs("ana", [m("analysis", "admin", [I.SD])]); // 원장이 범위를 소라만으로 줄임
  eq(await recentOf("ana"), [], "범위 밖 다래 시험은 안 나옴(학교 이름도)");
  // 번호(paper_id)가 없는 옛 기록: 그때 적은 글자로 지금 있는 시험을 찾고, 못 찾으면 건너뜀
  await logAs("ana", "analysis", "문항 분석 저장", { key: `${NY}학년도 가상중 1학년 1학기 중간 수학`, n: 1 }, "1 minute");
  await logAs("ana", "analysis", "문항 분석 저장", { key: `${NY}학년도 가상중 3학년 1학기 중간 수학`, n: 1 }); // 지운 시험
  r = await recentOf("ana");
  eq(r.map((x) => x.what), [`${NY}학년도 가상중 1학년 1학기 중간 수학`], "옛 기록: 있는 시험만");
}});

Deno.test({ name: "중간-1: 볼 수 없는 시험 칸 기록·변경 기록이 많아도 볼 수 있는 것이 밀려나지 않음(거른 뒤 자름)", ...opts, fn: async () => {
  await clearLogs("cadm");
  const cn: number[] = [];
  for (let i = 0; i < 11; i++) cn.push(ok200(await W(T.owner, "naesinExamEnsure", { center_id: I.CN, school_year: NY - (i >> 1), semester: 1 + (i % 2), period: "기말", subject: "수학" })).id);
  await sql`insert into assess.attempt_log (assessment_id, field, at, email) values (${I.n1}, 'score', now() - interval '2 hours', 'cadm@test.kr')`;
  for (const [i, id] of cn.entries()) await sql`insert into assess.attempt_log (assessment_id, field, at, email) values (${id}, 'score', now() - ${`${i + 1} minutes`}::interval, 'cadm@test.kr')`;
  eq((await recentOf("cadm")).map((x) => x.go), [{ menu: "naesin", screen: "input", params: N1 }], "다래 11개에 밀리지 않고 소라 시험이 나옴");
  // 변경 기록(core.audit_log)도: 목록에 없는 기록 200줄 + 범위 밖 학생 30명 기록이 더 최근이어도 소라 학생이 나옴
  const sd = (I.sdS as J[])[5].id, cnS = I.cnS as J[];
  await logAs("cadm", "students", "학생 변경", { id: sd, name: "가상" }, "3 hours");
  await sql`insert into core.audit_log (at, email, workspace_id, area, action, detail) select now() - g * interval '1 second', 'cadm@test.kr', 'weiz', 'scores_weekly', '엑셀 백업', '{}'::jsonb from generate_series(1, 200) g`;
  for (const s of cnS.slice(0, 30)) await logAs("cadm", "students", "학생 변경", { id: s.id, name: "가상" }, "30 minutes");
  const seen2 = await recentOf("cadm");
  eq(seen2.map((x) => x.go.menu), ["naesin", "students"], "볼 수 있는 2건이 다 나옴");
  eq(seen2[1].did, "학생 고치기", "저장은 '학생 변경', 보일 때 지금 이름");
  await clearLogs("cadm");
}});

Deno.test({ name: "중간-2: 내신·기출 카드는 사용 중인 과목만(화면에서 고를 수 있는 것의 합과 같음)", ...opts, fn: async () => {
  await sql`update exam_analysis.subjects set active = false where center_id = ${I.SD} and name = '과학'`;
  await ready("scores_weekly", false); await ready("scores_mock", false);
  try {
    const h = await home("cadm");
    eq([card(h, "naesin").value, card(h, "analysis").value], [await screenNaesin("cadm"), await screenAnalysis("cadm")], "화면 합과 같음");
    eq([card(h, "naesin").value, card(h, "analysis").value], [300, 2], "소라 과학(사용 안 함) 시험 100줄·기출 1건 빠짐");
    eq(card(await home("nae"), "naesin").value, 300, "내신만 계정도 같음");
  } finally {
    await sql`update exam_analysis.subjects set active = true where center_id = ${I.SD} and name = '과학'`;
    await ready("scores_weekly", true); await ready("scores_mock", true);
  }
  eq(card(await home("nae"), "naesin").value, 400, "다시 사용하면 다시 셈");
}});

Deno.test({ name: "낮음-2: 원장·실전특강 관리자가 강사로도 연결되어 있을 때 카드 숫자 = 눌러 간 화면이 처음 보여 주는 숫자", ...opts, fn: async () => {
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "원장강사", email: "owner@test.kr" }));
  const [os] = await sql`select id from org.staff where workspace_id = 'weiz' and email = 'owner@test.kr'`;
  await sql`update class.session_cells set staff_id = ${os.id} where class_id = ${I.cls[2]}`; // 원장이 W3반을 맡음(미입력 칸 하나 포함)
  await sql`update org.staff set email = 'cadm@test.kr' where id = ${I.oth}`; // 센터 관리자(실전특강 관리)도 강사로 연결
  try {
    for (const u of ["owner", "cadm", "tw"]) {
      const h = await home(u), s = await screenWeekly(u);
      eq([card(h, "weekly_missing").value, card(h, "weekly_alerts").value, card(h, "weekly_focus").value], [s.none, s.open, s.fn], `${u} 세 숫자`);
      eq([card(h, "weekly_missing").note.includes("내 담당"), card(h, "weekly_alerts").note.includes("내 담당"), card(h, "weekly_focus").note.includes("내 담당")],
        [s.mine, s.badge, s.mine], `${u} 내 담당 표시`);
      eq(card(h, "weekly_alerts").go.params.view, s.badge ? "teacher" : "all", `${u} 과목 경보 카드가 여는 보기`);
      eq(card(h, "weekly_focus").go.params.view, s.mine ? "teacher" : "class", `${u} 집중관리 카드가 여는 보기`);
    }
    const so = await screenWeekly("owner");
    eq([so.none, so.badge, so.mine], [2, true, false], "원장: 입력 현황은 전체 반(미입력 2칸), 과목 경보만 내 담당");
    eq((await screenWeekly("tw")).mine, true, "편집만 하는 담당 강사는 내 칸 유지");
  } finally {
    await sql`update class.session_cells set staff_id = ${I.oth} where class_id = ${I.cls[2]}`;
    await sql`update org.staff set email = null where id = ${I.oth}`;
    await sql`delete from org.staff where id = ${os.id}`;
  }
}});

Deno.test({ name: "이어서 하기: 영역마다 권한이 줄면·영역이 닫히면·대상이 지워지면 빠짐(+ 같은 학기는 한 칸, 이상한 번호는 건너뜀)", ...opts, fn: async () => {
  const all = [m("students", "admin"), m("admission", "admin"), m("scores_mock", "admin"), m("scores_naesin", "admin"), m("analysis", "admin"),
    m("scores_weekly", "admin"), m("class", "editor")];
  await addUser("rx", "이어서", all);
  await ready("admission", true);
  const st = async (center: number) => (await sql`insert into people.students (workspace_id, name, center_id) values ('weiz', '가상이어서', ${center}) returning id::text as id`)[0].id as string;
  const cases: { area: string; menu: string; make: () => Promise<unknown>; del: () => Promise<unknown> }[] = [];
  let sid = "", tid = 0, mid = 0, nid = 0, sess = 0, term = 0;
  cases.push({ area: "students", menu: "students", make: async () => { sid = await st(I.SD); await logAs("rx", "students", "학생 변경", { id: sid, name: "가상" }); },
    del: () => sql`delete from people.students where id = ${sid}::uuid` });
  cases.push({ area: "admission", menu: "admission", make: async () => {
    sid = await st(I.SD);
    tid = (await sql`insert into people.student_tracks (student_id, track, school_year) values (${sid}::uuid, 'sci', ${Y + 2}) returning id::int as id`)[0].id;
    await logAs("rx", "admission", "합불 고치기", { track_id: tid });
  }, del: () => sql`delete from people.student_tracks where id = ${tid}` });
  cases.push({ area: "scores_mock", menu: "mock", make: async () => { mid = ok200(await W(T.rx, "mockCreate", { school_year: Y - 3, round: 1, title: "가상 이어서" })).id; },
    del: () => sql`update assess.assessments set status = 'deleted' where id = ${mid}` });
  cases.push({ area: "scores_naesin", menu: "naesin", make: async () => {
    nid = ok200(await W(T.rx, "naesinExamEnsure", { center_id: I.SD, school_year: NY - 4, semester: 2, period: "기말", subject: "수학" })).id;
  }, del: () => sql`update assess.assessments set status = 'deleted' where id = ${nid}` });
  const pk = { school_id: I.sc, school_year: NY, grade: 3, semester: 2, period: "기말", subject: "수학" };
  cases.push({ area: "analysis", menu: "naesin", make: () => W(T.rx, "anaSave", { ...pk, questions: [{ no: "1", content: "가상" }] }).then(ok200),
    del: () => W(T.rx, "anaDelete", pk).then(ok200) });
  cases.push({ area: "scores_weekly", menu: "class", make: async () => {
    sess = (await sql`insert into class.sessions (term_id, on_date, start_t, end_t, week_label) values (${I.term}, ${day(20)}, '18:30', '21:30', '가상') returning id::int as id`)[0].id;
    await sql`insert into class.session_cells (session_id, class_id, subject_id) values (${sess}, ${I.cls[3]}, ${null})`;
    await logAs("rx", "scores_weekly", "성적 붙여넣기", { session_id: sess, class_id: I.cls[3], field: "test", count: 1 });
  }, del: () => sql`delete from class.session_cells where session_id = ${sess}` }); // 시간표에서 빠진 칸(회차는 남음)
  cases.push({ area: "class", menu: "class", make: async () => {
    ok200(await W(T.owner, "classSetup", { kind: "term", course_id: I.course, name: "가상 지난 학기", starts_on: `${Y - 1}-01-01`, ends_on: `${Y - 1}-06-30` }));
    term = (await sql`select id::int as id from class.terms where name = '가상 지난 학기'`)[0].id;
    await logAs("rx", "class", "시간표 상세 저장", { term_id: term, session_id: 0, on_date: `${Y - 1}-03-01` });
  }, del: () => sql`delete from class.terms where id = ${term}` });
  for (const c of cases) {
    await clearLogs("rx");
    await c.make();
    eq((await recentOf("rx")).map((x) => x.go.menu), [c.menu], `${c.area}: 처음엔 나옴`);
    await setMs("rx", all.filter((x) => x.area !== c.area));
    eq(await recentOf("rx"), [], `${c.area}: 권한을 빼면 빠짐`);
    await setMs("rx", all);
    await ready(c.area, false);
    try { eq(await recentOf("rx"), [], `${c.area}: 영역을 닫으면 빠짐`); } finally { await ready(c.area, true); }
    eq((await recentOf("rx")).length, 1, `${c.area}: 다시 열면 다시 나옴`);
    await c.del();
    eq(await recentOf("rx"), [], `${c.area}: 대상을 지우면 빠짐`);
  }
  // 센터 범위가 줄면(학생·입시) 그 학생은 빠짐
  await clearLogs("rx");
  sid = await st(I.CN);
  await logAs("rx", "students", "학생 변경", { id: sid, name: "가상" });
  await setMs("rx", all.map((x) => x.area === "students" ? { ...x, center_ids: [I.SD] } : x));
  eq(await recentOf("rx"), [], "학생: 센터 범위 밖이면 빠짐(이름도 안 나옴)");
  await setMs("rx", all);
  // 같은 학기의 수업 기록·실전특강 기록은 한 칸
  await clearLogs("rx");
  await logAs("rx", "class", "시간표 상세 저장", { term_id: I.term, session_id: I.last });
  await logAs("rx", "scores_weekly", "커트라인 저장", { term: I.term, round: 1, grp: 1, value: 1 });
  eq((await recentOf("rx")).length, 1, "같은 학기 = 한 칸(영역이 달라도)");
  // 줄 이름이 말하는 일을 하는 화면(찾기 시험 아홉째 — '합불 고치기' 줄이 생기부를 열던 것): 기록 종류마다 갈 곳. docs/홈화면_조회.md 4절 표
  const goOf = async (area: string, act: string, d: J) => { await clearLogs("rx"); await logAs("rx", area, act, d); return ((await recentOf("rx"))[0] ?? {}).go; };
  const subj = async (cat: string) => (await sql`select id::int as id from class.subjects where category = ${cat} order by id limit 1`)[0].id as number;
  const math = await subj("수학"), sci = await subj("과학"), tg = (screen: string, more: J = {}) => ({ menu: "class", screen, params: { term_id: I.term, ...more } });
  for (const [area, act, d, want] of [
    ["class", "진도 저장", { term_id: I.term, subject_id: math }, tg("math")],
    ["class", "진도 저장", { term_id: I.term, subject_id: sci }, tg("science")],
    ["class", "진도 주차 저장", { term_id: I.term, category: "과학" }, tg("science")],
    ["class", "진도 주차 저장", { term_id: I.term, category: "수학" }, tg("math")],
    ["class", "업무 일정 저장", { term_id: I.term, on_date: "2026-12-05" }, tg("calendar", { ym: "2026-12" })],
    ["class", "시간표 요약 저장", { term_id: I.term, slot_id: 1 }, tg("summary")],
    ["class", "휴강 저장", { term_id: I.term, session_id: I.last }, tg("detail", { id: I.last })],
    ["class", "시간표 상세 저장", { term_id: I.term, session_id: I.last }, tg("detail", { id: I.last })],
    ["class", "주차 일괄 생성", { term_id: I.term }, tg("detail")],
    ["scores_weekly", "조치 기록", { id: 1, term: I.term }, tg("care", { f: "all" })],
    ["scores_weekly", "리포트 총평 저장", { term: I.term, k: 1 }, tg("report")],
    ["scores_weekly", "커트라인 저장", { term: I.term }, tg("report")],
    ["scores_weekly", "지망 학교 저장", { term: I.term }, tg("dash")],
    ["scores_weekly", "모의고사 만점", { session_id: I.last }, { menu: "class", params: { term_id: I.term } }],
    ["scores_mock", "모의 시험 설정", { id: I.m1 }, { menu: "mock", screen: "settings", params: { id: I.m1 } }],
    ["scores_mock", "모의 가져오기", { id: I.m1 }, { menu: "mock", screen: "input", params: { id: I.m1 } }],
  ] as [string, string, J, J][]) eq(await goOf(area, act, d), want, `${act} ${JSON.stringify(d)}`);
  await setMs("rx", all.map((x) => x.area === "scores_mock" ? { ...x, role: "editor" } : x));
  eq((await goOf("scores_mock", "모의 시험 설정", { id: I.m1 })).screen, "input", "설정 화면을 못 여는 입력 권한은 성적 입력");
  await setMs("rx", all);
  sid = (await sql`insert into people.students (workspace_id, name, center_id) values ('weiz', '가상갈곳', ${I.SD}) returning id::text as id`)[0].id;
  tid = (await sql`insert into people.student_tracks (student_id, track, school_year) values (${sid}::uuid, 'sci', ${Y + 2}) returning id::int as id`)[0].id;
  const ag = (more: J = {}) => ({ menu: "admission", screen: "student", params: { student_id: sid, ...more } });
  const apply = ["합불 고치기", "입시 정보 고치기", "입시 관리 끝냄", "입시 다시 관리"];
  for (const a of apply) eq(await goOf("admission", a, { track_id: tid }), ag({ page: "apply", track_id: tid, year: Y + 2 }), a);
  for (const a of ["자소서 첨삭 고치기", "자소서 첨삭 달기", "자소서 AI 결과 초기화", "자소서 저장", "자소서 최종 제출", "자소서 최종 제출 반려", "자소서 선생님 잠금", "자소서 선생님 잠금 풀기"])
    eq(await goOf("admission", a, { track_id: tid }), ag({ page: "essay", track_id: tid }), a);
  eq(await goOf("admission", "생기부 진단", { student_id: sid }), ag(), "생기부 기록은 생기부");
  await sql`update people.student_tracks set status = 'done' where id = ${tid}`;
  eq(await goOf("admission", "입시 관리 끝냄", { track_id: tid }), ag({ page: "apply", track_id: tid, year: Y + 2, done: 1 }), "끝낸 등록은 끝낸 학생도 보기를 켠 채");
  await sql`insert into admission.profiles (track_id, work_manage) values (${tid}, false) on conflict (track_id) do update set work_manage = false`;
  eq(await goOf("admission", "입시 정보 고치기", { track_id: tid }), ag(), "생기부 진단만 하는 등록은 지원·합격 목록에 없어 생기부로");
  // 이상한 번호(참·거짓·배열·소수)는 건너뜀
  await clearLogs("rx");
  for (const id of [true, false, [I.m1], `${I.m1}.0`, 1.5, -1]) await logAs("rx", "scores_mock", "모의 시험 설정", { id });
  eq(await recentOf("rx"), [], "번호가 아닌 값은 건너뜀");
  await ready("admission", false);
}});

// ---- 다시 검수 V3nP 되살린 방법 ----
Deno.test({ name: "V3nP 낮음-1: 옛 기출 기록(번호 없음)은 내 기출 센터 안에서만 찾고, 같은 글자의 시험이 둘 이상이면 건너뜀", ...opts, fn: async () => {
  // 다래·소라에 같은 이름 학교·같은 시험(다래 것을 먼저 넣어 순서 없는 'limit 1' 이 다래를 먼저 집던 경우를 되살림)
  const [cn] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${I.CN}, '동명가상중', '중', 9) returning id::int as id`;
  const [sd] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${I.SD}, '동명가상중', '중', 9) returning id::int as id`;
  for (const s of [cn.id, sd.id]) await sql`insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period) values ('weiz', ${s}, ${NY}, '수학', 1, 1, '중간')`;
  const key = `${NY}학년도 동명가상중 1학년 1학기 중간 수학`;
  await addUser("ana2", "기출소라", [m("analysis", "admin", [I.SD])]);
  await logAs("ana2", "analysis", "문항 분석 저장", { key, n: 1 });
  const r = await recentOf("ana2");
  eq(r.map((x) => x.what), [key], "소라만 맡은 계정: 소라 시험으로 찾음(다래 것에 걸려 빠지지 않음)");
  await setMs("ana2", [m("analysis", "admin", [I.SD, I.CN])]);
  eq(await recentOf("ana2"), [], "두 센터 모두 맡으면 같은 글자의 시험이 둘 = 어느 것인지 몰라 건너뜀");
}});

Deno.test({ name: "V3nP 낮음-2: 볼 수 없는 변경 기록이 많아도 볼 수 있는 것이 밀려나지 않음(대상 확인 수 상한에 걸리지 않음)", ...opts, fn: async () => {
  await addUser("lk", "밀림", [m("students", "admin", [I.SD]), m("scores_naesin", "admin", [I.SD])]);
  // 검수 되살린 방법: 2시간 전 소라 내신 칸 입력 1건 + 최근 1시간 안 다래 학생 45명 기록
  await sql`insert into assess.attempt_log (assessment_id, field, at, email) values (${I.n1}, 'score', now() - interval '2 hours', 'lk@test.kr')`;
  const cnS = I.cnS as J[];
  for (const [i, s] of cnS.slice(0, 45).entries()) await logAs("lk", "students", "학생 변경", { id: s.id, name: "가상" }, `${i + 1} seconds`);
  eq((await recentOf("lk")).map((x) => x.go), [{ menu: "naesin", screen: "input", params: N1 }], "소라 내신 시험이 나옴");
  // 더 많이(다래 학생 400명 기록이 더 최근) — 한 쪽(250줄)을 넘어도 다음 쪽에서 소라 학생을 찾음
  const sd = (I.sdS as J[])[7].id;
  await logAs("lk", "students", "학생 변경", { id: sd, name: "가상" }, "3 hours");
  for (const [i, s] of cnS.slice(45, 445).entries()) await logAs("lk", "students", "학생 변경", { id: s.id, name: "가상" }, `${i + 100} seconds`);
  eq((await recentOf("lk")).map((x) => x.go.menu), ["naesin", "students"], "볼 수 있는 2건이 다 나옴");
  await clearLogs("lk");
}});

Deno.test({ name: "낮음-1: 학기 자료를 한 번만 읽어(termPre) 계산해도 과목 경보·집중관리 결과가 화면 계산(따로 읽기)과 같음", ...opts, fn: async () => {
  const { termPre } = await import("../../supabase/functions/api/areas/weekly/dashboard.ts");
  const { alertsCalc, focusCalc } = await import("../../supabase/functions/api/areas/weekly/focus.ts");
  const tx = sql as unknown as Parameters<typeof termPre>[0], t = { id: I.term as number, course_id: I.course as number };
  // 반을 옮긴 학생·결석·칸이 없는 기록도 들어 있게(같은 표를 다르게 거르면 여기서 차이가 남)
  const [mv] = await sql`select student_id from class.enrollments where class_id = ${I.cls[0]} limit 1`;
  await sql`update class.enrollments set class_id = ${I.cls[1]} where student_id = ${mv.student_id} and course_id = ${I.course}`;
  await sql`update class.records set att = '결석', mock = null where student_id = (select student_id from class.enrollments where class_id = ${I.cls[2]} limit 1)`;
  const pre = await termPre(tx, t);
  eq(await alertsCalc(tx, t, pre), await alertsCalc(tx, t), "과목 경보");
  for (const k of [null, 1, 2, 3]) eq(await focusCalc(tx, t, k, pre), await focusCalc(tx, t, k), `집중관리 k=${k}`);
}});

Deno.test({ name: "홈이 한 번 읽은 맡은 칸 · 조치 기록을 넘겨도(got) 과목 경보 · 집중관리가 따로 읽은 것과 같음 · pre 로 반 확인해도 평가 같음 · 다른 과정 반은 그대로 거절", ...opts, fn: async () => {
  const { termPre, evalData } = await import("../../supabase/functions/api/areas/weekly/dashboard.ts");
  const { alertsCalc, assignOf, focusLight, followsOf } = await import("../../supabase/functions/api/areas/weekly/focus.ts");
  const tx = sql as unknown as Parameters<typeof termPre>[0], t = { id: I.term as number, course_id: I.course as number };
  // 조치 기록이 있어야 넘긴 값이 쓰이는지 드러난다: 가상 조치 둘(과목 · 담임)
  const [e] = await sql`select student_id, class_id::int as class_id from class.enrollments where course_id = ${I.course} and class_id = ${I.cls[0]} limit 1`;
  const [sb] = await sql`select id::int as id from class.subjects where course_id = ${I.course} order by sort, id limit 1`;
  const fid = (await sql`insert into class.followups (course_id, term_id, student_id, class_id, subject_id, on_date, kind, body, created_by)
                         values (${I.course}, ${I.term}, ${e.student_id}, ${e.class_id}, ${sb.id}, current_date, '보충수업', '가상 조치', 'owner@test.kr'),
                                (${I.course}, ${I.term}, ${e.student_id}, ${e.class_id}, ${null}, current_date, '학생 상담', '가상 담임 조치', 'owner@test.kr')
                         returning id`).map((r) => r.id);
  try {
    const pre = await termPre(tx, t), assign = await assignOf(tx, t.id), follows = await followsOf(tx, t.id);
    ok(follows.length >= 2, "조치 기록이 있음");
    eq(await alertsCalc(tx, t, pre, { follows }), await alertsCalc(tx, t, pre), "과목 경보(조치 기록 넘김)");
    eq(await focusLight(tx, t, pre, { assign, follows }), await focusLight(tx, t, pre), "집중관리 가벼운 길(맡은 칸 · 조치 기록 넘김)");
    for (const c of I.cls as number[]) {
      eq(await evalData(tx, t.id, t.course_id, c, { pre }), await evalData(tx, t.id, t.course_id, c), `평가 반 ${c}(pre 로 반 확인)`);
    }
    // 다른 과정의 반 · 없는 반: pre 가 있어도 없어도 같은 말로 거절
    const [other] = await sql`select k.id::int as id from class.classes k where k.course_id <> ${I.course} limit 1`;
    const why = async (f: () => Promise<unknown>) => { try { await f(); return "통과"; } catch (x) { return String((x as Error).message); } };
    for (const bad of [...(other ? [other.id as number] : []), 987654321]) {
      eq(await why(() => evalData(tx, t.id, t.course_id, bad, { pre })), "이 과정의 반이 아닙니다.", `반 ${bad} pre 있음`);
      eq(await why(() => evalData(tx, t.id, t.course_id, bad)), "이 과정의 반이 아닙니다.", `반 ${bad} pre 없음`);
    }
    // 다른 과정으로 읽은 pre 를 잘못 넘기면 그 목록을 믿지 않고 DB 에 묻는다(이 과정의 반은 통과)
    const [oc] = await sql`select c.id::int as course_id, t.id::int as id from class.courses c join class.terms t on t.course_id = c.id where c.id <> ${I.course} limit 1`;
    if (oc) {
      const wrong = await termPre(tx, oc as unknown as { id: number; course_id: number });
      eq(await why(() => evalData(tx, t.id, t.course_id, I.cls[0], { pre: wrong })), "통과", "다른 과정 pre");
    }
  } finally {
    await sql`delete from class.followups where id = any(${fid}::bigint[])`;
  }
}});

const homeDefer = async (u: string, ws = "weiz") => ok200(await call({ action: "homeData", token: T[u], ws, weekly: "defer" }));
const homeWeekly = async (u: string, ws = "weiz") => ok200(await call({ action: "homeWeekly", token: T[u], ws }));
/** 화면이 할 일: 늦춘 카드 자리에 homeWeekly 카드를 끼우고(키로), 실전특강 할 일은 '승인 대기' 다음에 넣는다 */
function merged(h: J, w: J): J {
  const cards = (h.cards as J[]).map((c) => c.defer ? (w.cards as J[]).find((x) => x.key === c.key) ?? c : c);
  const t = h.todos as J[], at = t.length && t[0].key === "pending" ? 1 : 0;
  // 진행 판의 실전특강 칸은 맨 뒤(공용 틀 홈 — 내신 · 생기부 진단 · 실전특강 차례)
  return { ...h, cards, todos: [...t.slice(0, at), ...(w.todos as J[]), ...t.slice(at)], progress: [...(h.progress as J[]), ...(w.progress as J[])] };
}
const WK = ["weekly_missing", "weekly_alerts", "weekly_focus"];

Deno.test({ name: "homeWeekly: homeData { weekly: 'defer' } 는 실전특강 세 칸을 자리만(값 없음) 주고, homeWeekly 가 같은 함수로 센 숫자 = 평가 화면 숫자 = 한 번에 받은 홈", ...opts, fn: async () => {
  await login("wv@test.kr", "보기만강사");
  ok200(await call({ action: "userSave", token: T.owner, email: "wv@test.kr", status: "approved", memberships: [m("scores_weekly", "viewer"), m("class", "viewer")] }));
  T.wv = await login("wv@test.kr", "보기만강사");
  for (const u of ["owner", "cadm", "tw", "wv", "nae", "mk", "none"]) {
    const full = await home(u), d = await homeDefer(u), w = await homeWeekly(u);
    const has = (full.cards as J[]).some((c) => WK.includes(c.key));
    eq((d.cards as J[]).map((c) => c.key), (full.cards as J[]).map((c) => c.key), `${u} 카드 자리·차례 같음`);
    for (const c of d.cards as J[]) if (WK.includes(c.key)) eq([c.value, c.defer, c.note, c.go], [null, "homeWeekly", "불러오는 중", { menu: "class" }], `${u} ${c.key} 늦춤`);
    eq((d.todos as J[]).filter((x) => x.key.startsWith("weekly_")), [], `${u} 늦추면 실전특강 할 일 없음`);
    eq((w.cards as J[]).map((c) => c.key), has ? WK : [], `${u} homeWeekly 카드`);
    eq(merged(d, w), full, `${u} 합친 결과 = 한 번에 받은 홈(숫자·글·갈 곳·할 일·보기만 표시)`);
    if (has) {
      const s = await screenWeekly(u), c = (k: string) => (w.cards as J[]).find((x) => x.key === k)!.value;
      eq([c("weekly_missing"), c("weekly_alerts"), c("weekly_focus")], [s.none, s.open, s.fn], `${u} homeWeekly 숫자 = 화면`);
    }
  }
  eq((await homeWeekly("wv")).todos.filter((x: J) => !x.view).length, 0, "실전특강 보기만 → 할 일은 모두 보기만");
  ok((await homeWeekly("wv")).todos.length > 0, "보기만 계정에도 현황은 감");
  eq((await homeWeekly("tw")).todos.filter((x: J) => x.view).length, 0, "입력 권한 → 할 일");
  eq((await homeWeekly("ys", "yonsei")).cards, [], "작업공간 B(실전특강 없음) 빈 목록");
  eq((await call({ action: "homeWeekly", token: T.owner, ws: "nope" })).status, 404, "없는 작업공간");
  eq((await call({ action: "homeWeekly", ws: "weiz" })).status, 401, "로그인 없이");
}});

Deno.test({ name: "홈 집중관리 가벼운 길(focusLight) = 집중관리 화면 계산(focusCalc): 반마다 같은 학생 · 과목 담당마다 같은 학생 · 같은 차수 · 같은 조치 기록", ...opts, fn: async () => {
  const { focusCalc, focusLight } = await import("../../supabase/functions/api/areas/weekly/focus.ts");
  const { termPre } = await import("../../supabase/functions/api/areas/weekly/dashboard.ts");
  const tx = sql as unknown as Parameters<typeof termPre>[0];
  const terms = await sql`select t.id::int as id, t.course_id::int as course_id from class.terms t join class.courses c on c.id = t.course_id where c.workspace_id = 'weiz' order by t.id`;
  ok(terms.length > 0, "학기가 있음");
  let seen = 0;
  for (const t of terms as unknown as { id: number; course_id: number }[]) {
    const pre = await termPre(tx, t);
    const t0 = performance.now(), a = await focusCalc(tx, t, null, pre), t1 = performance.now(), b = await focusLight(tx, t, pre), t2 = performance.now();
    console.log(`학기 ${t.id}: focusCalc ${Math.round(t1 - t0)}ms · focusLight ${Math.round(t2 - t1)}ms`);
    const ids = (xs: { student_id: unknown }[]) => xs.map((x) => String(x.student_id));
    const shape = (cs: { id: number; focus: { student_id: unknown }[]; subjects: { subject_id: number; staff_id: string; items: { student_id: unknown }[] }[] }[]) =>
      cs.map((c) => ({ id: c.id, focus: ids(c.focus), subjects: c.subjects.map((x) => ({ subject_id: x.subject_id, staff_id: x.staff_id, items: ids(x.items) })) }));
    eq(shape(b.classes), shape(a.classes), `학기 ${t.id}`);
    eq([b.w.k, b.follows.length], [a.w.k, a.follows.length], `학기 ${t.id} 차수 · 조치 기록`);
    seen += a.classes.reduce((n, c) => n + c.focus.length, 0);
  }
  ok(seen > 0, `집중관리 학생이 실제로 있음(${seen}명)`);
}});

Deno.test({ name: "속도: homeData(실전특강 늦춤)·homeWeekly 따로 — 5회 중앙값", ...opts, fn: async () => {
  const med = async (f: () => Promise<unknown>) => { await f(); const t: number[] = []; for (let i = 0; i < 5; i++) { const t0 = performance.now(); await f(); t.push(performance.now() - t0); } return Math.round(t.sort((a, b) => a - b)[2]); };
  const ms: Record<string, number[]> = {};
  for (const u of ["owner", "cadm", "tw"]) ms[u] = [await med(() => home(u)), await med(() => homeDefer(u)), await med(() => homeWeekly(u))];
  console.log(`[한 번에 homeData, 늦춘 homeData, homeWeekly] 중앙값 ms ${JSON.stringify(ms)}`);
  for (const [u, [, d, w]] of Object.entries(ms)) { ok(d < 500, `${u} 늦춘 homeData ${d}ms`); ok(w < 500, `${u} homeWeekly ${w}ms`); }
}});

Deno.test({ name: "속도: 가상 자료 수천 줄에서 0.5초 안(원장·센터 관리자·담당 강사)", ...opts, fn: async () => {
  const ms: Record<string, number> = {};
  for (const u of ["owner", "cadm", "tw"]) {
    await home(u); // 한 번 데워 둠
    const t0 = performance.now();
    await home(u);
    ms[u] = Math.round(performance.now() - t0);
  }
  const [{ n }] = await sql`select count(*)::int as n from class.records`;
  console.log(`homeData ms ${JSON.stringify(ms)} · records ${n}`);
  for (const [u, v] of Object.entries(ms)) ok(v < 500, `${u} ${v}ms`);
}});

Deno.test({ name: "홈 SV5: 학생 카드 = 학생 목록 인원 · 연도 계산 대조(전체 조합) · 3,000명 홈 5회 중앙값 < 500ms", ...opts, fn: async () => {
  const { studentRows } = await import("../../supabase/functions/api/areas/students/actions.ts");
  const tx = sql as unknown as Parameters<typeof studentYearCounts>[0];
  // 학생 카드 = 전체 연도 재원 학생 수(총괄 결정 12-23 — 학생 목록 처음 연도와 같음). 해마다 수(by)는 아래 정합성 대조에서 따로 본다
  const makeCard = (all: number, _by: Record<string, number>) =>
    ({ key: "students", label: "학생", value: all, unit: "명", note: "모든 연도", go: { menu: "students", params: { year: "all" } } });
  const oldCalc = async (ws: string, cids: number[] | null) => {
    const { rows, ym } = await studentRows(tx, ws, cids, false);
    const by: Record<string, number> = {};
    let all = 0;
    for (const r of rows) {
      if (r.status !== "active") continue;
      all++;
      for (const k of Object.keys(ym.get(String(r.id)) ?? {})) by[k] = (by[k] ?? 0) + 1;
    }
    return { all, by, card: makeCard(all, by) };
  };
  const newCalc = async (ws: string, cids: number[] | null) => {
    const { all, by } = await studentYearCounts(tx, ws, cids);
    return { all, by, card: makeCard(all, by) };
  };

  // 추가 가상 학생을 넣어 3,000명 규모 구성 + 과거 해·연도 없음·보관·다중 구분(S-2/S-1, 실전특강, 내신)·별도 센터 조합
  const [cPast] = await sql`insert into org.centers (workspace_id, name, sort, active) values ('weiz', '가상과거센터', 91, true) returning id::int as id`;
  const [cNone] = await sql`insert into org.centers (workspace_id, name, sort, active) values ('weiz', '가상무연도센터', 92, true) returning id::int as id`;
  const [sPast] = await sql`insert into people.students (workspace_id, name, center_id) values ('weiz', '가상과거해', ${cPast.id}) returning id::text as id`;
  await sql`insert into people.student_tracks (student_id, track, school_year, status) values (${sPast.id}::uuid, 'sci', ${Y - 1}, 'done')`;
  await sql`insert into people.students (workspace_id, name, center_id) values ('weiz', '가상무연도1', ${cNone.id}), ('weiz', '가상무연도2', ${cNone.id})`;
  await sql`insert into people.students (workspace_id, name, center_id, status) values ('weiz', '가상보관제외', ${cNone.id}, 'archived')`;
  await sql`insert into people.students (workspace_id, name, center_id, status)
    select 'weiz', '가상삼천' || lpad(g::text, 4, '0'), case when g % 2 = 0 then ${I.SD}::bigint else ${I.CN}::bigint end,
           case when g > 950 then 'archived' else 'active' end
    from generate_series(1, 1000) g`;
  // 소라·다래 학생 다중 구분(입시 S-2/S-1) 추가
  const multi = (await sql`select id::text as id from people.students where workspace_id = 'weiz' and name like '가상삼천%' and status = 'active' order by name limit 120`).map((r) => r.id as string);
  await sql`insert into people.student_tracks (student_id, track, school_year, status)
    select x::uuid, 'sci', ${Y + 2}, 'active' from unnest(${multi.slice(0, 60)}::text[]) x`;
  await sql`insert into people.student_tracks (student_id, track, school_year, status)
    select x::uuid, 'sci', ${Y + 1}, 'done' from unnest(${multi.slice(60, 120)}::text[]) x`;
  // 검수 V8rK 높음-1 회귀: enrollments.updated_at(올해) 보다 이른 해의 '수강생 저장' 감사 로그(수강 중·빠짐 + KST/UTC 경계)
  const [auCo] = await sql`insert into class.courses (workspace_id, name, active) values ('weiz', '가상감사과정', true) returning id::int as id`;
  const [sAu1] = await sql`insert into people.students (workspace_id, name, center_id) values ('weiz', '가상감사수강', ${I.SD}) returning id::text as id`;
  const [sAu2] = await sql`insert into people.students (workspace_id, name, center_id) values ('weiz', '가상감사빠짐', ${I.SD}) returning id::text as id`;
  const [sAu3] = await sql`insert into people.students (workspace_id, name, center_id) values ('weiz', '가상감사경계', ${I.SD}) returning id::text as id`;
  await sql`insert into class.enrollments (course_id, student_id, status, updated_at) values
    (${auCo.id}, ${sAu1.id}::uuid, 'active', now()),
    (${auCo.id}, ${sAu2.id}::uuid, 'left', now()),
    (${auCo.id}, ${sAu3.id}::uuid, 'left', now())`;
  await sql`insert into core.audit_log (workspace_id, area, email, action, detail, at) values
    ('weiz', 'class', 'owner@test.kr', '수강생 저장', ${sql.json({ course_id: String(auCo.id), student_id: sAu1.id })}, ${`${Y - 2}-05-01T00:00:00Z`}),
    ('weiz', 'class', 'owner@test.kr', '수강생 저장', ${sql.json({ course_id: String(auCo.id), student_id: sAu2.id })}, ${`${Y - 2}-12-31T14:59:59Z`}),
    ('weiz', 'class', 'owner@test.kr', '수강생 저장', ${sql.json({ course_id: String(auCo.id), student_id: sAu3.id })}, ${`${Y - 2}-12-31T15:00:00Z`})`;

  // 모든 조합 정합성 대조 (작업공간 A 전체·소라·다래·과거해만·연도없음만·빈센터, 작업공간 B 전체)
  const cases: [string, string, number[] | null][] = [
    ["weiz 전체(3000+)", "weiz", null],
    ["weiz 소라만", "weiz", [I.SD]],
    ["weiz 다래만", "weiz", [I.CN]],
    ["weiz 과거 해만", "weiz", [cPast.id]],
    ["weiz 연도 없음만", "weiz", [cNone.id]],
    ["weiz 빈 센터", "weiz", []],
    ["yonsei 전체", "yonsei", null],
  ];
  for (const [label, ws, cids] of cases) {
    const o = await oldCalc(ws, cids);
    const n = await newCalc(ws, cids);
    eq(n, o, `studentsCard 정합성: ${label}`);
  }
  // 실제 homeData 의 students 카드와도 일치(학생 전용 계정: 과거 해 / 연도 없음 / 작업공간 B)
  await addUser("stu_past", "과거학생", [m("students", "viewer", [cPast.id])]);
  await addUser("stu_none", "무연도학생", [m("students", "viewer", [cNone.id])]);
  eq(card(await home("stu_past"), "students"), (await oldCalc("weiz", [cPast.id])).card, "homeData 과거 해 카드");
  eq(card(await home("stu_none"), "students"), (await oldCalc("weiz", [cNone.id])).card, "homeData 연도 없음 카드");
  eq(card(await home("ys", "yonsei"), "students"), (await oldCalc("yonsei", null)).card, "homeData 작업공간 B 카드");

  // 3,000명 규모 5회 중앙값
  const totalWeiz = (await sql`select count(*)::int as n from people.students where workspace_id = 'weiz'`)[0].n as number;
  ok(totalWeiz >= 3000, `학생 수 ${totalWeiz} >= 3000`);
  await home("owner"); // 한 번 데워 둠
  const times: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    await home("owner");
    times.push(Math.round(performance.now() - t0));
  }
  const med = [...times].sort((a, b) => a - b)[2];
  console.log(`homeData(학생 3000+) ms=${JSON.stringify(times)} 가운데=${med}ms`);
  ok(med < 500, `학생 3,000명 홈 가운데 값 ${med}ms (< 500ms 필요)`);
}});

// ---- 항목 117 뼈대 5: 홈 입시 할 일 세 묶음(자소서 · 첨삭 대기 / 면접 · 답 확인 대기 / 지원·합격 · 합불 미입력) ----
// 화면 규칙(web admission/view.ts base: 생기부 진단만 빼고 → 학생마다 앞 줄 한 줄 → 칩 조건)을 목록 동작(admList·admEssayList·admIqList) 결과로 시험 안에서 다시 센다.
// 합불 미입력은 lib 함수를 쓰지 않고 뜻(총괄 보고서 표)대로 여기서 따로 적는다.
async function screenAdmTodo(u: string, ws = "weiz") {
  const fo = ws === "yonsei";
  const rows = ok200(await W(T[u], "admList", {}, ws)).rows as J[];
  const es = new Map((ok200(await W(T[u], "admEssayList", {}, ws)).rows as J[]).map((x) => [x.track_id, x]));
  const iq = new Map((ok200(await W(T[u], "admIqList", {}, ws)).rows as J[]).map((x) => [x.track_id, x]));
  const seen = new Set<string>(), base = rows.filter((r) => r.work_manage !== false).filter((r) => !seen.has(r.student_id) && !!seen.add(r.student_id));
  const open = (a: string, b: string, c: string) => !["합", "불"].includes(c) && a !== "불" && b !== "불"; // '대기'는 아직 안 정함(총괄 결정 12-24)
  const tgt = (r: J) => (fo && r.target_school === "지원학교 미정" ? "" : String(r.target_school ?? ""));
  const pass = (r: J) => fo ? !r.is_reference && !!tgt(r) && open(r.result_1st, r.result_2nd, r.result_final)
    : (!!r.gifted_school && open(r.gifted_1st, r.gifted_2nd, r.gifted_final)) || (r.gifted_final !== "합" && !!tgt(r) && open(r.result_1st, r.result_2nd, r.result_final));
  // 목록 차례(web admission/view.ts: 자소서·면접·지원·합격 목록은 참고용 학생을 맨 뒤로, 같은 자리는 admList 차례)
  const names = (f: (r: J) => boolean) => base.filter(f).sort((a, b) => Number(!!a.is_reference) - Number(!!b.is_reference)).map((r) => String(r.name));
  return {
    // 칩 '첨삭 대기'·'답 확인 대기' = 목록 동작이 주는 review_wait(최종제출·답 있음이 아니면 늘 false 인지도 함께 본다)
    // 자소서 · 면접 칩은 참고용 학생을 세지 않음(web admission/work.ts refOff). 합불은 작업공간 B 만 세지 않음
    adm_essay: names((r) => { if (r.is_reference) return false; const e = es.get(r.track_id); ok(!e?.review_wait || e.essay_status === "최종제출"); return !!e?.review_wait; }),
    adm_iq: names((r) => { if (r.is_reference) return false; const q = iq.get(r.track_id); ok(!q?.review_wait || Object.values((q.answered ?? {}) as Record<string, number>).some((n) => (n ?? 0) > 0)); return !!q?.review_wait; }),
    adm_pass: names(pass),
  };
}
const ADM_KEYS = ["adm_essay", "adm_iq", "adm_pass"] as const;
const ADM_MORE: Record<string, J> = { adm_essay: { page: "essay", f: "rw" }, adm_iq: { page: "interview", f: "rw" }, adm_pass: { page: "apply", f: "nr" } };

Deno.test({ name: "뼈대 5: 홈 입시 할 일 세 묶음 — 두 작업공간 · 목록 칩과 같은 수 · 센터 권한 · 권한 없으면 수도 없음 · 0명이면 묶음 없음", ...opts, fn: async () => {
  await ready("admission", true); await ready("admission", true, "yonsei");
  // 계정: 입시 열람(센터 전체) · B 입시 관리
  for (const [u, name, ms] of [["avw", "입시열람", [m("admission", "viewer")]], ["yad", "B입시", [m("admission", "admin", null, "yonsei")]]] as [string, string, J[]][]) {
    await login(`${u}@test.kr`, name);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`${u}@test.kr`, name);
  }
  const sd = I.sdS as { id: string }[], cn = I.cnS as { id: string }[];
  const tr = async (sid: string, year = Y + 2) => (await sql`select id::int as id from people.student_tracks where student_id = ${sid}::uuid and school_year = ${year}`)[0].id as number;
  const prof = async (sid: string, v: J, year = Y + 2) => {
    const t = await tr(sid, year);
    await sql`insert into admission.profiles ${sql({ track_id: t, ...v })} on conflict (track_id) do update set ${sql(v)}`;
  };
  const nm = async (sid: string) => String((await sql`select name from people.students where id = ${sid}::uuid`)[0].name);
  // 작업공간 A(소라 sd[1000..1019] · 다래 cn[200..204], 입시 학년도 Y+2 — 준비 단계에서 등록)
  await prof(sd[1000].id, { essay_status: "최종제출" });                                                      // 자소서: 지원학교 없음 → 학교 없음 → 자기 값 최종제출
  await sql`insert into admission.targets (track_id, school_name) values (${await tr(sd[1001].id)}, '가상과고')`;
  await prof(sd[1001].id, { essay_status: "최종제출", gifted_school: "가상영재", gifted_essay_status: "작성중" }); // 두 학교 중 하나만 최종 → 작성중
  await prof(sd[1002].id, { gifted_school: "가상영재", gifted_essay_status: "최종제출" });                        // 영재학교만 최종제출(과학고 지원학교 없음)
  await prof(sd[1003].id, { essay_status: "최종제출", work_manage: false });                                 // 생기부 진단만 → 세 묶음 모두 빠짐
  await prof(cn[200].id, { essay_status: "최종제출" });                                                       // 다래 → 소라 관리자는 못 봄
  // 대기 = 글마다 학생 저장 뒤 선생님 손 없음(#179 검수 중간 1) — 학생 글이 있어야 대기. sd[1000] 은 글 없이 두었다가 아래 시각 시험에서 넣는다
  for (const [sid, sch] of [[sd[1002].id, "가상영재"], [cn[200].id, ""]] as [string, string][]) await sql`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at) values (${await tr(sid)}, ${sch}, '가상 문항', '가상 학생 글', '학생', now() - interval '3 hours')`;
  await prof(sd[1001].id, { is_reference: true });                                                          // 참고용: 목록·홈 둘 다 맨 뒤(#179 검수 낮음 4)
  // 두 학년도 등록: 앞 줄(Y+2)이 아니라 옛 줄(Y+1)만 최종제출 → 목록과 같이 세지 않음
  await sql`insert into people.student_tracks (student_id, track, school_year, status) values (${sd[1004].id}::uuid, 'sci', ${Y + 1}, 'active')`;
  await prof(sd[1004].id, { essay_status: "최종제출" }, Y + 1);
  // 면접: 답 있음 · 빈 답 · 지금 질문에 없는 옛 답
  const Q = [{ qNum: "1", mainCategory: "가상대", subCategory: "가상중", subTitle: "가상소" }], QT = "📝 Q1. [가상대 - 가상중] 가상소";
  for (const [i, title, ans] of [[1005, QT, "가상 답"], [1006, QT, "  "], [1007, "📝 Q9. [옛 - 옛] 옛", "가상 옛 답"]] as [number, string, string][]) {
    const t = await tr(sd[i].id);
    await sql`insert into admission.interviews (track_id, kind, questions_json) values (${t}, 'record', ${sql.json(Q)})`;
    await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${t}, 'record', ${title}, ${ans})`;
  }
  // 합불: 과학고 지원학교 + 최종 빔 · 1차 불(잠김) · 최종 합 · 영재학교 최종 빔 · 영재학교 최종 합(과학고 지원 안 함) · 지원학교 없음
  const tg = async (i: number) => { await sql`insert into admission.targets (track_id, school_name) values (${await tr(sd[i].id)}, '가상과고')`; };
  await tg(1008); await tg(1009); await prof(sd[1009].id, { result_1st: "불" }); await tg(1010); await prof(sd[1010].id, { result_final: "합" });
  await prof(sd[1011].id, { gifted_school: "가상영재" }); await tg(1012); await prof(sd[1012].id, { gifted_school: "가상영재", gifted_final: "합" });
  // 1차 합을 넣으면 서버가 뒤 칸에 '대기'를 적음 — 그래도 미입력(과학고 1013 · 영재학교 1014). 영재학교 최종 합이면 과학고 '대기'는 세지 않음(1012)
  const wait = { result_1st: "합", result_2nd: "대기", result_final: "대기" };
  await tg(1013); await prof(sd[1013].id, wait); await prof(sd[1014].id, { gifted_school: "가상영재", gifted_1st: "합", gifted_2nd: "대기", gifted_final: "대기" }); await prof(sd[1012].id, wait);
  await prof(sd[1003].id, { gifted_school: "가상영재" }); // 생기부 진단만 학생은 결과 안 넣은 학생이어도 빠짐

  const A = await screenAdmTodo("owner");
  const want = { adm_essay: [1002], adm_iq: [1005], adm_pass: [1001, 1002, 1008, 1011, 1013, 1014] };
  for (const k of ADM_KEYS) eq(A[k].slice().sort(), (await Promise.all(want[k].map((i) => nm(sd[i].id)))).concat(k === "adm_essay" ? [await nm(cn[200].id)] : []).sort(), `${k}: 화면 규칙으로 센 학생`);
  for (const u of ["owner", "cadm", "avw"]) {
    const h = await home(u), s = await screenAdmTodo(u);
    for (const k of ADM_KEYS) {
      const t = todoOf(h, k);
      eq(t.total, s[k].length, `${u} ${k}: 홈 수 = 목록 칩 수`);
      eq(t.items.map((x: J) => x.text), s[k].slice(0, 8), `${u} ${k}: 처음 몇 줄 = 목록 차례 앞`);
      eq(t.more, { menu: "admission", screen: "list", params: ADM_MORE[k] }, `${u} ${k}: 모두 보기 = 그 목록 + 칩`);
      // H3: 입시 열람뿐이면 보기만(view) — 홈 '현황(보기만)' 묶음. 원장·입시 관리자는 할 일
      eq(t.view, u === "avw" ? true : undefined, `${u} ${k}: 할 일/현황 가름`);
    }
  }
  eq(todoOf(await home("cadm"), "adm_essay").total, 1, "소라 관리자: 다래 학생(최종제출)은 세지 않음");
  eq(todoOf(await home("owner"), "adm_essay").total, 2, "원장: 다래 포함");
  const it = todoOf(await home("owner"), "adm_iq").items[0];
  eq([it.sub, it.go], [`${Y + 2}학년도`, { menu: "admission", screen: "student", params: { student_id: sd[1005].id, page: "interview", track_id: await tr(sd[1005].id) } }]);
  eq(todoOf(await home("owner"), "adm_essay").items.map((x: J) => x.go.params.page), ["essay", "essay"]);
  eq(todoOf(await home("owner"), "adm_pass").items[0].go.params.page, "apply");
  // 시각 규칙(총괄 결정 1): 선생님이 손을 대면 빠지고, 학생이 그 뒤에 다시 저장하면 다시 들어옴
  const essayN = async () => todoOf(await home("owner"), "adm_essay").total, iqN = async () => todoOf(await home("owner"), "adm_iq").total;
  const t0 = await tr(sd[1000].id), t5 = await tr(sd[1005].id);
  eq(await essayN(), 2, "최종제출이어도 학생 글이 하나도 없으면 대기 아님(sd[1000])");
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at) values (${t0}, '', '가상 문항', '가상 글', '학생', now() - interval '2 hours')`;
  eq(await essayN(), 3, "학생 저장만 있고 선생님 손 없음 → 대기(넣기 전 2 → 3)");
  await sql`update admission.profiles set is_reference = true where track_id = ${t0}`;
  eq(await essayN(), 2, "참고용 학생은 자소서 목록 칩처럼 세지 않음(PR #195 검수 2)");
  await sql`update admission.profiles set is_reference = false where track_id = ${t0}`;
  eq(await essayN(), 3);
  await sql`insert into admission.essay_feedback (track_id, school_name, question_label, feedback, updated_at) values (${t0}, '', '가상 문항', '가상 피드백', now() - interval '1 hour')`;
  eq(await essayN(), 2, "학생 저장 뒤 피드백 → 빠짐");
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at) values (${t0}, '', '가상 문항', '가상 글 2', '학생', now())`;
  eq(await essayN(), 3, "그 뒤 학생이 다시 저장 → 다시 대기");
  await sql`insert into admission.annotations (track_id, school_name, question_label, quote, color, created_by_role) values (${t0}, '', '가상 문항', '가상', 'red', '선생님')`;
  eq(await essayN(), 2, "첨삭(형광펜)도 선생님 손");
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at) values (${t0}, '', '가상 문항', '가상 글 3', '학생', now() + interval '1 minute')`;
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at) values (${t0}, '', '가상 문항', '가상 고친 글', '선생님', now() + interval '2 minutes')`;
  eq(await essayN(), 2, "선생님이 글을 고쳐 저장한 것도 선생님 손");
  // 글(학교)마다(#179 검수 중간 1): 두 학교 글 중 한 글에만 선생님 손 → 대기 유지, 둘 다 → 빠짐. sd[1010] = 결과가 아직인 동안만(최종 결과가 있으면 할 일이 아님 — 총괄 결정 12-25). 끝에 최종 합으로 돌려 합불 묶음에 들지 않게
  await prof(sd[1010].id, { gifted_school: "가상영재", gifted_final: "", result_final: "", essay_status: "최종제출", gifted_essay_status: "최종제출" });
  const t10 = await tr(sd[1010].id);
  for (const sch of ["가상과고", "가상영재"]) await sql`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at) values (${t10}, ${sch}, '가상 문항', '가상 글', '학생', now() - interval '30 minutes')`;
  eq(await essayN(), 3, "두 학교 글 모두 학생 저장만 → 대기");
  await sql`insert into admission.essay_feedback (track_id, school_name, question_label, feedback, updated_at) values (${t10}, '가상영재', '가상 문항', '가상 피드백', now())`;
  eq(await essayN(), 3, "영재학교 글에만 피드백 → 과학고 글이 남아 대기 유지");
  await sql`insert into admission.annotations (track_id, school_name, question_label, quote, color, created_by_role) values (${t10}, '가상과고', '가상 문항', '가상', 'blue', '선생님')`;
  eq(await essayN(), 2, "과학고 글에도 선생님 손 → 빠짐");
  await prof(sd[1010].id, { gifted_final: "합", result_final: "합" });
  // 실제 저장 동작으로(SQL 로 줄을 넣지 않고): 학생 링크 최종 제출 → 대기 · 선생님 저장('선생님' 글) → 빠짐 · 반려 → 학생이 고쳐 다시 제출 → 다시 대기. sd[1008] = 과학고 지원학교 '가상과고'
  const sc = (await sql`insert into admission.essay_schools (workspace_id, school_name) values ('weiz', '가상과고') returning id`)[0].id;
  await sql`insert into admission.essay_questions (school_id, label, content, limit_chars) values (${sc}, '가상 문항', '가상 문항 설명', 1000)`;
  const t8 = await tr(sd[1008].id), link = ok200(await W(T.owner, "admLink", { track_id: t8 })).token as string;
  const P = (action: string, b: J = {}) => call({ action, link, ...b });
  ok200(await P("stuEssaySubmit", { school: "가상과고", base: ok200(await P("stuEssayGet")).base, items: [{ school: "가상과고", label: "가상 문항", content: "가상 학생이 쓴 글" }] }));
  eq(await essayN(), 3, "학생 링크로 최종 제출 → 대기");
  ok200(await W(T.owner, "admEssaySave", { track_id: t8, base: ok200(await W(T.owner, "admEssayGet", { track_id: t8 })).base, items: [{ school: "가상과고", label: "가상 문항", content: "가상 선생님이 고친 글" }] }));
  eq(await essayN(), 2, "선생님이 글을 고쳐 저장(admEssaySave) → 빠짐");
  ok200(await W(T.owner, "admEssayUnlock", { track_id: t8 }));
  eq(await essayN(), 2, "반려 → 최종제출이 아니라 빠진 채");
  ok200(await P("stuEssaySubmit", { school: "가상과고", base: ok200(await P("stuEssayGet")).base, items: [{ school: "가상과고", label: "가상 문항", content: "가상 학생이 다시 고친 글" }] }));
  eq(await essayN(), 3, "학생이 링크로 고쳐 다시 제출 → 다시 대기");
  eq(await iqN(), 1);
  // 묶음(kind·basis)마다(#179 검수 중간 1): 자소서 기반(ps) 묶음에도 답 → 생기부 묶음에만 첨삭하면 대기 유지, 두 묶음 다 → 빠짐
  await sql`insert into admission.interviews (track_id, kind, questions_json) values (${t5}, 'ps', ${sql.json(Q)})`;
  await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${t5}, 'ps', ${QT}, '가상 자소서 묶음 답')`;
  await sql`insert into admission.interview_annotations (workspace_id, track_id, kind, question_title, quote, color, updated_at) values ('weiz', ${t5}, 'record', ${QT}, '가상', 'red', now() + interval '1 hour')`;
  eq(await iqN(), 1, "생기부 묶음에만 첨삭 → 자소서 묶음 답이 남아 대기 유지");
  await sql`insert into admission.interview_annotations (workspace_id, track_id, kind, question_title, quote, color, updated_at) values ('weiz', ${t5}, 'ps', ${QT}, '가상', 'red', now() + interval '1 hour')`;
  eq(todoOf(await home("owner"), "adm_iq"), { total: -1, items: [] }, "두 묶음 모두 마지막 답 뒤 선생님 첨삭 → 빠짐(0명이면 묶음 없음)");
  await sql`update admission.interview_answers set answer = '가상 고친 답', updated_at = now() + interval '2 hours' where track_id = ${t5}`;
  eq(await iqN(), 1, "그 뒤 학생이 답을 고침 → 다시 대기");
  for (const u of ["owner", "cadm"]) { const h = await home(u), s = await screenAdmTodo(u); for (const k of ["adm_essay", "adm_iq"] as const) eq(todoOf(h, k).items.map((x: J) => x.text), s[k].slice(0, 8), `${u} ${k}: 시각 규칙 뒤에도 홈 = 목록 review_wait`); }
  // 여덟 줄 상한: 합불 미입력을 7명 더 → 수는 다 세고 줄은 8
  for (const i of [1014, 1015, 1016, 1017, 1018, 1019]) await tg(i); // 1013 은 위에서 이미 넣음
  const p = todoOf(await home("owner"), "adm_pass");
  eq([p.total, p.items.length], [(await screenAdmTodo("owner")).adm_pass.length, 8]); eq(p.total, 11);
  const sp = (await screenAdmTodo("owner")).adm_pass;
  eq(p.items.map((x: J) => x.text), sp.slice(0, 8), "합불 처음 8줄 = 목록 차례(참고용 맨 뒤)");
  eq([sp.at(-1), p.items.some((x: J) => x.text === sp.at(-1))], [await nm(sd[1001].id), false], "참고용 학생(sd[1001])은 목록·홈 모두 맨 뒤 — 처음 5줄에 없음");

  // 권한 없음: 입시 권한이 없는 사람 · 입시가 닫힘 → 세 묶음 모두 없음(수도 보내지 않음)
  // 최종 결과가 정해진 학생 · 끝낸 학생은 할 일이 아님(총괄 결정 12-25): 홈 · 목록 칩에서 함께 빠지고 그 학생 화면에는 그대로
  const iqRow = async (body: J = {}) => (ok200(await W(T.owner, "admIqList", body)).rows as J[]).find((r) => r.track_id === t5)!;
  const none = { result_1st: "", result_2nd: "", result_final: "", gifted_school: "", gifted_1st: "", gifted_2nd: "", gifted_final: "" };
  eq([await iqN(), (await iqRow()).review_wait], [1, true], "고치기 앞: 답 확인 대기 1");
  for (const [v, n, why] of [
    [{ result_final: "합" }, -1, "과학고 최종 합 → 빠짐"], [{ result_final: "불" }, -1, "최종 불 → 빠짐"], [{ result_1st: "불" }, -1, "1차 불(뒤 단계 잠김) → 빠짐"],
    [{ result_1st: "합", result_2nd: "대기", result_final: "대기" }, 1, "'대기'는 아직 안 정함 → 남음"],
    [{ gifted_school: "가상영재", gifted_final: "합" }, -1, "영재학교 최종 합 → 빠짐"],
    [{ gifted_school: "가상영재", gifted_1st: "불" }, 1, "영재학교 불 · 과학고 아직 안 정함 → 남음"],
  ] as [J, number, string][]) {
    await prof(sd[1005].id, { ...none, ...v });
    eq([await iqN(), (await iqRow()).review_wait], [n, n > 0], why);
  }
  await prof(sd[1005].id, { ...none, result_final: "합" });
  eq((ok200(await W(T.owner, "admIqGet", { track_id: t5 })).answers as J[]).length > 0, true, "그 학생 화면의 답은 그대로");
  await prof(sd[1005].id, none); await sql`update people.student_tracks set status = 'done' where id = ${t5}`;
  eq([await iqN(), (await iqRow({ include_done: true })).review_wait], [-1, false], "끝낸 학생 → 홈에서 빠지고, '끝낸 학생도 보기'를 켠 목록의 칩에도 세지 않음");
  await sql`update people.student_tracks set status = 'active' where id = ${t5}`;
  eq(await iqN(), 1, "되돌리면 다시 대기");
  const e0 = await essayN(); await prof(sd[1002].id, { gifted_final: "합" });
  eq([await essayN(), (ok200(await W(T.owner, "admEssayList")).rows as J[]).filter((r) => r.review_wait).length], [e0 - 1, e0 - 1], "첨삭 대기도 최종 합이면 홈 · 목록에서 하나 빠짐");
  await prof(sd[1002].id, { gifted_final: "" }); eq(await essayN(), e0, "첨삭 대기 되돌아옴");
  // '생기부 · 진단할 학생'도 같은 규칙(생기부는 올렸고 진단은 없는 학생)
  const [w] = await sql`select t.student_id::text as sid from people.student_tracks t join people.students s on s.id = t.student_id left join admission.profiles p on p.track_id = t.id
    where s.workspace_id = 'weiz' and t.track = 'sci' and t.status = 'active' and t.school_year = ${Y + 2} and p.track_id is null
      and exists (select 1 from admission.record_files f where f.student_id = s.id and f.status = 'active') and not exists (select 1 from admission.diagnoses d where d.student_id = s.id) order by s.id limit 1`;
  const d0 = todoOf(await home("owner"), "admission").total; await prof(w.sid, { result_final: "불" });
  const hd = await home("owner"), pr = (hd.progress as J[]).find((x) => x.key === "admission")!;
  eq(todoOf(hd, "admission").total, d0 - 1, "진단 전 할 일에서 하나 빠짐"); ok(String(pr.basis).includes("결과가 정해진"), `진행 판 덧글에 까닭(${pr.basis})`);
  await prof(w.sid, { result_final: "" });
  for (const u of ["nae", "tw", "none"]) eq((await home(u)).todos.filter((x: J) => x.key.startsWith("adm_")), [], `${u}: 입시 권한 없음`);
  eq((await home("cadm", "yonsei")).todos.filter((x: J) => x.key.startsWith("adm_")), [], "다른 작업공간 권한만 → 없음");
  await ready("admission", false);
  eq((await home("owner")).todos.filter((x: J) => x.key.startsWith("adm_") || x.key === "admission"), [], "입시가 닫히면 없음");
  await ready("admission", true);

  // 작업공간 B: B가상21..26 등록(foreign)
  const bs = (await sql`select id::text as id from people.students where workspace_id = 'yonsei' and name = any(${["B가상21", "B가상22", "B가상23", "B가상24", "B가상25", "B가상26"]}) order by name`).map((r) => r.id as string);
  for (const s of bs) await sql`insert into people.student_tracks (student_id, track, school_year) values (${s}::uuid, 'foreign', ${Y + 2})`;
  const bt = async (i: number) => (await sql`select id::int as id from people.student_tracks where student_id = ${bs[i]}::uuid and track = 'foreign'`)[0].id as number;
  const empty = await home("yad", "yonsei");
  eq(empty.todos.filter((x: J) => x.key.startsWith("adm_")), [], "B: 아무도 해당 없음 → 세 묶음 없음(0명이면 줄 없음)");
  await sql`insert into admission.profiles (track_id, essay_status) values (${await bt(0)}, '최종제출')`;                  // 지원학교 미정 + 최종제출(꼬리표 규칙)
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${await bt(0)}, '지원학교 미정', '통합문항', '가상 학생 글', '학생')`; // 글이 있어야 첨삭 대기
  await sql`insert into admission.targets (track_id, school_name) values (${await bt(1)}, 'B가상외고'), (${await bt(2)}, 'B가상외고'), (${await bt(3)}, '지원학교 미정')`;
  await sql`insert into admission.profiles (track_id, result_1st) values (${await bt(2)}, '불')`;                         // 잠김
  const b1 = await home("yad", "yonsei");
  eq(b1.todos.some((x: J) => x.key === "adm_iq"), false, "B: 답이 없으면 면접 묶음 없음");
  const s1 = await screenAdmTodo("yad", "yonsei");
  eq([s1.adm_essay, s1.adm_pass], [["B가상21"], ["B가상22"]], "B 화면 규칙: 자소서 최종제출 1 · 결과 안 넣은 학생 1(미정·잠김 빼고)");
  for (const k of ["adm_essay", "adm_pass"]) eq([todoOf(b1, k).total, todoOf(b1, k).items.map((x: J) => x.text)], [s1[k as "adm_essay"].length, s1[k as "adm_essay"]], `B ${k}: 홈 = 목록`);
  await sql`insert into admission.interviews (track_id, kind, questions_json) values (${await bt(4)}, 'record', ${sql.json(Q)})`;
  await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${await bt(4)}, 'record', ${QT}, '가상 답')`;
  eq(todoOf(await home("yad", "yonsei"), "adm_iq").total, 1, "B: 답이 생기면 면접 묶음");
  eq((await screenAdmTodo("yad", "yonsei")).adm_iq, ["B가상25"]);
  await sql`insert into admission.profiles (track_id, result_final) values (${await bt(4)}, '합') on conflict (track_id) do update set result_final = '합'`;
  eq([todoOf(await home("yad", "yonsei"), "adm_iq").total, (await screenAdmTodo("yad", "yonsei")).adm_iq], [-1, []], "B: 최종 합이면 홈 · 목록에서 빠짐");
  eq((await home("ys", "yonsei")).todos.filter((x: J) => x.key.startsWith("adm_")), [], "B 입시 권한 없는 선생님 → 없음");
  await ready("admission", false); await ready("admission", false, "yonsei");
}});

Deno.test({ name: "속도: 입시를 켠 채 입시 학생 500명(자소서 글·피드백·예상질문 10개·답·첨삭)에서 홈 0.5초 안(#179 검수 중간 2)", ...opts, fn: async () => {
  await ready("admission", true);
  const ids = (await sql`select s.id::text as id from people.students s where s.workspace_id = 'weiz' and s.status = 'active'
      and not exists (select 1 from people.student_tracks t where t.student_id = s.id and t.track = 'sci') order by s.id limit 500`).map((r) => r.id as string);
  eq(ids.length, 500, "가상 학생 500명");
  const tids = (await sql`insert into people.student_tracks (student_id, track, school_year) select unnest(${ids}::uuid[]), 'sci', ${Y + 2} returning id::int as id`).map((r) => r.id as number);
  await sql`insert into admission.profiles (track_id, essay_status) select unnest(${tids}::bigint[]), '최종제출'`;
  await sql`insert into admission.targets (track_id, school_name) select unnest(${tids}::bigint[]), '가상과고'`;
  // 자소서: 등록 줄마다 문항 3개 × 학생 저장 3번 + 선생님 저장 1번 · 절반은 피드백
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at)
    select t, '가상과고', '가상 문항' || q, repeat('가', 500), case when g = 1 then '선생님' else '학생' end, now() - make_interval(mins => 10 - g)
    from unnest(${tids}::bigint[]) t, generate_series(1, 3) q, generate_series(1, 4) g`;
  await sql`insert into admission.essay_feedback (track_id, school_name, question_label, feedback) select t, '가상과고', '가상 문항1', '가상 피드백' from unnest(${tids}::bigint[]) t where t % 2 = 0`;
  // 예상질문: 두 묶음(생기부·자소서) × 질문 10개 · 답 10개 · 절반은 생기부 묶음에만 첨삭
  const QS = Array.from({ length: 10 }, (_, i) => ({ qNum: String(i + 1), mainCategory: "가상대", subCategory: "가상중", subTitle: `가상소${i + 1}`, mainQuestion: "가상 질문".repeat(20) }));
  await sql`insert into admission.interviews (track_id, kind, questions_json) select t, k, ${sql.json(QS)} from unnest(${tids}::bigint[]) t, unnest(array['record', 'ps']) k`;
  await sql`insert into admission.interview_answers (track_id, kind, question_title, answer, updated_at)
    select t, k, '📝 Q' || g || '. [가상대 - 가상중] 가상소' || g, repeat('가상 답 ', 50), now() - interval '1 hour' from unnest(${tids}::bigint[]) t, unnest(array['record', 'ps']) k, generate_series(1, 10) g`;
  await sql`insert into admission.interview_annotations (workspace_id, track_id, kind, question_title, quote, color) select 'weiz', t, 'record', '📝 Q1. [가상대 - 가상중] 가상소1', '가상', 'red' from unnest(${tids}::bigint[]) t where t % 2 = 0`;
  // 방금 넣은 줄의 통계(운영 DB 는 자동으로 모아 둠) — 통계 없이 재면 줄 수를 모르는 계획으로 잰다.
  // vacuum 도 미리: 재는 동안 DB 의 자동 정리가 방금 넣은 큰 표를 훑는 일과 겹치지 않게(CI 에서 owner 만 821 · 640ms 로 튐 — 총괄 msg_949064ff5790 (나))
  await sql`vacuum analyze people.student_tracks, admission.profiles, admission.targets, admission.essays, admission.essay_feedback, admission.interviews, admission.interview_answers, admission.interview_annotations`;
  const ms: Record<string, number> = {}, all: Record<string, number[]> = {};
  for (const u of ["owner", "cadm", "avw"]) {
    const h = await home(u); // 한 번 데워 둠
    if (u === "owner") { ok(todoOf(h, "adm_iq").total >= 500, `면접 대기 ${todoOf(h, "adm_iq").total}명(묶음 하나만 첨삭해도 대기)`); ok(todoOf(h, "adm_essay").total >= 250, `자소서 대기 ${todoOf(h, "adm_essay").total}명`); }
    const t: number[] = [];
    for (let i = 0; i < 3; i++) { const t0 = performance.now(); await home(u); t.push(Math.round(performance.now() - t0)); }
    all[u] = [...t]; ms[u] = t.sort((x, y) => x - y)[1];
  }
  console.log(`homeData(입시 500명) 중앙값 ms ${JSON.stringify(ms)} · 잰 차례대로 ${JSON.stringify(all)}`);
  for (const [u, v] of Object.entries(ms)) ok(v < 500, `${u} 가운데 ${v}ms(세 번 잰 값 ${all[u].join(" · ")}ms)`); // 실패 때 세 값을 모두 — 한 번 튄 것인지 늘 느린 것인지 가림
  await ready("admission", false);
}});

Deno.test({ name: "일일보고(작업공간 B): 카드 '오늘 일일보고' = 오늘 일별 보고 줄 수(지운 줄 빼고)·이 달 마감 · 최근 작업에 일별 보고 · 작업공간 A 는 그대로", ...opts, fn: async () => {
  await ready("daily", true, "yonsei");
  for (const [u, role] of [["yd", "editor"], ["yv", "viewer"]] as const) {
    await login(`${u}@test.kr`, `B일일${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [m("daily", role, null, "yonsei")] }));
    T[u] = await login(`${u}@test.kr`, `B일일${u}`);
  }
  const today = kst(), mon = Number(today.slice(5, 7));
  const zero = card(await home("yv", "yonsei"), "daily");
  eq([zero.value, zero.unit, zero.note, zero.go], [0, "줄", `${mon}월 마감 전`, { menu: "daily", screen: "day", params: { d: today } }], "줄 없는 날 0줄 · 누르면 오늘 일별 보고");
  eq(zero.note_go, { menu: "daily", screen: "month", params: { d: today } }, "'마감 전' 글은 그 달 월별 보고(마감하는 곳)");
  const put = (name: string, day = today) => W(T.yd, "dailyEntrySave", { day, values: { type: "new", course: "regular", student_name: name, school_name: "가상중", grade: 2, class_name: "", amount: 300000, memo: "" } }, "yonsei");
  const rows: J[] = [];
  for (const n of ["B일일가", "B일일나", "B일일다"]) rows.push(ok200(await put(n)).row);
  ok200(await put("B일일어제", ymd(new Date(Date.parse(today + "T00:00:00Z") - 864e5))));
  ok200(await W(T.yd, "dailyEntryDelete", { id: rows[2].id, ver: rows[2].ver }, "yonsei"));
  const live = (ok200(await W(T.yv, "dailyDay", { day: today }, "yonsei")).rows as J[]).filter((r) => r.day === today && !r.deleted_at).length;
  eq(card(await home("yv", "yonsei"), "daily").value, 2, "오늘 3줄 넣고 1줄 지움 = 2줄(어제 줄 빼고)");
  eq(live, 2, "일별 보고 화면 조회도 2줄");
  eq(((await home("yv", "yonsei")).cards as J[]).map((c) => c.key), ["daily"], "일일보고만 있는 열람 = 카드 하나");
  eq(((await home("owner", "yonsei")).cards as J[]).map((c) => c.key), ["pending", "daily", "naesin", "analysis", "students"], "B 원장: 원장 1 다음 일일보고 · 승인 대기는 4장 셈 밖");
  ok200(await W(T.owner, "dailyMonthClose", { month: today.slice(0, 7) }, "yonsei"));
  eq(card(await home("yv", "yonsei"), "daily").note, `${mon}월 마감함`, "이 달 마감하면 '마감함'");
  const rc = (await home("yd", "yonsei")).recent as J[];
  eq({ ...rc[0], at: "" }, { at: "", what: `일별 보고 ${today}`, did: "일일보고 입력", go: { menu: "daily", screen: "day", params: { d: today } } }, "최근 작업 맨 앞 = 오늘 일별 보고");
  eq(rc.length, 2, "넣은 날 둘(오늘·어제) — 같은 날은 한 줄");
  eq((await home("yv", "yonsei")).recent, [], "열람(넣은 적 없음) = 최근 작업 없음");
  eq(((await home("owner")).cards as J[]).some((c) => c.key === "daily"), false, "작업공간 A 원장: 일일보고 카드 없음");
  await ready("daily", false, "yonsei");
  eq(((await home("owner", "yonsei")).cards as J[]).some((c) => c.key === "daily"), false, "닫으면 카드 없음");
}});

Deno.test({ name: "진행 판(항목 117): 권한 있는 것만 · 재원 학생 센터별(제목 줄 덧글) = 학생 표 · 내신 점수 줄/응시 줄 = 내신 카드 · 생기부 진단 끝/관리 중 · 실전특강 이번 주 · 센터 고르기", ...opts, fn: async () => {
  const prog = (h: J, key: string): J | undefined => (h.progress as J[]).find((x) => x.key === key);
  const keys = (h: J) => (h.progress as J[]).map((x) => x.key);
  // 원장: 입시를 닫고 봄(앞 시험이 중간에 멈춰도 이 시험은 따로 서게) → 내신 · 실전특강(재원 학생은 진행 판이 아니라 roster)
  await ready("admission", false);
  const ho = await home("owner");
  eq(keys(ho), ["naesin", "weekly"], "원장 진행 판 차례(입시 닫힘)");
  const act = await sql`select c.name, count(s.id)::int as n from org.centers c left join people.students s on s.center_id = c.id and s.status = 'active'
    where c.workspace_id = 'weiz' group by c.id, c.name, c.sort order by c.sort, c.id`;
  eq(ho.roster.parts, act.map((r) => ({ name: r.name, n: r.n })), "재원 학생 센터별 = 학생 표(재원)");
  eq(ho.roster.n, act.reduce((a, r) => a + r.n, 0));
  // 센터를 정하지 않은 학생: 전체 센터를 보는 계정이면 '센터 없음' 한 줄로 더함(= 학생 명단 수). 센터를 고르면 · 센터만 맡은 계정이면 안 셈
  const nid = ok200(await W(T.owner, "studentSave", { name: "가상센터없음" })).id, hn = await home("owner"), list = (ok200(await W(T.owner, "studentList")).rows as J[]).filter((r) => r.status === "active").length;
  eq([hn.roster.n, hn.roster.parts.at(-1)], [list, { name: "센터 없음", n: 1 }]);
  eq([(await home("owner", "weiz", I.SD)).roster.parts.length, ((await home("cadm")).roster.parts as J[]).some((p) => p.name === "센터 없음")], [1, false]);
  await sql`delete from people.students where id = ${nid}`;
  const wk = prog(ho, "weekly")!;
  ok(wk.done >= 0 && wk.done <= wk.total, "실전특강 이번 주: 입력한 칸 ≤ 전체 칸");
  eq(wk.go.screen, "status", "실전특강 진행 → 입력 현황");
  // 센터 관리자(소라만): 학생은 소라만, 내신 응시 줄 = 내신 카드(화면 응시 줄 합), 입시가 열리면 생기부 진단
  await ready("admission", true);
  const hc = await home("cadm");
  eq(keys(hc), ["naesin", "admission", "weekly"], "센터 관리자 진행 판");
  const cp = hc.roster.parts as J[];
  eq(cp.length, 1, "학생은 담당 센터 하나만");
  eq(cp[0].n, act.find((r) => r.name === cp[0].name)?.n, "그 센터 재원 수 = 학생 표");
  // 미응시 · 휴회로 표시한 줄은 점수를 넣을 것이 아님(원장님 12-29): 빈 줄 둘을 그렇게 바꾸면 전체 · 빈 줄이 둘 줄고 넣은 수 · 카드의 응시 줄은 그대로
  const was = prog(hc, "naesin")!, off = (await sql`select id::int as id from assess.attempts where kind = 'naesin' and center_id = ${I.SD} and score is null and status = '정상' and deleted_at is null order by id limit 2`).map((r) => r.id as number);
  eq(off.length, 2, "빈 줄 둘");
  await sql`update assess.attempts set status = case when id = ${off[0]} then '미응시' else '휴회' end where id = any(${off}::bigint[])`;
  const mixed = await home("cadm");
  eq([prog(mixed, "naesin")!.total, prog(mixed, "naesin")!.done], [was.total - 2, was.done], "미응시 · 휴회 줄은 점수 넣을 줄에서 빠짐");
  // 덧글 = 점수가 빈 줄이 하나라도 있는 학생 수 · 빈 줄 수(원장님 12-29), 누르면 빈 줄이 가장 많은 시험. 성적 입력의 띠(naesinPick blank)와 같은 수
  const np = prog(mixed, "naesin")!, sd = Number((await sql`select id from org.centers where workspace_id = 'weiz' and name = ${cp[0].name}`)[0].id), yr = Number(np.go.params.school_year);
  const bl = await sql`select x.semester, x.period, x.subject, coalesce(a.student_id::text, concat_ws('|', a.taker_name, a.taker_no, a.school_id)) as who from assess.attempts a join assess.assessments x on x.id = a.assessment_id
    where x.kind = 'naesin' and x.status = 'active' and x.center_id = ${sd} and x.school_year = ${yr} and a.kind = 'naesin' and a.deleted_at is null and a.score is null and coalesce(a.status, '') not in ('미응시', '휴회')
      and exists (select 1 from exam_analysis.subjects s where s.center_id = ${sd} and s.active and s.name = x.subject)`;
  const kids = new Set(bl.map((r) => r.who)).size, per = Map.groupBy(bl, (r) => `${r.subject}|${r.semester}-${r.period}`), most = Math.max(0, ...[...per.values()].map((x) => x.length));
  eq(np.total - np.done, bl.length, "빈 줄 = 전체 − 넣은 줄");
  eq(np.note, bl.length ? `${yr}학년도 · 점수 안 넣은 학생 ${kids}명 · ${bl.length}과목` : `${yr}학년도 · 모두 끝`, "내신 판 덧글");
  if (bl.length) eq([np.open, per.get(`${np.go.params.subject}|${np.go.params.exam}`)?.length], [true, most], "누르면 빈 줄이 가장 많은 시험");
  const bk = ok200(await W(T.cadm, "naesinPick", { area: "scores_naesin", blank_year: yr, blank_center: sd })).blank;
  eq([bk.kids, bk.blank, (bk.exams as J[]).map((x) => x.n)], [kids, bl.length, [...per.values()].map((x) => x.length).sort((x, y) => y - x)], "성적 입력 띠 = 홈과 같은 셈");
  await sql`update assess.attempts set status = '정상' where id = any(${off}::bigint[])`;
  eq((await W(T.cadm, "naesinPick", { area: "scores_naesin", blank_year: yr, blank_center: Number((await sql`select id from org.centers where workspace_id = 'weiz' and id <> ${sd} and kind = 'current' and active limit 1`)[0].id) })).status, 403, "맡지 않은 센터의 빈 줄은 볼 수 없음");
  const ad = prog(hc, "admission")!;
  ok(ad.total > 0 && ad.done > 0 && ad.done < ad.total, `생기부 진단 끝 ${ad.done} / 관리 중 ${ad.total}(가상 자료에 둘 다 있음)`);
  // 판 '남은 n명' = 진단 전(할 일 묶음) + 생기부 없음 — 덧글이 그 차이를 적는다(총괄 12-19 H5)
  const pre = ((hc.todos as J[]).find((t) => t.key === "admission")?.total as number | undefined) ?? 0;
  // 최종 결과가 정해진 학생도 진단 전 할 일에서 빠지므로 같은 덧글에(총괄 결정 12-25)
  const un = (ok200(await W(T.cadm, "admList")).rows as J[]).filter((r) => !r.last && !r.diag_hidden), fin = (r: J) => r.gifted_final === "합" || [r.result_1st, r.result_2nd, r.result_final].includes("불") || r.result_final === "합";
  const nf = un.filter((r) => !r.files).length, fn = un.filter((r) => r.files && fin(r)).length;
  eq(ad.total - ad.done, pre + nf + fn, "남음 = 할 일(진단 전) + 생기부 없음 + 결과가 정해짐");
  const why = [nf ? `생기부 없는 학생 ${nf}명` : "", fn ? `결과가 정해진 학생 ${fn}명` : ""].filter(Boolean).join(", "), noFile = why ? `${why} 포함` : "";
  ok(why || ad.total - ad.done === pre, "덧글이 없으면 남은 수 = 할 일 수");
  eq(ad.note, [`${ad.total - ad.done}명 남음`, noFile].filter(Boolean).join(" · "), "생기부 진단 덧글 = 남음 · 생기부 없는 학생 수 포함(진단 전 할 일은 파일 올린 학생만)");
  ok(wk.total === 0 || String(wk.note).includes("시작 전 수업 포함"), "실전특강 판 덧글: 시작 전 수업 포함");
  // basis = 덧글 가운데 세는 것이 다른 까닭만(좁은 화면은 이것만 보임 — 총괄 051252 결정 나))
  eq([ad.basis ?? "", wk.basis ?? ""], [noFile, wk.total > 0 ? "전체 센터 · 시작 전 수업 포함" : "전체 센터"], "판 basis(실전특강은 센터로 나뉘지 않는 수)");
  // 센터 고르기: 원장이 센터 하나를 고르면 학생·내신·입시가 그 센터만 = 그 센터만 맡은 센터 관리자와 같은 수. 실전특강은 센터로 나뉘지 않아 그대로
  const c1 = Number((await sql`select id from org.centers where workspace_id = 'weiz' and name = ${cp[0].name}`)[0].id);
  const h1 = await home("owner", "weiz", c1);
  eq(h1.roster.parts, cp, "센터 고르기: 재원 학생 = 그 센터만");
  eq(prog(h1, "naesin")!.total, prog(hc, "naesin")!.total, "센터 고르기: 내신 응시 줄 = 그 센터");
  eq([prog(h1, "admission")!.done, prog(h1, "admission")!.total], [ad.done, ad.total], "센터 고르기: 생기부 진단 = 그 센터");
  eq(prog(h1, "weekly"), prog(await home("owner"), "weekly"), "센터 고르기: 실전특강은 그대로");
  const other = Number((await sql`select id from org.centers where workspace_id = 'weiz' and id <> ${c1} order by id limit 1`)[0]?.id ?? 0);
  if (other) eq(prog(await home("cadm", "weiz", other), "admission")!.total, 0, "센터 관리자가 맡지 않은 센터를 고르면 빈 범위");
  await ready("admission", false);
  // 권한이 없으면 진행 판도 없음, 모의만이면 넣을 것이 없음
  eq((await home("none")).progress, [], "권한 없음 = 진행 판 없음");
  eq((await home("mk")).progress, [], "모의만 = 진행 판 없음(모의는 진행 판에 없음)");
  eq(keys(await home("nae")), ["naesin"], "내신만 = 내신 진행만");
}});

Deno.test({ name: "답하지 않은 특이사항·요청(총괄 판단 1): 답할 권한(원장 · 실전특강 관리)에만 · 수 = 특이사항·요청 화면의 확인 전 + 처리 전 · 줄은 그 글 · 확인 · 처리 완료면 줄어듦", ...opts, fn: async () => {
  await login("cla@test.kr", "수업관리");
  ok200(await call({ action: "userSave", token: T.owner, email: "cla@test.kr", status: "approved", memberships: [m("class", "admin")] }));
  T.cla = await login("cla@test.kr", "수업관리");
  const day = kst();
  // 쓰는 사람 = 실전특강 편집(cadm). 요청 둘 · 특이사항 하나
  const r1 = ok200(await W(T.cadm, "requestSave", { course_id: I.course, on_date: day, kind: "수업 자료", title: "가상 요청 하나", body: "가상", client_key: "home-bd-r1" })).id as number;
  const r2 = ok200(await W(T.cadm, "requestSave", { course_id: I.course, on_date: day, kind: "물품", title: "가상 요청 둘", body: "가상", client_key: "home-bd-r2" })).id as number;
  const i1 = ok200(await W(T.cadm, "incidentSave", { course_id: I.course, on_date: day, kind: "기타", level: "urgent", body: "가상 특이사항", client_key: "home-bd-i1" })).id as number;
  const list = async () => {
    const d = ok200(await W(T.owner, "notesList", { course_id: I.course }));
    return (d.incidents as J[]).filter((i) => !i.checked_at).length + (d.requests as J[]).filter((q) => q.status !== "done").length;
  };
  const n0 = await list();
  for (const u of ["owner", "cla"]) {
    const t = todoOf(await home(u), "board");
    eq(t.total, n0, `${u}: 홈 수 = 특이사항·요청 화면 확인 전 + 처리 전`);
    eq(t.view, undefined, `${u}: 할 일(보기만 아님)`);
    const it = (t.items as J[]).find((x) => x.go.params.id === r2);
    ok(it && it.text === "가상 요청 둘" && it.go.screen === "requests" && it.sub.includes("요청 · 답 기다림"), `${u}: 요청 줄 = 그 글 ${JSON.stringify(it)}`);
    const ii = (t.items as J[]).find((x) => x.go.params.id === i1);
    ok(ii && ii.go.screen === "incidents" && ii.text === "특이사항 · 기타 · 긴급", `${u}: 특이사항 줄 = 그 글 ${JSON.stringify(ii)}`);
    ok(t.more.params.term_id && ["todo", "open"].includes(t.more.params.st), "모두 보기 = 그 학기 특이사항·요청(거른 채)");
  }
  for (const u of ["cadm", "tw", "nae"]) eq(todoOf(await home(u), "board").total, -1, `${u}: 답할 권한이 없으면 묶음 없음`);
  // 답글만(상태 그대로)은 그대로 · 처리 완료 · 확인이면 하나씩 줄어듦
  const ver = async (id: number) => ok200(await W(T.owner, "requestGet", { id })).request.ver as number;
  ok200(await W(T.owner, "requestAnswer", { id: r1, ver: await ver(r1), reply: "가상 답" }));
  eq(todoOf(await home("owner"), "board").total, n0, "답글만 = 처리 전 그대로(화면 '처리 전'과 같음)");
  ok200(await W(T.owner, "requestAnswer", { id: r1, ver: await ver(r1), status: "done" }));
  eq([todoOf(await home("owner"), "board").total, await list()], [n0 - 1, n0 - 1], "처리 완료 → 하나 줄어듦 = 화면");
  ok200(await W(T.cla, "incidentCheck", { id: i1 }));
  eq([todoOf(await home("cla"), "board").total, await list()], [n0 - 2, n0 - 2], "확인 → 하나 더 줄어듦 = 화면");
  ok200(await W(T.owner, "requestAnswer", { id: r2, ver: await ver(r2), status: "done" }));
  eq(todoOf(await home("owner"), "board").total, n0 - 3 > 0 ? n0 - 3 : -1, "다 끝내면(남은 것이 없으면) 묶음 없음");
}});

Deno.test({ name: "실전특강 미입력 줄의 주 = 주간 기록 주 고르기 글('주차 · MM-DD (요일)', 총괄 판단 3)", ...opts, fn: async () => {
  const t = todoOf(await home("owner"), "weekly_missing");
  ok(t.items.length > 0, "미입력 줄이 있어야 뜻이 있다");
  for (const it of t.items as J[]) ok(/ · \d{2}-\d{2} \([일월화수목금토]\)( \d{2}:\d{2})?$/.test(it.sub) && !/\(\d{4}-\d{2}-\d{2}\)/.test(it.sub), `주 글 꼴: ${it.sub}`);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
