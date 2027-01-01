// 7-D 검수 고침 서버 시험(작업공간 B 생기부 AI 자동 채점). admission_yonsei_test.ts 의 7-D 시험에 더한다.
//   M-1 출결은 원본처럼 앞의 숫자만 읽음(원본 calculateRecordScore 와 같은 점수, 음수만 일부러 0) · M-2 종합 총평은 열람 이상 모두 읽음
//   L-1 같은 파일 다시 채점 409 안내 = [다시 AI 채점] · L-2 총평 호출에도 공통 지시문 · L-3 호출 설정(최대 출력·안전 필터 끔·JSON 잘라 읽기, 안전 필터 빈 응답은 실패+안내)
//   L-4 지시문 없음 안내에 넣는 곳 · L-7 AI 5xx·429(한 번 더 뒤 실패/성공)·깨진 JSON·파싱 글자 100자 미만·같은 파일 동시 두 번.
//   고침 확인 뒤(PR #132 마무리): N-1 글자 값 안의 '}' · 성적 누락 표시(원본 642~649) · 다시 부르기(원본 494~561 — 실패는 무엇이든 최대 2번) · 작업공간 A 회귀.
// 자료는 모두 지어낸 가상 자료. 실제 AI 는 부르지 않는다(가짜 응답 — 아래 AI). 로컬 Postgres(db_reset 후, 이 파일이 만든 줄만 봄).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import * as O0 from "./wadmission/foreign_original.js";
import { foreignColumns, noTermsFo, scoreForeign, scoreText } from "../../supabase/functions/api/lib/admission_foreign.ts";
import { attFromAi, basisFromAi, foScore, missingTerms } from "../../supabase/functions/api/lib/admission_foai.ts";
import { cutJson, FO_AI, geminiJson, readJson } from "../../supabase/functions/api/lib/admission_ai.ts";
import { AI_BUSY } from "../../supabase/functions/api/lib/ai_err.ts";
import { Fail } from "../../supabase/functions/api/lib/util.ts";
import { cleanReport } from "../../supabase/functions/api/lib/admission_reporttext.ts";
import { FO_REPORT } from "../../supabase/functions/api/areas/admission/foreign.ts";
// deno-lint-ignore no-explicit-any
const O: any = O0; // 원본은 타입 없는 JS
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8096);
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
//   ok = 앞뒤 글 섞인 JSON · broken = 깨진 JSON · brace = 글자 값 안에 '}'·'{' 가 든 맞는 JSON(앞뒤 글 없음, 검수 N-1)
//   full = 2-1·2-2·3-1 성적 칸이 다 있음 · blankkey = 칸 이름은 있지만 값이 빔(원본은 '있음'으로 봄) · neterr = 연결 끊김
type Say = "ok" | "5xx" | "429" | "400" | "broken" | "safety" | "brace" | "full" | "blankkey" | "neterr";
const AREA_OUT = { englishGrades: { "2-1": "A", "2-2": "A", "3-1": "A", "3-2": "A" }, koreanGrades: { "3-1": "A" }, socialGrades: { "3-1": "A" },
  attendance: { unexcusedAbsences: "2회", unexcusedLates: "4번", unexcusedEarlyLeaves: "", unexcusedResults: null }, schoolViolence: "없음" };
const ALL3 = { "2-1": "B", "2-2": "B", "3-1": "B" };
const FULL_OUT = { ...AREA_OUT, koreanGrades: ALL3, socialGrades: ALL3 };
const BLANK_OUT = { ...AREA_OUT, koreanGrades: { "2-1": "", "2-2": "", "3-1": "A" }, socialGrades: { "2-1": "", "2-2": "Z", "3-1": "A" } };
const BRACE_SV = "가상 기록 } 닫는 괄호 { 여는 괄호";
const BRACE_REPORT = "가상 총평 {괄호} 안 } 글";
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
  if (say === "5xx" || say === "429" || say === "400") return new Response(JSON.stringify({ error: { message: "가상 오류" } }), { status: { "5xx": 503, "429": 429, "400": 400 }[say] });
  if (say === "safety") return new Response(JSON.stringify({ candidates: [{ finishReason: "SAFETY" }] }));
  if (say === "neterr") throw new TypeError("가상 연결 끊김");
  // 정상 답은 원본 외고처럼 JSON 앞뒤에 글이 섞여 와도 읽혀야 한다(응답에서 JSON 부분만 읽기)
  const out = say === "broken" ? "{\"englishGrades\": "
    : say === "brace" ? JSON.stringify(kind === "report" ? { overallReport: BRACE_REPORT } : { ...AREA_OUT, schoolViolence: BRACE_SV })
    : `가상 머리말 ${JSON.stringify(kind === "report" ? { overallReport: REPORT } : say === "full" ? FULL_OUT : say === "blankkey" ? BLANK_OUT : AREA_OUT)} 가상 꼬리말`;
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
const TEXT = "가상 생기부 파싱 글자(가상채점가 가상중): 2학년·3학년 영어·국어·사회 성취도와 출결이 적힌 가상의 학교생활기록부입니다. ".repeat(3);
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

Deno.test({ name: "N-1 JSON 읽기: 통째로 먼저 읽고 안 되면 잘라 읽기 — 글자 값 안의 '}'·'{' 도 읽힘 · 작업공간 A 방식(자르지 않음)은 그대로", ...opts, fn: () => {
  const v = { x: "a}b", y: { z: "{c" } }, s = JSON.stringify(v);
  eq(readJson(s, true), v, "맞는 JSON 은 자르지 않는다(예전에는 'a}b' 에서 잘려 실패)");
  ok((() => { try { JSON.parse(cutJson(s)); return false; } catch { return true; } })(), "원본 방식(늘 자르기)만으로는 실패하는 응답");
  eq(readJson(`가상 머리말 ${JSON.stringify({ a: 1 })} 꼬리말`, true), { a: 1 }, "앞뒤 글이 섞이면 원본처럼 잘라 읽음");
  eq(readJson(`[${JSON.stringify({ a: 1 })}]`, true), { a: 1 }, "객체가 아니면(배열) 원본처럼 첫 객체를 잘라 읽음");
  eq(readJson(s), v, "자르지 않는 방식(작업공간 A)");
  ok((() => { try { readJson(`앞 ${s}`); return false; } catch { return true; } })(), "작업공간 A 는 앞뒤 글이 있으면 예전처럼 실패(자르지 않음)");
}});

Deno.test({ name: "성적 누락 판정 = 원본 642~649(칸 이름만 봄): 2-1·2-2·3-1 칸이 셋 모두에 있어야 '없음'", ...opts, fn: () => {
  eq([missingTerms(AREA_OUT), missingTerms(FULL_OUT), missingTerms(BLANK_OUT), missingTerms({}), missingTerms(null), missingTerms({ ...FULL_OUT, socialGrades: "B" })],
    [true, false, false, true, true, true], "AREA_OUT 은 국어·사회 2-1·2-2 칸 없음 · 값이 빈 칸·A~E 밖 값도 칸 이름이 있으면 있음(원본과 같음)");
  const orig = (d: J) => { // 원본 backend_logic.js 642~649 를 그대로 옮긴 것
    const engKeys = Object.keys(d.englishGrades || {}), korKeys = Object.keys(d.koreanGrades || {}), socKeys = Object.keys(d.socialGrades || {});
    let isMissing = false;
    ["2-1", "2-2", "3-1"].forEach((term) => { if (!engKeys.includes(term) || !korKeys.includes(term) || !socKeys.includes(term)) isMissing = true; });
    return isMissing;
  };
  const SEM = ["2-1", "2-2", "3-1", "3-2", "1-1"];
  for (let i = 0; i < 300; i++) { // 무작위 칸 모양 300개로 원본과 대조(차이 0)
    const g = () => Object.fromEntries(SEM.filter(() => Math.random() < 0.8).map((t) => [t, ["A", "", "Z", "미정"][Math.floor(Math.random() * 4)]]));
    const d = { englishGrades: g(), koreanGrades: g(), socialGrades: g() };
    eq(missingTerms(d), orig(d), JSON.stringify(d));
  }
}});

Deno.test({ name: "작업공간 A 회귀: 설정 없이 부르면 요청 몸통·다시 부르기(5xx·429·빈 응답만)·JSON 읽기가 예전 그대로", ...opts, fn: async () => {
  const K = { key: "test-fake", model: "test-model" };
  const run = async (q: Say[]) => {
    AI.calls = []; AI.queue = [...q];
    try { return { ok: (await geminiJson(K, "가상 A 지시문")).data, n: AI.calls.length }; } catch (e) { return { err: (e as Fail).message, n: AI.calls.length }; }
  };
  const r0 = await run(["brace"]);
  eq(AI.calls[0].body, { contents: [{ role: "user", parts: [{ text: "가상 A 지시문" }] }], generationConfig: { temperature: 0, responseMimeType: "application/json" } }, "A 요청 몸통(설정 더함 없음)");
  eq(r0.n, 1);
  eq(await run(["ok"]), { err: "AI 결과를 읽지 못했습니다. 잠시 뒤 다시 해 주세요.", n: 1 }, "A 는 앞뒤 글을 자르지 않고, JSON 실패는 다시 부르지 않음(그래서 글에 횟수 없음 — 검수 L-B)");
  eq(await run(["broken"]), { err: "AI 결과를 읽지 못했습니다. 잠시 뒤 다시 해 주세요.", n: 1 });
  eq(await run(["400", "brace"]), { err: "AI 오류: 가상 오류", n: 1 }, "A 는 400 이면 바로 실패");
  eq((await run(["5xx", "brace"])).n, 2, "A 는 5xx 면 한 번 더");
  eq(await run(["5xx", "5xx", "brace"]), { err: AI_BUSY, n: 2 }, "503 두 번은 붐빔 글(lib/ai_err.ts — 12-25)");
  eq((await run(["safety", "brace"])).n, 2, "빈 응답 한 번 더(A 글은 '빈 응답')");
  eq(await run(["safety", "safety"]), { err: "AI가 빈 응답을 보냈습니다.", n: 2 });
  eq((await run(["neterr", "brace"])).n, 2, "연결 끊김은 A 도 다시(lib/admission_ai.ts post — 모두 3번까지)");
  AI.queue = [];
}});

Deno.test({ name: "4번 작업공간 B 다시 부르기(원본 494~561): 무엇이 실패하든 같은 모델로 최대 2번 — 함수 직접", ...opts, fn: async () => {
  const K = { key: "test-fake", model: "test-model" };
  const run = async (q: Say[]) => {
    AI.calls = []; AI.queue = [...q];
    try { return { ok: (await geminiJson(K, "가상 B 지시문", undefined, FO_AI)).data, n: AI.calls.length }; } catch (e) { return { err: (e as Fail).message, n: AI.calls.length }; }
  };
  for (const first of ["broken", "400", "5xx", "429", "safety", "neterr"] as Say[]) eq(await run([first, "ok"]), { ok: AREA_OUT, n: 2 }, `첫 번째 ${first} → 두 번째 성공`);
  eq(await run(["broken", "broken", "ok"]), { err: "AI 결과를 두 번 읽지 못했습니다. 잠시 뒤 [다시 시작]을 눌러 주세요.", n: 2 }, "두 번 다 깨짐 → 실패(쉬운 말 — 검수 L-B), 세 번째는 부르지 않음");
  eq(await run(["400", "400", "ok"]), { err: "AI 오류: 가상 오류", n: 2 });
  eq(await run(["neterr", "neterr", "ok"]), { ok: AREA_OUT, n: 3 }, "연결 끊김은 3번까지");
  eq(await run(["neterr", "neterr", "neterr", "ok"]), { err: "AI 서버에 연결하지 못했습니다.", n: 3 }, "세 번 다 끊기면 실패(위 '한 번 더'와 겹쳐 더 부르지 않음)");
  eq(await run(["5xx", "broken", "ok"]), { err: "AI 결과를 두 번 읽지 못했습니다. 잠시 뒤 [다시 시작]을 눌러 주세요.", n: 2 }, "마지막 실패 까닭을 알림");
  eq(AI.calls.map((c) => c.body.generationConfig.maxOutputTokens), [65536, 65536], "다시 부를 때도 같은 설정");
  AI.queue = [];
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
  // 3번 성적 누락: AREA_OUT 은 국어·사회에 2-1·2-2 칸이 없음 → 원본처럼 누락 표시(열람도 봄 — 원본 보고서 머리 경고는 교사도 봄)
  eq([j.result.missing, vw.basis.missing_terms, vw.list[0].missing_terms], [true, true, true], "성적 누락 표시");
}});

Deno.test({ name: "3번 성적 누락 표시: 칸이 다 있으면 없음 · 칸 이름만 있고 값이 비어도 없음(원본과 같음) · 손 채점 줄은 늘 없음", ...opts, fn: async () => {
  const f = await newFile(TEXT);
  AI.queue = ["full"];
  const j1 = await waitJob(ok200(await start(f)).job_id);
  const g1 = ok200(await Y(T.ed, "admForeignGet", { student_id: S.G1 }));
  eq([j1.status, j1.result.missing, g1.basis.missing_terms, g1.list[0].missing_terms], ["done", false, false, false]);
  AI.queue = ["blankkey"];
  const j2 = await waitJob(ok200(await start(f, true)).job_id);
  const [d2] = await sql`select missing_terms, extracted_json from admission.diagnoses where id = ${j2.result.diagnosis_id}`;
  eq([j2.status, d2.missing_terms, d2.extracted_json.koreanGrades], ["done", false, { "3-1": "A" }], "빈 값·Z 는 저장하지 않지만 누락 표시는 원본처럼 하지 않음");
  // 첫 화면 '이어서 하기': 자동 채점 · 손 채점 모두 그 학생 한 줄(작업공간 A 의 '생기부 진단'과 같게)
  const again = async () => ((ok200(await Y(T.ad, "homeData", {})).recent as J[]).filter((r) => r.go.menu === "admission" && r.go.params.student_id === S.G1)).map((r) => [r.did, r.go.screen, r.go.params.page ?? ""]);
  eq(await again(), [["외고 생기부 AI 채점", "student", ""]]);
  // 다시 보내기 열쇠(항목 128): 같은 열쇠로 다시 저장해도 채점 이력이 한 줄 더 생기지 않고 처음 결과를 돌려줌
  const fk = { student_id: S.G1, basis: { englishGrades: { "3-1": "A" } }, client_key: crypto.randomUUID() };
  const n0 = (await sql`select count(*)::int as n from admission.diagnoses where engine = 'foreign'`)[0].n;
  const f1 = ok200(await Y(T.ad, "admForeignSave", fk)), f2 = ok200(await Y(T.ad, "admForeignSave", fk));
  eq([f2.id, f2.text, f2.total, f2.again], [f1.id, f1.text, f1.total, true]);
  eq(await again(), [["외고 생기부 채점 저장", "student", ""]]);
  eq((await sql`select count(*)::int as n from admission.diagnoses where engine = 'foreign'`)[0].n, n0 + 1);
  const g3 = ok200(await Y(T.ad, "admForeignGet", { student_id: S.G1 }));
  eq([g3.basis.missing_terms, g3.list[0].ai, g3.list.some((x: J) => x.missing_terms)], [false, false, true], "손 채점은 표시 없음 · 이력의 지난 AI 줄 표시는 그대로");
  // 이력 줄마다 '확인 필요'(그 줄이 읽은 생기부가 지금 확인 필요인지): 그 파일로 한 줄만 · 손 채점 줄과 다른 파일 줄은 아님
  const asks = async (tk: string) => ok200(await Y(tk, "admForeignGet", { student_id: S.G1 })).list.filter((x: J) => x.owner_ask).map((x: J) => x.id);
  const [was] = await sql`select parsed_text, owner_check, owner_why from admission.record_files where id = ${f}`;
  const on = (await sql`select id::int as id from admission.diagnoses where record_file_id = ${f} and status = 'active' order by created_at desc, id desc`).map((x: J) => x.id);
  const before = await asks(T.vw);
  await sql`update admission.record_files set parsed_text = '학교생활기록부 성명 딴사람 가상 글', owner_check = '', owner_why = '' where id = ${f}`;
  eq([before.some((x: number) => on.includes(x)), on.length > 0, (await asks(T.vw)).filter((x: number) => !before.includes(x))], [false, true, on]);
  await sql`update admission.record_files set parsed_text = ${was.parsed_text}, owner_check = ${was.owner_check}, owner_why = ${was.owner_why} where id = ${f}`;
  eq(await asks(T.vw), before, "되돌리면 앞과 같음");
  AI.queue = [];
}});

Deno.test({ name: "N-1 글자 값 안에 '}'·'{' 가 든 AI 응답(근거·총평 모두) → 채점 성공, 글자 그대로 저장", ...opts, fn: async () => {
  const f = await newFile(TEXT);
  AI.calls = []; AI.queue = ["brace", "brace"];
  const j = await waitJob(ok200(await start(f)).job_id);
  eq([j.status, AI.calls.map((c) => c.kind)], ["done", ["area", "report"]], JSON.stringify(j));
  const [d] = await sql`select extracted_json, report_md from admission.diagnoses where id = ${j.result.diagnosis_id}`;
  eq([d.extracted_json.schoolViolence, d.report_md], [BRACE_SV, BRACE_REPORT]);
  AI.queue = [];
}});

Deno.test({ name: "L-1 같은 파일 다시: 409 안내는 학생 화면 파일 줄 단추 이름 [다시 진단하기](rec_words.ts — 화면에 없는 [다시 AI 채점] 이름 없음) · redo 면 됨", ...opts, fn: async () => {
  const r = await start(F.main);
  eq([r.status, r.json.code], [409, "already_diagnosed"]);
  ok(r.json.error.includes("[다시 진단하기]") && !r.json.error.includes("[다시 AI 채점]"), r.json.error);
  eq((await waitJob(ok200(await start(F.main, true)).job_id)).status, "done");
  eq(await diagCount(F.main), 2);
}});

Deno.test({ name: "L-7 AI 5xx 두 번 → 실패(새 채점 없음) · 429 한 번 → 다시 불러 성공 · 깨진 JSON·400 한 번 → 다시 불러 성공 · 두 번 깨짐 → 실패 · 총평 두 번 깨짐 → 총평 없이 저장 · L-3 안전 필터 빈 응답 → 실패와 안내", ...opts, fn: async () => {
  const n0 = await diagCount(F.main);
  AI.calls = []; AI.queue = ["5xx", "5xx"];
  const j1 = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([j1.status, AI.calls.length, await diagCount(F.main)], ["failed", 2, n0], "5xx 는 한 번 더 부르고 실패");
  ok(j1.error.includes(AI_BUSY), j1.error);
  AI.calls = []; AI.queue = ["429"];
  const j2 = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([j2.status, AI.calls.map((c) => c.kind), await diagCount(F.main)], ["done", ["area", "area", "report"], n0 + 1], "429 뒤 다시 불러 성공");
  // 4번: 원본처럼 JSON 이 깨져도 한 번 더(같은 모델) — 첫 번째 깨짐 → 두 번째 성공
  AI.calls = []; AI.queue = ["broken"];
  const j3 = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([j3.status, AI.calls.map((c) => c.kind), await diagCount(F.main)], ["done", ["area", "area", "report"], n0 + 2], "깨진 JSON 한 번 → 다시 불러 성공");
  AI.calls = []; AI.queue = ["broken", "broken"];
  const j3b = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([j3b.status, j3b.error, AI.calls.length, await diagCount(F.main)], ["failed", "AI 결과를 두 번 읽지 못했습니다. 잠시 뒤 [다시 시작]을 눌러 주세요.", 2, n0 + 2], "두 번 다 깨짐 → 실패·새 채점 없음 · 화면 글에 개발 낱말 없음");
  AI.calls = []; AI.queue = ["400"];
  const j3c = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([j3c.status, AI.calls.map((c) => c.kind), await diagCount(F.main)], ["done", ["area", "area", "report"], n0 + 3], "원본처럼 400 도 한 번 더");
  AI.calls = []; AI.queue = ["safety", "safety"];
  const j4 = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([j4.status, AI.calls.length, await diagCount(F.main)], ["failed", 2, n0 + 3], "안전 필터 빈 응답도 한 번 더 뒤 실패(멈춘 채 남지 않음)");
  ok(j4.error.includes("안전 필터"), j4.error);
  // 연결이 끊겼다 이어지면(근거 · 총평 한 번씩) 채점은 한 줄만 남음
  const nn = await diagCount(F.main);
  AI.calls = []; AI.queue = ["neterr", "ok", "neterr", "ok"];
  const jn = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([jn.status, AI.calls.map((c) => c.kind), await diagCount(F.main)], ["done", ["area", "area", "report", "report"], nn + 1], "연결 끊김 뒤 이어짐 → 채점 한 줄");
  eq((await sql`select count(*)::int as n from core.jobs where id = ${jn.id} and status = 'done'`)[0].n, 1);
  await sql`delete from admission.diagnoses where id = ${jn.result.diagnosis_id}`; // 아래 셈(n0 + 4)을 그대로 두려고 이 줄만 지움
  // 총평도 원본 579~626 처럼 깨지면 한 번 더 · 두 번 다 깨지면 총평 없이 저장
  AI.calls = []; AI.queue = ["ok", "broken", "broken"];
  const j5 = await waitJob(ok200(await start(F.main, true)).job_id);
  eq([j5.status, AI.calls.map((c) => c.kind), j5.result.report_note, await diagCount(F.main)], ["done", ["area", "report", "report"], "총평을 만들지 못해 총평 없이 저장했습니다.", n0 + 4]);
  AI.queue = [];
}});

Deno.test({ name: "L-7 파싱 글자 100자 미만 → AI 부르지 않고 실패 · 같은 파일 동시 두 번 → 작업 하나·채점 하나", ...opts, fn: async () => {
  const short = await newFile("가상채점가가상중" + "가".repeat(91));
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

// D5(PR #143 채점 3절 M4): 위 '같은 파일 동시 두 번'은 작업 단계에서 먼저 하나로 줄어 저장 잠금까지 닿지 않는다 → 저장 함수만 따로.
//   시험 쪽 연결이 진단 표 쓰기를 잠시 막아(share 잠금 — 읽기는 됨) 두 저장이 '이미 있는지 보기'까지 와서 함께 기다리게 만든 뒤 푼다.
//   잠금(pg_advisory_xact_lock)이 있으면 둘째는 첫째가 끝날 때까지 기다렸다가 첫째 줄을 돌려줌 → 한 줄. 잠금이 없으면 둘 다 '없음'을 보고 넣어 두 줄.
Deno.test({ name: "D5 채점 저장 잠금만: 작업 단계를 건너 저장 함수(foScore)를 같은 작업 번호로 동시에 두 번 → 채점 한 줄(잠금이 없으면 두 줄)", ...opts, fn: async () => {
  const f = await newFile(TEXT);
  const [job] = await sql`insert into core.jobs (workspace_id, area, kind, status, created_by) values ('yonsei', 'admission', 'record_fo', 'stopped', 'ys-ad@test.kr') returning id::text as id`;
  const gate = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
  let release!: () => void, locked!: (pid: number) => void;
  const held = new Promise<void>((r) => { release = r; }), isLocked = new Promise<number>((r) => { locked = r; });
  const hold = gate.begin(async (tx) => {
    await tx`lock table admission.diagnoses in share mode`;
    locked((await tx`select pg_backend_pid() as pid`)[0].pid as number);
    await held;
  });
  let n = -1, ab: Awaited<ReturnType<typeof foScore>>[] = [];
  // 실패하는 길에서도 표 잠금·시험 연결을 반드시 푼다(검수 낮음 1). 저장 두 개가 먼저 실패해도 기다리는 동안 '처리 안 된 거부'가 되지 않게 붙잡아 둔다
  try {
    const gatePid = await Promise.race([isLocked, hold.then(() => { throw new Error("표 잠금을 잡기 전에 끝남"); })]);
    AI.calls = [];
    const until = Date.now() + 60_000;
    const runs = Promise.all([0, 1].map(() => foScore("yonsei", { student_id: S.G1, record_file_id: f }, job.id, "ys-ad@test.kr", until)));
    runs.catch(() => {});
    // 잠금 있음 = 하나는 표 잠금·하나는 advisory 잠금에서 기다림 · 잠금 없음 = 둘 다 표 잠금에서 기다림. 어느 쪽이든 '기다리는 연결 2개'가 된 뒤 푼다.
    // DB 전체의 잠금 기다림을 세지 않고(검수 낮음 2) 이 시험 연결이 쥔 진단 표 잠금에 막힌 연결 + 그 연결에 막힌 advisory 기다림만 센다
    const waiting = async () => (await sql`
      with w as (
        select a.pid, l.locktype, l.relation, pg_blocking_pids(a.pid) as by
        from pg_stat_activity a join pg_locks l on l.pid = a.pid and not l.granted
        where a.datname = current_database() and a.wait_event_type = 'Lock'),
      t as (select pid from w where locktype = 'relation' and relation = 'admission.diagnoses'::regclass and ${gatePid}::int = any(by))
      select count(distinct pid)::int as n from w
      where pid in (select pid from t) or (locktype = 'advisory' and by && array(select pid from t))`)[0].n as number;
    for (let i = 0; i < 300 && (await waiting()) < 2; i++) await new Promise((r) => setTimeout(r, 50));
    n = await waiting();
    release();
    await hold;
    ab = await runs;
  } finally {
    release();
    await hold.catch(() => {});
    await gate.end();
  }
  const [a, b] = ab;
  eq(n, 2, "두 저장이 함께 기다림(시험이 뜻대로 겹침)");
  eq([await diagCount(f), a.diagnosis_id === b.diagnosis_id], [1, true], "채점 한 줄 · 둘 다 같은 줄을 돌려줌(잠금이 없으면 두 줄)");
  eq(AI.calls.filter((c) => c.kind === "area").length, 2, "작업 단계를 건너뛰었으므로 AI 는 두 번 불림(저장만 하나로)");
}});

Deno.test({ name: "L-4 지시문 없음 안내에 넣는 곳(생기부 설정 › AI 지시문)", ...opts, fn: async () => {
  await setPrompt("area1", "");
  const r = await start(await newFile(TEXT));
  eq([r.status, r.json.code], [409, "prompt_missing"]);
  eq(r.json.error, "AI 지시문이 아직 없습니다(영역 1). 원장님이 생기부 › 생기부 설정의 'AI 지시문'에서 넣은 뒤 다시 해 주세요.");
  await setPrompt("area1", "가상 영역1 지시문 G");
}});

// ---- PR #132 검수 M-A: 옮겨 온 옛 보고서(원본 backend_logic.js 645~684 모양) — 이름 제목 + 경고 + 점수 요약 + 총평 + 관리자 전용 구역 + SYSTEM_DATA ----
const OLD_OVERALL = "가상 옛 총평 첫 줄입니다.\n가상 옛 총평 둘째 줄.";
const oldReport = (tail = true) => "# 📄 가상옛학생 학생 외고·국제고 입학 대비 생기부 정밀 평가 보고서\n\n"
  + "> 🚨 **[주의] 생기부에 성적이 누락된 학기가 감지되어 대체 알고리즘(<표2> 기준)에 따라 점수를 산출하였습니다.**\n\n"
  + "### 🎯 채점 결과 요약\n* **🔥 종합 생기부 평가 점수**: 158.8 점 (A-A-미정-미정) / 160점 만점\n\n---\n"
  + "\n---\n## 🏁 사정관 종합 총평\n" + OLD_OVERALL + "\n\n"
  + "<!-- ADMIN_ONLY_START -->\n---\n## 🔍 관리자 전용: 외고·국제고 채점 로직(영어/출결/동점자/학폭) 주요 근거\n\n"
  + "### [항목 1] 영어 내신 성적\n- **판정 결과 및 획득 점수**: 160 / 160 점\n> \"가상 관리자 근거 문장\"\n- **사정관 상세 분석**: 가상 관리자 분석\n\n"
  + (tail ? "<!-- ADMIN_ONLY_END -->\n\n---\n## ⚙️ SYSTEM_DATA (프론트엔드 연동용 JSON 파라미터)\n\n```json\n{\"가상비밀\": 1}\n```\n" : "");
const LEAK = /ADMIN_ONLY|SYSTEM_DATA|가상옛학생|관리자 전용|가상 관리자|가상비밀|#|\*\*|```|<!--/;

Deno.test({ name: "M-A 보고서 다듬기 함수: 원본 모양·깨진 구역 표시(START 만·END 만·뒤 --- 없음)·'##' 없는 SYSTEM_DATA 모두 안전 · 작업공간 A 기본값은 원본 두 식 그대로", ...opts, fn: () => {
  const c = cleanReport(oldReport(), FO_REPORT);
  ok(!LEAK.test(c), c);
  ok(c.includes(OLD_OVERALL) && c.includes("🏁 사정관 종합 총평") && c.includes("🚨 [주의] 생기부에 성적이 누락된 학기가"), c);
  for (const bad of [oldReport(false), "가상 총평\n<!-- ADMIN_ONLY_START -->\n가상 관리자 글", "가상 총평\n<!-- ADMIN_ONLY_START -->\n가상 관리자 글\n<!-- ADMIN_ONLY_END -->",
    "가상 총평\n<!-- ADMIN_ONLY_END -->\n뒤 글", "가상 총평\nSYSTEM_DATA {\"가상비밀\":1}", "가상 총평\n<!-- ADMIN_ONLY_START --><!-- ADMIN_ONLY_START -->가상 관리자<!-- ADMIN_ONLY_END -->가상 관리자 글",
    // 확인 검수 L-C: 안쪽 END 바로 뒤에 '---' 가 오는 겹친 구역(바깥 END 있음·없음) · 띄어쓰기 없는·소문자 표시
    "가상 총평\n<!-- ADMIN_ONLY_START -->\n가상 관리자 A\n<!-- ADMIN_ONLY_START -->\n가상 관리자 B\n<!-- ADMIN_ONLY_END -->\n---\n가상 관리자 C\n<!-- ADMIN_ONLY_END -->\n공개 뒤",
    "가상 총평\n<!-- ADMIN_ONLY_START -->\n가상 관리자 A\n<!-- ADMIN_ONLY_START -->\n가상 관리자 B\n<!-- ADMIN_ONLY_END -->\n---\n가상 관리자 C",
    "가상 총평\n<!--ADMIN_ONLY_START-->\n가상 관리자 글\n<!--ADMIN_ONLY_END-->\n---\n공개 뒤", "가상 총평\n<!-- admin_only_start -->\n가상 관리자 글\n<!-- admin_only_end -->\n공개 뒤"]) {
    const o = cleanReport(bad, FO_REPORT);
    ok(!LEAK.test(o) && o.includes(bad.startsWith("#") ? "가상 옛 총평" : "가상 총평"), `${JSON.stringify(bad)} → ${JSON.stringify(o)}`);
  }
  eq(cleanReport("", FO_REPORT), "", "빈 글은 빈 글(화면은 총평 칸을 그리지 않음)");
  // 작업공간 A(기본값) = 원본 openScoreDetailsModal 두 식 그대로(과학고 무작위 대조는 admission_scibasis_test)
  const orig = (s: string) => s.replace(/##.*SYSTEM_DATA[\s\S]*/, "").trim().replace(/\n*<!-- ADMIN_ONLY_START -->[\s\S]*?<!-- ADMIN_ONLY_END -->\n*(?=-{3})/g, "\n");
  for (const s of [oldReport(), oldReport(false), "가상\n<!-- ADMIN_ONLY_START -->\n가상"]) eq(cleanReport(s), orig(s));
}});

Deno.test({ name: "M-A 옮겨 온 옛 보고서: 열람·입력·관리 누구에게나 관리자 전용 구역·SYSTEM_DATA·이름 제목·마크다운 기호 없이 · DB 원문은 그대로", ...opts, fn: async () => {
  const [d] = await sql`insert into admission.diagnoses (student_id, engine, stage, total, tb_string, alert, missing_terms, extracted_json, report_md, legacy_key, created_by)
    values (${S.G1}, 'foreign', 'ALL', 158.8, 'A-A-미정-미정-미정-미정-미정-미정', false, true, ${sql.json({ englishGrades: { "2-1": "A" } })}, ${oldReport()}, 'ysie-basis:가상옛번호', 'migrate')
    returning id::int as id`;
  for (const tk of [T.vw, T.ed, T.ad]) {
    const g = ok200(await Y(tk, "admForeignGet", { student_id: S.G1, diagnosis_id: d.id }));
    ok(!LEAK.test(g.basis.report), g.basis.report);
    ok(g.basis.report.includes(OLD_OVERALL), "총평 글은 남음");
    eq(g.basis.missing_terms, true);
  }
  const [raw] = await sql`select report_md from admission.diagnoses where id = ${d.id}`;
  eq(raw.report_md, oldReport(), "DB 원문은 바꾸지 않음(옛 자료 보존)");
  await sql`delete from admission.diagnoses where id = ${d.id}`; // 이 시험이 넣은 가상 줄만
}});

Deno.test({ name: "목록 '빠진 학기'(2027-01-01): 세 학기 세 과목 값으로 봄 · 일부 학기 · 일부 과목 · 하나도 없음 가름", ...opts, fn: () => {
  const all = { "2-1": "A", "2-2": "B", "3-1": "C" };
  for (const [en, ko, so, want] of [
    [all, all, all, { terms: [], none: false }],
    [{ ...all, "3-2": "A" }, { "2-1": "A", "3-1": "A" }, all, { terms: ["2-2 국어"], none: false }],
    [{ "3-1": "A" }, { "3-1": "A" }, { "2-2": "A", "3-1": "A" }, { terms: ["2-1", "2-2 영어·국어"], none: false }],
    [{ "2-1": "", "2-2": "Z", "3-1": null }, {}, undefined, { terms: ["2-1", "2-2", "3-1"], none: true }],
    [{ "3-2": "A" }, {}, {}, { terms: ["2-1", "2-2", "3-1"], none: false }],
  ] as [J, J, J | undefined, J][]) eq(noTermsFo({ englishGrades: en, koreanGrades: ko, socialGrades: so }), want, JSON.stringify([en, ko, so]));
  eq(noTermsFo(null), { terms: ["2-1", "2-2", "3-1"], none: true });
}});

Deno.test({ name: "작업공간 B 진단 숨기기(2027-01-01): 관리만 · 숨기면 목록 점수 · 빠진 학기 · 점수 근거가 바로 앞 진단으로 · 모두 숨기면 진단 전 · 다시 보이기 · 바뀐 내역", ...opts, fn: async () => {
  const [{ center_id }] = await sql`select center_id from people.students where id = ${S.G1}`;
  const sid = ok200(await Y(T.owner, "studentSave", { name: "가상숨김가", center_id, school_name: "가상중학교" })).id as string;
  ok200(await Y(T.owner, "studentTrackSave", { student_id: sid, school_year: 2028 }));
  const g3 = { "2-1": "A", "2-2": "A", "3-1": "A" };
  const save = async (basis: J) => ok200(await Y(T.ad, "admForeignSave", { student_id: sid, basis, client_key: crypto.randomUUID() })).id as number;
  const d1 = await save({ englishGrades: { "2-1": "B", "2-2": "B", "3-1": "B", "3-2": "B" }, koreanGrades: g3, socialGrades: g3 });
  const d2 = await save({ englishGrades: { "3-1": "A" }, koreanGrades: { "3-1": "A" }, socialGrades: { "3-1": "A" } });
  const d3 = await save({});
  const last = async () => { const l = ok200(await Y(T.vw, "admList")).rows.find((r: J) => r.student_id === sid).last; return l && [l.id, l.total, l.no_terms, l.no_grade]; };
  const got = async (tk = T.vw) => { const g = ok200(await Y(tk, "admForeignGet", { student_id: sid })); return [g.basis?.id ?? null, g.list.map((x: J) => x.id)]; };
  eq(await last(), [d3, 160, ["2-1", "2-2", "3-1"], true], "성적이 하나도 없는 진단: 점수(160)는 그대로, 표시만");
  for (const tk of [T.vw, T.ed]) eq((await Y(tk, "admDiagHide", { diagnosis_id: d3, hidden: true })).status, 403, "관리만");
  eq((await call({ action: "admDiagHide", token: T.owner, ws: "weiz", diagnosis_id: d3, hidden: true })).status, 404, "작업공간 A 에서는 못 숨김");
  ok200(await Y(T.ad, "admDiagHide", { diagnosis_id: d3, hidden: true }));
  eq([await last(), await got()], [[d2, 160, ["2-1", "2-2"], undefined], [d2, [d2, d1]]], "일부 학기만 없는 앞 진단으로");
  eq((await Y(T.ad, "admForeignGet", { student_id: sid, diagnosis_id: d3 })).status, 404, "숨긴 진단의 점수 근거 막음");
  ok200(await Y(T.ad, "admDiagHide", { diagnosis_id: d2, hidden: true }));
  eq([await last(), await got()], [[d1, 144, undefined, undefined], [d1, [d1]]], "빠진 학기 없는 진단은 표시 없음");
  ok200(await Y(T.ad, "admDiagHide", { diagnosis_id: d1, hidden: true }));
  eq([await last(), await got()], [null, [null, []]], "모두 숨기면 진단 전");
  eq(ok200(await Y(T.ad, "admHiddenList", { student_id: sid })).diagnoses.map((x: J) => x.id), [d3, d2, d1]);
  for (const d of [d1, d2, d3]) ok200(await Y(T.ad, "admDiagHide", { diagnosis_id: d, hidden: false }));
  eq([(await last())?.[0], await got()], [d3, [d3, [d3, d2, d1]]], "되돌리면 처음과 같음");
  const logs = await sql`select action, detail::text as d from core.audit_log where workspace_id = 'yonsei' and action in ('생기부 진단 숨기기', '생기부 진단 다시 보이기') order by id`;
  eq(logs.map((x) => x.action), [...Array(3).fill("생기부 진단 숨기기"), ...Array(3).fill("생기부 진단 다시 보이기")]);
}});

Deno.test({ name: "정리 확인: 작업 줄·기록에 생기부 글·총평 없음", ...opts, fn: async () => {
  const jobs = await sql`select coalesce(result::text, '') || coalesce(message, '') || coalesce(error, '') as t from core.jobs where workspace_id = 'yonsei' and target->>'student_id' = ${S.G1}`;
  ok(jobs.length >= 8 && !jobs.some((x) => /가상채점가|가상 생기부 파싱 글자|가상 총평/.test(x.t)), "작업 줄에 이름·생기부·총평 없음");
  const logs = await sql`select detail::text as d from core.audit_log where workspace_id = 'yonsei'`;
  ok(!logs.some((x) => /가상 생기부 파싱 글자|가상 총평/.test(x.d)), "기록에 글 없음");
  globalThis.fetch = realFetch;
  await sql.end();
}});
