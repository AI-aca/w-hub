// 7-D 검수 고침 서버 시험(작업공간 B 생기부 AI 자동 채점). admission_yonsei_test.ts 의 7-D 시험에 더한다.
//   M-1 출결은 원본처럼 앞의 숫자만 읽음(원본 calculateRecordScore 와 같은 점수, 음수만 일부러 0) · M-2 종합 총평은 열람 이상 모두 읽음
//   L-1 같은 파일 다시 채점 409 안내 = [다시 AI 채점] · L-2 총평 호출에도 공통 지시문 · L-3 호출 설정(최대 출력·안전 필터 끔·JSON 잘라 읽기, 안전 필터 빈 응답은 실패+안내)
//   L-4 지시문 없음 안내에 넣는 곳 · L-7 AI 5xx·429(한 번 더 뒤 실패/성공)·깨진 JSON·파싱 글자 100자 미만·같은 파일 동시 두 번.
// 자료는 모두 지어낸 가상 자료. 실제 AI 는 부르지 않는다(가짜 응답 — 아래 AI). 로컬 Postgres(db_reset 후, 이 파일이 만든 줄만 봄).
import { deepStrictEqual, ok } from "node:assert";
import { watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import * as O0 from "./wadmission/foreign_original.js";
import { foreignColumns, scoreForeign, scoreText } from "../../supabase/functions/api/lib/admission_foreign.ts";
import { attFromAi, basisFromAi } from "../../supabase/functions/api/lib/admission_foai.ts";
import { cutJson } from "../../supabase/functions/api/lib/admission_ai.ts";
// deno-lint-ignore no-explicit-any
const O: any = O0; // 원본은 타입 없는 JS
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = Number(Deno.env.get("WHUB_TEST_JWKS_PORT") ?? 8096);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
serveJwks(JWKS_PORT);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// ---- 가짜 AI: 호출마다 queue 앞에서 하나씩 꺼내 그대로 답한다(비면 정상 답). 근거 뽑기·총평은 글 속 표지로 가른다 ----
type Say = "ok" | "5xx" | "429" | "broken" | "safety";
const AREA_OUT = { englishGrades: { "2-1": "A", "2-2": "A", "3-1": "A", "3-2": "A" }, koreanGrades: { "3-1": "A" }, socialGrades: { "3-1": "A" },
  attendance: { unexcusedAbsences: "2회", unexcusedLates: "4번", unexcusedEarlyLeaves: "", unexcusedResults: null }, schoolViolence: "없음" };
const REPORT = "가상 총평 첫 줄입니다.\n가상 총평 둘째 줄 — <b>굵게</b> 는 글자 그대로.";
const AI = { queue: [] as Say[], delay: 0, calls: [] as { kind: string; text: string; body: J }[] };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  if (!String(u).startsWith("https://generativelanguage.googleapis.com/")) return realFetch(u, init);
  const body = JSON.parse(String(init?.body)), text = (body.contents[0].parts as J[]).map((p) => p.text ?? "").join("");
  const kind = text.includes("[학생 채점 근거 JSON 데이터]") ? "report" : text.includes("[생기부 파싱 텍스트]") ? "area" : "?";
  AI.calls.push({ kind, text, body });
  if (AI.delay) await new Promise((r) => setTimeout(r, AI.delay));
  const say = AI.queue.shift() ?? "ok";
  if (say === "5xx" || say === "429") return new Response(JSON.stringify({ error: { message: "가상 오류" } }), { status: say === "5xx" ? 503 : 429 });
  if (say === "safety") return new Response(JSON.stringify({ candidates: [{ finishReason: "SAFETY" }] }));
  // 정상 답은 원본 외고처럼 JSON 앞뒤에 글이 섞여 와도 읽혀야 한다(응답에서 JSON 부분만 읽기)
  const out = say === "broken" ? "{\"englishGrades\": " : `가상 머리말 ${JSON.stringify(kind === "report" ? { overallReport: REPORT } : AREA_OUT)} 가상 꼬리말`;
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: out }] } }] }));
}) as typeof fetch;

async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string, name = email) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name }) });
  eq(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return r.json.token as string;
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const Y = (token: string, action: string, b: J = {}) => call({ action, token, ws: "yonsei", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {}, S: Record<string, string> = {}, F: Record<string, number> = {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitJob(id: string): Promise<J> {
  for (let i = 0; i < 300; i++) {
    const j = ok200(await Y(T.ad, "admJobGet", { job_id: id })).job;
    if (j.status === "done" || j.status === "failed") return j;
    await sleep(50);
  }
  throw new Error("작업이 끝나지 않음");
}
/** 지시문 새 버전(이 파일이 돌기 전에 다른 시험이 넣은 버전보다 위) */
const setPrompt = (key: string, content: string) => sql`insert into ai.prompts (workspace_id, area, key, version, content)
  select 'yonsei', 'admission', ${key}, coalesce(max(version), 0) + 1, ${content} from ai.prompts where workspace_id = 'yonsei' and area = 'admission' and key = ${key}`;
const TEXT = "가상 생기부 파싱 글자: 2학년·3학년 영어·국어·사회 성취도와 출결이 적힌 가상의 학교생활기록부입니다. ".repeat(3);
const newFile = async (text: string) => (await sql`insert into admission.record_files (student_id, stage, file_name, parsed_text, parsed_at)
  values (${S.G1}, 'ALL', '가상 생기부.pdf', ${text}, now()) returning id::int as id`)[0].id as number;
const diagCount = async (fid: number) => (await sql`select count(*)::int as n from admission.diagnoses where record_file_id = ${fid}`)[0].n as number;
const start = (fid: number, redo = false) => Y(T.ad, "admDiagStart", { record_file_id: fid, diagnose: true, ...(redo ? { redo: true } : {}) });

Deno.test({ name: "M-1 출결 = 원본처럼 앞의 숫자만(2회·4번·2일·1e9·빈 값) — 원본 calculateRecordScore 와 같은 점수 · 음수만 일부러 0", ...opts, fn: () => {
  const en = { "2-1": "A", "2-2": "A", "3-1": "A", "3-2": "A" };
  const cases: [J, number][] = [
    [{ unexcusedAbsences: "2회", unexcusedLates: "4번" }, 158.8], [{ unexcusedAbsences: "2일" }, 159.2], [{ unexcusedAbsences: "1e9" }, 159.6],
    [{ unexcusedAbsences: "", unexcusedLates: null, unexcusedResults: "가상" }, 160], [{ unexcusedAbsences: " 3 ", unexcusedLates: 2.7 }, 158.8], [{ unexcusedAbsences: ["2"] }, 159.2],
  ];
  for (const [att, want] of cases) {
    const raw = { englishGrades: en, attendance: att }, sc = scoreForeign(basisFromAi(raw)), col = foreignColumns(sc);
    eq(col.total, want, JSON.stringify(att));
    eq(scoreText(col.total, col.tb_string, col.alert), O.calculateRecordScore(raw).totalScore, `원본과 같은 점수 글자 ${JSON.stringify(att)}`);
  }
  // 일부러 다름: 음수는 0(원본은 음수를 그대로 더해 점수가 오름)
  eq(foreignColumns(scoreForeign(basisFromAi({ englishGrades: en, attendance: { unexcusedAbsences: "-3", unexcusedLates: -6 } }))).total, 160);
  eq([attFromAi("-3"), attFromAi(-1), attFromAi("9999"), attFromAi(undefined), attFromAi("0x10")], [0, 0, 365, 0, 16], "음수 0 · 상한 365 · 진법 표시도 원본 parseInt 와 같게");
  eq([cutJson("앞 {\"a\": {\"b\": 1}} 뒤 }"), cutJson("없음"), cutJson("{ 짝 없음")], ["{\"a\": {\"b\": 1}}", "없음", "{ 짝 없음"], "JSON 부분만 잘라 읽기(원본 외고와 같은 방식)");
}});

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정(작업공간 B 열람·입력·관리)·가상 학생·AI 키·지시문", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const me = (await call({ action: "me", token: T.owner })).json;
  const YC = (me.centers as J[]).find((c) => c.workspace_id === "yonsei")!.id;
  for (const [u, role] of [["vw", "viewer"], ["ed", "editor"], ["ad", "admin"]]) {
    await login(`gai${u}@test.kr`, `가상AI${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `gai${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "yonsei", area: "admission", role, center_ids: null }] }));
    T[u] = await login(`gai${u}@test.kr`, `가상AI${u}`);
  }
  await sql`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'yonsei'`;
  S.G1 = ok200(await Y(T.owner, "studentSave", { name: "가상채점가", center_id: YC, school_name: "가상중학교" })).id;
  ok200(await Y(T.owner, "studentTrackSave", { student_id: S.G1, school_year: 2028 }));
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)
    on conflict (key) do update set value = excluded.value`;
  for (const [k, c] of [["pdf", "가상 PDF 지시문"], ["common", "가상 공통 지시문 G"], ["area1", "가상 영역1 지시문 G"], ["fo_report", "가상 총평 지시문 G"]]) await setPrompt(k, c);
  F.main = await newFile(TEXT);
}});

Deno.test({ name: "L-2·L-3·M-1·M-2 AI 자동 채점: 두 호출 모두 원본 설정 · 총평에도 공통 지시문 · 글자 섞인 출결도 감점 · 총평은 열람·입력도 읽음", ...opts, fn: async () => {
  AI.calls = [];
  const j = await waitJob(ok200(await start(F.main)).job_id);
  eq([j.status, AI.calls.map((c) => c.kind)], ["done", ["area", "report"]], JSON.stringify(j));
  for (const c of AI.calls) {
    eq([c.body.generationConfig, c.body.safetySettings.length, c.body.safetySettings.every((s: J) => s.threshold === "BLOCK_NONE")],
      [{ temperature: 0, responseMimeType: "application/json", maxOutputTokens: 65536 }, 4, true], `${c.kind} 호출 설정`);
    ok(c.text.startsWith("가상 공통 지시문 G"), `${c.kind} 호출 앞에 공통 지시문`);
  }
  ok(AI.calls[1].text.includes("가상 총평 지시문 G"));
  const [d] = await sql`select total::float8 as total, extracted_json, report_md from admission.diagnoses where id = ${j.result.diagnosis_id}`;
  eq([d.total, d.extracted_json.attendance, d.report_md], [158.8, { unexcusedAbsences: 2, unexcusedLates: 4, unexcusedEarlyLeaves: 0, unexcusedResults: 0 }, REPORT],
    "결석 '2회'·지각 '4번' → 2 + 4/3 → 158.8(원본과 같음)");
  for (const tk of [T.vw, T.ed, T.ad]) eq(ok200(await Y(tk, "admForeignGet", { student_id: S.G1 })).basis.report, REPORT, "총평은 열람 이상 모두(줄바꿈 그대로)");
  const vw = ok200(await Y(T.vw, "admForeignGet", { student_id: S.G1 }));
  eq([vw.basis.input, vw.basis.cards.every((c: J) => Object.keys(c).length === 4)], [undefined, true], "열람은 입력값·점수 설명은 여전히 없음");
}});

Deno.test({ name: "L-1 같은 파일 다시: 409 안내는 [다시 AI 채점](작업공간 B 에 없는 [다시 진단] 이름 없음) · redo 면 됨", ...opts, fn: async () => {
  const r = await start(F.main);
  eq([r.status, r.json.code], [409, "already_diagnosed"]);
  ok(r.json.error.includes("[다시 AI 채점]") && !r.json.error.includes("[다시 진단]"), r.json.error);
  eq((await waitJob(ok200(await start(F.main, true)).job_id)).status, "done");
  eq(await diagCount(F.main), 2);
}});

Deno.test({ name: "L-7 AI 5xx 두 번 → 실패(새 채점 없음) · 429 한 번 → 다시 불러 성공 · 깨진 JSON → 실패 · L-3 안전 필터 빈 응답 → 실패와 안내", ...opts, fn: async () => {
  const n0 = await diagCount(F.main);
  AI.calls = []; AI.queue = ["5xx", "5xx"];
  const j1 = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([j1.status, AI.calls.length, await diagCount(F.main)], ["failed", 2, n0], "5xx 는 한 번 더 부르고 실패");
  ok(j1.error.includes("AI 오류"), j1.error);
  AI.calls = []; AI.queue = ["429"];
  const j2 = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([j2.status, AI.calls.map((c) => c.kind), await diagCount(F.main)], ["done", ["area", "area", "report"], n0 + 1], "429 뒤 다시 불러 성공");
  AI.calls = []; AI.queue = ["broken"];
  const j3 = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([j3.status, j3.error, await diagCount(F.main)], ["failed", "AI 응답을 JSON으로 읽지 못했습니다.", n0 + 1]);
  AI.calls = []; AI.queue = ["safety", "safety"];
  const j4 = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([j4.status, AI.calls.length, await diagCount(F.main)], ["failed", 2, n0 + 1], "안전 필터 빈 응답도 한 번 더 뒤 실패(멈춘 채 남지 않음)");
  ok(j4.error.includes("안전 필터"), j4.error);
  AI.queue = [];
}});

Deno.test({ name: "L-7 파싱 글자 100자 미만 → AI 부르지 않고 실패 · 같은 파일 동시 두 번 → 작업 하나·채점 하나", ...opts, fn: async () => {
  const short = await newFile("가".repeat(99));
  AI.calls = [];
  const j = await waitJob(ok200(await start(short)).job_id);
  eq([j.status, AI.calls.length, await diagCount(short)], ["failed", 0, 0], JSON.stringify(j));
  ok(j.error.includes("너무 짧습니다"), j.error);
  const twin = await newFile(TEXT);
  AI.calls = []; AI.delay = 300;
  const [a, b] = await Promise.all([start(twin), start(twin)]);
  AI.delay = 0;
  const ja = ok200(a), jb = ok200(b);
  eq([ja.job_id === jb.job_id, [ja.running, jb.running].filter(Boolean).length], [true, 1], "같은 작업 번호, 하나는 '이미 채점 중'");
  eq((await waitJob(ja.job_id)).status, "done");
  eq([await diagCount(twin), AI.calls.filter((c) => c.kind === "area").length], [1, 1], "채점 한 번 · AI 근거 뽑기 한 번");
}});

Deno.test({ name: "L-4 지시문 없음 안내에 넣는 곳(입시 설정 › 기본 설정 › AI 지시문 편집)", ...opts, fn: async () => {
  await setPrompt("area1", "");
  const r = await start(await newFile(TEXT));
  eq([r.status, r.json.code], [409, "prompt_missing"]);
  eq(r.json.error, "AI 지시문이 아직 없습니다(영역 1). 원장님이 입시 › 입시 설정 › 기본 설정의 'AI 지시문 편집'에서 넣은 뒤 다시 해 주세요.");
  await setPrompt("area1", "가상 영역1 지시문 G");
}});

Deno.test({ name: "정리 확인: 작업 줄·기록에 생기부 글·총평 없음", ...opts, fn: async () => {
  const jobs = await sql`select coalesce(result::text, '') || coalesce(message, '') || coalesce(error, '') as t from core.jobs where workspace_id = 'yonsei' and target->>'student_id' = ${S.G1}`;
  ok(jobs.length >= 8 && !jobs.some((x) => /가상채점가|가상 생기부 파싱 글자|가상 총평/.test(x.t)), "작업 줄에 이름·생기부·총평 없음");
  const logs = await sql`select detail::text as d from core.audit_log where workspace_id = 'yonsei'`;
  ok(!logs.some((x) => /가상 생기부 파싱 글자|가상 총평/.test(x.d)), "기록에 글 없음");
  globalThis.fetch = realFetch;
  await sql.end();
}});
