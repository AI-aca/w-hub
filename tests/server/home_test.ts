// 첫 화면(홈) 조회 homeData — 사람마다 카드 4개가 무엇인지, 숫자마다 그 화면 조회가 주는 값과 같은지, 닫힌 영역·다른 센터·0건·속도.
// 화면 값은 그 화면이 부르는 액션(weeklyStatus·alertsTerm·focusData·mockList·naesinBoot/naesinExamList·anaList·studentList·admList·userList)을
// 부르고, 화면(web)이 거기서 숫자를 고르는 규칙대로 시험 안에서 다시 세어 비교한다.
// 가상 자료만. 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = Number(Deno.env.get("WHUB_TEST_JWKS_PORT") ?? 8099);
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
const home = async (u: string, ws = "weiz") => ok200(await call({ action: "homeData", token: T[u], ws }));
const T: Record<string, string> = {}, C: Record<string, number> = {}, I: J = {};
const m = (area: string, role: string, cids: number[] | null = null, ws = "weiz") => ({ workspace_id: ws, area, role, center_ids: cids });
const ready = async (area: string, on: boolean, ws = "weiz") => { await sql`update core.workspace_areas set ready = ${on} where workspace_id = ${ws} and area = ${area}`; };
const kst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const Y = Number(kst().slice(0, 4));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const card = (h: J, key: string): J => (h.cards as J[]).find((c) => c.key === key) ?? { value: "(카드 없음)", note: "", go: null, key: "" };
const todoOf = (h: J, key: string): J => (h.todos as J[]).find((x) => x.key === key) ?? { total: -1, items: [] };

Deno.test({ name: "준비: 영역·계정(원장·센터 관리자·담당 강사·내신만·모의만·연세국제·권한 없음·승인 대기)·가상 자료 수천 줄", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr", "원장");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[`${c.workspace_id}:${c.name}`] = c.id;
  const SD = C["weiz:송도"], CN = C["weiz:청라"];
  const YS = Object.entries(C).find(([k]) => k.startsWith("yonsei:"))![1];
  for (const a of ["students", "scores_mock", "scores_naesin", "scores_weekly", "class", "analysis"]) await ready(a, true);
  await ready("admission", false);
  for (const a of ["students", "scores_naesin", "analysis"]) await ready(a, true, "yonsei");
  const users: [string, string, J[]][] = [
    ["cadm", "송도관리", [m("students", "admin", [SD]), m("scores_naesin", "admin", [SD]), m("analysis", "admin", [SD]), m("scores_weekly", "admin"), m("class", "editor"), m("scores_mock", "viewer"), m("admission", "admin", [SD])]],
    ["tw", "담당강사", [m("scores_weekly", "editor"), m("class", "viewer"), m("students", "viewer")]],
    ["nae", "내신만", [m("scores_naesin", "editor", [SD])]],
    ["mk", "모의만", [m("scores_mock", "viewer")]],
    ["ys", "연세선생", [m("students", "editor", null, "yonsei"), m("scores_naesin", "editor", null, "yonsei"), m("analysis", "editor", null, "yonsei")]],
    ["none", "권한없음", []],
  ];
  for (const [u, name, ms] of users) {
    await login(`${u}@test.kr`, name);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`${u}@test.kr`, name);
  }
  for (const u of ["wait1", "wait2"]) await login(`${u}@test.kr`, `대기${u}`); // 승인 대기 2개

  // 학생 2,000명(송도 1,500 · 청라 500) + 연세국제 30명
  await sql`insert into people.students (workspace_id, name, center_id) select 'weiz', '가상' || lpad(g::text, 4, '0'), case when g <= 1500 then ${SD}::bigint else ${CN}::bigint end from generate_series(1, 2000) g`;
  await sql`insert into people.students (workspace_id, name, center_id) select 'yonsei', '연세가상' || g, ${YS}::bigint from generate_series(1, 30) g`;
  const sids = (await sql`select id::text as id from people.students where workspace_id = 'weiz' and center_id = ${SD} order by name`).map((r) => r.id as string);

  // 실전특강: 과정·이번 학기·반 6·과목 3·강사 2(하나는 tw 계정과 연결)·지난 12회 + 앞으로 2회·수강생 300·기록 수천
  ok200(await W(T.owner, "classSetup", { kind: "course", name: "가상 영재반" }));
  I.course = (await W(T.owner, "classMeta")).json.courses[0].id;
  ok200(await W(T.owner, "classSetup", { kind: "term", course_id: I.course, name: "이번 학기", starts_on: `${Y}-01-01`, ends_on: `${Y}-12-31` }));
  for (const [n, c] of [["대수", "수학"], ["기하", "수학"], ["물리", "과학"]]) ok200(await W(T.owner, "classSetup", { kind: "subject", course_id: I.course, name: n, category: c }));
  for (let k = 1; k <= 6; k++) ok200(await W(T.owner, "classSetup", { kind: "class", course_id: I.course, name: `W${k}반` }));
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "담당강사", email: "tw@test.kr" }));
  ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "다른강사" }));
  const meta = (await W(T.owner, "classMeta")).json;
  I.term = meta.terms[0].id;
  const cls = (meta.classes as J[]).map((c) => c.id as number), subs = (meta.subjects as J[]).map((s) => s.id as number);
  const tw = (meta.staff as J[]).find((s) => s.name === "담당강사")!.id, oth = (meta.staff as J[]).find((s) => s.name === "다른강사")!.id;
  const today = new Date(kst() + "T00:00:00Z");
  const dates = Array.from({ length: 14 }, (_, i) => ymd(new Date(today.getTime() + (i - 12) * 7 * 864e5))); // 지난 12회(오늘 포함 여부 상관없이 과거) + 앞으로 2회
  for (const [i, d] of dates.entries()) {
    if (d.slice(0, 4) !== String(Y)) continue;
    const [s] = await sql`insert into class.sessions (term_id, on_date, start_t, end_t, week_label, mock) values (${I.term}, ${d}, '18:30', '21:30', ${`${i + 1}주`}, ${i % 3 === 2}) returning id::int as id`;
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

  // 내신: 송도·청라 시험과 줄(송도 400 + 지운 줄 5, 청라 100), 기출 분석(송도 3, 청라 2, 지난해 1)
  for (const c of [SD, CN]) ok200(await W(T.owner, "naesinSubjectSave", { center_id: c, name: "수학", layout: "basic" }));
  ok200(await W(T.owner, "naesinSubjectSave", { center_id: SD, name: "과학", layout: "basic" }));
  const [sc] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${SD}, '가상중', '중', 1) returning id::int as id`;
  const [sc2] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${CN}, '청라가상중', '중', 1) returning id::int as id`;
  const ex = async (c: number, sem: number, per: string, subject = "수학") => ok200(await W(T.owner, "naesinExamEnsure", { center_id: c, school_year: Y, semester: sem, period: per, subject })).id as number;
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
  await paper(sc.id, Y, "수학", 1, 1, "중간"); await paper(sc.id, Y, "수학", 2, 1, "중간"); await paper(sc.id, Y, "과학", 1, 2, "기말");
  await paper(sc2.id, Y, "수학", 1, 1, "중간"); await paper(sc2.id, Y, "수학", 3, 1, "기말"); await paper(sc.id, Y - 1, "수학", 1, 1, "중간");

  // 입시(영재학교·과학고): 송도 20명 등록(그중 6명 진단 완료) + 청라 5명
  for (const s of [...sdS.slice(1000, 1020), ...cnS.slice(200, 205)]) await sql`insert into people.student_tracks (student_id, track, school_year) values (${s.id}::uuid, 'sci', ${Y + 2})`;
  for (const s of sdS.slice(1000, 1006)) await sql`insert into admission.diagnoses (student_id, stage) values (${s.id}::uuid, 'A')`;

  // 연세국제: 내신 과목·시험 줄 10, 기출 1
  ok200(await W(T.owner, "naesinSubjectSave", { center_id: YS, name: "영어", layout: "basic" }, "yonsei"));
  const [ysc] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('yonsei', ${YS}, '연세가상중', '중', 1) returning id::int as id`;
  const ye = ok200(await W(T.owner, "naesinExamEnsure", { center_id: YS, school_year: Y, semester: 1, period: "중간", subject: "영어" }, "yonsei")).id;
  const yst = (await sql`select id::text as id from people.students where workspace_id = 'yonsei' limit 10`).map((r) => r.id as string);
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status) select ${ye}, x::uuid, ${YS}, ${ysc.id}, '중2', 90, '정상' from unnest(${yst}::text[]) x`;
  await sql`insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period) values ('yonsei', ${ysc.id}, ${Y}, '영어', 1, 1, '중간')`;
  I.SD = SD; I.CN = CN; I.YS = YS; I.sdS = sdS;
}});

// ---- 화면 규칙으로 센 값(시험 안에서): 화면(web)이 액션 결과에서 숫자를 고르는 방법을 그대로 따라 한다 ----
const mineOf = (d: J) => d.me_staff && (d.assign as J[]).some((x) => x.staff_id === d.me_staff) ? d.me_staff : null; // class/alerts.ts mine
async function screenWeekly(u: string) {
  const term = ok200(await W(T[u], "classTerm", { term_id: I.term }));
  const st = ok200(await W(T[u], "weeklyStatus", { term_id: I.term })).rows as J[];
  const al = ok200(await W(T[u], "alertsTerm", { term_id: I.term }));
  const fd = ok200(await W(T[u], "focusData", { term_id: I.term }));
  const me = mineOf(al), now = kst();
  const at = new Map(st.map((r) => [`${r.session_id}:${r.class_id}`, r]));
  let none = 0, part = 0;
  for (const s of (term.sessions as J[]).filter((x) => x.kind === "class" && x.cells.length)) if (s.on_date <= now) for (const c of s.cells as J[]) { // class/status.ts
    if (me && c.staff_id !== me) continue;
    const r = at.get(`${s.id}:${c.class_id}`);
    if (!r || !r.total) continue;
    if (r.filled >= r.total) continue; else if (r.filled) part++; else none++;
  }
  const open = (al.alerts as J[]).filter((a) => (a.st === "wait" || a.st === "over") && (!me || a.staff_id === me)).length; // alertBadge
  let fn = 0, fp = 0;
  for (const c of fd.classes as J[]) {
    if (me) for (const s of (c.subjects as J[]).filter((x) => x.staff_id === me)) for (const i of s.items as J[]) { fn++; if (!(fd.follows as J[]).some((f) => f.student_id === i.student_id && f.subject_id === s.subject_id)) fp++; }
    else for (const i of c.focus as J[]) { fn++; if (!(fd.follows as J[]).some((f) => f.student_id === i.student_id)) fp++; }
  }
  return { none, part, open, fn, fp, mine: !!me };
}
async function screenMock(u: string) { // scores/view.ts: 학년도 = max(올해, 시험 학년도), 그 학년도의 가장 큰 차수, 왼쪽 목록의 'n명'
  const list = ok200(await W(T[u], "mockList")).rows as J[];
  const year = Math.max(Y, ...list.map((e) => e.school_year));
  const ex = list.filter((e) => e.school_year === year).sort((a, b) => b.round - a.round)[0];
  return { id: ex?.id, takers: ex?.takers ?? 0 };
}
async function screenNaesin(u: string, ws = "weiz") { // scores/naesin/view.ts: 학년도 = max(올해, boot.years), 센터마다 시험 목록의 rows 합
  const b = ok200(await W(T[u], "naesinBoot", { area: "scores_naesin" }, ws));
  const year = Math.max(Y, ...(b.years as number[]));
  let n = 0;
  for (const c of b.centers as J[]) for (const e of ok200(await W(T[u], "naesinExamList", { center_id: c.id, school_year: year }, ws)).exams as J[]) n += e.rows;
  return n;
}
async function screenAnalysis(u: string, ws = "weiz") { // analysis/view.ts: 올해 학년도, 센터 × 과목마다 anaList 합
  const b = ok200(await W(T[u], "naesinBoot", { area: "analysis" }, ws));
  let n = 0;
  for (const c of b.centers as J[]) for (const s of (b.subjects as J[]).filter((x) => x.center_id === c.id))
    n += (ok200(await W(T[u], "anaList", { center_id: c.id, subject: s.name, school_year: Y }, ws)).papers as J[]).length;
  return n;
}
async function screenStudents(u: string, ws = "weiz") { // students/tracks.ts countYears + firstYear
  const rows = (ok200(await W(T[u], "studentList", {}, ws)).rows as J[]).filter((r) => r.status === "active");
  const by: Record<string, number> = {}, now = String(Y);
  for (const r of rows) for (const k of Object.keys(r.years ?? {})) by[k] = (by[k] ?? 0) + 1;
  const ys = Object.keys(by).filter((y) => by[y] > 0).sort();
  const year = (by[now] ?? 0) > 0 || !rows.length ? now : ys.filter((y) => y <= now).at(-1) ?? ys.at(-1) ?? "all";
  return year === "all" ? rows.length : by[year] ?? 0;
}
async function screenAdmission(u: string) { // admission/view.ts: 관리 중 전체(학생마다 한 줄)의 '진단 전'
  const rows = ok200(await W(T[u], "admList")).rows as J[];
  const seen = new Set<string>(), base = rows.filter((r) => !seen.has(r.student_id) && !!seen.add(r.student_id));
  return base.filter((r) => !r.last).length;
}

Deno.test({ name: "사람마다 카드 4개(정해진 차례에서 볼 수 있는 앞 4개) — 원장·센터 관리자·담당 강사·내신만·모의만·연세국제·권한 없음", ...opts, fn: async () => {
  const keys = async (u: string, ws = "weiz") => ((await home(u, ws)).cards as J[]).map((c) => c.key);
  eq(await keys("owner"), ["pending", "weekly_missing", "weekly_alerts", "weekly_focus"], "원장");
  eq(await keys("cadm"), ["weekly_missing", "weekly_alerts", "weekly_focus", "mock"], "센터 관리자(입시 닫힘)");
  eq(await keys("tw"), ["weekly_missing", "weekly_alerts", "weekly_focus", "students"], "담당 강사");
  eq(await keys("nae"), ["naesin"], "내신만");
  eq(await keys("mk"), ["mock"], "모의고사만");
  eq(await keys("ys", "yonsei"), ["naesin", "analysis", "students"], "연세국제 선생님(센터 고르기 없음)");
  eq(await keys("owner", "yonsei"), ["pending", "naesin", "analysis", "students"], "연세국제 원장");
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
    ok(card(h, "weekly_focus").note.includes(`미조치 ${s.fp}`), `${u} 미조치`);
    eq(s.mine, u === "tw", `${u} 내 담당 여부`);
  }
  const ow = await screenWeekly("owner"), t = await screenWeekly("tw");
  eq(ow.none, 2, "가상 자료: 최근 회차 W1·W3 두 칸 미입력"); eq(t.none, 1, "담당 강사는 맡은 W1 칸만"); ok(ow.part >= 1);
  ok(ow.open > 0 && ow.fn > 0, "경보·집중관리가 실제로 생겼음(0 만 비교하지 않음)");
  const todo = (await home("tw")).todos as J[];
  eq(todoOf({ todos: todo }, "weekly_missing").items[0].go, { menu: "class", screen: "input", params: { term_id: I.term, session_id: I.last, class_id: I.cls[0] } }, "할 일: 그 반·과목·회차 성적 입력으로 바로");

  const mk = await screenMock("mk"), hm = card(await home("mk"), "mock");
  eq([hm.value, hm.go.params.id], [mk.takers, mk.id], "모의고사: 처음 열리는 시험(가장 큰 차수)·응시 인원"); eq(mk.takers, 80);
  eq(card(await home("nae"), "naesin").value, await screenNaesin("nae"), "내신만 계정 내신");
  eq(card(await home("nae"), "naesin").value, 400, "송도만: 송도 줄 400(지운 줄·청라 줄 빼고)");
  eq(card(await home("ys", "yonsei"), "naesin").value, await screenNaesin("ys", "yonsei"), "연세국제 내신");
  eq(card(await home("ys", "yonsei"), "analysis").value, await screenAnalysis("ys", "yonsei"), "연세국제 기출");
  eq(card(await home("ys", "yonsei"), "students").value, await screenStudents("ys", "yonsei"), "연세국제 학생");
  eq(card(await home("tw"), "students").value, await screenStudents("tw"), "학생(올해·전체 센터)");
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
  eq(card(h, "analysis").value, await screenAnalysis("cadm")); eq(card(h, "analysis").value, 3, "송도 올해 3건(청라·지난해 빼고)");
  eq(card(h, "students").value, await screenStudents("cadm"));
  eq(card(h, "admission").value, await screenAdmission("cadm")); eq(card(h, "admission").value, 14, "송도 20명 중 진단 전 14(청라 5명 빼고)");
  const at = todoOf(h, "admission");
  eq([at.total, at.items.length], [14, 5], "진단 전 할 일: 최대 5줄 + 모두 보기");
  eq(card(await home("owner"), "pending").key, "pending");
  eq(((await home("owner")).cards as J[]).map((c) => c.key), ["pending", "naesin", "analysis", "students"], "원장도 닫힌 영역 카드 없음(메뉴와 같음)");
  eq((await home("mk")).cards, [], "모의만인데 모의고사가 닫힘 = 카드 없음");
  await ready("scores_weekly", true); await ready("scores_mock", true); await ready("admission", false);
  eq((await home("cadm")).todos.some((x: J) => x.key === "admission"), false, "입시 닫히면 입시 할 일 없음");
}});

Deno.test({ name: "0 건도 카드로 주고, 할 일은 있을 때만", ...opts, fn: async () => {
  // 모의고사가 하나도 없으면 0 과 '시험 없음'
  await sql`update assess.assessments set status = 'deleted' where kind = 'mock'`;
  const c = card(await home("mk"), "mock");
  eq([c.value, c.go], [0, { menu: "mock" }]); ok(c.note.includes("시험 없음"));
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
  const sh = ok200(await W(T.cadm, "naesinExamGet", { center_id: I.SD, school_year: Y, semester: 1, period: "중간", subject: "수학" }));
  ok200(await W(T.cadm, "naesinCell", { id: sh.exam.id, attempt_id: sh.rows[0].id, field: "score", value: 50, from: sh.rows[0].score }));
  const r = (await home("cadm")).recent as J[];
  eq(r.map((x) => x.go.menu), ["naesin", "students"], "최근 것부터: 내신 성적 입력 → 학생");
  eq(r[1].go, { menu: "students", params: { id: s[0].id } });
  ok(!JSON.stringify(r).includes("@"));
  await ready("scores_naesin", false);
  eq(((await home("cadm")).recent as J[]).map((x) => x.go.menu), ["students"], "닫힌 영역(내신)은 빠짐");
  await ready("scores_naesin", true);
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

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
