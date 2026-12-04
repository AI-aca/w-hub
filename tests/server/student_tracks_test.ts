// 4-A 서버 시험: 학생 구분 계산(겹침·반에서 빠짐·끝낸 등록·내신·보존용 기록), 권한(보기·입력·관리·센터 범위·다른 작업공간),
// 센터 종류(과거 자료용은 평소 목록·명부·강사·권한 범위에서 빠짐), 새 표 RLS·공개 키 권한 0, migration 0012 다시 실행.
// 로컬 Postgres :5433(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

const JWKS_PORT = Number(Deno.env.get("WHUB_TEST_JWKS_PORT") ?? 8093);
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
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const T: Record<string, string> = {};   // 계정 토큰
const S: Record<string, string> = {};   // 학생 id
const C: Record<string, number> = {};   // 센터 id
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const names = (rows: J[]) => rows.map((r) => r.name).sort();

Deno.test({ name: "준비: 계정(보기·입력·관리·송도만 관리·연세 관리)과 학생", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const users: [string, string, string, number[] | null][] = [
    ["vw", "weiz", "viewer", null], ["ed", "weiz", "editor", null], ["adm", "weiz", "admin", null],
    ["sadm", "weiz", "admin", [C["weiz:송도"]]], ["yadm", "yonsei", "admin", null],
  ];
  for (const [u, ws, role, cids] of users) {
    await login(`${u}@test.kr`);
    const r = await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved",
      memberships: [{ workspace_id: ws, area: "students", role, center_ids: cids }] });
    eq(r.status, 200, JSON.stringify(r.json));
    T[u] = await login(`${u}@test.kr`);
  }
  // 가: 영재·과학고 / 나: 실전특강 / 다: 둘 다(청라) / 라: 구분 없음 / 마: 실전특강에서 빠짐(청라) / 바: 닫은 과정 / 사: 2027 끝냄
  for (const [n, c] of [["가", "송도"], ["나", "송도"], ["다", "청라"], ["라", "송도"], ["마", "청라"], ["바", "송도"], ["사", "송도"]]) {
    const r = await W(T.owner, "studentSave", { name: n, center_id: C["weiz:" + c] });
    eq(r.status, 200, JSON.stringify(r.json));
    S[n] = r.json.id;
  }
  S.Y = (await call({ action: "studentSave", token: T.owner, ws: "yonsei", name: "연", center_id: C["yonsei:세종"] })).json.id;
  for (const name of ["2028 영재학교반", "2027 닫은 반"]) eq((await W(T.owner, "classSetup", { kind: "course", name })).status, 200);
  const courses = (await W(T.owner, "classMeta")).json.courses as J[];
  const open = courses.find((c) => c.name === "2028 영재학교반")!.id, closed = courses.find((c) => c.name === "2027 닫은 반")!.id;
  eq((await W(T.owner, "rosterAdd", { course_id: open, student_ids: [S.나, S.다, S.마] })).status, 200);
  eq((await W(T.owner, "rosterAdd", { course_id: closed, student_ids: [S.바] })).status, 200);
  await sql`update class.enrollments set status = 'left' where student_id = ${S.마}`;
  await sql`update class.courses set active = false where id = ${closed}`;
  for (const n of ["가", "다", "사"]) eq((await W(T.adm, "studentTrackSave", { student_id: S[n], school_year: n === "사" ? 2027 : 2028 })).status, 200);
  const g = (await W(T.adm, "studentGet", { id: S.사 })).json.tracks.sci_regs[0];
  eq((await W(T.adm, "studentTrackSave", { student_id: S.사, school_year: 2027, status: "done", ver: g.ver })).status, 200);
}});

Deno.test({ name: "구분 계산: 겹침·반에서 빠진 학생·닫은 과정·끝낸 등록", ...opts, fn: async () => {
  const r = (await W(T.vw, "studentList")).json;
  eq(r.counts, { sci: 2, special: 2, naesin: 0, none: 4, left: 0, all: 7 });
  ok((r.rows as J[]).every((x) => x.enrolled === true), "처음 값: 모두 수강 중(0015 기본값)");
  const by = Object.fromEntries((r.rows as J[]).map((x) => [x.name, x]));
  eq(by.가.tracks, ["sci"]);
  eq(by.나.tracks, ["special"]);
  eq(by.다.tracks, ["sci", "special"], "한 학생에 구분 여러 개, 줄은 하나");
  eq(by.라.tracks, []);
  eq(by.마.tracks, [], "반에서 빠지면 실전특강에서 빠짐");
  eq(by.바.tracks, [], "닫은 과정 수강은 실전특강 아님");
  eq(by.사.tracks, [], "끝낸 등록은 지금 구분 아님");
  eq(by.사.past_years, [2027]);
  eq(names((await W(T.vw, "studentList", { track: "sci" })).json.rows), ["가", "다"]);
  eq(names((await W(T.vw, "studentList", { track: "special" })).json.rows), ["나", "다"]);
  eq(names((await W(T.vw, "studentList", { track: "none" })).json.rows), ["라", "마", "바", "사"]);
  eq((await W(T.vw, "studentList", { track: "naesin" })).json.rows, []);
  const d = (await W(T.vw, "studentGet", { id: S.다 })).json.tracks;
  eq(d.list, ["sci", "special"]);
  eq(d.special_courses, [{ name: "2028 영재학교반", class_name: "" }]);
  // 보관한 학생은 건수에서 빠지고, '보관한 학생도 보기'일 때만 줄이 나온다
  eq((await W(T.adm, "studentArchive", { id: S.바 })).status, 200);
  eq((await W(T.vw, "studentList")).json.counts.all, 6);
  eq((await W(T.vw, "studentList", { include_archived: true })).json.rows.length, 7);
  eq((await W(T.adm, "studentArchive", { id: S.바, archived: false })).status, 200);
}});

Deno.test({ name: "구분 계산: 내신은 올해·작년(1월 기준) 내신 성적 — 해가 바뀌어도 바로 빠지지 않음, 재작년은 아님, 보존용 응시 기록은 어떤 구분에도 없음", ...opts, fn: async () => {
  // 5단계(0014) 모양: 내신 시험 = 센터·학년도·학기·중간/기말·과목, 응시 줄 = 학교·학년(중1~고3)
  const [ss] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C["weiz:송도"]}, '송도중', '중') returning id`;
  const [cs] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C["weiz:청라"]}, '청라중', '중') returning id`;
  const [n1] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) values ('weiz', 'naesin', ${year}, '올해', ${C["weiz:송도"]}, 1, '중간', '수학') returning id`;
  const [n0] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) values ('weiz', 'naesin', ${year - 2}, '재작년', ${C["weiz:청라"]}, 1, '중간', '수학') returning id`;
  const [nl] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) values ('weiz', 'naesin', ${year - 1}, '작년', ${C["weiz:송도"]}, 2, '기말', '수학') returning id`;
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at) values (${n1.id}, ${S.라}, ${C["weiz:송도"]}, ${ss.id}, '중2'), (${n0.id}, ${S.마}, ${C["weiz:청라"]}, ${cs.id}, '중1'), (${nl.id}, ${S.바}, ${C["weiz:송도"]}, ${ss.id}, '중1')`;
  const [m] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title) values ('weiz', 'mock', 2027, 1, '옛 모의') returning id`;
  await sql`insert into assess.attempts (assessment_id, center_id, taker_name) values (${m.id}, ${C["weiz:송도"]}, '다른센터응시자')`;
  const r = (await W(T.vw, "studentList")).json;
  eq(r.counts, { sci: 2, special: 2, naesin: 2, none: 2, left: 0, all: 7 }, "보존용 기록은 학생 수에 안 들어감");
  eq(names((await W(T.vw, "studentList", { track: "naesin" })).json.rows), ["라", "바"], "올해(라)·작년(바)은 내신, 재작년(마)은 아님");
  await rejects(sql`insert into assess.attempts (assessment_id, center_id) values (${m.id}, ${C["weiz:송도"]})`, "학생도 이름도 없는 줄은 거절");
  await rejects(sql`insert into assess.attempts (assessment_id, student_id) values (${m.id}, ${S.Y})`, "다른 작업공간 학생 거절");
  await rejects(sql`insert into assess.attempts (assessment_id, center_id, taker_name) values (${m.id}, ${C["yonsei:세종"]}, 'x')`, "다른 작업공간 센터 거절");
  await rejects(sql`insert into assess.assessments (workspace_id, kind, school_year, round) values ('weiz', 'mock', 2027, 1)`, "모의 학년도·차수 중복 거절");
  await sql`delete from assess.assessments`;
}});

Deno.test({ name: "assess.attempts: 모의 전용 규칙은 모의에만 — 5단계(한 시험에 과목별 여러 줄)·8단계(명부 밖 같은 이름 재응시·자유 학년 글자)는 들어감", ...opts, fn: async () => {
  const [m] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round) values ('weiz', 'mock', 2028, 1) returning id`;
  const [n] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) values ('weiz', 'naesin', 2028, '1학기 기말 수학', ${C["weiz:송도"]}, 1, '기말', '수학') returning id`;
  const [hs] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C["weiz:송도"]}, '송도고', '고') returning id`;
  const [ms] = await sql`select id from org.schools where name = '송도중'`;
  const [d] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title) values ('yonsei', 'diag', 2028, '진단 A') returning id`;
  // 모의: 한 시험에 학생 한 줄, 보존용 기록은 (센터, 이름) 하나, 이름 없는 보존용 기록 거절, 학년은 초6·중1·중2·중3
  await sql`insert into assess.attempts (assessment_id, student_id, grade_at) values (${m.id}, ${S.가}, '중2')`;
  await rejects(sql`insert into assess.attempts (assessment_id, student_id) values (${m.id}, ${S.가})`, "모의: 같은 학생 두 줄");
  await sql`insert into assess.attempts (assessment_id, center_id, taker_name) values (${m.id}, ${C["weiz:송도"]}, '보존')`;
  await rejects(sql`insert into assess.attempts (assessment_id, center_id, taker_name) values (${m.id}, ${C["weiz:송도"]}, '보존')`, "모의: 같은 보존용 기록 두 줄");
  await rejects(sql`insert into assess.attempts (assessment_id, student_id, grade_at) values (${m.id}, ${S.나}, '고1')`, "모의: 학년 글자");
  // 종류는 트리거가 시험에서 복사(손으로 다른 값을 넣어도 시험 종류로 바뀜)
  const [x] = await sql`insert into assess.attempts (assessment_id, student_id, kind) values (${m.id}, ${S.다}, 'naesin') returning kind`;
  eq(x.kind, "mock");
  await rejects(sql`insert into assess.attempts (assessment_id, student_id) values (${m.id}, ${S.다})`, "종류를 바꿔 넣어도 모의 규칙 적용");
  // 5단계 모양(0014): 한 내신 시험에 한 학생이 상세 과목별 두 줄, 학년 '고1'
  const sd = C["weiz:송도"];
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, detail_subject) values
    (${n.id}, ${S.라}, ${sd}, ${hs.id}, '고1', '수학Ⅰ'), (${n.id}, ${S.라}, ${sd}, ${hs.id}, '고1', '수학Ⅱ'), (${n.id}, ${S.마}, ${sd}, ${ms.id}, '중2', '')`;
  await rejects(sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, detail_subject) values (${n.id}, ${S.라}, ${sd}, ${hs.id}, '고1', '수학Ⅰ')`, "내신: 같은 학교·학년·상세 과목·학생 두 줄");
  // 8단계 모양: 명부 밖 응시자가 같은 시험지에 같은 이름으로 두 번, 학년은 학생이 쓴 글자 그대로, 이름 칸 없이도 줄
  await sql`insert into assess.attempts (assessment_id, center_id, taker_name, grade_at) values
    (${d.id}, ${C["yonsei:세종"]}, '응시자', '중학교 2학년'), (${d.id}, ${C["yonsei:세종"]}, '응시자', '중학교 2학년'), (${d.id}, ${C["yonsei:세종"]}, '', null)`;
  eq((await sql`select kind, count(*)::int as n from assess.attempts group by kind order by kind`).map((r) => [r.kind, r.n]), [["diag", 3], ["mock", 3], ["naesin", 3]]);
  await sql`delete from assess.assessments`;
}});

Deno.test({ name: "권한: 보기·입력은 등록 못 함, 관리만. 담당 센터 밖·연세국제·다른 작업공간은 거절", ...opts, fn: async () => {
  const body = { student_id: S.라, school_year: 2028 };
  eq((await W(T.vw, "studentTrackSave", body)).status, 403, "보기");
  eq((await W(T.ed, "studentTrackSave", body)).status, 403, "입력");
  eq((await W(T.sadm, "studentTrackSave", { student_id: S.다, school_year: 2029 })).status, 403, "송도 관리가 청라 학생");
  eq((await call({ action: "studentTrackSave", token: T.owner, ws: "yonsei", student_id: S.Y, school_year: 2028 })).status, 400, "연세국제는 구분 없음");
  eq((await W(T.owner, "studentTrackSave", { student_id: S.Y, school_year: 2028 })).status, 404, "와이즈만으로 연세 학생");
  eq((await call({ action: "studentTrackSave", token: T.yadm, ws: "weiz", ...body })).status, 403, "연세 관리는 와이즈만 못 함");
  eq((await W(T.adm, "studentTrackSave", { ...body, school_year: 1999 })).status, 400, "학년도 범위");
  eq((await W(T.adm, "studentTrackSave", { ...body, status: "done" })).status, 400, "등록 안 된 학년도 끝냄");
  // 관리: 등록 → 변경 기록 → 옛 ver 로 끝냄 거절 → 끝냄 → 다시 관리
  eq((await W(T.sadm, "studentTrackSave", body)).status, 200, "송도 관리가 송도 학생");
  let d = (await W(T.vw, "studentGet", { id: S.라 })).json;
  eq(d.tracks.list, ["sci"]);
  eq(d.history[0].action, "구분 변경");
  eq(d.history[0].detail.changes["영재학교·과학고"], ["(없음)", "2028학년도 관리 중"]);
  const reg = d.tracks.sci_regs[0];
  eq((await W(T.adm, "studentTrackSave", { ...body, status: "done", ver: reg.ver + 5 })).status, 409, "옛 ver");
  eq((await W(T.adm, "studentTrackSave", { ...body, status: "done", ver: reg.ver })).status, 200);
  d = (await W(T.vw, "studentGet", { id: S.라 })).json;
  eq(d.tracks.list, []);
  eq(d.history[0].detail.changes["영재학교·과학고"], ["2028학년도 관리 중", "2028학년도 끝냄"]);
  eq((await W(T.adm, "studentTrackSave", { ...body, status: "active", ver: reg.ver + 1 })).status, 200, "다시 관리");
  eq((await W(T.vw, "studentList", { track: "sci" })).json.rows.length, 3);
  // 연세국제 목록은 지금처럼(구분 없음)
  const y = (await call({ action: "studentList", token: T.yadm, ws: "yonsei" })).json;
  eq(y.counts, null);
  eq(y.rows.length, 1);
  eq(y.rows[0].tracks, undefined);
  eq((await call({ action: "studentList", token: T.yadm, ws: "weiz" })).status, 403, "연세 계정은 와이즈만 학생 안 보임");
  // 센터 범위: 송도 관리는 송도 학생만, 건수도 송도만
  const s = (await W(T.sadm, "studentList")).json;
  eq(names(s.rows), ["가", "나", "라", "바", "사"]);
  eq(s.counts.all, 5);
}});

Deno.test({ name: "센터 종류: 과거 자료용 센터는 평소 목록·명부·강사·학교·권한 범위에서 빠진다", ...opts, fn: async () => {
  const [p] = await sql`insert into org.centers (workspace_id, name, sort, kind) values ('weiz', '옛센터', 90, 'past') returning id::int as id`;
  const me = (await call({ action: "me", token: T.owner })).json;
  ok(!me.centers.some((c: J) => c.id === p.id), "me(평소 화면)에 없음");
  eq(me.centers.filter((c: J) => c.workspace_id === "weiz").length, 5);
  const org = (await call({ action: "orgList", token: T.owner, ws: "weiz" })).json;
  eq(org.centers.find((c: J) => c.id === p.id)?.kind, "past", "관리 화면에는 종류와 함께 보임");
  eq((await W(T.owner, "studentSave", { name: "새", center_id: p.id })).status, 400, "명부 학생");
  const g = (await W(T.owner, "studentGet", { id: S.가 })).json.student;
  eq((await W(T.owner, "studentSave", { ...g, center_id: p.id })).status, 400, "학생 센터를 과거 자료용으로");
  eq((await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "강", center_id: p.id })).status, 400, "강사");
  eq((await call({ action: "schoolSave", token: T.owner, ws: "weiz", name: "학", level: "중", center_id: p.id })).status, 400, "학교");
  eq((await call({ action: "userSave", token: T.owner, email: "vw@test.kr", status: "approved",
    memberships: [{ workspace_id: "weiz", area: "students", role: "viewer", center_ids: [p.id] }] })).status, 400, "권한 범위");
  await rejects(sql`insert into people.students (workspace_id, name, center_id) values ('weiz', '직접', ${p.id})`, "DB 도 막음");
  await sql`update org.centers set kind = 'current' where id = ${p.id}`;
  const r = await W(T.owner, "studentSave", { name: "옮김", center_id: p.id });
  eq(r.status, 200);
  await sql`update org.centers set kind = 'past' where id = ${p.id}`;
  const k = (await W(T.owner, "studentGet", { id: r.json.id })).json.student;
  eq((await W(T.owner, "studentSave", { ...k, memo: "센터는 그대로" })).status, 200, "센터를 바꾸지 않는 저장은 됨");
}});

Deno.test({ name: "수강 중(0015): 한 명·여러 명 바꾸기, 처음 화면·건수, 권한·센터 범위, 구분 근거는 그대로, 반에 넣으면 다시 수강 중", ...opts, fn: async () => {
  const list = async (b: J = {}) => (await W(T.vw, "studentList", b)).json;
  const before = (await list()).counts;
  eq(before.left, 0);
  // 입력 권한으로 한 명: 영재학교·과학고 + 실전특강인 다 → 수강 안 함
  let r = await W(T.ed, "studentEnroll", { ids: [S.다], enrolled: false });
  eq([r.status, r.json.changed, r.json.same], [200, 1, 0], JSON.stringify(r.json));
  let l = await list();
  eq(l.counts, { ...before, sci: before.sci - 1, special: before.special - 1, left: 1 }, "구분 건수에서 빠지고 수강 안 함 1");
  const da = (l.rows as J[]).find((x) => x.name === "다")!;
  eq([da.enrolled, da.tracks], [false, []], "지금 구분 없음");
  ok(!names((await list({ track: "sci" })).rows).includes("다"));
  ok(!names((await list({ track: "none" })).rows).includes("다"), "구분 없음(수강 중)에도 없음");
  eq(names((await list({ track: "left" })).rows), ["다"]);
  let d = (await W(T.vw, "studentGet", { id: S.다 })).json;
  eq([d.student.enrolled, d.tracks.list, d.tracks.basis, d.tracks.enrolled], [false, [], ["sci", "special"], false], "근거(입시 등록·수강 등록)는 그대로");
  eq(d.tracks.special_courses.length, 1, "수업 수강 등록은 건드리지 않음");
  eq([d.history[0].action, d.history[0].detail.changes.수강], ["수강 변경", ["수강 중", "수강 안 함"]]);
  // 같은 값으로 다시: 바꾼 것 0
  r = await W(T.ed, "studentEnroll", { ids: [S.다], enrolled: false });
  eq([r.json.changed, r.json.same], [0, 1]);
  // 학생 정보 저장은 수강 값을 바꾸지 않음
  eq((await W(T.ed, "studentSave", { ...d.student, memo: "메모" })).status, 200);
  eq((await W(T.vw, "studentGet", { id: S.다 })).json.student.enrolled, false);
  // 권한: 보기 거절, 송도만 관리는 청라 학생이 섞이면 아무것도 안 바꿈, 다른 작업공간 학생 거절, 값·번호 확인
  eq((await W(T.vw, "studentEnroll", { ids: [S.가], enrolled: false })).status, 403, "보기");
  eq((await W(T.sadm, "studentEnroll", { ids: [S.가, S.다], enrolled: true })).status, 403, "센터 밖 섞임");
  eq((await W(T.vw, "studentGet", { id: S.가 })).json.student.enrolled, true, "하나라도 안 되면 아무것도 안 바꿈");
  eq((await W(T.ed, "studentEnroll", { ids: [S.Y], enrolled: false })).status, 404, "연세 학생을 와이즈만으로");
  eq((await W(T.ed, "studentEnroll", { ids: [S.가], enrolled: "no" })).status, 400, "값");
  eq((await W(T.ed, "studentEnroll", { ids: ["x"], enrolled: false })).status, 400, "번호");
  eq((await W(T.ed, "studentEnroll", { ids: [], enrolled: false })).status, 400, "빈 목록");
  // 여러 명 한꺼번에(이미 그 값인 학생 섞임)
  r = await W(T.ed, "studentEnroll", { ids: [S.가, S.나, S.다], enrolled: false });
  eq([r.json.changed, r.json.same], [2, 1]);
  eq(names((await list({ track: "left" })).rows), ["가", "나", "다"]);
  r = await W(T.ed, "studentEnroll", { ids: [S.가, S.나], enrolled: true });
  eq([r.json.changed, r.json.same], [2, 0]);
  // 보관한 학생은 바꾸지 않음
  eq((await W(T.adm, "studentArchive", { id: S.사 })).status, 200);
  eq((await W(T.ed, "studentEnroll", { ids: [S.사], enrolled: false })).status, 400, "보관한 학생");
  eq((await W(T.adm, "studentArchive", { id: S.사, archived: false })).status, 200);
  // 모의고사 응시자 고르기(기본 = 영재학교·과학고 ∪ 실전특강 지금 학생)에서도 빠지고, 이름으로 찾으면 나옴
  const [m] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round) values ('weiz', 'mock', 2029, 1) returning id::int as id`;
  eq((await call({ action: "userSave", token: T.owner, email: "ed@test.kr", status: "approved", memberships: [
    { workspace_id: "weiz", area: "students", role: "editor", center_ids: null }, { workspace_id: "weiz", area: "scores_mock", role: "editor", center_ids: null },
    { workspace_id: "weiz", area: "class", role: "editor", center_ids: null }] })).status, 200);
  T.ed = await login("ed@test.kr");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'class')`;
  const ms = await W(T.ed, "mockStudents", { id: m.id });
  eq(ms.status, 200, JSON.stringify(ms.json));
  ok(!names(ms.json.rows).includes("다") && names(ms.json.rows).includes("가"), "기본 목록에서 수강 안 함 빠짐");
  ok(names((await W(T.ed, "mockStudents", { id: m.id, q: "다" })).json.rows).includes("다"), "이름으로 찾으면 나옴");
  await sql`delete from assess.assessments where id = ${m.id}`;
  // 반 배정: 후보는 수강 중 먼저, 수강 안 함 학생을 반에 넣으면 다시 수강 중(변경 기록)
  const course = ((await W(T.owner, "classMeta")).json.courses as J[]).find((c) => c.name === "2028 영재학교반")!.id;
  const cand = (await W(T.ed, "rosterCandidates", { course_id: course })).json.rows as J[];
  eq(cand.findIndex((x) => x.id === S.다), -1, "다는 이미 이 과정 수강생");
  eq((await W(T.ed, "studentEnroll", { ids: [S.라], enrolled: false })).status, 200);
  const cand2 = (await W(T.ed, "rosterCandidates", { course_id: course })).json.rows as J[];
  eq(cand2[cand2.length - 1].id, S.라, "수강 안 함은 뒤로");
  eq((await W(T.ed, "rosterAdd", { course_id: course, student_ids: [S.라] })).status, 200);
  d = (await W(T.vw, "studentGet", { id: S.라 })).json;
  eq([d.student.enrolled, d.history[0].action, d.history[0].detail.from], [true, "수강 변경", "수강생 추가"]);
  // 연세국제도 같은 칸: 목록 줄에 enrolled, enrolled 'no'·'yes' 로 거르기
  eq((await call({ action: "studentEnroll", token: T.yadm, ws: "yonsei", ids: [S.Y], enrolled: false })).status, 200);
  const y = async (en?: string) => (await call({ action: "studentList", token: T.yadm, ws: "yonsei", ...(en ? { enrolled: en } : {}) })).json;
  eq([(await y()).rows.length, (await y("no")).rows.length, (await y("yes")).rows.length, (await y()).counts], [1, 1, 0, null]);
  eq((await y()).rows[0].enrolled, false);
  eq((await call({ action: "studentEnroll", token: T.yadm, ws: "yonsei", ids: [S.Y], enrolled: true })).status, 200);
  // 다시 실행해도 값 그대로(0015 는 추가만)
  const src = await Deno.readTextFile(new URL("../../supabase/migrations/0015_student_enrolled.sql", import.meta.url));
  await sql.unsafe(src).simple();
  await sql.unsafe(src).simple();
  eq((await W(T.vw, "studentGet", { id: S.다 })).json.student.enrolled, false, "다시 실행해도 수강 안 함 그대로");
  eq((await W(T.ed, "studentEnroll", { ids: [S.다], enrolled: true })).status, 200);
  eq((await list()).counts, { ...before, special: before.special + 1 }, "되돌리면 처음 건수(라는 반에 넣어 실전특강 +1)");
}});

Deno.test({ name: "새 표: RLS 켜짐, 공개 키(anon·authenticated) 권한 0, migration 0012 다시 실행해도 자료 그대로", ...opts, fn: async () => {
  const t = await sql`select n.nspname || '.' || c.relname as t, c.relrowsecurity as rls,
                        has_table_privilege('anon', c.oid, 'select,insert,update,delete') as anon,
                        has_table_privilege('authenticated', c.oid, 'select,insert,update,delete') as auth
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      where c.relkind = 'r' and (n.nspname = 'assess' or (n.nspname = 'people' and c.relname = 'student_tracks'))`;
  eq(t.length, 9); // assess 표 7 + people.student_tracks + 0013 의 assess.viewers
  for (const r of t) eq([r.t, r.rls, r.anon, r.auth], [r.t, true, false, false]);
  const before = (await W(T.vw, "studentList")).json.counts;
  const src = await Deno.readTextFile(new URL("../../supabase/migrations/0012_tracks_centers_assess.sql", import.meta.url));
  await sql.unsafe(src).simple();
  eq((await W(T.vw, "studentList")).json.counts, before);
  eq((await sql`select count(*)::int as n from people.student_tracks`)[0].n, 4);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
