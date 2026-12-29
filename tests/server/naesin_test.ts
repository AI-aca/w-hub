// 5-A 서버 시험: 성적 › 내신 뼈대 — 영역 꺼짐(원장만), 권한(보기·입력·관리), 센터 범위, 다른 작업공간, 과거 자료용 센터,
// 과목 저장 규칙(이름·형식 고정·기록 있으면 못 지움·사용 중 1개 이상), 시험 만들기(같은 단위는 하나), 열기(id·단위),
// DB 규칙(0014: 점수 0~100 소수 한 자리·상태·학교는 시험 센터의 학교·학년의 학교급·기록 있는 학교 삭제 금지·내신 시험 센터),
// 내신 구분(학생 탭), 새 표 RLS·공개 키 권한 0, migration 0014 다시 실행.
// 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8091);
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
const Y = (token: string, action: string, b: J = {}) => call({ action, token, ws: "yonsei", ...b });
const T: Record<string, string> = {};
const C: Record<string, number> = {};
const SC: Record<string, number> = {};
const S: Record<string, string> = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const unit = (center: string, x: J = {}) => ({ center_id: C[center], school_year: year, semester: 1, period: "중간", subject: "수학", ...x });

Deno.test({ name: "준비: 계정(열람·입력·관리·소라만 관리·분석만 열람·학생만·작업공간 B 관리), 과목·학교·학생", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const [p] = await sql`insert into org.centers (workspace_id, name, kind) values ('weiz', '옛센터', 'past') returning id::int as id`;
  C["weiz:옛센터"] = p.id;
  const m = (area: string, role: string, ws = "weiz", cids: number[] | null = null) => ({ workspace_id: ws, area, role, center_ids: cids });
  const users: [string, J[]][] = [
    ["vw", [m("scores_naesin", "viewer")]], ["ed", [m("scores_naesin", "editor")]], ["adm", [m("scores_naesin", "admin")]],
    ["sadm", [m("scores_naesin", "admin", "weiz", [C["weiz:송도"]])]], ["ana", [m("analysis", "admin")]],
    ["stu", [m("students", "admin")]], ["yadm", [m("scores_naesin", "admin", "yonsei")]],
    // 검수 L-1: 두 영역의 센터 범위가 다른 계정
    ["mix1", [m("scores_naesin", "admin", "weiz", [C["weiz:송도"]]), m("analysis", "viewer")]],
    ["mix2", [m("scores_naesin", "viewer"), m("analysis", "viewer", "weiz", [C["weiz:송도"]])]],
  ];
  for (const [u, ms] of users) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`${u}@test.kr`);
  }
  for (const [c, n, l] of [["송도", "소라중", "중"], ["송도", "소라고", "고"], ["청라", "다래중", "중"]]) {
    const [s] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C["weiz:" + c]}, ${n}, ${l}) returning id::int as id`;
    SC[n] = s.id;
  }
  const [ys] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('yonsei', ${C["yonsei:세종"]}, '별빛중', '중') returning id::int as id`;
  SC.별빛중 = ys.id;
  for (const n of ["가", "나"]) S[n] = ok200(await W(T.owner, "studentSave", { name: n, center_id: C["weiz:송도"] })).id;
}});

Deno.test({ name: "영역이 꺼져 있으면(ready=false, 운영 지금 상태) 원장만 — 다른 계정은 area_closed", ...opts, fn: async () => {
  const [w] = await sql`select ready from core.workspace_areas where workspace_id = 'weiz' and area = 'scores_naesin'`;
  eq(w.ready, false, "0014 는 영역을 켜지 않음");
  const r = await W(T.adm, "naesinBoot");
  eq([r.status, r.json.code], [403, "area_closed"]);
  eq((await W(T.owner, "naesinBoot")).status, 200, "원장은 꺼진 영역도 씀");
  await sql`update core.workspace_areas set ready = true where area in ('scores_naesin', 'analysis')`;
}});

Deno.test({ name: "과목 저장: 관리만(분석 관리도 됨), 이름·형식 고정, 같은 이름 거절, 사용 중 1개 이상", ...opts, fn: async () => {
  const add = { center_id: C["weiz:송도"], name: "수학", layout: "basic", sort: 1 };
  eq((await W(T.vw, "naesinSubjectSave", add)).status, 403, "열람");
  eq((await W(T.ed, "naesinSubjectSave", add)).status, 403, "입력");
  eq((await W(T.stu, "naesinSubjectSave", add)).status, 403, "학생 영역만");
  eq((await W(T.sadm, "naesinSubjectSave", { ...add, center_id: C["weiz:청라"] })).status, 403, "소라 관리가 다래");
  const s = ok200(await W(T.sadm, "naesinSubjectSave", add)).subjects;
  eq(s.map((x: J) => [x.name, x.layout, x.active]), [["수학", "basic", true]]);
  eq((await W(T.adm, "naesinSubjectSave", add)).status, 409, "같은 이름");
  eq((await W(T.adm, "naesinSubjectSave", { center_id: C["weiz:송도"], name: "x", layout: "other" })).status, 400, "형식");
  ok200(await W(T.ana, "naesinSubjectSave", { center_id: C["weiz:송도"], name: "과학", layout: "basic", sort: 2 }));
  ok200(await W(T.adm, "naesinSubjectSave", { center_id: C["weiz:청라"], name: "수학", layout: "basic" }));
  eq((await W(T.adm, "naesinSubjectSave", { center_id: C["weiz:송도"], id: s[0].id, name: "수학2" })).status, 400, "이름 바꾸기");
  eq((await W(T.adm, "naesinSubjectSave", { center_id: C["weiz:송도"], id: s[0].id, layout: "english" })).status, 400, "형식 바꾸기");
  const sci = ok200(await W(T.adm, "naesinBoot")).subjects.find((x: J) => x.name === "과학" && x.center_id === C["weiz:송도"]);
  ok200(await W(T.adm, "naesinSubjectSave", { center_id: C["weiz:송도"], id: sci.id, active: false }));
  eq((await W(T.adm, "naesinSubjectSave", { center_id: C["weiz:송도"], id: s[0].id, active: false })).status, 400, "마지막 사용 중 과목 끄기");
  eq((await W(T.adm, "naesinSubjectSave", { center_id: C["weiz:옛센터"], name: "수학", layout: "basic" })).status, 400, "과거 자료용 센터");
  eq((await W(T.adm, "naesinSubjectSave", { center_id: C["yonsei:세종"], name: "영어", layout: "english" })).status, 404, "다른 작업공간 센터");
  ok200(await Y(T.yadm, "naesinSubjectSave", { center_id: C["yonsei:세종"], name: "영어", layout: "english" }));
}});

Deno.test({ name: "처음 화면 목록(naesinBoot): 센터 범위만, 다른 작업공간 권한 없으면 거절", ...opts, fn: async () => {
  const a = ok200(await W(T.adm, "naesinBoot"));
  eq(a.centers.map((c: J) => c.name).sort(), ["물빛(지역)", "산본", "송도", "청라", "달빛(지역)"].sort(), "지금 운영 센터만(과거 자료용 빠짐)");
  const s = ok200(await W(T.sadm, "naesinBoot"));
  eq(s.centers.map((c: J) => c.name), ["송도"]);
  eq(s.schools.map((x: J) => x.name).sort(), ["소라고", "소라중"]);
  ok(s.subjects.every((x: J) => x.center_id === C["weiz:송도"]));
  eq((await W(T.yadm, "naesinBoot")).status, 403, "작업공간 B 관리가 작업공간 A");
  eq((await Y(T.adm, "naesinBoot")).status, 403, "작업공간 A 관리가 작업공간 B");
  eq((await W(T.stu, "naesinBoot")).status, 403, "학생 영역만");
  eq(ok200(await W(T.ana, "naesinBoot", { area: "analysis" })).centers.length, 5, "분석 영역으로도 목록은 봄(분석 화면은 area: analysis)");
  eq((await W(T.ana, "naesinBoot")).status, 403, "분석만 있는 계정이 성적 범위(기본)를 부르면 거절");
  const y = ok200(await Y(T.yadm, "naesinBoot"));
  eq([y.centers.length, y.subjects.map((x: J) => x.name)], [1, ["영어"]], "작업공간 B는 센터 하나");
}});

Deno.test({ name: "시험 만들기·열기·목록: 입력부터 만들기, 같은 단위는 하나, 센터 범위·다른 작업공간·과거 센터·꺼진 과목 거절", ...opts, fn: async () => {
  eq((await W(T.vw, "naesinExamEnsure", unit("weiz:송도"))).status, 403, "열람은 만들기 못 함");
  eq((await W(T.ana, "naesinExamEnsure", unit("weiz:송도"))).status, 403, "분석 관리는 성적 영역 아님");
  const a = ok200(await W(T.ed, "naesinExamEnsure", unit("weiz:송도")));
  eq(a.created, true);
  const b = ok200(await W(T.adm, "naesinExamEnsure", unit("weiz:송도")));
  eq([b.id, b.created], [a.id, false], "같은 단위는 같은 시험");
  await race(["naesinExamEnsure"], { ok: 2, calls: [T.ed, T.adm].map((t) => () => W(t, "naesinExamEnsure", unit("weiz:송도", { period: "기말" }))),
    check: (two) => eq(two[0].json.id, two[1].json.id, "동시에 만들어도 하나") });
  eq((await W(T.ed, "naesinExamEnsure", unit("weiz:송도", { subject: "과학" }))).status, 400, "꺼진 과목");
  eq((await W(T.ed, "naesinExamEnsure", unit("weiz:송도", { subject: ["수학", "'", " or ", "1=1"].join("") }))).status, 400, "목록 밖 과목 글자");
  eq((await W(T.ed, "naesinExamEnsure", unit("weiz:송도", { semester: 3 }))).status, 400);
  eq((await W(T.ed, "naesinExamEnsure", unit("weiz:송도", { period: "기타" }))).status, 400);
  eq((await W(T.ed, "naesinExamEnsure", unit("weiz:옛센터"))).status, 400, "과거 자료용 센터");
  eq((await W(T.ed, "naesinExamEnsure", unit("yonsei:세종", { subject: "영어" }))).status, 404, "다른 작업공간 센터");
  eq((await W(T.sadm, "naesinExamEnsure", unit("weiz:청라"))).status, 403, "소라 관리가 다래");
  const c = ok200(await W(T.adm, "naesinExamEnsure", unit("weiz:청라")));
  // 열기
  const g = ok200(await W(T.vw, "naesinExamGet", { id: a.id }));
  eq([g.exam.title, g.rows], [`${year}학년도 1학기 중간고사 수학`, []]);
  eq(ok200(await W(T.vw, "naesinExamGet", unit("weiz:송도"))).exam.id, a.id, "단위로 열기");
  eq(ok200(await W(T.vw, "naesinExamGet", unit("weiz:송도", { semester: 2 }))).exam, null, "아직 없는 시험");
  eq((await W(T.sadm, "naesinExamGet", { id: c.id })).status, 403, "담당 센터 밖 시험 id");
  eq((await Y(T.yadm, "naesinExamGet", { id: a.id })).status, 404, "다른 작업공간 시험 id");
  eq((await W(T.stu, "naesinExamGet", { id: a.id })).status, 403);
  // 목록(응시 줄 수)
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status) values
    (${a.id}, ${S.가}, ${C["weiz:송도"]}, ${SC.소라중}, '중2', 95.5, '정상'), (${a.id}, ${S.나}, ${C["weiz:송도"]}, ${SC.소라고}, '고1', null, '미응시')`;
  const l = ok200(await W(T.vw, "naesinExamList", { center_id: C["weiz:송도"], school_year: year })).exams;
  eq(l.map((e: J) => [e.semester, e.period, e.subject, e.rows, e.scored]), [[1, "중간", "수학", 2, 1], [1, "기말", "수학", 0, 0]]);
  const rows = ok200(await W(T.vw, "naesinExamGet", { id: a.id })).rows;
  eq(rows.map((r: J) => [r.school_name, r.grade_at, r.name, r.score, r.status]), [["소라고", "고1", "나", null, "미응시"], ["소라중", "중2", "가", 95.5, "정상"]]);
  eq((await W(T.sadm, "naesinExamList", { center_id: C["weiz:청라"], school_year: year })).status, 403);
  eq(ok200(await W(T.vw, "naesinBoot")).years, [year]);
}});

Deno.test({ name: "DB 규칙(0014): 점수·상태·학교·학년·센터, 기록 있는 학교는 못 지움, 내신 구분", ...opts, fn: async () => {
  const [e] = await sql`select id from assess.assessments where kind = 'naesin' and center_id = ${C["weiz:송도"]} and period = '중간'`;
  const ins = (x: J) => sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, detail_subject)
    values (${e.id}, ${x.student ?? S.가}, ${x.center ?? C["weiz:송도"]}, ${x.school ?? SC.소라중}, ${x.grade ?? "중3"}, ${x.score ?? null}, ${x.status ?? "정상"}, ${x.detail ?? "a"})`;
  await rejects(ins({ score: 100.1 }), "100 초과");
  await rejects(ins({ score: 99.95 }), "소수 두 자리");
  await rejects(ins({ score: -1 }), "음수");
  await rejects(ins({ status: "결석" }), "상태 목록 밖");
  await rejects(ins({ school: SC.다래중 }), "다른 센터 학교");
  await rejects(ins({ center: C["weiz:청라"] }), "시험 센터와 다른 센터");
  await rejects(ins({ grade: "고2" }), "중학교에 고등 학년");
  await rejects(ins({ grade: "초6" }), "내신 학년 글자");
  await ins({ score: 100, detail: "b" });
  await rejects(ins({ score: 90, detail: "b" }), "같은 학교·학년·상세 과목·학생 두 줄");
  await rejects(sql`delete from org.schools where id = ${SC.소라중}`, "기록 있는 학교 삭제");
  await rejects(sql`insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject) values ('weiz', 'naesin', 2026, ${C["weiz:옛센터"]}, 1, '중간', '수학')`, "과거 자료용 센터 시험");
  await rejects(sql`insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject) values ('weiz', 'naesin', 2026, ${C["yonsei:세종"]}, 1, '중간', '영어')`, "다른 작업공간 센터 시험");
  await rejects(sql`insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject) values ('weiz', 'naesin', ${year}, ${C["weiz:송도"]}, 1, '중간', '수학')`, "같은 단위 두 시험");
  await rejects(sql`insert into assess.assessments (workspace_id, kind, school_year) values ('weiz', 'naesin', 2026)`, "센터·학기·시험·과목 없는 내신 시험");
  // 내신 구분: 지금 학년도 내신 줄이 있는 명부 학생. 삭제 표시 줄 빼기는 5-B(삭제가 생기는 묶음)에서 — 5-A 구분 계산은 0014 칸을 읽지 않는다(검수 M-1)
  eq(ok200(await W(T.owner, "studentList")).counts.naesin, 2);
  eq(ok200(await W(T.owner, "studentList", { track: "naesin" })).rows.map((r: J) => r.name).sort(), ["가", "나"]);
}});

Deno.test({ name: "검수 L-1·L-2·L-6: 처음 목록은 요청한 영역의 센터 범위, 숫자 아닌 과목 번호 400, 쓰지 않는 센터 거절", ...opts, fn: async () => {
  const names = (r: J) => r.centers.map((c: J) => c.name).sort();
  eq(names(ok200(await W(T.mix1, "naesinBoot", { area: "scores_naesin" }))), ["송도"], "성적[소라] + 분석(전체) → 성적 화면은 소라");
  eq(names(ok200(await W(T.mix1, "naesinBoot", { area: "analysis" }))).length, 5, "같은 계정 분석 화면은 다섯 곳");
  eq(names(ok200(await W(T.mix1, "naesinBoot"))), ["송도"], "영역을 안 보내면 성적(scores_naesin)");
  eq(names(ok200(await W(T.mix2, "naesinBoot", { area: "analysis" }))), ["송도"], "성적(전체) + 분석[소라] → 분석 화면은 소라");
  eq(names(ok200(await W(T.mix2, "naesinBoot", { area: "scores_naesin" }))).length, 5);
  eq((await W(T.mix1, "naesinBoot", { area: "students" })).status, 400, "다른 영역 이름");
  eq((await W(T.ed, "naesinBoot", { area: "analysis" })).status, 403, "분석 권한 없는 계정이 분석 범위");
  for (const id of ["abc", [1, 2], true, 1.5, -1, ["'", ";", "--"].join("")]) {
    eq((await W(T.adm, "naesinSubjectSave", { center_id: C["weiz:송도"], id, active: true })).status, 400, `과목 번호 ${JSON.stringify(id)}`);
  }
  for (const id of ["abc", [1], true]) eq((await W(T.vw, "naesinExamGet", { id })).status, 400, `시험 번호 ${JSON.stringify(id)}`);
  eq((await W(T.adm, "naesinExamList", { center_id: [C["weiz:송도"]], school_year: year })).status, 400, "센터 번호 배열");
  // L-6: 쓰지 않는(active=false) 센터는 목록에서도, 하나 검사에서도 빠진다
  const hg = C["weiz:달빛(지역)"];
  ok200(await W(T.adm, "naesinSubjectSave", { center_id: hg, name: "수학", layout: "basic" }));
  await sql`update org.centers set active = false where id = ${hg}`;
  eq(ok200(await W(T.adm, "naesinBoot")).centers.some((c: J) => c.id === hg), false);
  eq((await W(T.ed, "naesinExamEnsure", unit("weiz:달빛(지역)"))).status, 400, "쓰지 않는 센터에 시험 만들기");
  eq((await W(T.vw, "naesinExamList", { center_id: hg, school_year: year })).status, 400);
  await sql`update org.centers set active = true where id = ${hg}`;
}});

Deno.test({ name: "검수 L-4·L-5: 문항 분석 표의 작업공간 맞춤(DB), 옛 입력자 글자 두 칸", ...opts, fn: async () => {
  await rejects(sql`insert into exam_analysis.subjects (workspace_id, center_id, name, layout) values ('yonsei', ${C["weiz:송도"]}, '수학', 'basic')`, /다른 작업공간의 센터/);
  await rejects(sql`insert into exam_analysis.subjects (workspace_id, center_id, name, layout) values ('weiz', ${C["yonsei:세종"]}, '영어', 'english')`, /다른 작업공간의 센터/);
  const paper = (ws: string, school: number) => sql`insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period)
    values (${ws}, ${school}, 2026, '수학', 2, 1, '중간') returning id`;
  await rejects(paper("weiz", SC.별빛중), /다른 작업공간의 학교/);
  await rejects(paper("yonsei", SC.소라중), /다른 작업공간의 학교/);
  const [p] = await paper("weiz", SC.소라중);
  await rejects(sql`update exam_analysis.papers set workspace_id = 'yonsei' where id = ${p.id}`, /다른 작업공간의 학교/);
  await rejects(sql`insert into exam_analysis.paper_backups (workspace_id, school_id, school_year, subject, grade, semester, period, data)
    values ('yonsei', ${SC.소라중}, 2026, '수학', 2, 1, '중간', '{}')`, /다른 작업공간의 학교/);
  await sql`insert into exam_analysis.paper_backups (workspace_id, school_id, school_year, subject, grade, semester, period, data)
    values ('weiz', ${SC.소라중}, 2026, '수학', 2, 1, '중간', '{}')`;
  await rejects(sql`update org.schools set workspace_id = 'yonsei', center_id = null where id = ${SC.소라중}`, /작업공간을 바꿀 수 없습니다/);
  const [ns] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${C["weiz:청라"]}, '기록없는중', '중') returning id`;
  await sql`update org.schools set workspace_id = 'yonsei', center_id = null where id = ${ns.id}`; // 기록 없는 학교는 그대로 바꿀 수 있음
  await sql`delete from exam_analysis.paper_backups`; await sql`delete from exam_analysis.papers`;
  const cols = await sql`select column_name from information_schema.columns where table_schema = 'assess' and table_name = 'attempts' and column_name like 'legacy%' order by 1`;
  eq(cols.map((c) => c.column_name), ["legacy_created_by", "legacy_ref", "legacy_row", "legacy_updated_by"]); // legacy_row = 0031(온라인 진단 응시 줄의 원본 시트 줄)
}});

Deno.test({ name: "새 표 RLS·공개 키 권한 0, migration 0014 다시 실행해도 자료·영역 켜기 그대로", ...opts, fn: async () => {
  const t = await sql`select c.relname as t, c.relrowsecurity as rls,
                        has_table_privilege('anon', c.oid, 'select,insert,update,delete') as anon,
                        has_table_privilege('authenticated', c.oid, 'select,insert,update,delete') as auth
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname = 'exam_analysis' order by 1`;
  // paper_log = 0019(문항 입력 바뀐 내역), ai_files·ai_pages·ai_runs = 0033(시험지 AI 분석), ai_page_edits·ai_settings·unit_notes = 0037, question_note_moves = 0054 도 같은 규칙
  eq(t.map((r) => [r.t, r.rls, r.anon, r.auth]),
    ["ai_files", "ai_page_edits", "ai_pages", "ai_runs", "ai_settings", "codes", "paper_backups", "paper_log", "paper_questions", "papers", "question_note_moves", "subjects", "unit_notes"].map((x) => [x, true, false, false]));
  const [sp] = await sql`select has_schema_privilege('anon', 'exam_analysis', 'usage') as a`;
  eq(sp.a, false);
  const count = async () => (await sql`select (select count(*) from assess.attempts)::int as a, (select count(*) from assess.assessments)::int as e, (select count(*) from exam_analysis.subjects)::int as s`)[0];
  const before = await count();
  await sql.file(new URL("../../supabase/migrations/0014_naesin_base.sql", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  eq(await count(), before);
  const [w] = await sql`select ready from core.workspace_areas where workspace_id = 'weiz' and area = 'scores_naesin'`;
  eq(w.ready, true, "다시 실행해도 영역 켜기는 그대로(위에서 켠 값)");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
