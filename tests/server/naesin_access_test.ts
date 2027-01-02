// 내신·기출 분석 서버 동작 전부(62개 — 시험지 사진·PDF 올려 분석 15개 포함) × 계정 표 — 화면을 거치지 않고 직접 부른다(품질 기준 C1·C2).
//   (가) 승인 대기: 승인된 뒤 받은 세션을 쥔 채 계정만 대기로 바뀐 사람 → 모든 동작 401
//   (나) 권한 없는 선생님: 같은 작업공간에 학생 명부 열람만 있음 → 403 / (나-2) 열람만 있는 선생님은 입력·관리 동작이 403
//   (다) 다른 센터 선생님: 두 영역 관리 + 학생 명부 입력 권한이지만 센터 범위가 다른 센터 → 이 센터 자료는 읽기·쓰기 모두 403/404
//   (라) 다른 작업공간 계정: 다른 작업공간의 관리자 → 이 작업공간으로 부르면 403, 자기 작업공간 이름으로 이 센터 번호를 넣어도 403/404
//   대조(통제): 이 센터만 맡은 관리자는 같은 요청이 200 이어야 한다(요청 모양이 맞아서 막힌 것이 권한 때문임을 보임).
//   단, 그만둔 동작(naesinPushHonors — 우수자 그림 보내기, 2026-12-14)은 대조 계정도 410 kind_retired 여야 한다(권한 막기는 위와 같음).
// 막혀야 하는 호출을 모두 부른 앞뒤로 내신·분석·학교·센터 표 전체의 지문(md5)을 견줘, 막힌 호출이 아무것도 바꾸지 않았음을 본다.
// 센터 자료가 없는 동작(처음 화면·선택 목록·존칭 검사)은 설계상 열려 있으므로, 응답에 이 센터의 자료(표지 글자·센터 번호)가 섞이지 않는지 본다(C2).
// 끝에 동작 × 계정 표를 출력한다. 로컬 Postgres(db_reset 후), 주소는 SUPABASE_DB_URL.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { serveHomepage } from "./fake_homepage.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";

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
// [홈페이지로 보내기](항목 99) 대조 계정이 200 을 받도록 가짜 수신 서버(센터 짝은 준비에서 이 센터 번호로)
const HP_SECRET = "access-test-homepage-secret-0123456789abcdef";
const homepage = serveHomepage(testPort("WHUB_TEST_HOMEPAGE_PORT", 8093), HP_SECRET);
Deno.env.set("WHUB_HOMEPAGE_INGEST_URL", homepage.url);
Deno.env.set("WHUB_HOMEPAGE_INGEST_SECRET", HP_SECRET);
// 시험지 사진·PDF 올려 분석(항목 150): 가짜 저장소(올릴·보기 주소) + 가짜 AI(밖으로 나가지 않음 — 모든 AI 호출에 빈 결과 {"fixes":[]}.
//   준비에서 AI 키를 넣으므로 존칭·오타 검사(anaSpell)도 이 빈 결과로 200. 시험지 분석 작업은 뒤에서 돌다 모양이 달라 실패로 끝나도 이 시험과 무관)
const store = serveStorage(testPort("WHUB_TEST_STORE_PORT", 8095));
Deno.env.set("SUPABASE_URL", store.url);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", FAKE_KEY);
const realFetch = globalThis.fetch;
globalThis.fetch = ((u: string | URL | Request, init?: RequestInit) => String(u instanceof Request ? u.url : u).startsWith("https://generativelanguage.googleapis.com/")
  ? Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"fixes":[]}' }] } }] }), { headers: { "content-type": "application/json" } }))
  : realFetch(u, init)) as typeof fetch;
const { handle } = await import("../../supabase/functions/api/handler.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
type R = { status: number; json: J };
async function call(body: J): Promise<R> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {}, C: Record<string, number> = {};
const W = (who: string, action: string, b: J = {}, ws = "weiz") => call({ action, token: T[who], ws, ...b });
const ok200 = (r: R, m = "") => { deepStrictEqual(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
const Y = 2026;
// 표지 글자: 이 센터(작업공간 A·센터 1)에만 있는 가상 자료. 다른 계정의 응답에 이 글자가 보이면 섞인 것
const MARK = ["접근소라중", "가상표가", "접근표메모", "접근표총평", "접근표문항", "접근표노트", "접근표코드"];
const S: J = {}; // 만든 자료 번호
const key = (o: J = {}) => ({ school_id: S.school, school_year: Y, subject: "수학", grade: 2, semester: 1, period: "중간", ...o });

/** 동작 하나: 필요한 단계, 범위(center = 이 센터 자료 · ws = 작업공간 공통 선택 목록 · none = 센터 자료 없음), 요청 모양(부를 때 만듦) */
interface Spec { name: string; need: "viewer" | "editor" | "admin"; scope: "center" | "ws" | "none"; body: () => J | Promise<J>; ctl?: string; retired?: boolean }
const latest = async (action: string, id: number) => ((ok200(await W("owner", action, { id }))).rows as J[])[0].id as number;
const SPECS: Spec[] = [
  { name: "naesinBoot", need: "viewer", scope: "none", body: () => ({ area: "scores_naesin" }) },
  { name: "naesinPick", need: "viewer", scope: "center", body: () => ({ area: "scores_naesin", center_id: C.A, school_year: Y, subject: "수학" }) },
  { name: "naesinExamList", need: "viewer", scope: "center", body: () => ({ center_id: C.A, school_year: Y }) },
  { name: "naesinExamGet", need: "viewer", scope: "center", body: () => ({ id: S.exam }) },
  { name: "naesinQuery", need: "viewer", scope: "center", body: () => ({ center_id: C.A, subject: "수학", school_year: Y }) },
  { name: "naesinRev", need: "viewer", scope: "center", body: () => ({ id: S.exam }) },
  { name: "naesinChanged", need: "viewer", scope: "center", body: () => ({ id: S.exam, since: new Date(Date.now() - 600000).toISOString() }) },
  { name: "naesinPing", need: "viewer", scope: "center", body: () => ({ id: S.exam }) },
  { name: "naesinLog", need: "viewer", scope: "center", body: () => ({ id: S.exam }) },
  { name: "naesinExamEnsure", need: "editor", scope: "center", body: () => ({ center_id: C.A, school_year: Y, semester: 2, period: "기말", subject: "수학" }) },
  { name: "naesinStudents", need: "editor", scope: "center", body: () => ({ id: S.exam, q: "가상" }) },
  { name: "naesinStudentAdd", need: "editor", scope: "center", body: () => ({ center_id: C.A, school_year: Y, school_id: S.school, grade_at: "중2", name: "가상표나" }) },
  { name: "naesinRowAdd", need: "editor", scope: "center", body: () => ({ id: S.exam, school_id: S.school, grade_at: "중2", student_id: S.student }) },
  { name: "naesinCell", need: "editor", scope: "center", body: async () => ({ id: S.exam, attempt_id: S.row, field: "memo", value: "통제메모", from: (await rowNow()).memo }) },
  { name: "naesinPaste", need: "editor", scope: "center", body: async () => ({ id: S.exam, cells: [{ attempt_id: S.row, field: "rank_grade", value: "2", from: (await rowNow()).rank_grade }] }) },
  { name: "naesinUndo", need: "editor", scope: "center", body: async () => ({ id: S.exam, log_id: await latest("naesinLog", S.exam) }) },
  { name: "naesinRowDelete", need: "editor", scope: "center", body: () => ({ id: S.exam, attempt_id: S.row }) },
  { name: "naesinRowRestore", need: "editor", scope: "center", body: () => ({ id: S.exam, attempt_id: S.row }) },
  { name: "naesinSubjectSave", need: "admin", scope: "center", body: () => ({ center_id: C.A, name: "접근표과목", layout: "basic" }) },
  { name: "naesinSubjectMove", need: "admin", scope: "center", body: () => ({ center_id: C.A, id: S.subject, dir: "down" }) },
  { name: "anaList", need: "viewer", scope: "center", body: () => ({ center_id: C.A, school_year: Y, subject: "수학" }) },
  { name: "anaGet", need: "viewer", scope: "center", body: () => key() },
  { name: "anaSheet", need: "viewer", scope: "center", body: () => key() },
  { name: "anaStamp", need: "viewer", scope: "center", body: () => key() },
  { name: "anaScores", need: "viewer", scope: "center", body: () => key() },
  { name: "anaLog", need: "viewer", scope: "center", body: () => ({ id: S.paper }) },
  { name: "anaStats", need: "viewer", scope: "center", body: () => ({ center_id: C.A, school_year: Y, subject: "수학", level: "중" }) },
  { name: "anaCodes", need: "viewer", scope: "ws", body: () => ({}) },
  { name: "anaEnsure", need: "editor", scope: "center", body: () => key({ semester: 2, period: "기말" }) },
  { name: "anaCell", need: "editor", scope: "center", body: async () => ({ id: S.paper, q_id: S.q, field: "content", value: "통제 세부 내용", from: (await qNow(S.q)).content }) },
  { name: "anaCells", need: "editor", scope: "center", body: async () => ({ id: S.paper, cells: [{ q_id: S.q, field: "qtype", value: "통제유형", from: (await qNow(S.q)).qtype }] }) },
  { name: "anaRowAdd", need: "editor", scope: "center", body: () => ({ id: S.paper, values: { no: "2", form: "객관식" } }) },
  { name: "anaRowMove", need: "editor", scope: "center", body: async () => ({ id: S.paper, q_id: S.q, dir: "down", over: (await sheetNow()).questions[1]?.id ?? S.q }) },
  { name: "anaRowDelete", need: "editor", scope: "center", body: async () => ({ id: S.paper, q_id: (await sheetNow()).questions.at(-1)?.id ?? S.q }) },
  { name: "anaUndo", need: "editor", scope: "center", body: async () => ({ id: S.paper, log_id: await latest("anaLog", S.paper) }) },
  { name: "anaUpload", need: "editor", scope: "center", body: async () => ({ id: S.paper, base: (await sheetNow()).paper.ver, comment: "통제 올린 총평" }) },
  { name: "anaSave", need: "editor", scope: "center", body: async () => ({ ...key(), base: (await sheetNow()).paper.ver, force: true, comment: "통제 저장", questions: [{ no: "1", form: "객관식", content: "통제 문항" }] }) },
  { name: "anaRestore", need: "editor", scope: "center", body: async () => ({ ...key(), base: (await sheetNow()).paper.ver }) },
  { name: "anaPushHomepage", need: "admin", scope: "center", body: () => key() },
  { name: "anaPushPreview", need: "admin", scope: "center", body: () => key() },
  // 우수자 그림 보내기는 그만둔 유형(2026-12-14): 권한·센터 범위는 그대로 막고, 대조 계정은 200 대신 410 kind_retired(아무것도 보내지 않음)
  { name: "naesinPushHonors", need: "admin", scope: "center", retired: true, body: () => ({ center_id: C.A, school_year: Y, semester: 1, period: "중간", subject: "수학", school_name: "센터 전체", grade: "전체",
    caption: "", consent_checked: true, image: { mime: "image/png", data_base64: btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13)) } }) },
  { name: "naesinPushHonorsList", need: "admin", scope: "center", body: () => ({ center_id: C.A, school_year: Y, semester: 1, period: "기말", subject: "수학", cut: 90,
    groups: ["중1", "중2", "중3", "고등"], caption: "", consent_checked: true }) },
  { name: "anaSpell", need: "editor", scope: "none", body: () => ({ items: [{ id: "c", text: "가상 글 입니다" }] }) },
  { name: "anaCounts", need: "admin", scope: "center", body: () => ({ center_id: C.A }) },
  { name: "anaCenterSave", need: "admin", scope: "center", body: () => ({ center_id: C.A, display_name: "통제 표시 이름" }) },
  { name: "anaCodesSave", need: "admin", scope: "ws", body: () => ({ kind: "form", subject: "수학", level: "중", names: ["통제코드"] }), ctl: "owner" }, // 선택 목록은 작업공간 공통이라 센터 한정 관리자는 못 고침(검수 L-3) → 대조는 원장
  { name: "anaImport", need: "admin", scope: "center", body: () => ({ center_id: C.A, subject: "수학", groups: [{ school: "접근소라중", year: Y, grade: 2, semester: 2, term: "중간", questions: [{ no: "1", form: "객관식" }] }] }) },
  { name: "anaDelete", need: "admin", scope: "center", body: async () => ({ ...key(), base: (await sheetNow()).paper.ver }) },
  // 시험지 사진·PDF 올려 분석(항목 150): 상태마다 미리 만든 가상 분석(준비의 aiRun)으로 부른다
  { name: "anaAiReady", need: "viewer", scope: "none", body: () => ({}) },
  { name: "anaAiCheck", need: "editor", scope: "center", body: () => key({ grade: 3, semester: 2, period: "기말" }) },
  { name: "anaAiFigures", need: "viewer", scope: "center", body: () => key() },
  { name: "anaAiStart", need: "editor", scope: "center", body: () => ({ ...key({ grade: 3, semester: 2, period: "기말" }), files: [{ kind: "pdf", size: 10 }], pages: [{ file: 1 }], client_key: "access-start-0001" }) },
  { name: "anaAiUploaded", need: "editor", scope: "center", body: () => ({ run_id: S.runUp }) },
  { name: "anaAiGet", need: "viewer", scope: "center", body: () => ({ run_id: S.runReview }) },
  { name: "anaAiImage", need: "viewer", scope: "center", body: () => ({ run_id: S.runReview, page_key: "f1p1", which: "image" }) },
  { name: "anaAiRotate", need: "editor", scope: "center", body: () => ({ run_id: S.runRotate, step: "sign" }) },
  { name: "anaAiMeta", need: "editor", scope: "center", body: () => ({ run_id: S.runMeta, choice: "sheet" }) },
  { name: "anaAiRedo", need: "editor", scope: "center", body: () => ({ run_id: S.runRedo, what: "orient" }) },
  { name: "anaAiCancel", need: "editor", scope: "center", body: () => ({ run_id: S.runCancel }) },
  { name: "anaAiDraft", need: "editor", scope: "center", body: async () => ({ run_id: S.runReview, draft_ver: await draftVer(S.runReview), questions: [{ no: "1", content: "통제 초안" }], comment: "", author: "" }) },
  // 원문 고치기는 창을 연 때의 고친 때(base)를 보낸다(검수 Rv286 ③) — 지금 값
  { name: "anaAiPageEdit", need: "editor", scope: "center", body: async () => ({ run_id: S.runReview, page_key: "f1p1", transcript: { note: "통제 원문" },
    base: (await sql`select coalesce(edited_at::text, '') as ea from exam_analysis.ai_pages where run_id = ${S.runReview} and page_key = 'f1p1'`)[0].ea }) },
  { name: "anaAiPageEdits", need: "viewer", scope: "center", body: () => ({ run_id: S.runReview, page_key: "f1p1" }) },
  { name: "anaAiHwpx", need: "viewer", scope: "center", body: () => ({ run_id: S.runReview }) },
  // AI 대상 과목·단원 설명(0037)은 작업공간 공통이라 센터 한정 관리자는 못 고침 → 대조는 원장
  { name: "anaAiSubjectsSave", need: "admin", scope: "ws", body: () => ({ subjects: ["수학", "과학"] }), ctl: "owner" },
  { name: "anaUnitNotes", need: "viewer", scope: "none", body: () => ({ subject: "수학", level: "중" }) },
  // 단원은 두 작업공간 선택 목록에 준비에서 넣어 둠(다른 작업공간 관리자가 자기 작업공간에 저장하는 열린 호출도 같은 단원 이름)
  { name: "anaUnitNoteSave", need: "admin", scope: "ws", ctl: "owner", body: () => ({ subject: "수학", level: "중", name: "[중2] 통제 단원", note: "통제 설명" }) },
  { name: "anaAiConfirm", need: "editor", scope: "center", body: async () => ({ run_id: S.runConfirm, draft_ver: await draftVer(S.runConfirm) }) },
  { name: "anaAiPrompts", need: "admin", scope: "ws", body: () => ({}) },
  // 지시문은 작업공간 공통이라 센터 한정 관리자는 못 고침 → 대조는 원장. base 0 = 처음 넣는 지시문(작업공간 A 에는 이 키가 없음)
  { name: "anaAiPromptSave", need: "admin", scope: "ws", body: () => ({ key: "analyze_english", content: "통제 지시문", base: 0 }), ctl: "owner" },
];
const draftVer = async (id: number) => (await sql`select draft_ver from exam_analysis.ai_runs where id = ${id}`)[0].draft_ver as number;
const rowNow = async () => (ok200(await W("owner", "naesinExamGet", { id: S.exam })).rows as J[]).find((r) => r.id === S.row)!;
const sheetNow = async () => ok200(await W("owner", "anaSheet", key()));
const qNow = async (id: number) => ((await sheetNow()).questions as J[]).find((q) => q.id === id)!;

/** 계정(열): 이름 · 부를 작업공간 · 막혀야 하는지(동작별) */
interface Col { id: string; label: string; who: string; ws: string; deny: (s: Spec) => boolean }
const COLS: Col[] = [
  { id: "pend", label: "(가) 승인 대기", who: "pend", ws: "weiz", deny: () => true },
  { id: "noperm", label: "(나) 권한 없음", who: "noperm", ws: "weiz", deny: () => true },
  { id: "vw", label: "(나-2) 열람만", who: "vw", ws: "weiz", deny: (s) => s.need !== "viewer" },
  { id: "oc", label: "(다) 다른 센터", who: "oc", ws: "weiz", deny: (s) => s.scope === "center" || s.name === "anaCodesSave" || s.name === "anaAiPromptSave" || s.name === "anaAiSubjectsSave" || s.name === "anaUnitNoteSave" },
  { id: "owA", label: "(라) 다른 작업공간→이 작업공간", who: "ow", ws: "weiz", deny: () => true },
  { id: "owB", label: "(라) 다른 작업공간→자기 작업공간+이 센터 번호", who: "ow", ws: "yonsei", deny: (s) => s.scope === "center" },
  { id: "ctl", label: "대조: 이 센터 관리자", who: "ctl", ws: "weiz", deny: () => false },
];
const DENY = new Set([401, 403, 404]);
const cell: Record<string, Record<string, string>> = {};
const put = (a: string, c: string, v: string) => { (cell[a] ??= {})[c] = v; };
const leaks = (r: R) => { const s = JSON.stringify(r.json); return MARK.filter((m) => s.includes(m)).concat(JSON.stringify(r.json.centers ?? []).includes(`"id":${C.A},`) ? ["이 센터 번호"] : []); };

async function snapshot(): Promise<string> {
  const tabs = await sql`select table_schema as s, table_name as t from information_schema.tables
                         where table_type = 'BASE TABLE' and (table_schema in ('assess', 'exam_analysis', 'org', 'people') or (table_schema = 'core' and table_name not in ('sessions', 'users')))
                         order by 1, 2`;
  const out: string[] = [];
  for (const { s, t } of tabs) {
    const [{ h }] = await sql.unsafe(`select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from "${s}"."${t}" x`);
    out.push(`${s}.${t}=${h}`);
  }
  return out.join("\n");
}

/** 시험지 사진·PDF 올려 분석 대조용 가상 분석(상태마다 하나, 열쇠는 서로 다르게): 검수(초안·원문·쪽 그림)·확정·회전·미스매칭(학년도)·취소·다시(방향)·올림 확인 */
async function aiRuns() {
  await sql`insert into core.settings (key, value) values ('gemini_key', '"access-test-key"'::jsonb), ('gemini_model', '"access-test-model"'::jsonb)
    on conflict (key) do update set value = excluded.value`;
  for (const k of ["common", "orient", "read", "analyze_basic", "summary"]) {
    await sql`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('weiz', 'exam_analysis', ${k}, 1, '가상 지시문', 'owner@test.kr')`;
  }
  const draft = { questions: [{ no: "1", form: "", source: "", qtype: "", unit: "", difficulty: "", variant: "", content: "통제 문항", note: "" }], comment: "", author: "" };
  const all = ["school", "year", "grade", "semester", "period", "subject"];
  const meta = { mismatch: true, blocked: false, unknown: [], fields: Object.fromEntries(all.map((f) => [f, f === "year" ? { state: "mismatch", cur: Y, sheet: Y + 1, text: "" } : { state: "match", cur: "", sheet: null, text: "" }])) };
  const mk = async (grade: number, semester: number, period: string, status: string, o: { draft?: boolean; meta?: boolean; page?: string } = {}) => {
    const [r] = await sql`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, draft, draft_ver, meta_check, created_by)
      values ('weiz', ${S.school}, ${Y}, '수학', ${grade}, ${semester}, ${period}, '{}'::jsonb, ${status}, ${o.draft ? sql.json(draft) : null}, ${o.draft ? 1 : 0},
              ${o.meta ? sql.json(meta) : null}, 'owner@test.kr') returning id::int as id`;
    const src = `weiz/${r.id}/src/1.pdf`, th = `weiz/${r.id}/page/1_t.jpg`, im = `weiz/${r.id}/page/1.jpg`;
    const [f] = await sql`insert into exam_analysis.ai_files (run_id, seq, kind, storage_bucket, storage_path) values (${r.id}, 1, 'pdf', 'exam-papers', ${src}) returning id`;
    await sql`insert into exam_analysis.ai_pages (run_id, file_id, seq, page_key, thumb_path, image_path, status) values (${r.id}, ${f.id}, 1, 'f1p1', ${th}, ${im}, ${o.page ?? "pending"})`;
    store.files.set(`exam-papers/${src}`, new TextEncoder().encode("%PDF-1.4 가상"));
    for (const p of [th, im]) store.files.set(`exam-papers/${p}`, new Uint8Array([0xff, 0xd8, 0xff, 0x00]));
    return r.id as number;
  };
  S.runReview = await mk(1, 1, "중간", "review", { draft: true, page: "read" });
  S.runConfirm = await mk(1, 1, "기말", "review", { draft: true, page: "read" });
  S.runRotate = await mk(1, 2, "중간", "rotate", { page: "oriented" });
  S.runMeta = await mk(1, 2, "기말", "meta", { meta: true, page: "read" });
  S.runCancel = await mk(3, 1, "중간", "review", { draft: true, page: "read" });
  S.runRedo = await mk(3, 1, "기말", "orienting");
  S.runUp = await mk(3, 2, "중간", "uploading");
}

Deno.test({ name: "준비: 두 영역 켜기·계정 7종·이 센터의 가상 자료(학교·학생·내신 시험·줄·바뀐 내역·기출 시험·문항·선택 목록)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  // 센터는 이름을 적지 않고 me 의 순서(작업공간별 정렬)로: 센터 1·센터 2 = 작업공간 A 의 첫째·둘째, 센터 Y = 작업공간 B 의 첫째
  const cs = (await call({ action: "me", token: T.owner })).json.centers as J[];
  const wsc = (ws: string) => cs.filter((c) => c.workspace_id === ws);
  C.A = wsc("weiz")[0]?.id; C.B = wsc("weiz")[1]?.id; C.Y = wsc("yonsei")[0]?.id;
  ok(C.A && C.B && C.Y, "시험 DB 의 센터");
  await sql`update core.workspace_areas set ready = true where area in ('scores_naesin', 'analysis')`;
  const m = (ws: string, area: string, role: string, cids: number[] | null = null) => ({ workspace_id: ws, area, role, center_ids: cids });
  const both = (ws: string, role: string, cids: number[] | null = null) => [m(ws, "scores_naesin", role, cids), m(ws, "analysis", role, cids), m(ws, "students", "editor", cids), ...(ws === "weiz" ? [m(ws, "homepage_push", role, cids)] : [])]; // homepage_push = 보내기만 따로 주는 권한(0046, 작업공간 A 만)
  const accounts: [string, J[]][] = [["pend", both("weiz", "admin")], ["noperm", [m("weiz", "students", "viewer")]], ["vw", [m("weiz", "scores_naesin", "viewer"), m("weiz", "analysis", "viewer")]],
    ["oc", both("weiz", "admin", [C.B])], ["ow", both("yonsei", "admin")], ["ctl", both("weiz", "admin", [C.A])]];
  for (const [u, ms] of accounts) {
    await login(`acc-${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `acc-${u}@test.kr`, status: "approved", memberships: ms }), u);
    T[u] = await login(`acc-${u}@test.kr`);
    ok(T[u], `${u} 세션`);
  }
  // (가) 승인 뒤 받은 세션을 쥔 채 계정만 대기로(세션은 지우지 않음 — 서버가 승인 상태로 막는지 본다)
  await sql`update core.users set status = 'pending' where email = 'acc-pend@test.kr'`;
  ok200(await W("owner", "naesinSubjectSave", { center_id: C.A, name: "수학", layout: "basic" }));
  ok200(await W("owner", "naesinSubjectSave", { center_id: C.B, name: "수학", layout: "basic" }));
  ok200(await W("owner", "naesinSubjectSave", { center_id: C.Y, name: "수학", layout: "basic" }, "yonsei"));
  for (const [ws, c, n] of [["weiz", C.A, "접근소라중"], ["weiz", C.B, "접근다래중"], ["yonsei", C.Y, "접근별빛중"]] as [string, number, string][]) {
    const [s] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values (${ws}, ${c}, ${n}, '중', 1) returning id::int as id`;
    if (c === C.A) S.school = s.id;
  }
  S.subject = (ok200(await W("owner", "naesinBoot", {})).subjects as J[]).find((s) => s.center_id === C.A && s.name === "수학")!.id;
  S.student = ok200(await W("owner", "naesinStudentAdd", { center_id: C.A, school_year: Y, school_id: S.school, grade_at: "중2", name: "가상표가" })).student.id;
  S.exam = ok200(await W("owner", "naesinExamEnsure", { center_id: C.A, school_year: Y, semester: 1, period: "중간", subject: "수학" })).id;
  ok200(await W("owner", "naesinRowAdd", { id: S.exam, school_id: S.school, grade_at: "중2", student_id: S.student, score: "88" }));
  S.row = (ok200(await W("owner", "naesinExamGet", { id: S.exam })).rows as J[])[0].id;
  ok200(await W("owner", "naesinCell", { id: S.exam, attempt_id: S.row, field: "memo", value: "접근표메모", from: "" }));
  ok200(await W("owner", "anaSave", { ...key(), base: 0, comment: "접근표총평", questions: [{ no: "1", form: "객관식", content: "접근표문항" }] }));
  const sh = await sheetNow();
  S.paper = sh.paper.id; S.q = sh.questions[0].id;
  ok200(await W("owner", "anaCell", { id: S.paper, q_id: S.q, field: "content", value: "접근표문항\n[메모] 접근표노트", from: "접근표문항" }));
  ok200(await W("owner", "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["접근표코드"] }));
  for (const w of ["weiz", "yonsei"]) await sql`insert into exam_analysis.codes (workspace_id, kind, subject, level, name, sort) values (${w}, 'unit', '수학', '중', '[중2] 통제 단원', 99)`;
  Deno.env.set("WHUB_HOMEPAGE_CENTER_MAP", JSON.stringify({ [String(C.A)]: "songdo" }));
  // 우수자 명단 보내기 대조용: 1학기 기말에 90점 이상 한 줄(다른 동작이 쓰지 않는 시험)
  S.examHon = ok200(await W("owner", "naesinExamEnsure", { center_id: C.A, school_year: Y, semester: 1, period: "기말", subject: "수학" })).id;
  ok200(await W("owner", "naesinRowAdd", { id: S.examHon, school_id: S.school, grade_at: "중2", student_id: S.student, score: "95" }));
  await aiRuns();
  deepStrictEqual(SPECS.length, 69, "내신·기출 분석 서버 동작 수(areas/naesin·areas/analysis 의 defineAction 수와 같아야 함)");
}});

Deno.test({ name: "서버 동작 목록이 표와 같음(새 동작이 생기면 이 표에 넣어야 통과)", ...opts, fn: async () => {
  const names: string[] = [];
  for (const d of ["naesin", "analysis"]) for await (const f of Deno.readDir(new URL(`../../supabase/functions/api/areas/${d}/`, import.meta.url))) {
    const src = await Deno.readTextFile(new URL(`../../supabase/functions/api/areas/${d}/${f.name}`, import.meta.url));
    for (const mm of src.matchAll(/name: "(\w+)", who:/g)) names.push(mm[1]);
  }
  deepStrictEqual(names.sort(), SPECS.map((s) => s.name).sort());
}});

Deno.test({ name: "막혀야 하는 호출: 모두 401/403/404 이고, 앞뒤로 DB 가 그대로", ...opts, fn: async () => {
  const before = await snapshot();
  const bad: string[] = [];
  for (const s of SPECS) for (const c of COLS) {
    if (!c.deny(s)) continue;
    const r = await W(c.who, s.name, await s.body(), c.ws);
    const lk = leaks(r);
    put(s.name, c.id, `${r.status}${r.json.code ? " " + r.json.code : ""}`);
    if (!DENY.has(r.status) || lk.length) bad.push(`${s.name} × ${c.label}: ${r.status} ${JSON.stringify(r.json).slice(0, 200)} ${lk.join(",")}`);
    if (c.id === "pend" && r.status !== 401) bad.push(`${s.name} × 승인 대기: 401 이 아님(${r.status})`);
  }
  // 센터 한정 관리자는 작업공간 공통 선택 목록을 못 고침(검수 L-3)
  const cw = await W("ctl", "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["막혀야함"] });
  if (cw.status !== 403) bad.push(`anaCodesSave × 센터 한정 관리자: ${cw.status}`);
  deepStrictEqual(bad, [], "뚫린 곳");
  deepStrictEqual(await snapshot(), before, "막힌 호출이 DB 를 바꿈");
}});

Deno.test({ name: "설계상 열린 호출(센터 자료 없음·작업공간 공통): 이 센터 자료가 섞이지 않음, 다른 작업공간 선택 목록은 그대로", ...opts, fn: async () => {
  const wsCodes = async () => JSON.stringify(ok200(await W("owner", "anaCodes", {})).codes);
  const before = await wsCodes();
  const bad: string[] = [];
  for (const s of SPECS) for (const c of COLS) {
    if (c.deny(s) || c.id === "ctl" || c.id === "vw") continue;
    const r = await W(c.who, s.name, await s.body(), c.ws);
    const lk = s.name === "anaCodes" && c.id === "oc" ? [] : leaks(r); // 선택 목록은 작업공간 모든 센터 공통(결정 Q-14) — 같은 작업공간 다른 센터에는 보이는 것이 맞음
    put(s.name, c.id, `${r.status} 열림${lk.length ? " 섞임!" : s.name === "anaCodes" && c.id === "oc" ? "(공통 목록)" : "(섞임 0)"}`);
    if (r.status !== 200 || lk.length) bad.push(`${s.name} × ${c.label}: ${r.status} ${lk.join(",")}`);
  }
  deepStrictEqual(bad, []);
  deepStrictEqual(await wsCodes(), before, "다른 작업공간 관리자가 자기 목록을 고쳐도 이 작업공간 목록은 그대로");
}});

Deno.test({ name: "열람만 있는 선생님의 읽기, 대조 계정(이 센터 관리자)의 읽기·쓰기는 200", ...opts, fn: async () => {
  const bad: string[] = [];
  for (const s of SPECS) {
    if (s.need === "viewer") {
      const r = await W("vw", s.name, await s.body());
      put(s.name, "vw", `${r.status} 열림`);
      if (r.status !== 200) bad.push(`${s.name} × 열람: ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
    }
    const r = await W(s.ctl ?? "ctl", s.name, await s.body());
    put(s.name, "ctl", `${r.status}${r.json.conflict ? " (충돌 안내)" : ""}${s.ctl ? " (원장)" : ""}${s.retired ? ` ${r.json.code}(그만둔 유형)` : ""}`);
    if (s.retired ? r.status !== 410 || r.json.code !== "kind_retired" : r.status !== 200) bad.push(`${s.name} × 대조: ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
  }
  deepStrictEqual(bad, []);
}});

Deno.test({ name: "3차 점검: 센터 한정 관리자의 일괄 가져오기는 공통 선택 목록에 새 값을 붙이지 않음(전체 관리는 그대로 붙임) · 명부 새 학생은 학생 영역이 닫히면 막힘", ...opts, fn: async () => {
  const codes = async (names: string[]) => (await sql`select name from exam_analysis.codes where workspace_id = 'weiz' and name = any(${names})`).map((r) => r.name as string).sort();
  const imp = (who: string, grade: number, form: string, qtype: string) => W(who, "anaImport", { center_id: C.A, subject: "수학", groups: [{ school: "접근소라중", year: Y, grade, semester: 2, term: "기말", questions: [{ no: "1", form, qtype, content: "가져온 문항" }] }] });
  // 센터 한정 관리자(ctl): 시험지는 저장되지만(문항 값 그대로) 작업공간 공통 목록에는 붙지 않는다(anaCodesSave wideOnly 와 같은 격리, B-1)
  deepStrictEqual(ok200(await imp("ctl", 3, "센터한정형식", "센터한정유형")).exams, 1);
  deepStrictEqual(await codes(["센터한정형식", "센터한정유형"]), [], "센터 한정 관리자가 공통 목록에 새 값을 붙임");
  const q = (ok200(await W("owner", "anaSheet", key({ grade: 3, semester: 2, period: "기말" }))).questions as J[])[0];
  deepStrictEqual([q.form, q.qtype], ["센터한정형식", "센터한정유형"], "문항 값은 그대로 저장");
  // 전체 관리(원장): 지금처럼 새 값이 목록 끝에 붙는다
  ok200(await imp("owner", 1, "전체관리형식", "전체관리유형"));
  deepStrictEqual(await codes(["전체관리형식", "전체관리유형"]), ["전체관리유형", "전체관리형식"].sort(), "전체 관리의 자동 추가가 사라짐");
  // naesinStudentAdd: 학생 명부 영역이 닫히면(원장 아님) 입력 권한이 있어도 403(areaOpen, C-3). 원장은 닫혀도 된다
  const add = (who: string, name: string) => W(who, "naesinStudentAdd", { center_id: C.A, school_year: Y, school_id: S.school, grade_at: "중2", name });
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'students'`;
  try {
    const r = await add("ctl", "가상닫힘가");
    deepStrictEqual([r.status, r.json.code], [403, "forbidden"], JSON.stringify(r.json));
    ok200(await add("owner", "가상닫힘나"), "원장은 닫힌 영역도");
  } finally { await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'students'`; }
  ok200(await add("ctl", "가상닫힘다"), "다시 열면 센터 관리자도");
}});

Deno.test({ name: "동작 × 계정 표 출력", ...opts, fn: () => {
  const head = `| 동작 | 단계 | 범위 | ${COLS.map((c) => c.label).join(" | ")} |`;
  const lines = [head, `|${"---|".repeat(COLS.length + 3)}`, ...SPECS.map((s) => `| ${s.name} | ${s.need} | ${s.scope} | ${COLS.map((c) => cell[s.name]?.[c.id] ?? "-").join(" | ")} |`)];
  console.log(`[동작×계정]\n${lines.join("\n")}`);
  ok(SPECS.every((s) => COLS.every((c) => cell[s.name]?.[c.id])), "빈 칸 없음");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); await homepage.close(); await store.close(); } });
