import "../local/guard_first.ts"; // 맨 앞: 시험 DB 지킴이(실서버에 닿지 않게)
// 서버 권한 표(docs/점수/권한표.json — tools/score/perm-table.mjs 가 만듦)를 도는 검사(항목 171, 총괄 msg_cc23168edcd3 · msg_8c969eba5be7).
//   표의 동작 × 계정마다 화면을 거치지 않고 직접 부른다.
//   계정 7열(원장 · 관리자 · 입력 · 열람 · 권한 없음 · 승인 대기 · 다른 작업공간): 권한 검사가 입력 읽기보다 먼저라(lib/registry.ts inTx) 작업공간만 주고 부른다.
//     막힘 = 401 · 403 이어야 함. 열림 = 401 · 403 이 아니어야 함(입력이 비어 400 이 나와도 권한은 지난 것).
//   다른 센터 열(관리 · 센터 2만): 이 센터(센터 1) 자료를 가리키는 요청으로 부른다(STUDENT_BODY · 내신 · 기출 분석은 perm_world_naesin.ts 의 SPECS).
//     센터 범위 동작: 막히거나(401 · 403 · 404), 열려도 이 센터 자료가 응답에 없고 DB 가 그대로여야 함. 센터 범위가 아닌 동작: 막히지 않고 섞임 없음.
//     막혔어도 DB 가 바뀌면 아님. 같은 요청을 이 센터 관리자(대조)가 부르면 막히지 않아야 함(요청 모양이 맞아 막힌 것이 권한 때문임을 보임).
//   학생 탭 조회의 묶음별 권한(표의 subs): 계정 셋(학생 열람만 · + 그 영역 열람 · + 그 영역 열람 센터 2만)으로 묶음 값이 null 인지 · 이 센터 줄이 있는지.
//   돌리기(tests/server 에서, db_reset 뒤): deno test -A perm_table_test.ts   환경: PERM_BATCH(기본 1) · PERM_OUT(결과 jsonl, 없으면 안 씀)
import { ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { serveHomepage } from "./fake_homepage.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { testPort } from "../local/ports.mjs";
import { naesinWorld } from "./perm_world_naesin.ts";
import { admWorld, aiText } from "./perm_world_adm.ts";

const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8094);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
// 내신 · 기출 분석 대조 계정이 200 을 받도록(naesin_access_test.ts 와 같은 가짜): 홈페이지 수신 · 저장소 · AI(밖으로 나가지 않음)
const HP_SECRET = "perm-table-homepage-secret-0123456789abcdef";
const homepage = serveHomepage(testPort("WHUB_TEST_HOMEPAGE_PORT", 8093), HP_SECRET);
Deno.env.set("WHUB_HOMEPAGE_INGEST_URL", homepage.url);
Deno.env.set("WHUB_HOMEPAGE_INGEST_SECRET", HP_SECRET);
const store = serveStorage(testPort("WHUB_TEST_STORE_PORT", 8095));
Deno.env.set("SUPABASE_URL", store.url);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", FAKE_KEY);
const realFetch = globalThis.fetch;
// 가짜 AI 답 글: 묶음 1 은 늘 '{"fixes":[]}'. 입시(묶음 4)의 예상질문 지시문(표지 있음)에만 예상질문 JSON(perm_world_adm.ts aiText)
globalThis.fetch = ((u: string | URL | Request, init?: RequestInit) => String(u instanceof Request ? u.url : u).startsWith("https://generativelanguage.googleapis.com/")
  ? Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: aiText(init) }] } }] }), { headers: { "content-type": "application/json" } }))
  : realFetch(u, init)) as typeof fetch;
const { handle } = await import("../../supabase/functions/api/handler.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
type R = { status: number; json: J };
async function call(body: J): Promise<R> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  const text = await res.text();
  let json: J = {};
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, json };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };

const TABLE = JSON.parse(await Deno.readTextFile(new URL("../../docs/점수/권한표.json", import.meta.url)));
const BATCH = Number(Deno.env.get("PERM_BATCH") ?? "1");
const OUT = Deno.env.get("PERM_OUT") ?? "";
// 묶음 9 = 묶음 1 동작(내신 · 기출 분석 · 학생)을 작업공간 B 에서 · 묶음 10 = 묶음 4 동작(입시)을 작업공간 B 에서
const ROWS = (TABLE.rows as J[]).filter((r) => r.batch === (BATCH === 9 ? 1 : BATCH === 10 ? 4 : BATCH));
const IN_B = BATCH === 9 || BATCH === 10; // 작업공간 A 묶음 표를 작업공간 B 에서 다시 잼
/** 잴 작업공간: 묶음 6 부터는 작업공간 B. 다른 작업공간 열(ows)은 그 반대쪽 관리 */
const WS = BATCH >= 6 ? "yonsei" : "weiz", OWS = WS === "weiz" ? "yonsei" : "weiz";
const SUBS = BATCH === 1 ? (TABLE.subs as J[]) : [];
const T: Record<string, string> = {}, C: Record<string, number> = {}, S: J = {};
const W = (who: string, action: string, b: J = {}, ws = IN_B ? "yonsei" : "weiz") => call({ action, token: T[who === "owner" ? "own" : who], ws, ...b });
const world = naesinWorld({ W, sql, C, store, ws: IN_B ? "yonsei" : "weiz", ows: IN_B ? "weiz" : "yonsei" });
const MARK = "권한표가상학생"; // 이 센터(센터 1)에만 둔 가상 학생 이름 — 다른 센터 계정 응답에 보이면 섞인 것
const adm = admWorld({ W, sql, S, C, mark: MARK, ws: IN_B ? "yonsei" : "weiz" }); // 입시(묶음 4 · 10): 이 센터 가상 입시 자료 · 동작별 요청 모양(학생 이름은 모두 MARK 로 시작)
const leaks = (r: R) => world.leaks(r).concat(JSON.stringify(r.json).includes(MARK) ? [MARK] : []);
/** 섞임으로 치지 않는 것(결정 근거): 선택 목록은 작업공간 모든 센터 공통(결정 Q-14 — naesin_access_test.ts 와 같음) */
const COMMON: Record<string, string> = { anaCodes: "선택 목록은 작업공간 공통(결정 Q-14)" };
/** me × 다른 센터(총괄 결정 msg_f74571fc084c (가) — 표의 meCenters): 센터 목록은 작업공간 전체여도 됨. 대신 줄마다 허용 칸만 · 다른 작업공간 센터 없음 · 이 센터 가상 학생 이름 없음 */
const meLeaks = (r: R): string[] => {
  const keys = new Set(TABLE.meCenters.keys as string[]);
  const cs = (r.json.centers ?? []) as J[];
  const extra = [...new Set(cs.flatMap((c) => Object.keys(c).filter((k) => !keys.has(k))))];
  const otherWs = cs.filter((c) => c.workspace_id !== "weiz").length;
  return [...(extra.length ? [`센터 줄에 다른 칸 ${extra.join(",")}`] : []), ...(otherWs ? [`다른 작업공간 센터 ${otherWs}`] : []), ...(JSON.stringify(r.json).includes(MARK) ? [MARK] : [])];
};

/** 요청 모양을 따로 적지 않은 동작(묶음 4 부터): 서버가 읽는 입력 칸 이름(표의 fields)마다 이 센터 가상 자료를 넣는다.
 *  모르는 칸은 넣지 않는다 — 그래서 대조(이 센터 관리자)가 200 이 아니면 '요청 모양 부족'으로 못 잼에 센다(통과로 치지 않음).
 *  입시 동작 가운데 학생 번호만으로는 대조가 닿지 않는 것은 perm_world_adm.ts 가 만든 이 센터 가상 입시 자료를 가리키는 모양(adm.BODY)을 쓴다 — 판정 규칙은 같음(대조가 200 이 아니면 못 잼). */
const AUTO: Record<string, () => unknown> = { student_id: () => S.stu, sid: () => S.stu, track_id: () => S.track, tid: () => S.track, school_year: () => 2028, include_done: () => true };
/** 작업공간 B 입시(묶음 8) 동작의 요청 모양: 이 센터(작업공간 B 센터 하나) 가상 학생 · 그 입시 등록 줄 · 학생 링크 */
const FO_BODY: Record<string, () => J | Promise<J>> = {
  // 학생 링크를 한 번 먼저 써 둔다(링크의 마지막 사용 시각이 1분 안이면 다시 적지 않음) — 다른 센터 칸의 'DB 바뀜'이 링크 기록 때문이 아니게(묶음 4 stuHome 과 같음)
  stuAsgGet: async () => { await call({ action: "stuAsgGet", link: S.link }); return { link: S.link }; },
  // 모의면접: 날짜 둘(지우기용 · 칸용), 두 날짜 모두 첫 칸에 이 센터 가상 학생. ver 는 부를 때 DB 에서
  admMockDayDelete: async () => ({ id: S.day1, ver: (await sql`select ver from admission.mock_interview_days where id = ${S.day1}`)[0]?.ver ?? 1 }),
  admMockSlotSave: async () => {
    const [x] = await sql`select id::int as id, ver from admission.mock_interview_slots where day_id = ${S.day2} and slot_time = '10:00' and interviewer = '가상면접관'`;
    return { day_id: S.day2, slot_time: "10:00", interviewer: "가상면접관", slot_id: x?.id ?? null, ver: x?.ver ?? null, student_id: null };
  },
  stuAsgSave: () => ({ link: S.link, school_year: 2028, items: [] }),
};
const autoBody = (fields: string[], name = "") => (BATCH === 8 ? FO_BODY[name] : adm.BODY[name]) ?? (() => Object.fromEntries(fields.filter((f) => AUTO[f]).map((f) => [f, AUTO[f]()])));

/** 학생 동작의 다른 센터 요청 모양(이 센터 가상 학생을 가리킴). 내신 · 기출 분석은 world.SPECS */
const STUDENT_BODY: Record<string, () => J> = {
  studentGet: () => ({ id: S.stu }),
  studentScores: () => ({ id: S.stu }),
  studentClass: () => ({ id: S.stu }),
  studentAdmission: () => ({ id: S.stu }),
  studentSave: () => ({ id: S.stu, ver: S.ver, name: MARK, center_id: C.A }),
  studentArchive: () => ({ id: S.stu, archived: false }),
  studentTrackSave: () => ({ student_id: S.stu, school_year: 2028, status: "active" }),
  studentBulkSave: () => ({ rows: [{ name: "권한표여럿", center_id: C.A }] }), // 이 센터에 학생을 두려 함 — 200 이어도 줄 실패 · DB 그대로여야 함
  studentList: () => ({}), // 목록: 열리되 이 센터 학생이 섞이지 않아야 함
};

Deno.test({ name: "준비: 잴 작업공간 영역 모두 켜기 · 계정 · 이 센터 가상 자료(학생 · 내신 · 기출 분석 · 입시)", ...opts, fn: async () => {
  T.own = await login("owner@test.kr");
  if (WS === "yonsei") { // 작업공간 B 는 센터가 하나뿐 — 다른 센터 열을 재려고 시험 DB 에만 가상 센터를 하나 더 둔다(원장 열쇠로)
    const c = await call({ action: "centerSave", token: T.own, ws: WS, name: "가상센터둘" });
    ok(c.status === 200 || /같은 이름/.test(c.json.error ?? ""), `가상 센터 ${JSON.stringify(c.json)}`);
  }
  const cs = (await call({ action: "me", token: T.own })).json.centers as J[];
  const wsc = (ws: string) => cs.filter((c) => c.workspace_id === ws);
  C.A = wsc(WS)[0]?.id; C.B = wsc(WS)[1]?.id; C.Y = wsc(OWS)[0]?.id;
  ok(C.A && C.B && C.Y, "시험 DB 의 센터");
  await sql`update core.workspace_areas set ready = true where workspace_id = ${WS}`;
  const areas = (wsA: string) => sql`select area from core.workspace_areas where workspace_id = ${wsA}`.then((x) => x.map((r) => r.area as string));
  const A = await areas(WS), B = await areas(OWS);
  const all = (ws: string, list: string[], role: string, cids: number[] | null = null) => list.map((area) => ({ workspace_id: ws, area, role, center_ids: cids }));
  const m = (area: string, role: string, cids: number[] | null = null) => ({ workspace_id: "weiz", area, role, center_ids: cids });
  // 센터를 쓰지 않는 영역(uses_centers = false)에는 센터를 고를 수 없으므로(userSave) 센터 한정 계정도 그 영역은 센터 없이
  const uc = new Set((await sql`select area from core.workspace_areas where workspace_id = ${WS} and uses_centers`).map((r) => r.area as string));
  const allC = (ws: string, list: string[], role: string, cids: number[]) => list.map((area) => ({ workspace_id: ws, area, role, center_ids: ws !== "weiz" && !uc.has(area) ? null : cids }));
  const acc: [string, J[]][] = [["adm", all(WS, A, "admin")], ["ed", all(WS, A, "editor")], ["vw", all(WS, A, "viewer")], ["none", []],
    ["pend", all(WS, A, "admin")], ["oc", allC(WS, A, "admin", [C.B])], ["ows", all(OWS, B, "admin")], ["ctl", allC(WS, A, "admin", [C.A])],
    ["sv", [m("students", "viewer")]]];
  for (const x of SUBS) acc.push([`sa-${x.area}`, [m("students", "viewer"), m(x.area, "viewer")]], [`sc-${x.area}`, [m("students", "viewer"), m(x.area, "viewer", [C.B])]]);
  for (const [u, ms] of acc) {
    if (T[u]) continue;
    await login(`pt-${u}@test.kr`);
    const r = await call({ action: "userSave", token: T.own, email: `pt-${u}@test.kr`, status: "approved", memberships: ms });
    ok(r.status === 200, `${u} 계정 ${JSON.stringify(r.json)}`);
    T[u] = await login(`pt-${u}@test.kr`);
    ok(T[u], `${u} 세션`);
  }
  await sql`update core.users set status = 'pending' where email = 'pt-pend@test.kr'`; // 세션을 쥔 채 대기로
  const s = await call({ action: "studentSave", token: T.own, ws: WS, name: MARK, center_id: C.A, school_name: "가상중학교" });
  ok(s.status === 200, `가상 학생 ${JSON.stringify(s.json)}`);
  S.stu = s.json.id; S.ver = s.json.ver;
  // 묶음 9(작업공간 B): 가상 자료의 과목(수학)을 이 작업공간의 AI 분석 대상 과목으로(시험 DB) — 작업공간 B 의 대상 과목 설정과 무관하게 권한 문만 재려고
  if (BATCH === 9) await sql`insert into exam_analysis.ai_settings (workspace_id, subjects) values (${WS}, '["수학"]'::jsonb) on conflict (workspace_id) do update set subjects = excluded.subjects`;
  if (ROWS.some((r) => /^(naesin|analysis)\//.test(r.mod)) || SUBS.length) await world.setup();
  if (BATCH === 4 || BATCH === 10) { // 입시: 이 센터 가상 학생을 입시(잴 작업공간의 구분)에 등록
    const t = await call({ action: "studentTrackSave", token: T.own, ws: WS, student_id: S.stu, school_year: 2028 });
    ok(t.status === 200, `입시 등록 ${JSON.stringify(t.json)}`);
    S.track = (await sql`select id::text as id from people.student_tracks where student_id = ${S.stu} limit 1`)[0].id;
    await adm.setup(); // 이 센터 가상 입시 자료(perm_world_adm.ts)
  }
  if (BATCH === 8) { // 작업공간 B 입시: 이 센터 가상 학생을 입시(작업공간 B 구분)에 등록 · 학생 링크
    const t = await call({ action: "studentTrackSave", token: T.own, ws: WS, student_id: S.stu, school_year: 2028 });
    ok(t.status === 200, `입시 등록 ${JSON.stringify(t.json)}`);
    S.track = (await sql`select id::text as id from people.student_tracks where student_id = ${S.stu} limit 1`)[0].id;
    const l = await call({ action: "admLink", token: T.own, ws: WS, track_id: Number(S.track) });
    ok(l.status === 200 && l.json.token, `학생 링크 ${JSON.stringify(l.json).slice(0, 200)}`);
    S.link = l.json.token;
    for (const k of ["day1", "day2"]) {
      const d = await call({ action: "admMockDaySave", token: T.own, ws: WS, school_year: 2028, day_date: k === "day1" ? "2027-11-01" : "2027-11-02", category: "외고",
        start_time: "10:00", end_time: "11:00", slot_minutes: 30, breaks: [], interviewers: ["가상면접관"], client_key: `perm-table-${k}` });
      ok(d.status === 200, `모의면접 날짜 ${JSON.stringify(d.json)}`);
      S[k] = d.json.id;
      const s = await call({ action: "admMockSlotSave", token: T.own, ws: WS, day_id: d.json.id, slot_time: "10:00", interviewer: "가상면접관", slot_id: null, student_id: S.stu });
      ok(s.status === 200, `모의면접 칸 ${JSON.stringify(s.json)}`);
    }
  }
}});

/** 이 묶음에서의 기대값: 작업공간 A 전용 동작(표의 wsOnly)을 작업공간 B 로 부르면 모든 계정이 막힘 */
const aOnly = (r: J) => WS !== "weiz" && r.wsOnly === "A";
const wantOf = (r: J, c: string): string => aOnly(r) ? "막힘(작업공간 A 전용)" : r.expect[c] as string;
/** 작업공간 A 전용 거절: 홈페이지 보내기는 403, 입시(onlyWeizAdm — lib/admission_scope.ts)는 404 '외고·국제고 입시에는 없는 기능' */
const aOnlyNo = (g: R) => g.status === 403 || (g.status === 404 && /입시에는 없는 기능/.test(String(g.json.error ?? "")));
/** 묶음 10: 작업공간 A 전용 입시 동작은 입력 검사가 앞에 있어 빈 요청이면 거절까지 닿지 않으므로 이 센터 가상 자료 요청 모양으로 부름 */
const aOnlyBody = async (r: J): Promise<J> => BATCH === 10 && aOnly(r) ? await autoBody(r.fields ?? [], r.action)() : {};
const ROLE_COLS = ["own", "adm", "ed", "vw", "none", "pend", "ows"];
const res: J[] = [];
Deno.test({ name: `표 묶음 ${BATCH}: 동작 × 계정 7열(작업공간만 주고 부름)`, ...opts, fn: async () => {
  for (const r of ROWS.filter((x) => !x.special)) for (const c of ROLE_COLS) {
    const want = wantOf(r, c);
    const got = await call({ action: r.action, token: T[c], ws: WS, ...(await aOnlyBody(r)) });
    const blocked = got.status === 401 || got.status === 403 || (aOnly(r) && aOnlyNo(got));
    res.push({ action: r.action, col: c, want, status: got.status, code: got.json.code ?? null, ok: want.startsWith("막힘") ? blocked : want.startsWith("열림") ? !blocked : false, measured: want.startsWith("막힘") || want.startsWith("열림") });
  }
}});

Deno.test({ name: `표 묶음 ${BATCH}: 다른 센터 열(+ 이 센터 관리자 대조)`, ...opts, fn: async () => {
  // 대조 계정이 바꾸는 차례가 있는 동작(지우기 → 되살리기 등)이라 내신 · 기출 분석은 SPECS 차례대로
  const specs = new Map(world.SPECS.map((s) => [s.name, s]));
  const order = [...world.SPECS.map((s) => s.name).filter((n) => ROWS.some((r) => r.action === n)), ...ROWS.filter((r) => !r.special).map((r) => r.action).filter((n) => !specs.has(n))];
  // 첫째 판: 다른 센터 계정만 전부(naesin_access_test.ts 처럼 대조 호출보다 먼저 — 대조가 띄운 AI 분석 작업이 뒤에서 DB 를 바꾸는 것과 섞이지 않게)
  const diff = (a: string, b: string) => { const x = new Set(a.split("\n")); return b.split("\n").filter((l) => !x.has(l)).map((l) => l.split("=")[0]); };
  const ocRes = new Map<string, J>();
  for (const name of order) {
    const r = ROWS.find((x) => x.action === name)!;
    const want = wantOf(r, "oc"), sp = specs.get(name);
    if (want.startsWith("열림(영역이 센터를 안 씀)")) { // 계정에 센터를 고를 수 없는 영역 — 다른 센터 계정도 그 영역 관리자와 같아야 함(작업공간만 주고 부름)
      const got = await call({ action: name, token: T.oc, ws: WS });
      const blocked = got.status === 401 || got.status === 403;
      ocRes.set(name, { action: name, col: "oc", want, status: got.status, said: `${blocked ? "막힘" : "열림"}(${got.status}${got.json.code ? " " + got.json.code : ""})`, ok: !blocked, measured: true, noCtl: true });
      continue;
    }
    const mk = sp ? sp.body : STUDENT_BODY[name] ?? (BATCH >= 4 ? autoBody(r.fields ?? [], name) : undefined);
    if (!mk) { ocRes.set(name, { action: name, col: "oc", want, ok: false, measured: false, why: "요청 모양을 적지 않음" }); continue; }
    const body = await mk();
    const before = await world.snapshot();
    const [{ last }] = await sql`select coalesce(max(id), 0)::bigint as last from core.audit_log`;
    const got = await call({ action: name, token: T.oc, ws: WS, ...body });
    // 감사 기록(core.audit_log)은 부른 사람 자신의 기록이라 '이 센터 자료 바뀜'으로 치지 않는다. 대신 새 기록이 그 계정 것이고 이 센터 자료(표지 글자)를 담지 않았는지 본다
    const logs = await sql`select email, detail::text as d from core.audit_log where id > ${last}`;
    const badLog = logs.filter((l: J) => l.email !== "pt-oc@test.kr" || leaks({ status: 200, json: { d: l.d } }).length);
    const ch = diff(before, await world.snapshot()).filter((t) => t !== "core.audit_log").concat(badLog.length ? [`core.audit_log(남의 기록 · 이 센터 자료 ${badLog.length})`] : []);
    const lk = name === "me" ? meLeaks(got) : COMMON[name] || r.who === "public" ? [] : leaks(got); // 누구나 동작(학생 링크)은 계정을 보지 않으므로 계정 열의 섞임은 대상 아님 — 링크 열쇠 검사는 따로
    const blocked = got.status === 401 || got.status === 403 || got.status === 404;
    const err = got.json.error ?? "";
    const said = `${blocked ? "막힘" : "열림"}(${got.status}${got.json.code ? " " + got.json.code : ""})${lk.length ? " 섞임:" + lk.join(",") : ""}${ch.length ? " DB 바뀜:" + ch.join(",") : ""}${COMMON[name] ? " — " + COMMON[name] : ""}`;
    ocRes.set(name, { action: name, col: "oc", want, status: got.status, said, ok: !ch.length && !lk.length && (want.startsWith("열림") ? !blocked : want.startsWith("막힘") ? blocked : true), measured: true, err });
  }
  // 둘째 판: 같은 요청을 대조 계정으로(SPECS 차례 — 지우기 → 되살리기 등)
  for (const name of order) {
    const r = ROWS.find((x) => x.action === name)!;
    const sp = specs.get(name), mk = sp ? sp.body : STUDENT_BODY[name] ?? (BATCH >= 4 ? autoBody(r.fields ?? [], name) : undefined), o = ocRes.get(name)!;
    if (!mk || o.noCtl) { res.push(o); continue; }
    if (String(o.want).startsWith("막힘(작업공간 A 전용)")) { res.push({ ...o, ctl: "작업공간 A 전용 — 대조 없음(원장도 막힘은 계정 열에서 잼)" }); continue; }
    const wideCtl = sp?.ctl === "owner" || r.center === "공통" || r.center === false; // 작업공간 공통 · 센터 범위가 아닌 동작의 대조는 원장(센터 한정 관리자는 공통을 못 고침)
    const ctlTok = wideCtl ? T.own : T.ctl;
    const ctl = await call({ action: name, token: ctlTok, ws: WS, ...(await mk()) });
    const ctlOk = sp?.retired ? ctl.status === 410 : ctl.status === 200;
    if (name === "studentArchive" || name === "studentSave") { const g = await call({ action: "studentGet", token: T.own, ws: WS, id: S.stu }); S.ver = g.json.student?.ver ?? S.ver; }
    if (name === "studentBulkSave") await sql`delete from people.students where name = '권한표여럿'`; // 대조가 만든 가상 학생
    const ctlSaid = `${wideCtl ? "원장" : "이 센터 관리자"} ${ctl.status}${ctl.json.code ? " " + ctl.json.code : ""}`;
    // 자동 요청 모양인데 대조가 200 이 아니면 요청이 그 동작에 닿지 못한 것 — 다른 센터 칸이 막혔어도 권한 때문인지 모름 → 못 잼
    // 센터 범위가 아닌 동작(열림 기대)은 권한 문만 보면 되므로 대조 없이 판정. 작업공간 공통(막힘 기대)은 막힌 까닭이 '모든 센터' 글이면 대조 없이 판정
    if (!sp && !STUDENT_BODY[name] && (r.center === false || r.center === "공통")) {
      // 열림 기대: 권한 문(401 · 403)만 막힘으로 봄 — 404(입력한 번호가 없음 · 학생 링크 없음)는 권한 문을 지난 것
      const gate = o.status === 401 || o.status === 403;
      const why = r.center === "공통" ? (o.status === 403 && /모든 센터/.test(String(o.err ?? "")) ? "" : "막힌 까닭이 '모든 센터' 글이 아님")
        : String(o.want).startsWith("막힘") ? (gate ? "" : "권한 문에서 막히지 않음") // 원장 전용(묶음 5) 등
        : gate ? "권한 문에서 막힘" : "";
      res.push({ ...o, ok: !why && !/섞임|DB 바뀜/.test(o.said), why2: why || undefined, ctl: `${ctlSaid}(판정에 안 씀)` }); continue;
    }
    if (!sp && !STUDENT_BODY[name] && !ctlOk) { res.push({ ...o, ok: false, measured: false, why: `요청 모양 부족(대조 ${ctlSaid} — 넣은 칸 ${Object.keys(await mk()).join(",") || "없음"})` }); continue; }
    res.push({ ...o, ctl: ctlSaid, ctlOk });
  }
}});

Deno.test({ name: `표 묶음 ${BATCH}: 학생 탭 조회의 묶음별 권한`, ...opts, fn: async () => {
  const sid = world.S.student ?? S.stu; // 이 센터 학생(내신 줄이 있는 학생)
  for (const x of SUBS) for (const [col, tok] of [["sv", "sv"], ["sa", `sa-${x.area}`], ["sc", `sc-${x.area}`]] as const) {
    const want = x.expect[col] as string | undefined;
    if (!want) continue;
    const got = await call({ action: x.action, token: T[tok], ws: "weiz", id: sid });
    const v = got.json[x.part];
    const rows = x.part === "naesin" && v ? (v.rows as J[]).length : null;
    const said = got.status !== 200 ? `막힘(${got.status})` : v === null || v === undefined ? "없음" : rows === null ? "있음" : rows ? "있음 · 이 센터 줄 보임" : "있음 · 이 센터 줄 0";
    res.push({ action: `${x.action}.${x.part}`, col, want, status: got.status, said, ok: said === want, measured: true });
  }
}});

// 담당 강사 자기 칸(묶음 2): class_screen_test.ts 준비와 같은 꼴의 가상 수업(과정 1 · 학기 1 · 과목 대수/물리 · A반/B반 · 요일 틀 · 회차 · 학생 넷)
//   A반 대수 = 가상강사일(계정 pt-t1 에 이음) · B반 물리 = 가상강사이(계정 없음). pt-t1 = 담당 강사, pt-ed = 강사 연결 없는 편집(대조)
Deno.test({ name: `표 묶음 ${BATCH}: 담당 강사 자기 칸`, ignore: BATCH !== 2, ...opts, fn: async () => {
  const ok200 = (r: R, m = "") => { ok(r.status === 200, `${m} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const own = (a: string, b: J = {}) => W("owner", a, b);
  const m2 = (role: string) => [{ workspace_id: "weiz", area: "class", role }, { workspace_id: "weiz", area: "scores_weekly", role }];
  await login("pt-t1@test.kr");
  ok200(await call({ action: "userSave", token: T.own, email: "pt-t1@test.kr", status: "approved", memberships: m2("editor") }), "t1");
  T.t1 = await login("pt-t1@test.kr");
  ok200(await call({ action: "staffSave", token: T.own, ws: "weiz", name: "가상강사일", email: "pt-t1@test.kr" }), "강사일");
  ok200(await call({ action: "staffSave", token: T.own, ws: "weiz", name: "가상강사이" }), "강사이");
  const I: J = {};
  await own("classSetup", { kind: "course", name: "권한표과정" });
  I.course = (ok200(await own("classMeta")).courses as J[]).find((c) => c.name === "권한표과정")!.id;
  await own("classSetup", { kind: "term", course_id: I.course, name: "1차", starts_on: "2025-03-01", ends_on: "2025-07-31" });
  await own("classSetup", { kind: "subject", course_id: I.course, name: "대수", category: "수학" });
  await own("classSetup", { kind: "subject", course_id: I.course, name: "물리", category: "과학" });
  await own("classSetup", { kind: "class", course_id: I.course, name: "A반" });
  await own("classSetup", { kind: "class", course_id: I.course, name: "B반" });
  const meta = ok200(await own("classMeta", { course_id: I.course }));
  I.term = (meta.terms as J[]).find((t) => t.course_id === I.course)?.id ?? meta.terms[0].id;
  const subs = (meta.subjects as J[]).filter((s) => s.course_id === I.course || s.course_id === undefined), cls = (meta.classes as J[]).filter((c) => c.course_id === I.course || c.course_id === undefined);
  I.alg = subs.find((s) => s.name === "대수")!.id; I.phy = subs.find((s) => s.name === "물리")!.id;
  I.A = cls.find((c) => c.name === "A반")!.id; I.B = cls.find((c) => c.name === "B반")!.id;
  I.S1 = (meta.staff as J[]).find((s) => s.name === "가상강사일")!.id; I.S2 = (meta.staff as J[]).find((s) => s.name === "가상강사이")!.id;
  const cells = [{ class_id: I.A, subject_id: I.alg, staff_id: I.S1 }, { class_id: I.B, subject_id: I.phy, staff_id: I.S2 }];
  I.slot = ok200(await own("slotSave", { term_id: I.term, weekday: 6, start_t: "18:30", end_t: "21:30", cells }), "요일 틀").slots[0].id;
  I.s1 = ok200(await own("sessionSave", { term_id: I.term, on_date: "2025-03-08", start_t: "18:30", end_t: "21:30", week_label: "1주차", cells }), "회차").sessions[0].id;
  for (const [n, c] of [["권한표가", I.A], ["권한표다", I.B]] as [string, number][]) {
    const s = ok200(await own("studentSave", { name: n }), n);
    await own("rosterAdd", { course_id: I.course, student_ids: [s.id] });
    const r = (ok200(await own("rosterList", { course_id: I.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    ok200(await own("rosterSave", { course_id: I.course, student_id: s.id, ver: r.ver, class_id: c }), "반");
    I[n] = s.id;
  }
  I.week = (ok200(await own("weekSave", { term_id: I.term, category: "수학" })).weeks as J[]).at(-1)!.id;
  const side = (k: "A" | "B") => ({ cls: I[k], stu: I[k === "A" ? "권한표가" : "권한표다"], sub: I[k === "A" ? "alg" : "phy"] });
  const BODY2: Record<string, (x: ReturnType<typeof side>) => J> = {
    recordSave: (x) => ({ session_id: I.s1, class_id: x.cls, student_id: x.stu, field: "test", value: 77 }),
    recordsPaste: (x) => ({ session_id: I.s1, class_id: x.cls, field: "hw", rows: [{ student_id: x.stu, value: "A" }] }),
    hopeSave: (x) => ({ term_id: I.term, student_id: x.stu, field: "hope1", value: "서울과학고", from: "" }), // 목록에 있는 학교여야 함(areas/weekly/report.ts hopeIn — class_screen_test.ts 와 같은 값)
    reportTextSave: (x) => ({ term_id: I.term, student_id: x.stu, k: 1, body: "가상 총평", from: "" }),
    currSave: (x) => ({ week_id: I.week, subject_id: x.sub, class_id: x.cls, field: "content", value: "가상단원", from: "" }),
    rosterSave: (x) => ({ course_id: I.course, student_id: x.stu, field: "note", value: "가상메모", from: "" }),
    slotCellSave: (x) => ({ term_id: I.term, slot_id: I.slot, class_id: x.cls, field: "note", value: "가상" }),
    sessionCellSave: (x) => ({ term_id: I.term, session_id: I.s1, class_id: x.cls, field: "note", value: "가상", from: "" }),
  };
  for (const x of TABLE.teach as J[]) {
    const mk = BODY2[x.action];
    for (const [col, tok, k] of [["other", "t1", "B"], ["own", "t1", "A"], ["ed", "ed", "B"]] as const) {
      const want = x.expect[col] as string;
      if (!mk) { res.push({ action: `${x.action}(담당 강사)`, col, want, ok: false, measured: false, why: "요청 모양을 적지 않음" }); continue; }
      const got = await W(tok, x.action, mk(side(k)));
      const said = got.status === 403 ? `막힘(403 ${got.json.code ?? ""})` : got.status === 401 ? "막힘(401)" : `열림(${got.status}${got.json.code ? " " + got.json.code : ""})`;
      const okay = want === "열림" ? got.status === 200 : said === want;
      res.push({ action: `${x.action}(담당 강사)`, col, want, status: got.status, said, ok: okay, measured: true });
    }
  }
}});

// 입력에 따라 단계가 갈리는 길(묶음 4, 표의 paths): 열림 = 401 · 403 이 아님, 막힘 = 403
Deno.test({ name: `표 묶음 ${BATCH}: 입력에 따라 단계가 갈리는 길`, ignore: BATCH !== 4, ...opts, fn: async () => {
  const A = adm.A;
  const B: Record<string, () => J> = {
    text: () => ({ record_file_id: A.recFile, diagnose: false }), // 글자가 이미 있는 파일 — 권한을 지나면 409 already_text(일을 만들지 않음)
    diag: () => ({ record_file_id: A.recFile }),
    admin: () => ({ diagnosis_id: A.diag, mode: "admin" }),
    parent: () => ({ diagnosis_id: A.diag, mode: "parent" }),
  };
  for (const p of TABLE.paths as J[]) for (const [col, want] of Object.entries(p.expect as Record<string, string>)) {
    const got = await call({ action: p.action, token: T[col], ws: "weiz", ...B[p.body]() });
    const blocked = got.status === 401 || got.status === 403;
    res.push({ action: `${p.action}[${p.path}]`, col, want, status: got.status, said: `${blocked ? "막힘" : "열림"}(${got.status}${got.json.code ? " " + got.json.code : ""})`, ok: want === "막힘" ? blocked : !blocked, measured: true });
  }
}});

// 학생 링크 동작의 열쇠(묶음 4, 표의 linkCases): 링크 없음 · 틀린 링크 · 기한 지난 링크는 404 link_closed, 맞는 링크는 열림
Deno.test({ name: `표 묶음 ${BATCH}: 학생 링크 열쇠`, ignore: BATCH !== 4 && BATCH !== 8 && BATCH !== 10, ...opts, fn: async () => {
  const good = (BATCH === 8 ? S.link : adm.A.link) as string;
  const wrong = good.slice(0, -1) + (good.endsWith("a") ? "b" : "a");
  const pub = ROWS.filter((r) => r.who === "public");
  const BODY = BATCH === 8 ? FO_BODY : adm.BODY;
  const bodyOf = async (name: string): Promise<J> => BODY[name] ? await BODY[name]() : { link: good };
  const run = async (c: J, link: string | undefined) => {
    for (const r of pub) {
      const b = { ...(await bodyOf(r.action)) };
      if (link === undefined) delete b.link; else b.link = link;
      const got = await call({ action: r.action, token: "", ws: WS, ...b });
      const closedOk = got.status === 404 && got.json.code === "link_closed";
      const ok = c.id === "good" ? got.status !== 401 && got.status !== 403 && got.json.code !== "link_closed" : closedOk;
      res.push({ action: `${r.action}[${c.label}]`, col: "link", want: c.expect, status: got.status, said: `${got.status}${got.json.code ? " " + got.json.code : ""}`, ok, measured: true });
    }
  };
  for (const c of TABLE.linkCases as J[]) {
    if (c.id === "expired") {
      // 시험 DB 의 이 가상 학생 링크만 기한을 지난 것으로 바꿨다가 되돌린다
      const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(good)))).map((x) => x.toString(16).padStart(2, "0")).join("");
      const [x] = await sql`select id, expires_at from people.student_access where token_hash = ${h}`;
      ok(x, "가상 학생 링크 줄");
      await sql`update people.student_access set expires_at = now() - interval '1 minute' where id = ${x.id}`;
      try { await run(c, good); } finally { await sql`update people.student_access set expires_at = ${x.expires_at} where id = ${x.id}`; }
    } else await run(c, c.id === "none" ? undefined : c.id === "wrong" ? wrong : good);
  }
}});

// 로그인 · 세션(묶음 5, 표의 sessions). login · logout 은 빈 요청으로 계정 열을 잴 수 없어(구글 토큰 · 부른 세션을 지움) 경우마다 잰다
Deno.test({ name: `표 묶음 ${BATCH}: 로그인 · 세션`, ignore: BATCH !== 5, ...opts, fn: async () => {
  const hash = async (t: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");
  const lg = async (email: string) => call({ action: "login", credential: await googleToken({ email, name: email }) });
  const me = (token: string) => call({ action: "me", token });
  const W8 = Object.fromEntries((TABLE.sessions as J[]).map((x) => [x.id, x]));
  const put = (id: string, who: string, got: R, okk: boolean) => res.push({ action: `login · 세션[${W8[id].label}]`, col: who, want: W8[id].expect, status: got.status,
    said: `${got.status}${got.json.code ? " " + got.json.code : ""}${got.json.state ? " state " + got.json.state : ""}${got.json.token ? " 열쇠 받음" : ""}`, ok: okk, measured: true });
  for (const c of ["own", "adm", "ed", "vw", "none", "oc", "ows"]) {
    const g = await lg(c === "own" ? "owner@test.kr" : `pt-${c}@test.kr`);
    const m = g.json.token ? await me(g.json.token) : { status: 0, json: {} };
    put("ok", c, g, g.status === 200 && g.json.ok === true && typeof g.json.token === "string" && m.status === 200);
  }
  const noKey = (g: R, st: string) => g.status === 200 && g.json.ok === false && g.json.state === st && !g.json.token;
  const pd = await lg("pt-pend@test.kr");
  put("pend", "pend", pd, noKey(pd, "pending"));
  const nw = await lg("pt-new@test.kr");
  const [nu] = await sql`select status from core.users where email = 'pt-new@test.kr'`;
  put("new", "new", nw, noKey(nw, "pending") && nu?.status === "pending");
  // 차단 계정: 승인 → 열쇠 받음 → 원장이 차단 → 다시 로그인 · 쥔 열쇠로 me
  await lg("pt-blk@test.kr");
  ok((await call({ action: "userSave", token: T.own, email: "pt-blk@test.kr", status: "approved", memberships: [] })).status === 200, "차단 계정 승인");
  const held = (await lg("pt-blk@test.kr")).json.token as string;
  ok(held, "차단 전 열쇠");
  ok((await call({ action: "userSave", token: T.own, email: "pt-blk@test.kr", status: "blocked", memberships: [] })).status === 200, "차단");
  const b = await lg("pt-blk@test.kr");
  put("blk", "blk", b, noKey(b, "blocked"));
  const bh = await me(held);
  put("blkHeld", "blk", bh, bh.status === 401 && bh.json.code === "no_session");
  const [{ n: f0 }] = await sql`select count(*)::int as n from core.login_fails`;
  const bad = await call({ action: "login", credential: "x.y.z" });
  const [{ n: f1 }] = await sql`select count(*)::int as n from core.login_fails`;
  put("bad", "누구나", bad, bad.status === 401 && bad.json.code === "google_invalid" && f1 === f0 + 1);
  const ph = await me(T.pend);
  put("pendHeld", "pend", ph, ph.status === 401 && ph.json.code === "no_session");
  const ex = (await lg("pt-vw@test.kr")).json.token as string;
  await sql`update core.sessions set expires_at = now() - interval '1 minute' where token_hash = ${await hash(ex)}`;
  const eh = await me(ex);
  put("expired", "vw", eh, eh.status === 401 && eh.json.code === "no_session");
  const lo = (await lg("pt-vw@test.kr")).json.token as string;
  const out = await call({ action: "logout", token: lo });
  const after = await me(lo);
  put("logoutSelf", "vw", after, out.status === 200 && after.status === 401 && after.json.code === "no_session");
  const other = await me(T.vw);
  put("logoutOther", "vw", other, other.status === 200);
  const [{ n: s0 }] = await sql`select count(*)::int as n from core.sessions`;
  const none = await call({ action: "logout" });
  const [{ n: s1 }] = await sql`select count(*)::int as n from core.sessions`;
  put("logoutNone", "누구나", none, none.status === 200 && s1 === s0);
}});

// 첫 화면 조회에서 사람에 따라 갈리는 것(묶음 5, 표의 home). 승인 대기 계정(pt-pend · pt-new)이 있는 때에 잰다
Deno.test({ name: `표 묶음 ${BATCH}: 첫 화면 조회의 사람별 부분`, ignore: BATCH !== 5, ...opts, fn: async () => {
  const [{ n }] = await sql`select count(*)::int as n from core.users where status = 'pending'`;
  ok(n > 0, "승인 대기 계정이 있어야 원장 카드가 생김");
  for (const h of TABLE.home as J[]) for (const [col, want] of Object.entries(h.expect as Record<string, string>)) {
    const got = await call({ action: "homeData", token: T[col], ws: "weiz" });
    const keys = (k: string) => ((got.json[k] ?? []) as J[]).map((x) => x.key);
    const said = got.status !== 200 ? `${got.status}`
      : h.part === "빈 화면" ? (["cards", "todos", "recent"].every((k) => Array.isArray(got.json[k]) && !got.json[k].length) ? "cards · todos · recent 모두 빈 목록" : `비지 않음(${["cards", "todos", "recent"].map((k) => `${k} ${(got.json[k] ?? []).length}`).join(" · ")})`)
      : keys(h.part.split(".")[0]).includes(h.part.split(".")[1]) ? "있음" : "없음";
    res.push({ action: `homeData.${h.part}`, col, want, status: got.status, said, ok: said === want, measured: true });
  }
}});

// 로고가 다른 작업공간 계정에 가는지(묶음 6, 표의 brand). 원장이 시험 DB 에 가상 로고(1×1 PNG)를 올림: 작업공간 A 센터 로고(doc) · 작업공간 A 공통 위 띠(top)
Deno.test({ name: `표 묶음 ${BATCH}: 로고와 작업공간`, ignore: BATCH !== 6, ...opts, fn: async () => {
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const up = (b: J) => call({ action: "brandSave", token: T.own, ...b, data: PNG });
  const u1 = await up({ ws: OWS, slot: "doc", center: C.Y }), u2 = await up({ ws: OWS, slot: "top" });
  ok(u1.status === 200 && u2.status === 200, `가상 로고 ${JSON.stringify(u1.json)} ${JSON.stringify(u2.json)}`);
  const items = async (token?: string) => ((await call({ action: "brandGet", ...(token ? { token } : {}) })).json.items ?? []) as J[];
  const has = (xs: J[], f: (x: J) => boolean) => xs.some(f) ? "있음" : "없음";
  const isC = (x: J) => x.ws === OWS && x.center === C.Y, isTop = (x: J) => x.ws === OWS && x.slot === "top" && !x.center;
  const bAdm = await items(T.adm), aAdm = await items(T.ows), anon = await items();
  const got: Record<string, [string, string]> = {
    centerOther: [has(bAdm, isC), "adm"], centerMine: [has(aAdm, isC), "ows"], commonOther: [has(bAdm, isTop), "adm"],
    noTokenTop: [has(anon, (x) => x.slot === "top"), "로그인 없음"], noTokenCenter: [has(anon, (x) => !!x.center), "로그인 없음"],
  };
  for (const c of TABLE.brand as J[]) {
    const [said, col] = got[c.id];
    res.push({ action: `brandGet[${c.label}]`, col, want: c.expect, said, ok: String(c.expect).startsWith(said), measured: true });
  }
}});

// 응시 동작의 열쇠(묶음 7, 표의 examCases): 없는 입장 코드 · 세션 토큰 없음 · 틀린 세션 토큰은 막힘
Deno.test({ name: `표 묶음 ${BATCH}: 응시 열쇠`, ignore: BATCH !== 7, ...opts, fn: async () => {
  const B: Record<string, J> = { badCode: { code: "ZZZZZZZZ", name: "가상응시" }, noSession: {}, badSession: { session: "a".repeat(43) } };
  for (const c of TABLE.examCases as J[]) {
    const got = await call({ action: c.action, ...B[c.body] });
    const okk = c.body === "badCode" ? got.status === 200 && got.json.ok === false && !got.json.session && (c.action !== "diagEnter" || ["wrong", "locked"].includes(got.json.reason))
      : got.status === 404 && got.json.code === "session_closed";
    res.push({ action: `${c.action}[${c.label}]`, col: "응시 열쇠", want: c.expect, status: got.status, said: `${got.status}${got.json.code ? " " + got.json.code : ""}${got.json.reason ? " reason " + got.json.reason : ""}${got.json.session ? " 세션 받음" : ""}`, ok: okk, measured: true });
  }
}});

// 영역이 꺼져 있을 때(묶음 6 부터 — 작업공간 B 영역은 씨앗에서 꺼진 채): 관리도 403 area_closed, 원장은 지나감(코드 글 lib/registry.ts:83 — 문서 글은 못 찾음)
//   그 묶음 동작이 쓰는 영역만 잠깐 끄고 잰 뒤 다시 켠다(시험 DB)
// 작업공간 A 전용 길(표의 wsPath): 동작은 두 작업공간 공통이나 한 길만 작업공간 A 전용 — 작업공간 B 에서 그 길로 부르면 원장 · 관리도 404 거절
const WS_PATH_BODY: Record<string, () => J | Promise<J>> = { admProfileSave: () => ({ track_id: Number(S.track), work_manage: true }) };
Deno.test({ name: `표 묶음 ${BATCH}: 작업공간 A 전용 길`, ignore: BATCH !== 10, ...opts, fn: async () => {
  for (const r of ROWS.filter((x) => x.wsPath)) for (const col of ["own", "adm"]) {
    const mk = WS_PATH_BODY[r.action];
    if (!mk) { res.push({ action: `${r.action}[A 전용 길]`, col, want: "막힘(작업공간 A 전용 길)", ok: false, measured: false, why: "요청 모양을 적지 않음" }); continue; }
    const got = await call({ action: r.action, token: T[col], ws: WS, ...(await mk()) });
    res.push({ action: `${r.action}[A 전용 길: ${r.wsPath}]`, col, want: "막힘(404 — 작업공간 A 전용 길)", status: got.status, said: `${got.status}${got.json.code ? " " + got.json.code : ""}`, ok: got.status === 404 && /입시에는 없는 기능/.test(String(got.json.error ?? "")), measured: true });
  }
}});

Deno.test({ name: `표 묶음 ${BATCH}: 영역이 꺼져 있을 때`, ignore: BATCH < 6, ...opts, fn: async () => {
  const rows = ROWS.filter((r) => /^area:/.test(r.who) && !r.special);
  const areas = [...new Set(rows.flatMap((r) => /^area:([^:]+):/.exec(r.who)![1].split("|")))];
  await sql`update core.workspace_areas set ready = false where workspace_id = ${WS} and area = any(${areas})`;
  try {
    for (const r of rows) for (const [col, want0] of [["adm", "막힘(403 area_closed)"], ["own", "열림"]] as const) {
      const want = col === "own" && aOnly(r) ? "막힘(작업공간 A 전용)" : want0;
      const got = await call({ action: r.action, token: T[col], ws: WS, ...(col === "own" ? await aOnlyBody(r) : {}) });
      const okk = col === "adm" ? got.status === 403 && got.json.code === "area_closed" : want.startsWith("막힘") ? aOnlyNo(got) : got.status !== 401 && got.status !== 403;
      res.push({ action: `${r.action}[영역 꺼짐]`, col, want, status: got.status, said: `${got.status}${got.json.code ? " " + got.json.code : ""}`, ok: okk, measured: true });
    }
  } finally { await sql`update core.workspace_areas set ready = true where workspace_id = ${WS} and area = any(${areas})`; }
}});

Deno.test({ name: `표 묶음 ${BATCH}: 결과`, ...opts, fn: async () => {
  if (OUT) await Deno.writeTextFile(OUT, res.map((x) => JSON.stringify(x)).join("\n") + "\n");
  const measured = res.filter((x) => x.measured), bad = measured.filter((x) => !x.ok || x.ctlOk === false), un = res.filter((x) => !x.measured);
  console.log(`묶음 ${BATCH}: 동작 ${ROWS.length} · 칸 ${res.length}(묶음별 권한 ${res.filter((x) => x.action.includes(".")).length} · 담당 강사 ${res.filter((x) => x.action.includes("(담당 강사)")).length} 포함) · 잰 칸 ${measured.length} · 맞음 ${measured.length - bad.length} · 아님 ${bad.length} · 못 잼 ${un.length}`);
  for (const x of bad) console.log(`  아님 ${x.action} × ${x.col}: 기대 ${x.want} · 받음 ${x.said ?? x.status}${x.code ? " " + x.code : ""}${x.ctlOk === false ? ` · 대조 ${x.ctl}` : ""}`);
  for (const x of un) console.log(`  못 잼 ${x.action} × ${x.col}: ${x.why}`);
  await sql.end(); await jwks.shutdown(); await homepage.close(); await store.close();
  ok(bad.length === 0 && un.length === 0, `표와 다른 칸 ${bad.length} · 못 잰 칸 ${un.length}`);
}});
