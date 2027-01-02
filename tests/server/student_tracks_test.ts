// 4-A 서버 시험: 학생 구분 계산(겹침·반에서 빠짐·끝낸 등록·내신·보존용 기록), 권한(보기·입력·관리·센터 범위·다른 작업공간),
// 센터 종류(과거 자료용은 평소 목록·명부·강사·권한 범위에서 빠짐), 새 표 RLS·공개 키 권한 0, migration 0012 다시 실행.
// 로컬 Postgres :5433(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

import { thisSchoolYear } from "../../supabase/functions/api/lib/naesin_calc.ts";
import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8093);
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
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const T: Record<string, string> = {};   // 계정 토큰
const S: Record<string, string> = {};   // 학생 id
const C: Record<string, number> = {};   // 센터 id
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const names = (rows: J[]) => rows.map((r) => r.name).sort();

Deno.test({ name: "준비: 계정(보기·입력·관리·소라만 관리·작업공간 B 관리)과 학생", ...opts, fn: async () => {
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
  // 가: 영재·과학고 / 나: 실전특강 / 다: 둘 다(다래) / 라: 구분 없음 / 마: 실전특강에서 빠짐(다래) / 바: 닫은 과정 / 사: 2027 끝냄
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
  eq(r.counts, { manage: 2, record: 0, special: 2, naesin: 0, none: 4, all: 7 });
  const by = Object.fromEntries((r.rows as J[]).map((x) => [x.name, x]));
  eq(by.가.tracks, ["manage"]);
  eq(by.나.tracks, ["special"]);
  eq(by.다.tracks, ["manage", "special"], "한 학생에 구분 여러 개, 줄은 하나");
  eq(by.라.tracks, []);
  eq(by.마.tracks, [], "반에서 빠지면 실전특강에서 빠짐");
  eq(by.바.tracks, [], "닫은 과정 수강은 실전특강 아님");
  eq(by.사.tracks, [], "끝낸 등록은 지금 구분 아님");
  eq(by.사.past_years, [2027]);
  eq(names((await W(T.vw, "studentList", { track: "manage" })).json.rows), ["가", "다"]);
  eq(names((await W(T.vw, "studentList", { track: "special" })).json.rows), ["나", "다"]);
  eq(names((await W(T.vw, "studentList", { track: "none" })).json.rows), ["라", "마", "바", "사"]);
  eq((await W(T.vw, "studentList", { track: "naesin" })).json.rows, []);
  const d = (await W(T.vw, "studentGet", { id: S.다 })).json.tracks;
  eq(d.list, ["manage", "special"]);
  eq(d.special_courses, [{ name: "2028 영재학교반", class_name: "", status: "active", now: true, years: [year] }], "반 등록 줄(지금 수강 중·들어가는 해와 함께)");
  eq((await W(T.vw, "studentGet", { id: S.바 })).json.tracks.special_courses.map((c: J) => [c.name, c.now]), [["2027 닫은 반", false]], "닫은 과정 등록도 근거 칸에 보임(지금은 아님)");
  // 보관한 학생은 건수에서 빠지고, '보관한 학생도 보기'일 때만 줄이 나온다
  eq((await W(T.adm, "studentArchive", { id: S.바 })).status, 200);
  eq((await W(T.vw, "studentList")).json.counts.all, 6);
  eq((await W(T.vw, "studentList", { include_archived: true })).json.rows.length, 7);
  eq((await W(T.adm, "studentArchive", { id: S.바, archived: false })).status, 200);
}});

Deno.test({ name: "구분 계산: 내신은 올해(학교 학년도, 3월에 넘어감) 내신 성적, 보존용 응시 기록은 어떤 구분에도 없음", ...opts, fn: async () => {
  // 5단계(0014) 모양: 내신 시험 = 센터·학년도·학기·중간/기말·과목, 응시 줄 = 학교·학년(중1~고3)
  const [ss] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C["weiz:송도"]}, '소라중', '중') returning id`;
  const [cs] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C["weiz:청라"]}, '다래중', '중') returning id`;
  const [n1] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) values ('weiz', 'naesin', ${thisSchoolYear()}, '올해', ${C["weiz:송도"]}, 1, '중간', '수학') returning id`;
  const [n0] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) values ('weiz', 'naesin', ${thisSchoolYear() - 1}, '작년', ${C["weiz:청라"]}, 1, '중간', '수학') returning id`;
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at) values (${n1.id}, ${S.라}, ${C["weiz:송도"]}, ${ss.id}, '중2'), (${n0.id}, ${S.마}, ${C["weiz:청라"]}, ${cs.id}, '중1')`;
  const [m] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title) values ('weiz', 'mock', 2027, 1, '옛 모의') returning id`;
  await sql`insert into assess.attempts (assessment_id, center_id, taker_name) values (${m.id}, ${C["weiz:송도"]}, '다른센터응시자')`;
  const r = (await W(T.vw, "studentList")).json;
  eq(r.counts, { manage: 2, record: 0, special: 2, naesin: 1, none: 3, all: 7 }, "보존용 기록은 학생 수에 안 들어감");
  eq(names((await W(T.vw, "studentList", { track: "naesin" })).json.rows), ["라"]);
  await rejects(sql`insert into assess.attempts (assessment_id, center_id) values (${m.id}, ${C["weiz:송도"]})`, "학생도 이름도 없는 줄은 거절");
  await rejects(sql`insert into assess.attempts (assessment_id, student_id) values (${m.id}, ${S.Y})`, "다른 작업공간 학생 거절");
  await rejects(sql`insert into assess.attempts (assessment_id, center_id, taker_name) values (${m.id}, ${C["yonsei:세종"]}, 'x')`, "다른 작업공간 센터 거절");
  await rejects(sql`insert into assess.assessments (workspace_id, kind, school_year, round) values ('weiz', 'mock', 2027, 1)`, "모의 학년도·차수 중복 거절");
  await sql`delete from assess.assessments`;
}});

Deno.test({ name: "assess.attempts: 모의 전용 규칙은 모의에만 — 5단계(한 시험에 과목별 여러 줄)·8단계(명부 밖 같은 이름 재응시·자유 학년 글자)는 들어감", ...opts, fn: async () => {
  const [m] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round) values ('weiz', 'mock', 2028, 1) returning id`;
  const [n] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) values ('weiz', 'naesin', 2028, '1학기 기말 수학', ${C["weiz:송도"]}, 1, '기말', '수학') returning id`;
  const [hs] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C["weiz:송도"]}, '소라고', '고') returning id`;
  const [ms] = await sql`select id from org.schools where name = '소라중'`;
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

for (const [ws, letter] of [["weiz", "A"], ["yonsei", "B"]] as const) Deno.test({ name: `입시 등록(목록 19) · 작업공간 ${letter}: 학생 입력 + 입시 입력 = 맡은 센터만 등록 됨 · 이름 · 학교 · 연락처 고치기도 맡은 센터만 · 다른 센터 · 보관 · 끝냄 · 다시 관리는 거절 · 입시 권한이 없거나 보기만이면 거절`, ...opts, fn: async () => {
  const E = "editor", U = (tk: string, action: string, b: J = {}) => call({ action, token: tk, ws, ...b });
  const area = async () => (await sql`select ready from core.workspace_areas where workspace_id = ${ws} and area = 'admission'`)[0].ready, was = await area();
  await sql`update core.workspace_areas set ready = true where workspace_id = ${ws} and area = 'admission'`;
  const mine = Number((await sql`select id from org.centers where workspace_id = ${ws} order by sort, id limit 1`)[0].id);
  const far = Number((await sql`insert into org.centers (workspace_id, name, sort) values (${ws}, ${"가상 다른 센터 " + letter}, 99) returning id`)[0].id);
  const acc = async (u: string, ms: [string, string, number[] | null][]) => {
    await login(`${u}@test.kr`);
    const r = await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: ms.map(([a, role, center_ids]) => ({ workspace_id: ws, area: a, role, center_ids })) });
    eq(r.status, 200, JSON.stringify(r.json));
    return await login(`${u}@test.kr`);
  };
  const tc = await acc("tc", [["students", E, [mine]], ["admission", E, [mine]]]), wide = await acc("tw", [["students", E, null], ["admission", E, [mine]]]);
  const only = await acc("to", [["students", E, [mine]]]), look = await acc("tl", [["students", E, [mine]], ["admission", "viewer", [mine]]]), noStu = await acc("tn", [["admission", E, [mine]]]);
  const adm = await acc("ta", [["students", "admin", null]]);
  const regs = async (id: string) => (await sql`select status from people.student_tracks where student_id = ${id} and school_year = 2040`).map((r) => r.status);
  const bulk = (tk: string, name: string, center_id: number) => U(tk, "studentBulkSave", { sci: true, school_year: 2040, rows: [{ key: "a", name, school_name: "가상중", center_id }] });
  const out = String((await U(T.owner, "studentSave", { name: "등록밖", center_id: far, school_name: "가상중" })).json.id);
  // ① 맡은 센터: 새 학생을 만들면서 · 이미 있는 학생을
  const r1 = await bulk(tc, "등록하나", mine); eq([r1.status, r1.json.results?.[0]?.result, r1.json.results?.[0]?.sci], [200, "saved", true], "맡은 센터 새 학생 + 입시 등록");
  const id = r1.json.results[0].id as string; eq(await regs(id), ["active"]);
  const s2 = (await U(tc, "studentSave", { name: "등록둘", center_id: mine, school_name: "가상중" })).json.id as string;
  eq((await U(tc, "studentTrackSave", { student_id: s2, school_year: 2040 })).status, 200, "한 명 화면에서 등록"); eq(await regs(s2), ["active"]);
  eq(((await U(tc, "admList")).json.rows as J[]).some((x) => x.student_id === id), true, "등록한 학생이 그 선생님 입시 목록에 나옴");
  // 이름 · 학교 · 연락처 고치기(입시 화면의 [정보 고치기]와 같은 동작): 학생 입력부터, 맡은 센터 안에서만
  const fix = { name: "등록하나고침", school_name: "가상새중", student_phone: "010-0000-1111", parent_phone: "010-0000-2222" };
  eq((await U(tc, "studentSave", { id, ver: 1, center_id: mine, ...fix })).status, 200, "맡은 센터 학생 정보 고치기");
  eq({ ...(await sql`select name, school_name, student_phone, parent_phone from people.students where id = ${id}`)[0] }, fix);
  eq((await U(tc, "studentSave", { id: out, ver: 1, center_id: far, ...fix })).status, 403, "다른 센터 학생 정보 고치기"); eq((await U(noStu, "studentSave", { id, ver: 2, center_id: mine, ...fix })).status, 403, "학생 권한 없이 입시만: 고치기");
  // ② 다른 센터: 학생 권한이 그 센터뿐이면 학생부터, 학생 권한이 모든 센터여도 입시에서 맡은 센터만
  eq((await bulk(tc, "등록셋", far)).json.results[0].result, "failed", "다른 센터 새 학생");
  const x2 = (await bulk(wide, "등록넷", far)).json.results[0]; eq([x2.result, x2.message], ["failed", "입시에서 맡은 센터 학생만 입시에 등록할 수 있습니다."]);
  eq((await sql`select count(*)::int as n from people.students where name in ('등록셋', '등록넷')`)[0].n, 0, "거절된 줄은 학생도 남지 않음");
  eq((await U(wide, "studentTrackSave", { student_id: out, school_year: 2040 })).status, 403, "다른 센터 학생 등록"); eq((await U(tc, "studentTrackSave", { student_id: out, school_year: 2040 })).status, 403); eq(await regs(out), []);
  // ③ 보관 · 끝냄 · 다시 관리는 관리만
  eq((await U(tc, "studentArchive", { id, archived: true })).status, 403, "보관");
  const ver = async () => Number((await sql`select ver from people.student_tracks where student_id = ${id} and school_year = 2040`)[0].ver);
  eq((await U(tc, "studentTrackSave", { student_id: id, school_year: 2040, status: "done", ver: await ver() })).status, 403, "끝냄"); eq(await regs(id), ["active"]);
  eq((await U(adm, "studentTrackSave", { student_id: id, school_year: 2040, status: "done", ver: await ver() })).status, 200, "학생 관리는 전과 같음");
  eq((await U(tc, "studentTrackSave", { student_id: id, school_year: 2040, status: "active", ver: await ver() })).status, 403, "다시 관리"); eq(await regs(id), ["done"]);
  // ④ 입시 권한 없이 학생 입력만 · 입시 보기만 · 학생 권한 없이 입시만 · 입시 메뉴가 꺼짐
  for (const [tk, why] of [[only, "학생 입력만"], [look, "입시 보기만"], [noStu, "입시만"]]) {
    eq((await bulk(tk, "등록다섯", mine)).status, 403, `${why}: 여러 명`); eq((await U(tk, "studentTrackSave", { student_id: s2, school_year: 2041 })).status, 403, `${why}: 한 명`);
  }
  eq((await U(only, "studentSave", { name: "등록여섯", center_id: mine, school_name: "가상중" })).status, 200, "학생만 넣기는 전과 같음");
  await sql`update core.workspace_areas set ready = false where workspace_id = ${ws} and area = 'admission'`;
  eq((await bulk(tc, "등록다섯", mine)).status, 403, "입시 메뉴가 꺼져 있으면 거절"); eq((await sql`select count(*)::int as n from people.students where name = '등록다섯'`)[0].n, 0);
  await sql`update core.workspace_areas set ready = ${was} where workspace_id = ${ws} and area = 'admission'`;
  // 아래 시험(명단 · 연도 수 · 기록)에 영향 없게
  await sql`delete from people.student_tracks where school_year = 2040`; await sql`delete from people.students where name like '등록%'`; await sql`delete from org.centers where id = ${far}`;
  await sql`delete from core.audit_log where email = any(${["tc", "tw", "to", "tl", "tn", "ta"].map((u) => `${u}@test.kr`)})`;
}});

Deno.test({ name: "권한: 보기·입력은 등록 못 함, 관리만. 담당 센터 밖·작업공간 B·다른 작업공간은 거절", ...opts, fn: async () => {
  const body = { student_id: S.라, school_year: 2028 };
  eq((await W(T.vw, "studentTrackSave", body)).status, 403, "보기");
  eq((await W(T.ed, "studentTrackSave", body)).status, 403, "입력");
  eq((await W(T.sadm, "studentTrackSave", { student_id: S.다, school_year: 2029 })).status, 403, "소라 관리가 다래 학생");
  // 7-A-2: 작업공간 B 도 입시 등록(구분 foreign) — 확인 뒤 지워 아래 시험(학생 명단·연도)에 영향 없게 한다
  eq((await call({ action: "studentTrackSave", token: T.owner, ws: "yonsei", student_id: S.Y, school_year: 2028 })).status, 200, "작업공간 B 는 외고·국제고 등록");
  eq((await sql`select track from people.student_tracks where student_id = ${S.Y}`).map((r) => r.track), ["foreign"], "작업공간 B 등록은 foreign");
  await sql`delete from people.student_tracks where student_id = ${S.Y}`;
  eq((await W(T.owner, "studentTrackSave", { student_id: S.Y, school_year: 2028 })).status, 404, "작업공간 A로 작업공간 B 학생");
  eq((await call({ action: "studentTrackSave", token: T.yadm, ws: "weiz", ...body })).status, 403, "작업공간 B 관리는 작업공간 A 못 함");
  eq((await W(T.adm, "studentTrackSave", { ...body, school_year: 1999 })).status, 400, "학년도 범위");
  eq((await W(T.adm, "studentTrackSave", { ...body, status: "done" })).status, 400, "등록 안 된 학년도 끝냄");
  // 관리: 등록 → 변경 기록 → 옛 ver 로 끝냄 거절 → 끝냄 → 다시 관리
  eq((await W(T.sadm, "studentTrackSave", body)).status, 200, "소라 관리가 소라 학생");
  let d = (await W(T.vw, "studentGet", { id: S.라 })).json;
  eq(d.tracks.list, ["manage"]);
  eq(d.history[0].action, "구분 바꾸기");
  eq(d.history[0].detail.changes["영재학교·과학고"], ["(없음)", "입시 2028학년도 관리 중"]);
  const reg = d.tracks.sci_regs[0];
  eq((await W(T.adm, "studentTrackSave", { ...body, status: "done", ver: reg.ver + 5 })).status, 409, "옛 ver");
  eq((await W(T.adm, "studentTrackSave", { ...body, status: "done", ver: reg.ver })).status, 200);
  d = (await W(T.vw, "studentGet", { id: S.라 })).json;
  eq(d.tracks.list, []);
  eq(d.history[0].detail.changes["영재학교·과학고"], ["입시 2028학년도 관리 중", "입시 2028학년도 끝냄"]);
  eq((await W(T.adm, "studentTrackSave", { ...body, status: "active", ver: reg.ver + 1 })).status, 200, "다시 관리");
  eq((await W(T.vw, "studentList", { track: "manage" })).json.rows.length, 3);
  // 입시 화면 동작으로 바꾼 구분도 [바뀐 내역]에(기록은 입시 영역에 등록 줄 번호로 남음) — 맨 위 줄 = 지금 구분. 다른 학생 줄에는 섞이지 않음(학생 · 홈 · 관리 걷기 12-25)
  const K = "영재학교·과학고", top = async (id = S.라) => { const h = (await W(T.vw, "studentGet", { id })).json; return { h: h.history as J[], reg: h.tracks.sci_regs[0] as J }; };
  const other = (await top(S.가)).h.length;
  let r = (await top()).reg;
  for (const [on, want] of [[false, ["입시 2028학년도 입시 관리", "입시 2028학년도 생기부 진단만"]], [true, ["입시 2028학년도 생기부 진단만", "입시 2028학년도 입시 관리"]]] as const) {
    eq((await W(T.owner, "admProfileSave", { track_id: r.id, ver: r.profile_ver, work_manage: on })).status, 200);
    const t = await top();
    eq([t.h[0].action, t.h[0].area, t.h[0].detail.changes[K]], ["구분 바꾸기", "students", want]);
    r = t.reg;
  }
  for (const [hidden, want] of [[true, ["입시 2028학년도 관리 중", "입시 2028학년도 끝냄"]], [false, ["입시 2028학년도 끝냄", "입시 2028학년도 관리 중"]]] as const) {
    eq((await W(T.owner, "admHide", { track_id: r.id, track_ver: r.ver, hidden })).status, 200);
    const t = await top();
    eq(t.h[0].detail.changes[K], want);
    r = t.reg;
  }
  eq((await top(S.가)).h.length, other, "다른 학생의 바뀐 내역은 그대로");
  // 처음부터 생기부 진단만으로 등록하면 그 말이 붙음
  eq((await W(T.adm, "studentTrackSave", { ...body, school_year: 2031, adm_work: "record" })).status, 200);
  eq((await top()).h[0].detail.changes[K], ["(없음)", "입시 2031학년도 관리 중 · 생기부 진단만"]);
  await sql`delete from admission.profiles where track_id in (select id from people.student_tracks where student_id = ${S.라})`;
  await sql`delete from people.student_tracks where student_id = ${S.라} and school_year = 2031`;
  // 작업공간 B 목록은 지금처럼(구분 없음)
  const y = (await call({ action: "studentList", token: T.yadm, ws: "yonsei" })).json;
  eq(y.counts, null);
  eq(y.rows.length, 1);
  eq(y.rows[0].tracks, undefined);
  eq((await call({ action: "studentList", token: T.yadm, ws: "weiz" })).status, 403, "작업공간 B 계정은 작업공간 A 학생 안 보임");
  // 센터 범위: 소라 관리는 소라 학생만, 건수도 소라만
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

Deno.test({ name: "연도(설계 60번): 입시 관리 등록 S → S−2·S−1, 반 등록 → 수업 기록이 있는 해·지금 수강 중이면 처음 알려진 해~올해·둘 다 없으면 처음 알려진 해(과정 기간 전체가 아님, 검수 M-1), 내신 → 그 해(삭제 줄 빼고), 모의 → 시행일 해(8~12월이면 다음 해까지) 또는 S−2·S−1(구분 없음), 자료 없으면 연도 없음", ...opts, fn: async () => {
  const y0 = year;
  /** [해, 구분] 목록 → { 해: 구분들 }(구분 순서는 입시 관리·생기부 진단만·실전특강·내신, '' 는 구분 없이 해만) */
  const ym = (...ps: [number, string][]) => {
    const m: Record<string, string[]> = {};
    for (const [y, k] of ps) { m[y] ??= []; if (k && !m[y].includes(k)) m[y].push(k); }
    for (const y in m) m[y].sort((p, q) => ["manage", "record", "special", "naesin"].indexOf(p) - ["manage", "record", "special", "naesin"].indexOf(q));
    return m;
  };
  const courses = (await W(T.owner, "classMeta")).json.courses as J[];
  const open = courses.find((c) => c.name === "2028 영재학교반")!.id;
  // 과정을 여러 해에 걸쳐 쓰는 경우: 학기 2030-03 ~ 2031-02. 빠진 학생 마는 2030-04 회차에만 수업 기록이 있다
  const [tm] = await sql`insert into class.terms (course_id, name, starts_on, ends_on) values (${open}, '연도 시험 학기', '2030-03-01', '2031-02-28') returning id`;
  const [kl] = await sql`insert into class.classes (course_id, name) values (${open}, '연도시험반') returning id`;
  const [ss] = await sql`insert into class.sessions (term_id, on_date) values (${tm.id}, '2030-04-05') returning id`;
  await sql`insert into class.sessions (term_id, on_date) values (${tm.id}, '2031-01-10')`;
  await sql`insert into class.session_cells (session_id, class_id) values (${ss.id}, ${kl.id})`;
  await sql`insert into class.records (session_id, class_id, student_id, att) values (${ss.id}, ${kl.id}, ${S.마}, '출석')`;
  const [ms] = await sql`select id from org.schools where name = '소라중'`;
  const sd = C["weiz:송도"];
  const [mk] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round) values ('weiz', 'mock', 2033, 1) returning id`;
  const [md] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, date) values ('weiz', 'mock', 2040, 2, '2029-05-01') returning id`;
  const [nx] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) values ('weiz', 'naesin', 2032, '학년도 시험', ${sd}, 1, '중간', '수학') returning id`;
  await sql`insert into assess.attempts (assessment_id, student_id) values (${mk.id}, ${S.라}), (${md.id}, ${S.라})`;
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at) values (${nx.id}, ${S.라}, ${sd}, ${ms.id}, '중2')`;
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, deleted_at) values (${nx.id}, ${S.마}, ${sd}, ${ms.id}, '중1', now())`;
  const rows = (await W(T.vw, "studentList")).json.rows as J[];
  const by = Object.fromEntries(rows.map((x) => [x.name, x.years]));
  eq(by.가, ym([2026, "manage"], [2027, "manage"]), "입시 2028학년도 관리 → 2026·2027년");
  eq(by.나, ym([y0, "special"]), "지금 수강 중(기록 없음) → 올해만. 과정 학기(2030~2031)는 쓰지 않음");
  eq(by.다, ym([2026, "manage"], [2027, "manage"], [y0, "special"]), "한 학생이 여러 해·여러 구분");
  eq(by.라, ym([2026, "manage"], [2027, "manage"], [2029, ""], [2031, ""], [2032, ""], [2032, "naesin"]), "모의(시행일 없음 2033 → 2031·2032, 시행일 2029-05-01 → 2029)는 구분 없이 해만, 내신 2032");
  eq(by.마, ym([2030, "special"]), "반에서 빠진 학생은 수업 기록이 있는 해(2030)만 — 같은 학기의 2031년·올해에는 안 들어감, 삭제 표시한 내신 줄은 안 셈");
  eq(by.바, ym([y0, "special"]), "기록 없는 닫은 과정 → 등록 줄을 마지막으로 바꾼 해");
  eq(by.사, ym([2025, "manage"], [2026, "manage"]), "끝낸 입시 2027학년도 관리 → 2025·2026년");
  eq(by.옮김, {}, "자료 없음 = 연도 없음");
  const moved = rows.find((x) => x.name === "옮김")!.id;
  // 모의고사 학년도 주기(원장님 12-30): N학년도 시험은 N−2년 9월 ~ N−1년 7월. 그 시험만 본 학생이 드는 해
  for (const [i, [date, want, why]] of ([["2026-11-07", [2026, 2027], "26년 11월 · 2028학년도 → 2026 · 2027 둘 다"], ["2026-09-01", [2026, 2027], "주기의 첫 달"], ["2026-12-31", [2026, 2027], "해가 바뀌기 전날"],
    ["2027-03-06", [2027], "27년 3월 → 2027 만"], ["2027-07-31", [2027], "주기의 마지막 달"], ["2026-08-15", [2026, 2027], "8월은 새 학년도 쪽"], ["2026-08-01", [2026, 2027], "8월 첫날"], ["2026-08-31", [2026, 2027], "8월 마지막 날"], ["2027-08-01", [2027, 2028], "다음 학년도로 넘어간 날"]] as [string, number[], string][]).entries()) {
    const [one] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, date) values ('weiz', 'mock', 2028, ${30 + i}, ${date}) returning id`;
    await sql`insert into assess.attempts (assessment_id, student_id) values (${one.id}, ${moved})`;
    eq((await W(T.vw, "studentGet", { id: moved })).json.years, ym(...want.map((y): [number, string] => [y, ""])), why);
    await sql`delete from assess.assessments where id = ${one.id}`;
  }
  const g = (await W(T.vw, "studentGet", { id: S.라 })).json;
  eq([g.years, g.tracks.years], [by.라, by.라], "상세도 같은 값");
  eq(g.tracks.list, ["manage"], "지금 구분(모의고사 응시자 고르기 등)은 전과 같음");
  const gm = (await W(T.vw, "studentGet", { id: S.마 })).json.tracks.special_courses;
  eq(gm, [{ name: "2028 영재학교반", class_name: "", status: "left", now: false, years: [2030] }], "상세 실전특강 칸: 반 등록 줄마다 지금 여부·해(목록과 같은 조건)");
  // 작업공간 B: 해만, 구분은 붙지 않음(검수 L-5). 반 등록이 있어도 '실전특강'이 아님
  const [yc] = await sql`insert into class.courses (workspace_id, name) values ('yonsei', '연도 시험 과정') returning id`;
  await sql`insert into class.enrollments (course_id, student_id) values (${yc.id}, ${S.Y})`;
  const y = (await call({ action: "studentList", token: T.yadm, ws: "yonsei" })).json;
  eq([y.counts, y.rows[0].years], [null, ym([y0, ""])], "작업공간 B도 연도 칸, 구분 없이");
  eq((await call({ action: "studentGet", token: T.yadm, ws: "yonsei", id: S.Y })).json.years, ym([y0, ""]), "작업공간 B 상세에도 연도");
  await sql`delete from class.courses where id = ${yc.id}`;
  await sql`delete from assess.assessments where id in (${mk.id}, ${md.id}, ${nx.id})`;
  await sql`delete from class.terms where course_id = ${open}`;
  await sql`delete from class.classes where id = ${kl.id}`;
}});

Deno.test({ name: "연도 — 해가 바뀌어도 수강 중 학생은 지난해에 남음(확인 검수 N-1), 빠진 학생 줄을 나중에 고쳐도 해가 옮겨 가지 않음(N-2)", ...opts, fn: async () => {
  const yrs = async (n: string) => Object.keys((await W(T.vw, "studentGet", { id: S[n] })).json.years).map(Number);
  const courses = (await W(T.owner, "classMeta")).json.courses as J[];
  const open = courses.find((c) => c.name === "2028 영재학교반")!.id;
  // N-1: 나는 지난해 12월 31일 밤(한국 시간)에 등록 줄을 바꾸고 지금도 수강 중 = 해가 바뀐 바로 다음 상태(서버 시각은 못 바꾸므로 자료 날짜를 옮김)
  await sql`update class.enrollments set updated_at = ${`${year - 1}-12-31 23:59:00+09`}::timestamptz where course_id = ${open} and student_id = ${S.나}`;
  // 같은 순간 바로 뒤(올해 1월 1일 0시, 한국 시간)에 바꾼 다는 올해만
  await sql`update class.enrollments set updated_at = ${`${year}-01-01 00:00:00+09`}::timestamptz where course_id = ${open} and student_id = ${S.다}`;
  eq(await yrs("나"), [year - 1, year], "수강 중: 지난해에도 올해에도 보임");
  const list = Object.fromEntries(((await W(T.vw, "studentList")).json.rows as J[]).map((x) => [x.name, x.years]));
  eq([list.나[String(year - 1)], list.나[String(year)]], [["special"], ["special"]], "목록에서도 지난해·올해 모두 실전특강");
  eq((list.다[String(year - 1)] ?? []).includes("special"), false, "1월 1일 0시(한국 시간)에 바꾼 줄은 지난해 실전특강에 안 들어감");
  eq(list.다[String(year)].includes("special"), true);
  eq((await W(T.vw, "studentGet", { id: S.나 })).json.tracks.special_courses[0].years, [year - 1, year], "상세 반 등록 칸도 같은 해");
  // N-2: 빠진 학생 마(수업 기록 없음)를 2년 전에 반 화면에서 저장했고, 올해 메모만 고침 → 해는 처음 알려진 2년 전 그대로
  const get = async () => ((await W(T.owner, "rosterList", { course_id: open })).json.rows as J[]).find((r) => r.student_id === S.마)!;
  const save = async (note: string) => {
    const e = await get();
    const r = await W(T.owner, "rosterSave", { course_id: open, student_id: S.마, ver: e.ver, class_id: null, scores: {}, note, status: "left" });
    eq(r.status, 200, JSON.stringify(r.json));
  };
  await save("2년 전 저장");
  await sql`update core.audit_log set at = ${`${year - 2}-06-01 12:00:00+09`}::timestamptz where action = '수강생 저장' and detail->>'student_id' = ${S.마}`;
  await sql`update class.enrollments set updated_at = ${`${year - 2}-06-01 12:00:00+09`}::timestamptz where course_id = ${open} and student_id = ${S.마}`;
  eq(await yrs("마"), [year - 2]);
  await save("올해 메모만 고침");
  eq(await yrs("마"), [year - 2], "나중에 줄을 고쳐도(updated_at 올해) 가장 이른 '수강생 저장' 기록의 해 그대로");
}});

Deno.test({ name: "연도 — 결석만 있는 수업 기록도 그 해에 넣음(확인 검수 N-3: 반에 있었으므로)", ...opts, fn: async () => {
  const courses = (await W(T.owner, "classMeta")).json.courses as J[];
  const open = courses.find((c) => c.name === "2028 영재학교반")!.id;
  // 빠진 학생 마: 2035년 회차에 '결석' 기록 하나만 있음(출석 기록 없음)
  const [tm] = await sql`insert into class.terms (course_id, name, starts_on, ends_on) values (${open}, '결석 시험 학기', '2035-03-01', '2036-02-28') returning id`;
  const [kl] = await sql`insert into class.classes (course_id, name) values (${open}, '결석시험반') returning id`;
  const [ss] = await sql`insert into class.sessions (term_id, on_date) values (${tm.id}, '2035-05-05') returning id`;
  await sql`insert into class.session_cells (session_id, class_id) values (${ss.id}, ${kl.id})`;
  await sql`insert into class.records (session_id, class_id, student_id, att) values (${ss.id}, ${kl.id}, ${S.마}, '결석')`;
  try {
    const g = (await W(T.vw, "studentGet", { id: S.마 })).json;
    eq(Object.keys(g.years).map(Number), [2035], "결석만 있는 해(2035)가 들어감");
    eq(g.years["2035"], ["special"]);
    const list = Object.fromEntries(((await W(T.vw, "studentList")).json.rows as J[]).map((x) => [x.name, x.years]));
    eq(list.마, g.years, "목록도 같은 값");
  } finally {
    await sql`delete from class.terms where id = ${tm.id}`;
    await sql`delete from class.classes where id = ${kl.id}`;
  }
}});

Deno.test({ name: "휴회한 학생도 실전특강(원장님 01-01): 명단의 수 · 거르기 · 표시 = 실전특강 반 명단(그만둠 빼고) · 해가 바뀌어도 올해에 남음 · 그만두면 빠짐 · 홈의 학생 수 그대로 · 모의고사 응시자 처음 목록은 전과 같음", ...opts, fn: async () => {
  const made: string[] = [], cs: number[] = [], ctr = C[Object.keys(C).find((k) => k.startsWith("weiz:"))!];
  const course = async (name: string) => { eq((await W(T.owner, "classSetup", { kind: "course", name })).status, 200); const id = ((await W(T.owner, "classMeta")).json.courses as J[]).find((c) => c.name === name)!.id as number; cs.push(id); return id; };
  const base = (await W(T.vw, "studentList")).json.counts.special as number;
  const [a, b, shut] = [await course("가상 휴회 과정"), await course("가상 둘째 과정"), await course("가상 닫을 과정")];
  const kid = async (name: string, ...ids: number[]) => { const id = (await W(T.owner, "studentSave", { name, center_id: ctr })).json.id as string; made.push(id); for (const c of ids) eq((await W(T.owner, "rosterAdd", { course_id: c, student_ids: [id] })).status, 200); return id; };
  const row = async (c: number, id: string) => ((await W(T.owner, "rosterList", { course_id: c })).json.rows as J[]).find((r) => r.student_id === id)!;
  const pause = async (c: number, id: string, paused = true) => { const r = await W(T.owner, "classPause", { course_id: c, student_id: id, paused, from_ver: (await row(c, id)).ver }); eq(r.status, 200, JSON.stringify(r.json)); };
  const quit = async (c: number, id: string) => { const r = await W(T.owner, "rosterSave", { course_id: c, student_id: id, field: "status", value: "left", from: (await row(c, id)).status }); eq(r.status, 200, JSON.stringify(r.json)); };
  try {
    const on = await kid("가상수강", a), rest = await kid("가상휴회", a), gone = await kid("가상그만", a), two = await kid("가상둘", a, b), closed = await kid("가상닫힘", shut);
    const home = async () => ((await W(T.owner, "homeData")).json.cards as J[] ?? []).find((x) => x.key === "students")?.value;
    const h0 = await home(); eq(h0 >= made.length, true, `홈의 학생 수 ${h0}`);
    await pause(a, rest); await quit(a, gone); await pause(b, two); await pause(shut, closed); await sql`update class.courses set active = false where id = ${shut}`;
    // 해가 바뀐 뒤처럼: 휴회 학생의 등록 줄을 지난해에 바꾼 것으로
    await sql`update class.enrollments set updated_at = ${`${year - 1}-12-20 12:00:00+09`}::timestamptz where course_id = ${a} and student_id = ${rest}`;
    await sql`update core.audit_log set at = ${`${year - 1}-12-20 12:00:00+09`}::timestamptz where action = '수강생 저장' and detail->>'student_id' = ${rest}`;
    const L = (await W(T.vw, "studentList")).json, of = (id: string) => { const r = (L.rows as J[]).find((x) => x.id === id)!; return [r.tracks, r.paused ?? null, Object.keys(r.years).map(Number)]; };
    eq(of(on), [["special"], null, [year]]);
    eq(of(rest), [["special"], true, [year - 1, year]], "휴회: 지난해에도 올해에도");
    eq(of(gone), [[], null, [year]], "그만둠은 지금 구분이 아님(다닌 해에는 남음)");
    eq(of(two), [["special"], null, [year]], "한 과정이라도 수강 중이면 휴회 표시 없음");
    eq(of(closed), [[], null, [year]], "닫은 과정의 휴회는 지금 구분이 아님");
    // 손셈: 수강 1 + 휴회 1 + 두 과정 1 = 3. 두 과정의 반 명단(그만둠 빼고)을 합해 한 번씩 센 수와 같음
    eq(L.counts.special - base, 3);
    const ros = new Set<string>(); for (const c of [a, b]) for (const r of (await W(T.owner, "rosterList", { course_id: c })).json.rows as J[]) if (r.status !== "left") ros.add(r.student_id);
    eq([...ros].sort(), [on, rest, two].sort());
    eq(((await W(T.vw, "studentList", { track: "special" })).json.rows as J[]).map((r) => r.id).filter((x) => made.includes(x)).sort(), [...ros].sort(), "거르기");
    eq(await home(), h0, "홈의 학생 수는 명단 전체라 그대로");
    const g = async (id: string) => { const t = (await W(T.vw, "studentGet", { id })).json.tracks; return [t.list, t.paused ?? null, t.special_courses.map((c: J) => [c.name, c.status, c.now])]; };
    eq(await g(rest), [["special"], true, [["가상 휴회 과정", "paused", true]]]);
    eq(await g(two), [["special"], null, [["가상 둘째 과정", "paused", true], ["가상 휴회 과정", "active", true]]]);
    eq(await g(closed), [[], null, [["가상 닫을 과정", "paused", false]]]);
    // 모의고사 응시자 고르기: 처음 목록에는 수강 중만(전과 같음), 이름으로 찾으면 휴회도
    const [m] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title) values ('weiz', 'mock', 2039, 1, '가상 모의') returning id`;
    const pick = async (q = "") => ((await W(T.owner, "mockStudents", { id: Number(m.id), q })).json.rows as J[]).map((r) => r.id).filter((x) => made.includes(x)).sort();
    eq([await pick(), await pick("가상휴회")], [[on, two].sort(), [rest]]); await sql`delete from assess.assessments where id = ${m.id}`;
    // 복귀하면 표시가 없어지고, 그만두면 수에서 빠짐
    await pause(a, rest, false); eq((await g(rest)).slice(0, 2), [["special"], null]);
    await pause(a, rest); await quit(a, rest); eq((await g(rest)).slice(0, 2), [[], null]);
    eq((await W(T.vw, "studentList")).json.counts.special - base, 2);
  } finally {
    await sql`delete from class.courses where id = any(${cs}::bigint[])`; await sql`delete from people.students where id = any(${made}::uuid[])`;
  }
}});

Deno.test({ name: "새 표: RLS 켜짐, 공개 키(anon·authenticated) 권한 0, migration 0012 다시 실행해도 자료 그대로", ...opts, fn: async () => {
  const t = await sql`select n.nspname || '.' || c.relname as t, c.relrowsecurity as rls,
                        has_table_privilege('anon', c.oid, 'select,insert,update,delete') as anon,
                        has_table_privilege('authenticated', c.oid, 'select,insert,update,delete') as auth
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      where c.relkind = 'r' and (n.nspname = 'assess' or (n.nspname = 'people' and c.relname = 'student_tracks'))`;
  eq(t.length, 16); // assess 표 7 + people.student_tracks + 0013 의 assess.viewers + 0031 의 assess.attempt_comments·diag_classes·diag_class_avg + 0032 의 assess.diag_sessions·diag_entry_fails + 0035 의 assess.attempt_comment_history + 0065 의 assess.snaps
  for (const r of t) eq([r.t, r.rls, r.anon, r.auth], [r.t, true, false, false]);
  const before = (await W(T.vw, "studentList")).json.counts;
  const src = await Deno.readTextFile(new URL("../../supabase/migrations/0012_tracks_centers_assess.sql", import.meta.url));
  await sql.unsafe(src).simple();
  eq((await W(T.vw, "studentList")).json.counts, before);
  eq((await sql`select count(*)::int as n from people.student_tracks`)[0].n, 4);
}});

Deno.test({ name: "학생 저장: 연락처 자동 형식(원본 formatPhone, 바뀐 칸만)·강사 연락처도", ...opts, fn: async () => {
  const sd = C["weiz:송도"];
  let r = await W(T.owner, "studentSave", { name: "연락가상", center_id: sd, student_phone: "01012345678", parent_phone: "02 1234 5678" });
  eq(r.status, 200, JSON.stringify(r.json));
  let g = (await W(T.owner, "studentGet", { id: r.json.id })).json.student;
  eq([g.student_phone, g.parent_phone], ["010-1234-5678", "021-234-5678"], "11자리 3-4-4, 10자리 3-3-4");
  r = await W(T.owner, "studentSave", { ...g, student_phone: "010.999.888", parent_phone: "엄마 010-1111-2222" });
  g = (await W(T.owner, "studentGet", { id: r.json.id })).json.student;
  eq([g.student_phone, g.parent_phone], ["010999888", "010-1111-2222"], "그 밖의 길이는 숫자만(원본과 같음), 글자는 빠짐");
  // 이미 저장된 옛 모양(정리 전) 연락처는 다른 칸만 고치는 저장으로 바뀌지 않는다(원본도 연락처 칸을 고칠 때만 정리)
  await sql`update people.students set student_phone = '010 1234 5678', ver = ver + 1 where id = ${g.id}`;
  g = (await W(T.owner, "studentGet", { id: g.id })).json.student;
  r = await W(T.owner, "studentSave", { ...g, memo: "메모만" });
  eq((await W(T.owner, "studentGet", { id: g.id })).json.student.student_phone, "010 1234 5678");
  eq((await call({ action: "staffSave", token: T.owner, ws: "weiz", name: "연락강사", phone: "010-55556666" })).status, 200);
  const st = (await call({ action: "orgList", token: T.owner, ws: "weiz" })).json.staff.find((x: J) => x.name === "연락강사");
  eq(st.phone, "010-5555-6666");
  eq((await call({ action: "staffSave", token: T.owner, ws: "weiz", ...st, phone: "01077778888" })).status, 200);
  eq((await call({ action: "orgList", token: T.owner, ws: "weiz" })).json.staff.find((x: J) => x.name === "연락강사").phone, "010-7777-8888");
}});

Deno.test({ name: "학생 저장: 학교 이름 정리(원본 sch)·이미 저장된 정리 전 글자와도 같은 학생으로", ...opts, fn: async () => {
  const sd = C["weiz:송도"];
  let r = await W(T.owner, "studentSave", { name: "학교가상", center_id: sd, school_name: "  가상   중학교 " });
  eq(r.status, 200, JSON.stringify(r.json));
  const id1 = r.json.id;
  eq((await W(T.owner, "studentGet", { id: id1 })).json.student.school_name, "가상 중", "앞뒤·겹친 빈칸, '중학교' → '중'");
  eq((await W(T.owner, "studentSave", { name: "학교가상", center_id: sd, school_name: "가상 중" })).status, 400, "정리하면 같은 학교 → 같은 학생");
  eq((await W(T.owner, "studentSave", { name: "학교가상", center_id: sd, school_name: "가상 중학교" })).status, 400);
  eq((await W(T.owner, "studentSave", { name: "학교가상", center_id: sd, school_name: "가상 고등학교" })).status, 200, "고등학교는 원본도 줄이지 않음 → 다른 학생");
  // 정리 전 글자로 이미 저장된 학생(옮겨 온 자료 등)
  await sql`update people.students set school_name = '가상  중학교' where id = ${id1}`;
  eq((await W(T.owner, "studentSave", { name: "학교가상", center_id: sd, school_name: "가상 중" })).status, 400, "저장된 '가상  중학교'와 같은 학생");
  // 이미 학교 글자만 다른 같은 학생 두 줄이 있을 때(옮겨 온 자료): 옛 글자 쪽 학생도 학교를 안 바꾼 저장은 막지 않음
  const [o] = await sql`insert into people.students (workspace_id, name, center_id, school_name) values ('weiz', '쌍가상', ${sd}, '쌍중학교') returning id::text as id`;
  await sql`insert into people.students (workspace_id, name, center_id, school_name) values ('weiz', '쌍가상', ${sd}, '쌍중')`;
  let og = (await W(T.owner, "studentGet", { id: o.id })).json.student;
  let rs = await W(T.owner, "studentSave", { ...og, parent_phone: "01022223333" });
  eq(rs.status, 200, `연락처만 고친 저장: ${JSON.stringify(rs.json)}`);
  og = (await W(T.owner, "studentGet", { id: o.id })).json.student;
  eq([og.school_name, og.parent_phone], ["쌍중학교", "010-2222-3333"], "학교 글자는 그대로(정리하면 같은 학교라 안 바꿈)");
  rs = await W(T.owner, "studentSave", { ...og, school_name: "쌍중" });
  eq(rs.status, 200, "화면에 정리된 글자로 보여도(같은 학교) 저장은 됨 — 학교 글자는 그대로");
  og = (await W(T.owner, "studentGet", { id: o.id })).json.student;
  eq((await W(T.owner, "studentSave", { ...og, name_no: 0, memo: "메모" })).status, 200);
  og = (await W(T.owner, "studentGet", { id: o.id })).json.student;
  eq((await W(T.owner, "studentSave", { ...og, school_name: "쌍고" })).status, 200, "다른 학교로 바꾸면 겹치지 않으니 저장");
  og = (await W(T.owner, "studentGet", { id: o.id })).json.student;
  eq((await W(T.owner, "studentSave", { ...og, school_name: "쌍중학교" })).status, 400, "다시 '쌍중'(학교 바뀜)으로 바꾸면 같은 학생이 있어 막음");
  // 보관 해제: 같은 학생이 이미 명단에 있으면 쉬운 말로 거절(전에는 서버 오류)
  eq((await W(T.owner, "studentArchive", { id: id1 })).status, 200);
  r = await W(T.owner, "studentSave", { name: "학교가상", center_id: sd, school_name: "가상 중" });
  eq(r.status, 200, "보관한 학생과 같은 학생은 새로 등록 가능");
  const un = await W(T.owner, "studentArchive", { id: id1, archived: false });
  eq([un.status, un.json.code], [409, "same_student"]);
  ok(un.json.error.includes("이미 명단에"), un.json.error);
  eq((await W(T.owner, "studentGet", { id: id1 })).json.student.status, "archived", "그대로 보관");
  eq((await W(T.owner, "studentArchive", { id: r.json.id })).status, 200);
  eq((await W(T.owner, "studentArchive", { id: id1, archived: false })).status, 200, "명단의 학생을 보관하면 풀 수 있음");
  // 학생 번호 모양 검사
  for (const bad of ["x", "1; select 1", "00000000-0000-0000-0000-00000000000g"]) {
    const b = await W(T.owner, "studentGet", { id: bad });
    eq([b.status, b.json.code], [400, "bad_id"], bad);
  }
  eq((await W(T.owner, "studentArchive", { id: "zz" })).status, 400);
}});

// ── 여러 명 등록(studentBulkSave, 원본 생기부분석 viewNew '+ 5줄 추가') ──
Deno.test({ name: "여러 명 등록: 줄마다 결과(저장·이름 비어 있음·같은 학생으로 보임·실패) · 한 줄 실패해도 나머지 저장 · 같은 학생은 고르게 · 입시 등록까지 · 권한·센터 범위 · 기록", ...opts, fn: async () => {
  const B = (tk: string, b: J) => W(tk, "studentBulkSave", b);
  const so = C["weiz:송도"], ch = C["weiz:청라"];
  const count = async (name: string) => Number((await sql`select count(*)::int as n from people.students where workspace_id = 'weiz' and name = ${name} and status = 'active'`)[0].n);
  // 권한: 보기는 못 함 · 입력은 학생만(입시 등록은 관리) · 작업공간 B는 구분 없음
  eq((await B(T.vw, { rows: [{ key: "a", name: "벌크가", center_id: so }] })).status, 403, "보기는 못 함");
  eq((await B(T.ed, { rows: [{ key: "a", name: "벌크가", center_id: so }], sci: true, school_year: 2028 })).json.code, "forbidden", "입력은 입시 등록 못 함");
  eq(await count("벌크가"), 0, "거절이면 아무것도 저장 안 함");
  eq((await B(T.adm, { rows: [] })).status, 400);
  eq((await B(T.adm, { rows: Array.from({ length: 101 }, (_, i) => ({ key: String(i), name: "벌크" + i, center_id: so })) })).status, 400, "한 번에 100명까지");
  eq((await B(T.adm, { rows: [{ key: "a", name: "벌크가", center_id: so }], sci: true, school_year: 1999 })).status, 400, "학년도 확인");

  // 섞인 표: 저장 · 이름 없음 · 이미 있는 학생(가, 소라) · 같은 표 안의 같은 학생 · 운영하지 않는 센터 → 실패 · 학교 이름 정리
  const r = await B(T.adm, { sci: true, school_year: 2028, rows: [
    { key: "k1", name: "벌크가", school_name: " 가상중학교 ", center_id: so, entry_year: year - 1 },
    { key: "k2", name: "", school_name: "가상중", center_id: so },
    { key: "k3", name: "가", school_name: "", center_id: so },
    { key: "k4", name: "벌크가", school_name: "가상중", center_id: so },
    { key: "k5", name: "벌크나", school_name: "", center_id: 999999 },
    { key: "k6", name: "벌크다", school_name: "가상중학교", center_id: ch },
  ] });
  eq(r.status, 200, JSON.stringify(r.json));
  const res: Record<string, J> = Object.fromEntries((r.json.results as J[]).map((x) => [x.key, x]));
  eq(Object.fromEntries(Object.entries(res).map(([k, v]) => [k, v.result])), { k1: "saved", k2: "no_name", k3: "same", k4: "same", k5: "failed", k6: "saved" });
  eq([res.k1.sci, res.k6.sci], [true, true], "입시 등록까지");
  eq([res.k3.same.id, res.k3.next_no], [S["가"], 1], "이미 있는 학생과 다음 동명 번호");
  eq([res.k4.same.id, res.k4.same.school_name], [res.k1.id, "가상중"], "같은 표 안에서 먼저 저장된 학생(학교 이름 정리해 같은 학생으로)");
  ok(res.k5.message.length > 0, "실패 사유");
  eq(await count("벌크가"), 1, "같은 학생이 둘 생기지 않음");
  const [st] = await sql`select entry_year, school_name from people.students where id = ${res.k1.id}`;
  eq([st.entry_year, st.school_name], [year - 1, "가상중"], "한 명 만들기와 같은 정리");
  eq((await sql`select school_year from people.student_tracks where student_id = ${res.k1.id} and track = 'sci'`).map((x) => x.school_year), [2028]);

  // 같은 학생으로 보인 줄: 사람이 고름 — ① 이미 있는 학생으로(새로 만들지 않고 입시 등록만) ② 동명이인으로 새로(동명 번호)
  const r2 = await B(T.adm, { sci: true, school_year: 2028, rows: [
    { key: "k3", name: "가", school_name: "", center_id: so, existing_id: S["가"] },
    { key: "k4", name: "벌크가", school_name: "가상중", center_id: so, name_no: res.k4.next_no },
  ] });
  const res2: Record<string, J> = Object.fromEntries((r2.json.results as J[]).map((x) => [x.key, x]));
  eq([res2.k3.result, res2.k3.id, res2.k4.result], ["existing", S["가"], "saved"]);
  eq([await count("가"), await count("벌크가")], [1, 2], "이미 있는 학생은 그대로, 동명이인은 새로");
  // 이미 그 학년도에 등록된 학생을 또 고르면 그대로 둠(바꾸지 않음)
  const r3 = await B(T.adm, { sci: true, school_year: 2028, rows: [{ key: "x", name: "가", center_id: so, existing_id: S["가"] }] });
  eq([r3.json.results[0].result, r3.json.results[0].sci], ["existing", false]);

  // 입력 권한은 학생만 · 소라만 맡은 관리는 다래 줄만 실패(나머지는 저장)
  const r4 = await B(T.ed, { rows: [{ key: "e", name: "벌크라", center_id: so }] });
  eq([r4.json.results[0].result, (await sql`select count(*)::int as n from people.student_tracks where student_id = ${r4.json.results[0].id}`)[0].n], ["saved", 0]);
  const r5 = await B(T.sadm, { rows: [{ key: "s1", name: "벌크마", center_id: so }, { key: "s2", name: "벌크바", center_id: ch }] });
  eq((r5.json.results as J[]).map((x) => x.result), ["saved", "failed"], "담당 센터 밖 줄만 실패");
  eq((r5.json.results as J[])[1].message, "담당 센터에만 학생을 둘 수 있습니다.");

  // 같은 표를 두 창에서 동시에 보내도 학생은 하나(한 명 만들기와 같은 잠금)
  const same = { rows: [{ key: "c", name: "벌크사", school_name: "가상중", center_id: so }] };
  await race(["studentBulkSave"], { ok: 3, calls: [1, 2, 3].map(() => () => B(T.adm, same)),
    check: (both) => eq(both.map((x) => x.json.results[0].result).sort(), ["same", "same", "saved"]) });
  eq(await count("벌크사"), 1);

  // 한 명 만들기(studentSave)와 같은 규칙: 여러 명 등록이 '같은 학생'이라고 한 줄은 한 명 만들기도 거절
  eq((await W(T.adm, "studentSave", { name: "벌크가", school_name: "가상중학교", center_id: so })).status, 400, "한 명 만들기도 같은 학생으로 거절");

  // 기록: 줄마다 '학생 등록'·'구분 변경' + 묶음 기록은 숫자만
  const lg = await sql`select email, detail from core.audit_log where action = '학생 여러 명 등록' order by id`;
  eq(lg[0].detail, { rows: 6, saved: 2, existing: 0, same: 2, no_name: 1, failed: 1, sci: 2028 });
  ok(lg.every((l) => !JSON.stringify(l.detail).includes("벌크")), "묶음 기록에 이름 없음");
  eq(lg[0].email, "adm@test.kr");
}});

// 검수 Tz4K 2-2: 같은 이름들을 반대 순서로 두 사람이 동시에 보내면 서로 물려(교착) 한쪽이 서버 오류(500) → 잠금을 정렬한 순서로 먼저 잡기.
// 이미 있는 학생 줄의 입시 등록도 학생마다 정렬한 순서로. 그래도 물리면 500 대신 쉬운 말(409). 낮음: 긴 이름은 자르지 않고 그 줄 실패, 안쪽 빈칸·탭은 한 칸, 줄 모양이 아니면 실패 줄.
Deno.test({ name: "여러 명 등록: 반대 순서 동시(되풀이) · 서버 오류 0 · 같은 학생 하나 · 물리면 쉬운 말 · 이름 정리 · 줄 모양", ...opts, fn: async () => {
  const B = (tk: string, b: J) => W(tk, "studentBulkSave", b);
  const so = C["weiz:송도"], ch = C["weiz:청라"];
  const ROUNDS = 15;
  await race(["studentBulkSave"], {
    rounds: ROUNDS, statuses: [200, 200], // 500(서버 오류·교착)은 틀이 늘 막음
    setup: (k) => {
      const nm = ["가", "나", "다", "라", "마"].map((x) => ({ name: `역순${k}${x}`, school_name: "가상중", center_id: x === "다" ? ch : so }));
      return { k, a: nm.map((x, i) => ({ key: "a" + i, ...x })), b: [...nm].reverse().map((x, i) => ({ key: "b" + i, ...x })) };
    },
    calls: [({ a }) => B(T.adm, { rows: a }), ({ b }) => B(T.owner, { rows: b })],
    check: async ([ra, rb], { k }) => {
      const res = [...ra.json.results, ...rb.json.results] as J[];
      eq(res.filter((x) => x.result === "saved").length, 5, "이름마다 한 번만 저장");
      eq(res.filter((x) => x.result === "same").length, 5, "나머지는 같은 학생으로 보임");
      const n = await sql`select count(*)::int as n from people.students where workspace_id = 'weiz' and name like ${`역순${k}%`}`;
      eq(n[0].n, 5, "같은 학생이 둘 생기지 않음");
    },
  });

  // 이미 있는 학생 두 명을 반대 순서로 동시에 입시 등록: 학생마다 같은 순서로 잡아 둘 다 저장, 등록은 학생마다 하나
  const row = (id: string, i: number) => ({ key: String(i), name: "x", center_id: so, existing_id: id });
  await race(["studentBulkSave"], {
    rounds: ROUNDS, statuses: [200, 200],
    setup: async (k) => ((await B(T.adm, { rows: [{ key: "x", name: `엇갈림${k}가`, center_id: so }, { key: "y", name: `엇갈림${k}나`, center_id: so }] })).json.results as J[]).map((x) => x.id as string),
    calls: [(ids) => B(T.adm, { sci: true, school_year: 2029, rows: ids.map(row) }), (ids) => B(T.owner, { sci: true, school_year: 2029, rows: [...ids].reverse().map(row) })],
    check: async (_, ids) => {
      const t = await sql`select count(*)::int as n from people.student_tracks where student_id = any(${ids}::uuid[]) and school_year = 2029 group by student_id`;
      eq(t.map((x) => x.n), [1, 1], "학생마다 등록 하나");
    },
  });

  // 그래도 물리면(다른 길이 같은 잠금을 거꾸로 쥠) 500 대신 쉬운 말(409), 그 묶음은 저장되지 않음.
  // 시험 쪽 저장이 '물림나'를 쥐고, 묶음이 '물림가'를 잡은 뒤 '물림나'를 기다릴 때 시험 쪽이 '물림가'를 청함 → 먼저 기다린 묶음 쪽이 끊김(시험 쪽은 늦게 알아채게)
  const lk = (n: string) => `student-name|weiz|${so}|${n}`;
  const dl = await sql.begin(async (t) => {
    await t`set local deadlock_timeout = '10s'`;
    await t`select pg_advisory_xact_lock(hashtext(${lk("물림나")}))`;
    const req = B(T.adm, { rows: [{ key: "1", name: "물림가", center_id: so }, { key: "2", name: "물림나", center_id: so }] });
    // 묶음이 '물림나'를 기다리기 시작할 때까지 본다(고정 300ms 를 기다리던 것 — 서버가 느린 PC 에서는 그 안에 거기까지 못 가 시험 쪽이 먼저 '물림가'를 쥐고,
    //   묶음은 '물림가'에서 막힌 채 시험은 응답을 기다려 문장 시간(20초)까지 멈췄다). 같은 연결(t)에서 pg_locks 를 읽는다
    const t0 = Date.now();
    while (!(await t`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`)[0].n) {
      if (Date.now() - t0 > 15_000) throw new Error("묶음이 15초 안에 '물림나' 잠금을 기다리지 않음");
      await new Promise((r) => setTimeout(r, 20));
    }
    await t`select pg_advisory_xact_lock(hashtext(${lk("물림가")}))`;
    return await req;
  });
  eq([dl.status, dl.json.error], [409, "다른 분이 같은 학생을 저장하는 중입니다. 잠시 뒤 다시 눌러 주세요."]);
  eq((await sql`select count(*)::int as n from people.students where name like ${"물림%"}`)[0].n, 0, "물린 묶음은 저장되지 않음");

  // 낮음: 이름 정리(안쪽 탭·빈칸 → 한 칸) · 40자 넘으면 자르지 않고 그 줄 실패 · 줄 모양이 아니면 실패 줄(결과 수 = 보낸 줄 수)
  const r = await B(T.adm, { rows: [{ key: "t", name: "탭\t 이름 ", center_id: so }, { key: "l", name: "가".repeat(41), center_id: so }, "글자", null, { key: "ok", name: "벌크정상", center_id: so }] });
  eq(r.status, 200);
  const rs = r.json.results as J[];
  eq(rs.map((x) => x.result), ["saved", "failed", "failed", "failed", "saved"], "결과 수 = 보낸 줄 수");
  eq([rs[1].message, rs[2].message], ["이름은 40자까지입니다(지금 41자). 줄여서 다시 저장해 주세요.", "줄 모양이 올바르지 않습니다."]);
  eq((await sql`select name from people.students where id = ${rs[0].id}`)[0].name, "탭 이름");
  eq((await sql`select count(*)::int as n from people.students where name like ${"가".repeat(40) + "%"}`)[0].n, 0, "잘린 이름으로 저장되지 않음");
  // 한 명 만들기도 같은 규칙
  eq((await W(T.adm, "studentSave", { name: "가".repeat(41), center_id: so })).json.error, "이름은 40자까지입니다(지금 41자). 줄여서 다시 저장해 주세요.");
  // 학교 · 연락처 · 메모도 자르지 않고 거절(긴 글 칸 훑기 둘째). 한도까지는 그대로 저장
  for (const [k, max, what] of [["school_name", 40, "학교는"], ["student_phone", 30, "학생 연락처는"], ["parent_phone", 30, "학부모 연락처는"], ["memo", 2000, "메모는"]] as const) {
    const r = await W(T.adm, "studentSave", { name: "가상긴칸", center_id: so, [k]: "가".repeat(max + 1) });
    eq([r.status, String(r.json.error).startsWith(`${what} ${max.toLocaleString()}자까지입니다(지금 ${(max + 1).toLocaleString()}자)`)], [400, true], `${k} ${max + 1}자`);
  }
  eq((await sql`select count(*)::int as n from people.students where name = '가상긴칸'`)[0].n, 0, "거절된 학생은 만들지 않음");
  eq((await W(T.adm, "studentSave", { name: "가상긴칸", center_id: so, memo: "가".repeat(2000), school_name: "가".repeat(40) })).status, 200, "한도까지는 저장");
}});

// 검수 Fp8X 중간: 옛 자료에 이름 안쪽 빈칸이 두 칸인 학생 — 같은 학생 비교는 양쪽 모두 정리한 값으로, 이름을 건드리지 않은 고치기는 저장된 이름 그대로
Deno.test({ name: "이름 빈칸: 저장된 두 칸 이름도 같은 학생으로(한 명·여러 명) · 메모만 고치면 이름 그대로", ...opts, fn: async () => {
  const sd = C["weiz:송도"];
  const [o] = await sql`insert into people.students (workspace_id, name, center_id, school_name) values ('weiz', '가상  또', ${sd}, '가상중') returning id::text as id`;
  const n = async () => (await sql`select count(*)::int as n from people.students where workspace_id = 'weiz' and status = 'active' and regexp_replace(name, '[[:space:]]+', ' ', 'g') = '가상 또'`)[0].n;
  // (가) 한 칸·두 칸·앞뒤 빈칸 어느 쪽으로 넣어도 같은 학생
  for (const nm of ["가상 또", "가상  또", " 가상\t또 "]) {
    const r = await W(T.owner, "studentSave", { name: nm, center_id: sd, school_name: "가상중학교" });
    eq([r.status, r.json.error], [400, "같은 이름·번호·센터·학교의 학생이 이미 있습니다. 동명이인이면 동명 번호를 바꾸세요."], `한 명 만들기 '${nm}'`);
  }
  const b = await W(T.owner, "studentBulkSave", { rows: [{ key: "a", name: "가상 또", center_id: sd, school_name: "가상중" }, { key: "b", name: "가상  또", center_id: sd, school_name: "가상중" }] });
  eq((b.json.results as J[]).map((x) => [x.result, x.same?.id, x.next_no]), [["same", o.id, 1], ["same", o.id, 1]], "여러 명 등록도 같은 비교");
  eq(await n(), 1, "같은 학생이 둘 생기지 않음");
  // (나) 메모만 고친 저장: 이름은 저장된 두 칸 그대로, '이름' 변경 기록 없음. 화면이 한 칸으로 보낸 경우(정리하면 같음)도 그대로
  for (const nm of ["가상  또", "가상 또"]) {
    const g = (await W(T.owner, "studentGet", { id: o.id })).json.student;
    const r = await W(T.owner, "studentSave", { ...g, name: nm, memo: `메모 ${nm.length}` });
    eq(r.status, 200, JSON.stringify(r.json));
    eq((await sql`select name from people.students where id = ${o.id}`)[0].name, "가상  또", `메모만 고침('${nm}') → 이름 그대로`);
  }
  const lg = await sql`select detail from core.audit_log where action = '학생 변경' and detail->>'id' = ${o.id}`;
  eq([lg.length, lg.every((l) => !("이름" in (l.detail as J).changes))], [2, true], "변경 기록에 이름 없음(메모만)");
  // 이름을 정말 바꾸면 정리해서 저장
  const g = (await W(T.owner, "studentGet", { id: o.id })).json.student;
  eq((await W(T.owner, "studentSave", { ...g, name: "가상  또또" })).status, 200);
  eq((await sql`select name from people.students where id = ${o.id}`)[0].name, "가상 또또", "바꾼 이름은 정리해서");
}});

// 검수 Kw3R 낮음: DB 쪽 비교도 JS \s 와 같은 빈칸 글자(NBSP·전각 빈칸 등)를 지역 설정에 기대지 않고 직접 — 저장된 이름에 그런 빈칸이 있어도 같은 학생
Deno.test({ name: "이름 빈칸 글자: NBSP·전각 빈칸·BOM 등이 든 저장된 이름도 같은 학생 · 빈칸 글자 묶음 = JS \\s", ...opts, fn: async () => {
  const { NAME_SPACE } = await import("../../supabase/functions/api/areas/students/actions.ts");
  const set = new RegExp(`^[${NAME_SPACE}]$`);
  const diff: string[] = [];
  for (let c = 0; c <= 0xffff; c++) { const ch = String.fromCharCode(c); if (/^\s$/.test(ch) !== set.test(ch)) diff.push(c.toString(16)); }
  eq(diff, [], "JS \\s 와 같은 글자 묶음");
  const sd = C["weiz:송도"];
  for (const [k, sp] of [["nbsp", " "], ["ideo", "　"], ["bom", "﻿"], ["thin", " "], ["mix", "  　"]]) {
    const stored = `빈칸${k}${sp}또`;
    await sql`insert into people.students (workspace_id, name, center_id, school_name) values ('weiz', ${stored}, ${sd}, '가상중')`;
    for (const nm of [stored, `빈칸${k} 또`, ` 빈칸${k}${sp}${sp}또${sp}`]) {
      const r = await W(T.owner, "studentSave", { name: nm, center_id: sd, school_name: "가상중" });
      eq(r.status, 400, `${k}: '${JSON.stringify(nm)}' 는 같은 학생 → ${JSON.stringify(r.json)}`);
    }
    const b = await W(T.owner, "studentBulkSave", { rows: [{ key: "a", name: stored, center_id: sd, school_name: "가상중" }] });
    eq(b.json.results[0].result, "same", `${k}: 여러 명 등록도 같은 학생`);
  }
}});

Deno.test({ name: "학생 SV3: studentGet 수강 중 반(active_classes) · studentArchive 선택 빠짐(leave_classes) · 호환·타입 400", ...opts, fn: async () => {
  const sd = C["weiz:송도"];
  const s1 = (await W(T.owner, "studentSave", { name: "가상보관유지", center_id: sd })).json.id as string;
  const s2 = (await W(T.owner, "studentSave", { name: "가상보관정리", center_id: sd })).json.id as string;
  const courses = (await W(T.owner, "classMeta")).json.courses as J[];
  const open = courses.find((c) => c.name === "2028 영재학교반")!.id as number;
  eq((await W(T.owner, "classSetup", { kind: "class", course_id: open, name: "SV3반" })).status, 200);
  const clsId = ((await W(T.owner, "classMeta")).json.classes as J[]).find((k) => k.name === "SV3반")!.id as number;
  eq((await W(T.owner, "rosterAdd", { course_id: open, student_ids: [s1, s2] })).status, 200);
  for (const sid of [s1, s2]) {
    const r0 = ((await W(T.owner, "rosterList", { course_id: open })).json.rows as J[]).find((x) => x.student_id === sid)!;
    eq((await W(T.owner, "rosterSave", { course_id: open, student_id: sid, class_id: clsId, status: "active", ver: r0.ver })).status, 200);
  }
  // studentGet: 관리 권한(보관 창 안내용)과 원장은 active_classes 반환, 수업 권한 없는 일반 열람(vw)·입력(ed)은 빈 배열
  const gAdm = (await W(T.adm, "studentGet", { id: s2 })).json;
  eq(gAdm.active_classes, [{ course_id: open, course: "2028 영재학교반", course_active: true, class_id: clsId, class_name: "SV3반" }]);
  eq((await W(T.vw, "studentGet", { id: s2 })).json.active_classes, [], "수업 권한 없는 일반 열람은 빈 목록");
  eq((await W(T.ed, "studentGet", { id: s2 })).json.active_classes, [], "수업 권한 없는 입력 권한도 빈 목록");
  // leave_classes 잘못된 타입 400
  for (const bad of ["true", 1, 0, null, [], {}]) {
    const r = await W(T.adm, "studentArchive", { id: s1, archived: true, leave_classes: bad });
    eq(r.status, 400, `잘못된 leave_classes=${JSON.stringify(bad)}`);
  }
  // leave_classes 생략 · false 시 기존대로 반 등록 유지(하위 호환 100%)
  eq((await W(T.adm, "studentArchive", { id: s1, archived: true })).json, { ok: true });
  eq((await sql`select status from class.enrollments where course_id = ${open} and student_id = ${s1}`)[0].status, "active", "생략 시 수강 유지");
  eq((await W(T.adm, "studentArchive", { id: s1, archived: false })).status, 200);
  eq((await W(T.adm, "studentArchive", { id: s1, archived: true, leave_classes: false })).json, { ok: true });
  eq((await sql`select status from class.enrollments where course_id = ${open} and student_id = ${s1}`)[0].status, "active", "false 시 수강 유지");
  // leave_classes: true 시 left 전환 + ver 증가 + 수강 빼기/학생 보관 감사 로그 기록
  const verBefore = (await sql`select ver from class.enrollments where course_id = ${open} and student_id = ${s2}`)[0].ver as number;
  const ar = await W(T.adm, "studentArchive", { id: s2, archived: true, leave_classes: true });
  eq([ar.status, ar.json.ok, ar.json.left_classes], [200, true, 1]);
  const [enAfter] = await sql`select status, ver from class.enrollments where course_id = ${open} and student_id = ${s2}`;
  eq([enAfter.status, enAfter.ver], ["left", verBefore + 1], "left 전환 및 ver 증가");
  eq((await W(T.adm, "studentGet", { id: s2 })).json.active_classes, [], "정리 후 active_classes 비어 있음");
  const hist = (await W(T.owner, "studentGet", { id: s2 })).json.history as J[];
  ok(hist.some((h) => h.area === "class" && h.action === "수강 빼기" && h.detail?.course === "2028 영재학교반"), "수강 빼기 변경 기록 남음");
  const [arLog] = await sql`select detail from core.audit_log where workspace_id = 'weiz' and area = 'students' and action = '학생 보관' and detail->>'id' = ${s2} order by id desc limit 1`;
  eq(arLog.detail.left_classes, 1, "학생 보관 감사 로그에 left_classes 기록");
}});

Deno.test({ name: "휴회한 학생: 명단에서 뺄 때 반을 알려 주고 함께 빼면 그만둠 · 탭 한 줄 = 탭 내용 · 설정의 딸린 학생 수(그만둔 학생이 아님)", ...opts, fn: async () => {
  const s = (await W(T.owner, "studentSave", { name: "가상휴회보관", center_id: C[Object.keys(C).find((k) => k.startsWith("weiz:"))!] })).json.id as string, meta = (await W(T.owner, "classMeta")).json;
  const cid = (meta.courses as J[]).find((c) => c.name === "2028 영재학교반")!.id as number, cls = (meta.classes as J[]).find((k) => k.name === "SV3반")!.id as number;
  const kid = async () => ((await W(T.owner, "rosterList", { course_id: cid })).json.rows as J[]).find((x) => x.student_id === s)!;
  const used = async () => { const u = ((await W(T.owner, "classUsage", { course_id: cid })).json.usage as J[]).find((x) => x.id === cls)!; return [u.students, u.left]; };
  const [n0, l0] = await used();
  eq((await W(T.owner, "rosterAdd", { course_id: cid, student_ids: [s] })).status, 200);
  eq((await W(T.owner, "rosterSave", { course_id: cid, student_id: s, field: "class_id", value: cls })).status, 200);
  const p = await W(T.owner, "classPause", { course_id: cid, student_id: s, paused: true, from_ver: (await kid()).ver }); eq([p.status, (await kid()).status], [200, "paused"], JSON.stringify(p.json));
  eq(await used(), [n0 + 1, l0], "휴회는 학생 칸에, 그만둔 학생 칸이 아님");
  const g = (await W(T.owner, "studentGet", { id: s })).json;
  eq(g.active_classes, [{ course_id: cid, course: "2028 영재학교반", course_active: true, class_id: cls, class_name: "SV3반", paused: true }]);
  eq([g.summary.class.n, g.summary.class.now], [1, "2028 영재학교반 · SV3반 · 휴회"], "탭 한 줄의 지금 반(다니는 과정이 없으면 휴회를 붙임)");
  await sql`insert into class.courses (workspace_id, name, sort) values ('weiz', '2027 다니는반', 99)`; const c2 = (await sql`select id::int as id from class.courses where name = '2027 다니는반'`)[0].id; eq((await W(T.owner, "rosterAdd", { course_id: c2, student_ids: [s] })).status, 200);
  eq((await W(T.owner, "studentGet", { id: s })).json.summary.class.now, "2027 다니는반", "다니는 과정이 있으면 그 과정(휴회를 붙이지 않음)"); await sql`delete from class.change_log where course_id = ${c2}`; await sql`delete from class.enrollments where course_id = ${c2}`; await sql`delete from class.courses where id = ${c2}`;
  // 성적만 보는 분: 탭 한 줄의 수 = 탭의 줄 수
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_weekly'`;
  await login("pausev@test.kr"); eq((await call({ action: "userSave", token: T.owner, email: "pausev@test.kr", status: "approved", memberships: ["students", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "viewer" })) })).status, 200);
  const v = await login("pausev@test.kr"); eq([(await W(v, "studentGet", { id: s })).json.summary.class.n, (await W(v, "studentClass", { id: s })).json.courses.length], [1, 1]);
  const ar = await W(T.adm, "studentArchive", { id: s, archived: true, leave_classes: true }); eq([ar.status, ar.json.left_classes, (await kid()).status], [200, 1, "left"]);
  eq(await used(), [n0, l0 + 1]);
  const h = ((await W(T.owner, "studentGet", { id: s })).json.history as J[]).find((x) => x.action === "수강 빼기")!; eq(h.detail.changes["수강 상태"], ["휴회", "그만둠"]);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
