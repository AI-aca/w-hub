// 5-C 서버 시험: 성적 › 내신 결과 원자료 naesinQuery(원본 resultQuery S-35) — 한 센터·과목(·학년도)의 삭제 안 된 줄, 회차 순서,
// 명부 밖 보존용 줄(옛 이름 글자·번호·학교 이름 글자), 권한(열람·영역 꺼짐·영역 없음·센터 범위·다른 작업공간·과거 자료용 센터·틀린 값),
// 받은 줄로 계산 파일(statsView·schoolTrend·personView)이 내는 값. 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { personKey, personView, type QRow, schoolTrend, statsView } from "../../supabase/functions/api/lib/naesin_calc.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8094);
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
const T: Record<string, string> = {}, C: Record<string, number> = {}, SC: Record<string, number> = {}, S: Record<string, string> = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const Q = (t: string, b: J) => W(t, "naesinQuery", b);

Deno.test({ name: "준비: 영역 켜기·계정(열람·소라만 열람·영역 없음)·과목·학교·학생·시험 여럿·줄(삭제 줄·명부 밖 줄 포함)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  await sql`update core.workspace_areas set ready = true where area in ('scores_naesin', 'analysis')`;
  const m = (area: string, role: string, ws = "weiz", cids: number[] | null = null) => ({ workspace_id: ws, area, role, center_ids: cids });
  for (const [u, ms] of [["vw", [m("scores_naesin", "viewer")]], ["svw", [m("scores_naesin", "viewer", "weiz", [C["weiz:송도"]])]], ["no", [m("students", "viewer")]],
    ["yvw", [m("scores_naesin", "viewer", "yonsei")]]] as [string, J[]][]) {
    await login(`r${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `r${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`r${u}@test.kr`);
  }
  for (const [c, n] of [["송도", "수학"], ["송도", "과학"], ["청라", "수학"]]) ok200(await W(T.owner, "naesinSubjectSave", { center_id: C["weiz:" + c], name: n, layout: "basic" }));
  ok200(await W(T.owner, "naesinSubjectSave", { center_id: C["yonsei:세종"], name: "영어", layout: "english" }, "yonsei"));
  for (const [c, n, l] of [["송도", "소라중", "중"], ["송도", "가람중", "중"], ["송도", "소라고", "고"], ["청라", "다래중", "중"]]) {
    const [s] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${C["weiz:" + c]}, ${n}, ${l}, ${n === "가람중" ? 2 : 1}) returning id::int as id`;
    SC[n] = s.id;
  }
  for (const n of ["결과가", "결과나", "결과다"]) S[n] = ok200(await W(T.owner, "studentSave", { name: n, center_id: C["weiz:송도"] })).id;
  const ex = async (c: string, y: number, sem: number, per: string, subj = "수학") =>
    ok200(await W(T.owner, "naesinExamEnsure", { center_id: C["weiz:" + c], school_year: y, semester: sem, period: per, subject: subj })).id as number;
  const e1 = await ex("송도", year - 1, 2, "기말"), e2 = await ex("송도", year, 1, "기말"), e3 = await ex("송도", year, 1, "중간"), e4 = await ex("송도", year, 1, "중간", "과학"), e5 = await ex("청라", year, 1, "중간");
  const cid = C["weiz:송도"];
  // 결과가: 작년 중2 → 올해 중3(같은 학교) · 결과나: 올해 중3, 기말 줄은 지움 · 결과다: 소라고 고1 · 명부 밖 보존용 줄(옛 이름 글자·번호)
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name) values
    (${e1}, ${S.결과가}, ${cid}, ${SC.소라중}, '중2', 80, '정상', '담당A'),
    (${e3}, ${S.결과가}, ${cid}, ${SC.소라중}, '중3', 90, '정상', '담당A'),
    (${e2}, ${S.결과가}, ${cid}, ${SC.소라중}, '중3', 100, '', '담당A'),
    (${e3}, ${S.결과나}, ${cid}, ${SC.소라중}, '중3', 70, '정상', ''),
    (${e2}, ${S.결과나}, ${cid}, ${SC.소라중}, '중3', 99, '정상', ''),
    (${e3}, ${S.결과다}, ${cid}, ${SC.소라고}, '고1', 95.5, '특강신청', '담당B'),
    (${e4}, ${S.결과가}, ${cid}, ${SC.소라중}, '중3', 10, '정상', '')`;
  await sql`insert into assess.attempts (assessment_id, taker_name, taker_no, school_name_at, center_id, school_id, grade_at, score, status, source) values
    (${e3}, '보존', 2, '옛가람중', ${cid}, ${SC.가람중}, '중1', 60, '정상', 'legacy')`;
  await sql`update assess.attempts set deleted_at = now(), deleted_by = 'owner@test.kr' where assessment_id = ${e2} and student_id = ${S.결과나}`;
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status) values (${e5}, ${S.결과가}, ${C["weiz:청라"]}, ${SC.다래중}, '중3', 50, '정상')`;
}});

Deno.test({ name: "원자료: 그 센터·과목의 삭제 안 된 줄만, 회차 순서(학년도 → 학기 → 중간 → 기말) → 학교 순서(sort → 이름), 명부 밖 줄은 옛 이름 글자·번호, 학년도를 주면 그 해만", ...opts, fn: async () => {
  const all = ok200(await Q(T.vw, { center_id: C["weiz:송도"], subject: "수학" })).rows as QRow[];
  eq(all.map((r) => [r.school_year, r.semester, r.period, r.school_name, r.grade, r.name, r.name_no, r.score]), [
    [year - 1, 2, "기말", "소라중", 2, "결과가", 0, 80],
    [year, 1, "중간", "소라고", 1, "결과다", 0, 95.5], [year, 1, "중간", "소라중", 3, "결과가", 0, 90], [year, 1, "중간", "소라중", 3, "결과나", 0, 70], [year, 1, "중간", "가람중", 1, "보존", 2, 60],
    [year, 1, "기말", "소라중", 3, "결과가", 0, 100],
  ]);
  eq(Object.keys(all[0]).sort(), ["achievement", "detail_subject", "grade", "level", "memo", "name", "name_no", "period", "rank_grade", "school_id", "school_name", "school_year", "score", "semester", "status", "student_id", "tag", "teacher_name"].sort());
  const keep = all.find((r) => r.name === "보존")!;
  eq([keep.student_id, keep.level, keep.school_id], [null, "중", SC.가람중]);
  const y = ok200(await Q(T.vw, { center_id: C["weiz:송도"], subject: "수학", school_year: year })).rows as QRow[];
  eq(y.length, 5);
  eq((ok200(await Q(T.vw, { center_id: C["weiz:송도"], subject: "수학", school_year: year - 1 })).rows as QRow[]).length, 1);
  eq((ok200(await Q(T.vw, { center_id: C["weiz:송도"], subject: "과학" })).rows as QRow[]).map((r) => r.score), [10]);
  // 계산 파일로: 올해 1학기 중간 통계(특강신청은 응시에서 뺌) · 학교별 추이 · 한 학생 추이(작년 중2 → 올해 중3)
  const v = statsView(y, { sem: 1, period: "중간", school: 0, grade: 0, level: "" });
  eq(v.kpi[0], ["3", "응시 인원 (입력 4명)"]);
  eq(v.kpi[1], ["73.3", "평균"]);
  eq(v.byTeacher, [["(미입력)", "2", "65", "0", "0", "0%"], ["담당A", "1", "90", "0", "1", "100%"], ["담당B", "0", "-", "0", "0", "-"]]);
  const t = schoolTrend(all, { school: SC.소라중, schoolName: "소라중", grade: 0, level: "" });
  eq(t.table.map((r) => r.slice(0, 3)), [[`${year - 1}학년도 2학기 기말고사`, "1", "80"], [`${year}학년도 1학기 중간고사`, "2", "80"], [`${year}학년도 1학기 기말고사`, "1", "100"]]);
  const pv = personView(all, personKey(all[0]));
  eq(pv.score, [80, 90, 100]);
}});

Deno.test({ name: "권한: 열람 이상·영역 켜짐·센터 범위·같은 작업공간 지금 운영 센터만, 틀린 값은 400", ...opts, fn: async () => {
  eq((await Q(T.svw, { center_id: C["weiz:송도"], subject: "수학" })).status, 200);
  eq((await Q(T.svw, { center_id: C["weiz:청라"], subject: "수학" })).json.code, "forbidden");
  eq((await Q(T.no, { center_id: C["weiz:송도"], subject: "수학" })).status, 403);
  eq((await Q(T.vw, { center_id: C["yonsei:세종"], subject: "영어" })).status, 404, "다른 작업공간 센터");
  eq((await W(T.yvw, "naesinQuery", { center_id: C["yonsei:세종"], subject: "영어" }, "yonsei")).status, 200, "작업공간 B는 작업공간 B에서");
  eq((await W(T.yvw, "naesinQuery", { center_id: C["weiz:송도"], subject: "수학" }, "yonsei")).status, 404);
  eq((await Q(T.vw, { center_id: C["weiz:송도"], subject: "영어" })).status, 400, "이 센터의 과목이 아님");
  for (const bad of ["1 or 1=1", [C["weiz:송도"]], true, 1.5]) eq((await Q(T.vw, { center_id: bad, subject: "수학" })).status, 400, `센터 ${JSON.stringify(bad)}`);
  eq((await Q(T.vw, { center_id: C["weiz:송도"], subject: "수학", school_year: "2026; drop" })).status, 400);
  const [past] = await sql`select id::int as id from org.centers where workspace_id = 'weiz' and kind <> 'current' limit 1`;
  if (past) eq((await Q(T.owner, { center_id: past.id, subject: "수학" })).status, 400, "과거 자료용 센터");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'scores_naesin'`;
  eq((await Q(T.vw, { center_id: C["weiz:송도"], subject: "수학" })).status, 403, "영역 꺼짐(운영 지금 상태)");
  eq((await Q(T.owner, { center_id: C["weiz:송도"], subject: "수학" })).status, 200, "원장은 꺼진 영역도 시험할 수 있음");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_naesin'`;
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
