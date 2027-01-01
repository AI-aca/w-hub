// 작업공간 A 모의면접 일정 — 영재학교·과학고 탭(항목 170 3단계, 항목 170 짜임 문서 3·4절, DB 0041 mock_interview_days.kind) 서버 시험.
// 로컬 Postgres, db_reset 후. 가상 학생 넷: 영재(영재학교만) · 둘다 · 과고(과학고만) · 미정(둘 다 없음 — 두 탭 모두 '학교 미정').
// 탭 학생 · 날짜 구분 · 탭 밖 학생 거절 · 차수 자동과 확인 필요는 같은 구분끼리 · 실제 면접일 대조 학교 = 탭 학교 · 구분 바꾸기 거절 · 권한 · 작업공간 B 는 구분 하나.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8096);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const api = await import("../../supabase/functions/api/handler.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await api.handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string, name = email) => (await call({ action: "login", credential: await googleToken({ email, name }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {}, S: Record<string, string> = {}, K: Record<string, number> = {};
const YR = 2029;
const DAY = { school_year: YR, category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가상면접관"] };
const get = async (kind?: string) => ok200(await W(T.ed, "admMockGet", { school_year: YR, ...(kind == null ? {} : { kind }) }));
const names = (g: J) => (g.students as J[]).map((s) => `${s.name}${s.undecided ? "(미정)" : ""}:${s.target_school}`).sort();
const put = (day: number, time: string, sid: string) => W(T.ed, "admMockSlotSave", { day_id: day, slot_time: time, interviewer: "가상면접관", student_id: sid });

Deno.test({ name: "준비: 입시 영역(시험 DB 만) · 입력·열람 계정 · 가상 학생 넷(영재·둘다·과고·미정) + 다른 학년도 하나", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  await sql`update core.workspace_areas set ready = true where area = 'admission'`;
  const centers = ((await call({ action: "me", token: T.owner })).json.centers as J[]).filter((c) => c.workspace_id === "weiz");
  for (const [u, role] of [["ged", "editor"], ["gvw", "viewer"]] as [string, string][]) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role, center_ids: null }] }));
    T[u.slice(1)] = await login(`${u}@test.kr`);
  }
  for (const [k, yr] of [["영재", YR], ["둘다", YR], ["과고", YR], ["미정", YR], ["딴해", YR + 1]] as [string, number][]) {
    S[k] = ok200(await W(T.owner, "studentSave", { name: `가상면접${k}`, center_id: centers[0].id, school_name: "가상중학교" })).id;
    ok200(await W(T.owner, "studentTrackSave", { student_id: S[k], school_year: yr }));
    K[k] = (await sql`select id::int as id from people.student_tracks where student_id = ${S[k]} and track = 'sci'`)[0].id;
  }
  await sql`insert into admission.profiles (track_id, gifted_school) values (${K["영재"]}, '가상영재고'), (${K["둘다"]}, '가상영재고'), (${K["과고"]}, '')
            on conflict (track_id) do update set gifted_school = excluded.gifted_school`;
  await sql`insert into admission.targets (track_id, school_name) values (${K["둘다"]}, '가상과고'), (${K["과고"]}, '가상과고'), (${K["딴해"]}, '가상과고')`;
  eq((await sql`select count(*)::int as n from admission.mock_interview_days where kind <> ''`)[0].n, 0, "0041: 기존 줄은 기본값 ''");
}});

Deno.test({ name: "탭 학생: 영재학교 탭 = 영재학교 지원 + 미정, 과학고 탭 = 과학고 지원 + 미정, 탭 학교가 실제 면접일 대조 학교 · 구분 값 검사", ...opts, fn: async () => {
  const g = await get("gifted");
  eq([g.kind, names(g)], ["gifted", ["가상면접둘다:가상영재고", "가상면접미정(미정):", "가상면접영재:가상영재고"]]);
  eq(g.school_names, ["가상영재고"]);
  const s = await get("sci");
  eq([s.kind, names(s)], ["", ["가상면접과고:가상과고", "가상면접둘다:가상과고", "가상면접미정(미정):"]]);
  eq(names(await get()), names(s), "구분을 빼면 과학고 탭");
  eq((await W(T.ed, "admMockGet", { school_year: YR, kind: "foreign" })).status, 400);
  eq((await W(T.owner, "admMockGet", { school_year: YR, kind: "gifted" }, "yonsei")).status, 400, "작업공간 B 에는 영재학교 구분 없음");
  eq((await W(T.vw, "admMockGet", { school_year: YR, kind: "gifted" })).status, 403, "열람 권한은 못 봄(B 와 같음)");
}});

Deno.test({ name: "날짜·칸: 구분별 날짜 · 탭 밖 학생 거절 · 미정 학생은 두 탭 · 차수 자동과 확인 필요는 같은 구분끼리 · 실제 면접일 = 탭 학교", ...opts, fn: async () => {
  const g1 = ok200(await W(T.ed, "admMockDaySave", { ...DAY, kind: "gifted", day_date: "2029-04-05" }));
  const g2 = ok200(await W(T.ed, "admMockDaySave", { ...DAY, kind: "gifted", day_date: "2029-04-12" }));
  const s1 = ok200(await W(T.ed, "admMockDaySave", { ...DAY, kind: "sci", day_date: "2029-04-06" }));
  eq((await W(T.vw, "admMockDaySave", { ...DAY, kind: "gifted", day_date: "2029-04-07" })).status, 403);
  eq((await W(T.ed, "admMockDaySave", { ...DAY, kind: "gifted", day_date: "0029-04-07" })).status, 400, "연도를 두 자리로 친 날짜");
  eq((await W(T.ed, "admMockDaySave", { ...DAY, kind: "x", day_date: "2029-04-07" })).status, 400);
  eq((await sql`select kind from admission.mock_interview_days where id = any(${[g1.id, g2.id, s1.id]}::bigint[]) order by id`).map((r) => r.kind), ["gifted", "gifted", ""]);
  eq([(await get("gifted")).days.map((d: J) => d.day_date), (await get("sci")).days.map((d: J) => d.day_date)], [["2029-04-05", "2029-04-12"], ["2029-04-06"]]);
  // 탭 밖 학생: 과학고만 지원한 학생은 영재학교 날짜에, 영재학교만 지원한 학생은 과학고 날짜에 못 넣음
  const a = await put(g1.id, "09:00", S["과고"]), b = await put(s1.id, "09:00", S["영재"]);
  eq([a.status, a.json.code, b.status, b.json.code], [409, "other_kind", 409, "other_kind"]);
  eq((await put(g1.id, "09:00", S["딴해"])).json.code, "not_registered", "다른 학년도");
  // 미정 학생은 두 탭 모두 넣을 수 있음
  eq(ok200(await put(g1.id, "09:30", S["미정"])).round, 1);
  eq(ok200(await put(s1.id, "09:30", S["미정"])).round, 1, "과학고 날짜는 과학고끼리 — 1차");
  // 둘 다 지원: 영재학교 1차 → 과학고 칸은 2차가 아니라 1차, 영재학교 두 번째 칸이 2차
  eq(ok200(await put(g1.id, "09:00", S["둘다"])).round, 1);
  eq(ok200(await put(s1.id, "09:00", S["둘다"])).round, 1, "영재학교 1차 뒤 과학고 칸 = 과학고 1차");
  eq(ok200(await put(g2.id, "09:00", S["둘다"])).round, 2, "영재학교 두 번째 = 2차");
  eq([(await get("gifted")).warnings, (await get("sci")).warnings], [[], []], "구분을 섞어 세지 않음(1차 두 번 경보 없음)");
  // 실제 면접일: 탭 학교로 본다 — 영재학교 면접일 04-10 은 영재학교 탭 04-12 칸만 걸림
  ok200(await W(T.ed, "admMockSchoolSave", { school_year: YR, school_name: "가상영재고", actual_date: "4/10", ver: 0 }));
  const gw = await get("gifted");
  eq(gw.warnings.length, 1);
  ok(gw.warnings[0].includes("가상면접둘다") && gw.warnings[0].includes("가상영재고"), gw.warnings[0]);
  eq((await get("sci")).warnings, [], "과학고 탭은 과학고 면접일만 봄");
  // 구분은 바꾸지 못함(새 날짜를 만듦). 같은 구분을 보내는 고치기는 됨
  const d = (await get("gifted")).days.find((x: J) => x.id === g2.id);
  eq((await W(T.ed, "admMockDaySave", { ...DAY, id: g2.id, ver: d.ver, kind: "sci", day_date: "2029-04-12" })).status, 400);
  ok200(await W(T.ed, "admMockDaySave", { ...DAY, id: g2.id, ver: d.ver, kind: "gifted", day_date: "2029-04-12", category: "가상" }));
  // 영재학교 날짜를 지우면 그 칸만 지워지고 과학고 칸은 그대로
  const d2 = (await get("gifted")).days.find((x: J) => x.id === g2.id);
  eq(ok200(await W(T.ed, "admMockDayDelete", { id: g2.id, ver: d2.ver })).slots_removed, 1);
  eq((await get("sci")).slots.length, 2);
}});

Deno.test({ name: "실제 면접일 표: 탭의 학교만(영재학교 = 입시 정보 영재학교 · 과학고 = 지원학교) · 어느 쪽에도 없는 학교는 두 탭 모두", ...opts, fn: async () => {
  // 가상영재고는 앞 시험에서 저장됨(4/10). 과학고 · 어느 쪽도 아닌 학교를 더 넣는다
  ok200(await W(T.ed, "admMockSchoolSave", { school_year: YR, school_name: "가상과고", actual_date: "5/1", ver: 0 }));
  ok200(await W(T.ed, "admMockSchoolSave", { school_year: YR, school_name: "가상기타고", actual_date: "5/2", ver: 0 }));
  const sch = (g: J) => (g.schools as J[]).map((x) => `${x.school_name}:${x.actual_date}`);
  eq(sch(await get("gifted")), ["가상기타고:5/2", "가상영재고:4/10"], "영재학교 탭에 과학고 학교 없음");
  eq(sch(await get("sci")), ["가상과고:5/1", "가상기타고:5/2"], "과학고 탭에 영재학교 학교 없음");
}});

Deno.test({ name: "생기부 진단만 하는 학생(입시 관리 끔)은 고르는 목록에 없고 칸에도 못 넣음 · 이미 든 칸은 그대로 보임 · 다시 켜면 나옴", ...opts, fn: async () => {
  const has = async (k: string, kind: string) => (await get(kind)).students.some((x: J) => x.name === `가상면접${k}`);
  const manage = (k: string, on: boolean) => sql`insert into admission.profiles (track_id, work_manage) values (${K[k]}, ${on}) on conflict (track_id) do update set work_manage = ${on}`;
  const s1 = ok200(await W(T.ed, "admMockDaySave", { ...DAY, kind: "sci", day_date: "2029-04-20" })).id;
  eq([await has("과고", "sci"), await has("영재", "gifted")], [true, true], "끄기 전");
  await manage("과고", false); await manage("영재", false); await manage("미정", false);
  eq([await has("과고", "sci"), await has("영재", "gifted")], [false, false], "고르는 목록에서 빠짐");
  eq([await has("미정", "sci"), (await get("sci")).slots.some((x: J) => x.student_id === S["미정"])], [true, true], "이미 든 칸과 이름은 그대로");
  const no = await put(s1, "09:00", S["과고"]);
  eq([no.status, no.json.code], [409, "work_off"], "칸에 못 넣음");
  for (const k of ["과고", "영재", "미정"]) await manage(k, true);
  eq([await has("과고", "sci"), await has("영재", "gifted")], [true, true], "다시 켜면 나옴");
}});

Deno.test({ name: "이름 · 번호가 같은 학생 둘: 현재 학교와 센터(who)를 붙이고 '확인 필요' 글에도 붙임 · 하나뿐인 학생에는 붙이지 않음", ...opts, fn: async () => {
  const [c] = await sql`select s.center_id::int as id, c.name from people.students s join org.centers c on c.id = s.center_id where s.id = ${S["영재"]}`;
  const id = ok200(await W(T.owner, "studentSave", { name: "가상면접영재", center_id: c.id, school_name: "가상둘째중" })).id as string;
  ok200(await W(T.owner, "studentTrackSave", { student_id: id, school_year: YR }));
  const g = await get("gifted");
  eq((g.students as J[]).filter((s) => s.name === "가상면접영재").map((s) => s.who).sort(), [`가상둘째중 · ${c.name}`, `가상중 · ${c.name}`]);
  ok((g.students as J[]).filter((s) => s.name !== "가상면접영재").every((s) => !("who" in s)), "이름이 하나뿐이면 그대로");
  // 실제 면접일(4/10) 뒤 날짜에 넣어 '확인 필요' 글이 나오게 한다
  await sql`insert into admission.profiles (track_id, gifted_school) select id, '가상영재고' from people.student_tracks where student_id = ${id} and track = 'sci' on conflict (track_id) do update set gifted_school = '가상영재고'`;
  const d = ok200(await W(T.ed, "admMockDaySave", { ...DAY, kind: "gifted", day_date: "2029-04-25" })).id;
  ok200(await put(d, "09:00", id));
  const w = ((await get("gifted")).warnings as string[]).filter((x) => x.includes("가상면접영재"));
  eq([w.length, w.every((x) => x.startsWith(`가상면접영재 (가상둘째중 · ${c.name}) · `))], [1, true], JSON.stringify(w));
}});

Deno.test({ name: "작업공간 B: 구분 없이 지금처럼(기본 '' 날짜)", ...opts, fn: async () => {
  const d = ok200(await W(T.owner, "admMockDaySave", { ...DAY, day_date: "2029-05-01", category: "가상외고" }, "yonsei"));
  eq((await sql`select kind from admission.mock_interview_days where id = ${d.id}`)[0].kind, "");
  const g = ok200(await W(T.owner, "admMockGet", { school_year: YR }, "yonsei"));
  eq([g.kind, g.days.map((x: J) => x.id), (g.students as J[]).every((s) => !("undecided" in s))], ["", [d.id], true]);
  eq((await W(T.owner, "admMockGet", { school_year: YR }, "weiz")).json.days.some((x: J) => x.id === d.id), false, "작업공간끼리 섞이지 않음");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
