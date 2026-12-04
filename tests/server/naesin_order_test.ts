// 5-A 검수 M-1·5-B: 배포 순서가 어긋나도(0014 가 없는 DB + 새 서버 함수) 지금 쓰는 화면이 그대로 도는지.
//   DB 를 0001~0013 만으로 다시 만들고(0014 칸·표 없음), 새 서버 코드로 와이즈만 학생 탭(목록·구분 건수·상세·영재학교·과학고 등록),
//   실전특강 수강, 모의고사(시험 만들기·열기·응시자 고르기 mockStudents·응시자 넣기), 관리 › 학교 저장(5-B 내신 줄 검사), 로그인 뒤 me 를 부른다. 모두 200 이어야 한다.
//   5-B: 서버가 0014 칸(삭제 표시)을 읽는 곳은 칸이 있을 때만 읽는다 — 같은 서버가 돌던 중 0014 를 실행하면 다음 요청부터 삭제 줄을 뺀다.
//   내신 액션은 0014 가 없으면 동작하지 않지만 영역이 꺼져 있어(ready=false) 원장 말고는 부를 수 없고 화면에도 없다 — 그것도 확인.
// 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다. 끝나면 0014 까지 다시 적용해 둔다.
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

const JWKS_PORT = Number(Deno.env.get("WHUB_TEST_JWKS_PORT") ?? 8090);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
const MIG = new URL("../../supabase/migrations/", import.meta.url);
const migs = [...Deno.readDirSync(MIG)].map((d) => d.name).filter((n) => n.endsWith(".sql")).sort();
const path = (n: string) => new URL(n, MIG).pathname.replace(/^\/([A-Za-z]:)/, "$1");

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
let handle: (r: Request) => Promise<Response>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const opts = { sanitizeOps: false, sanitizeResources: false };
const ok200 = (r: { status: number; json: J }, m = "") => { eq(r.status, 200, m + " " + JSON.stringify(r.json)); return r.json; };

Deno.test({ name: "DB 를 0014 없이(0001~0013) 다시 만듦", ...opts, fn: async () => {
  await sql.unsafe("drop schema if exists exam_analysis, assess, calendar, class, people, org, core cascade").simple();
  for (const n of migs.filter((x) => x < "0014")) await sql.file(path(n));
  const [c] = await sql`select count(*)::int as n from information_schema.columns where table_schema = 'assess' and table_name = 'attempts' and column_name = 'deleted_at'`;
  eq(c.n, 0, "0014 칸이 없어야 함");
  const [s] = await sql`select count(*)::int as n from information_schema.schemata where schema_name = 'exam_analysis'`;
  eq(s.n, 0);
  handle = (await import("../../supabase/functions/api/handler.ts")).handle;
}});

Deno.test({ name: "새 서버 + 0014 없는 DB: 학생 탭·실전특강·모의고사(응시자 고르기 포함)가 지금처럼 동작", ...opts, fn: async () => {
  const tk = (await call({ action: "login", credential: await googleToken({ email: "owner@test.kr", name: "원장" }) })).json.token as string;
  const W = (action: string, b: J = {}) => call({ action, token: tk, ws: "weiz", ...b });
  const me = ok200(await call({ action: "me", token: tk }), "me");
  const C = Object.fromEntries((me.centers as J[]).map((c) => [`${c.workspace_id}:${c.name}`, c.id]));
  const S: Record<string, string> = {};
  for (const n of ["가", "나", "다"]) S[n] = ok200(await W("studentSave", { name: n, center_id: C["weiz:송도"] }), "studentSave").id;
  ok200(await W("studentTrackSave", { student_id: S.가, school_year: 2028 }), "studentTrackSave");
  ok200(await W("classSetup", { kind: "course", name: "2028 영재학교반" }), "classSetup");
  const course = (ok200(await W("classMeta"), "classMeta").courses as J[])[0].id;
  ok200(await W("rosterAdd", { course_id: course, student_ids: [S.나] }), "rosterAdd");
  // 학생 탭: 목록·구분 건수·구분 거르기·상세
  const l = ok200(await W("studentList"), "studentList");
  eq(l.counts, { sci: 1, special: 1, naesin: 0, none: 1, left: 0, all: 3 });
  eq((l.rows as J[]).map((r) => r.enrolled), [true, true, true], "0015 가 없으면 모두 수강 중");
  eq((await W("studentEnroll", { ids: [S.가], enrolled: false })).status, 503, "0015 가 없으면 수강 바꾸기는 준비 안 됨 안내");
  eq(ok200(await W("studentList", { track: "naesin" })).rows, []);
  eq(ok200(await W("studentGet", { id: S.가 }), "studentGet").tracks.list, ["sci"]);
  // 모의고사: 만들기·열기·응시자 고르기·넣기
  const ex = ok200(await W("mockCreate", { school_year: 2028, round: 1, title: "순서 시험" }), "mockCreate").id;
  const cand = ok200(await W("mockStudents", { id: ex }), "mockStudents").rows as J[];
  eq(cand.map((r) => r.name).sort(), ["가", "나"], "기본 목록 = 영재학교·과학고 ∪ 실전특강");
  ok200(await W("mockTakerAdd", { id: ex, student_ids: [S.가] }), "mockTakerAdd");
  ok200(await W("mockGet", { id: ex }), "mockGet");
  ok200(await W("mockList"), "mockList");
  // 관리 › 학교 저장(5-B 에서 내신 줄 검사가 붙음 — 0014 가 없으면 묻지 않고 지금처럼)
  ok200(await W("schoolSave", { name: "순서중", level: "중", center_id: C["weiz:송도"], sort: 0, active: true }), "schoolSave 새 학교");
  const sch = (ok200(await W("orgList"), "orgList").schools as J[]).find((x) => x.name === "순서중")!;
  ok200(await W("schoolSave", { id: sch.id, name: "순서중", level: "중", center_id: C["weiz:청라"], sort: 0, active: true }), "schoolSave 센터 바꾸기");
  // 연세국제 학생 탭도 그대로
  ok200(await call({ action: "studentList", token: tk, ws: "yonsei" }), "yonsei studentList");
}});

Deno.test({ name: "새 서버 + 0014 없는 DB: 내신 액션은 영역이 꺼져 있어 원장 아닌 계정은 부를 수 없음", ...opts, fn: async () => {
  const otk = (await call({ action: "login", credential: await googleToken({ email: "owner@test.kr", name: "원장" }) })).json.token as string;
  await call({ action: "login", credential: await googleToken({ email: "adm@test.kr", name: "관리" }) });
  ok200(await call({ action: "userSave", token: otk, email: "adm@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_naesin", role: "admin" }] }));
  const tk = (await call({ action: "login", credential: await googleToken({ email: "adm@test.kr", name: "관리" }) })).json.token as string;
  const r = await call({ action: "naesinBoot", token: tk, ws: "weiz" });
  eq([r.status, r.json.code], [403, "area_closed"]);
}});

Deno.test({ name: "같은 서버가 돌던 중 0014 를 실행하면 다음 요청부터 학생 탭 내신 구분이 삭제 줄을 뺌(5-B)", ...opts, fn: async () => {
  for (const n of migs.filter((x) => x >= "0014")) await sql.file(path(n));
  const tk = (await call({ action: "login", credential: await googleToken({ email: "owner@test.kr", name: "원장" }) })).json.token as string;
  const W = (action: string, b: J = {}) => call({ action, token: tk, ws: "weiz", ...b });
  const me = ok200(await call({ action: "me", token: tk }), "me");
  const cid = (me.centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === "송도")!.id;
  const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
  const [sc] = await sql`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cid}, '순서2중', '중') returning id`;
  const [st] = await sql`select id from people.students where name = '다'`;
  const [ex] = await sql`insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject) values ('weiz', 'naesin', ${year}, ${cid}, 1, '중간', '수학') returning id`;
  const [a] = await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, deleted_at) values (${ex.id}, ${st.id}, ${cid}, ${sc.id}, '중1', now()) returning id`;
  eq(ok200(await W("studentList"), "studentList").counts.naesin, 0, "삭제 표시 줄만 있으면 내신 아님");
  await sql`update assess.attempts set deleted_at = null where id = ${a.id}`;
  eq(ok200(await W("studentList"), "studentList").counts.naesin, 1);
}});

Deno.test({ name: "정리", ...opts, fn: async () => {
  await sql.end(); await jwks.shutdown();
}});
