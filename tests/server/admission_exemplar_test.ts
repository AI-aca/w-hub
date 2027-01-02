// 6-6 서버 시험: 입시 › 생기부 진단 › 합격 사례(admExUploadUrl·admExAdd·admExJobGet·admExFiles·admExFileSave·admExParseStart·admExExtractStart·
//   admExFileUrl·admExFileArchive·admExList·admExUpdate·admExDelete) + 진단지 합격자 근거 창(admExemplars)이 저장된 사례를 씀 + 학생 목록(admList) 작업 찾기 모양 바꾸기(결과 같음).
// 권한(모두 관리만), 저장소 위치·기록에 합격자 이름 없음, 학교 이름은 읽은 글에서 찾음, 뽑기 규칙(생기부에 없는 문장·학교 이름 든 문장 빼기·날짜 괄호 지움·한 파일 안 겹침),
// 이미 있는 사례와 겹치면 건너뜀, 두 번째 거르기(지시문 ex_keep 이 있을 때만), 같은 파일 두 번 추출 막기·동시에 두 요청이면 작업 하나.
// 자료는 모두 지어낸 가상 자료(가상 합격자·가상 생기부 글·지어낸 짧은 지시문). 실제 AI 는 부르지 않는다(가짜 응답). 저장소도 가짜.
// 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { rng } from "./wadmission/gen.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8096), STORE_PORT = testPort("WHUB_TEST_STORE_PORT", 8097);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const store = serveStorage(STORE_PORT);
Deno.env.set("SUPABASE_URL", store.url);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", FAKE_KEY);
const jwks = serveJwks(JWKS_PORT);
void jwks;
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
// 로그인 실패(JWKS 미응답 등)를 다음 줄의 엉뚱한 401 이 아니라 여기서 바로 알린다(검수 PR #96 낮음-1)
const login = async (email: string, name = email) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name }) });
  eq(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return r.json.token as string;
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {}, C: Record<string, number> = {}, F: Record<string, number> = {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitJob(id: string): Promise<J> {
  for (let i = 0; i < 200; i++) {
    const j = ok200(await W(T.ad, "admExJobGet", { job_id: id })).job;
    if (j.status === "done" || j.status === "failed") return j;
    await sleep(50);
  }
  throw new Error("작업이 끝나지 않음");
}

// ---- 가짜 AI(지어낸 응답) ----
// 가상 생기부 글(200자 넘게). 학교 이름은 '학교명 가상중학교'. 문장들은 아래 뽑기 결과가 생기부에 '그대로 있는지' 보는 데 쓴다
const S1 = "가상 탐구 문장으로 물의 끓는점을 조사함(2025.05.01.)", S2 = "가상 수학 탐구로 피보나치 수열의 규칙을 정리함", S4 = "가상중학교 과학 축제에서 발표함";
const S5 = "가상 세특 문장으로 함수의 그래프를 깊이 탐구함", S6 = "가상 행동 문장 영재성이 돋보임";
const DOC = ["가상 학교생활기록부", "학교명 가상중학교", "성명 가상합격", S1, S2, S4, S5, S6, "가상 채움 글 ".repeat(30)].join("\n");
const EXTRACTED = {
  sciResearchExtracted: [S1, S1], mathResearchExtracted: [S2], interestMentionsExtracted: ["생기부에 없는 지어낸 문장입니다"], groupProjectsExtracted: [S4],
  mathSeteukExtracted: { deepArr: [S5], otherArr: ["깊이 아님 문장은 빼는 칸"] }, mathSciBehaviorExtracted: { giftedArr: [S6] }, mathSciClubsExtracted: ["가상 과학 동아리"],
};
const AI = { calls: [] as { kind: string; text: string }[], keep: [0] as number[], gate: null as Promise<void> | null, pdf: DOC };
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
  const body = JSON.parse(String(init?.body)), parts = body.contents[0].parts as J[];
  const text = parts.map((p) => p.text ?? "").join("");
  const kind = parts[0].inline_data ? "pdf" : (text.match(/<<(A1|A2|A3|KEEP)>>/)?.[1] ?? "?");
  AI.calls.push({ kind, text });
  if (AI.gate) await AI.gate;
  const out = kind === "pdf" ? AI.pdf : kind === "A1" ? JSON.stringify(EXTRACTED) : kind === "KEEP" ? JSON.stringify({ keep: AI.keep }) : "{}";
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: out }] } }] }));
}) as typeof fetch;

/** 올리기(주소 → 저장소 PUT → 등록) + PDF 읽기 작업 끝까지 */
async function upload(person: string, outcome = "sci_doc", school = ""): Promise<J> {
  const pdf = new TextEncoder().encode("%PDF-1.4 가상 합격 사례 " + person);
  const u = ok200(await W(T.ad, "admExUploadUrl", { size: pdf.length }));
  eq((await real(u.url, { method: "PUT", body: pdf, headers: { "content-type": "application/pdf", "x-upsert": "false" } })).status, 200);
  const a = ok200(await W(T.ad, "admExAdd", { path: u.path, outcome, person, school }));
  eq((await waitJob(a.job_id)).status, "done");
  return { ...a, path: u.path };
}

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정(열람·입력·관리)·AI 키·지어낸 지시문", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const m = (role: string) => ({ workspace_id: "weiz", area: "admission", role, center_ids: null });
  for (const u of ["vw", "ed", "ad"]) {
    await login(`x${u}@test.kr`, `사례${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `x${u}@test.kr`, status: "approved", memberships: [m(u === "vw" ? "viewer" : u === "ed" ? "editor" : "admin")] }));
    T[u] = await login(`x${u}@test.kr`, `사례${u}`);
  }
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  // 같은 시험 DB 를 앞 시험이 쓴 뒤에도 돌도록: 이 시험이 보는 것만 비우고 시작(시험 DB 만)
  await sql`delete from admission.exemplars`;
  await sql`delete from admission.exemplar_files`;
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission'`;
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`;
}});

Deno.test({ name: "권한: 합격 사례는 모두 관리만(열람·입력 막음), 지시문이 없으면 올리기 전에 멈춤", ...opts, fn: async () => {
  for (const a of ["admExUploadUrl", "admExAdd", "admExJobGet", "admExFiles", "admExFileSave", "admExParseStart", "admExExtractStart", "admExFileUrl", "admExFileArchive", "admExList", "admExUpdate", "admExDelete"]) {
    for (const u of ["vw", "ed"]) eq((await W(T[u], a, { file_id: 1, id: 1 })).status, 403, `${u} ${a}`);
  }
  eq((await W(T.ad, "admExUploadUrl", { size: 10 })).json.code, "prompt_missing", "PDF 지시문 없음");
  for (const [k, v] of [["pdf", "가상 PDF 지시"], ["common", "가상 공통 지시"], ["area1", "<<A1>>"], ["area2", "<<A2>>"], ["area3", "<<A3>>"]]) {
    await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 1, ${v})`;
  }
  eq((await W(T.ad, "admExUploadUrl", { size: 19 * 1024 * 1024 })).json.error, "파일이 18MB를 넘습니다. 용량을 줄여 주세요.");
}});

Deno.test({ name: "올리기: 비공개 저장소(이름 없는 위치) → PDF 읽기 → 학교 이름은 글자에서 찾음 · 다시 등록하면 이어 감 · 기록에 이름 없음", ...opts, fn: async () => {
  const a = await upload("[생기부] 가상합격");
  F.a = a.file_id;
  eq([/^\d{10,16}_[0-9a-f]{12}\.pdf$/.test(a.path), a.path.includes("가상")], [true, false], "저장소 위치에 합격자 이름 없음");
  eq(store.buckets.get("exemplars"), { public: false, limit: 18 * 1024 * 1024, mime: ["application/pdf"] }, "비공개·18MB·PDF");
  const [f] = await sql`select display_name, school_name, outcome, parse_status, storage_bucket, length(parsed_text)::int as chars, sha256 from admission.exemplar_files where id = ${F.a}`;
  eq([f.display_name, f.school_name, f.outcome, f.parse_status, f.storage_bucket, f.chars, f.sha256.length], ["[생기부] 가상합격", "가상중", "sci_doc", "done", "exemplars", DOC.length, 64]);
  // 같은 위치를 다시 등록(응답만 끊긴 경우) → 새 줄·새 작업 없이 앞 등록을 알려 줌
  const n0 = (await sql`select count(*)::int as n from admission.exemplar_files`)[0].n;
  eq(ok200(await W(T.ad, "admExAdd", { path: a.path, outcome: "sci_doc", person: "가상합격" })), { ok: true, again: true, file_id: F.a, job_id: null });
  eq((await sql`select count(*)::int as n from admission.exemplar_files`)[0].n, n0);
  eq((await W(T.ad, "admExAdd", { path: "가상/../x.pdf", outcome: "sci_doc", person: "가" })).status, 400, "서버가 만든 모양이 아닌 위치");
  eq((await W(T.ad, "admExAdd", { path: a.path, outcome: "nope", person: "가" })).json.error, "합격 구분을 고르세요.");
  // 학교를 못 찾는 글 → 비워 둠(화면에서 넣음)
  AI.pdf = "학교 표시 없는 가상 글 ".repeat(20);
  const b = await upload("가상둘", "gifted_final");
  F.b = b.file_id;
  eq((await sql`select school_name from admission.exemplar_files where id = ${F.b}`)[0].school_name, "");
  AI.pdf = DOC;
  const logs = await sql`select action, detail::text as d from core.audit_log where area = 'admission' and action like '합격 사례%' order by id`;
  eq(logs.map((x) => x.action), ["합격 사례 올리기", "합격 사례 글자로 바꾸기", "합격 사례 올리기", "합격 사례 글자로 바꾸기"]);
  eq(logs.some((x) => x.d.includes("가상")), false, "기록에 합격자 이름·글 없음");
  const files = ok200(await W(T.ad, "admExFiles")).files;
  eq(files.map((x: J) => [x.id, x.display_name, x.cases, x.parse_status, x.job_id]), [[F.b, "가상둘", 0, "done", null], [F.a, "[생기부] 가상합격", 0, "done", null]], "최근 것부터");
  eq(Object.keys(files[0]).includes("parsed_text"), false, "글자는 보내지 않음");
}});

Deno.test({ name: "추출: 뽑기 → 걸러서 바로 저장(생기부에 없는 문장·학교 이름 든 문장 빼기, 날짜 괄호 지움, 한 파일 안 겹침 하나로) · 이미 있는 사례와 겹치면 건너뜀", ...opts, fn: async () => {
  AI.calls.length = 0;
  const st = ok200(await W(T.ad, "admExExtractStart", { file_id: F.a }));
  const j = await waitJob(st.job_id);
  eq([j.status, j.kind, j.steps, j.message, j.result.added, j.result.skipped, j.result.keep, "cand" in j.result], ["done", "ex_extract", 2, "문장 모으기를 마쳤습니다: 5개 저장", 5, 0, "skipped", false]);
  eq(AI.calls.map((c) => c.kind).sort(), ["A1", "A2", "A3"], "근거 뽑기 3번(내신 관문 지시문은 안 씀), 거르기 지시문이 없으면 거르지 않음");
  ok(AI.calls.every((c) => c.text.startsWith("가상 공통 지시") && c.text.includes("3학년 1학기까지 완료")), "공통 + 영역 지시문 + 3학년 1학기 시점 안내(과학고 합격 = 3학년 1학기까지, 항목 169)");
  const rows = await sql`select category, kind, outcome, content, file_id::int as file_id, created_by from admission.exemplars order by id`;
  eq(rows.map((r) => [r.category, r.kind, r.content]), [
    ["sci_research", "text", "가상 탐구 문장으로 물의 끓는점을 조사함"], ["math_research", "text", S2], ["seteuk_math", "text", S5], ["behavior_gifted", "text", S6], ["clubs", "name", "가상 과학 동아리"],
  ]);
  eq([...new Set(rows.map((r) => `${r.outcome}|${r.file_id}|${r.created_by}`))], [`sci_doc|${F.a}|xad@test.kr`]);
  // 새로 저장한 줄 번호(saved_ids, 항목 116): 화면이 거름 조건과 상관없이 '신규'를 붙이는 데 씀 — 이 파일에서 넣은 줄 번호와 같음
  eq(j.result.saved_ids, (await sql`select id::int as id from admission.exemplars where file_id = ${F.a} order by id`).map((r) => r.id), "saved_ids = 넣은 줄 번호");
  const [lg] = await sql`select detail from core.audit_log where action = '합격 사례 추출 저장' order by id desc limit 1`;
  eq(lg.detail, { file_id: F.a, found: 5, added: 5, skipped: 0, plain_dropped: 0, dropped: 2, keep: "skipped" }, "기록은 개수만");
  // 다른 파일(생기부 문장이 없는 글) → 이름형(동아리 이름)만 남고 그것도 이미 있는 사례라 건너뜀
  const j2 = await waitJob(ok200(await W(T.ad, "admExExtractStart", { file_id: F.b })).job_id);
  eq([j2.status, j2.message, j2.result.added, j2.result.skipped], ["done", "문장 모으기를 마쳤습니다: 0개 저장 · 1개는 이미 있는 문장과 겹쳐 건너뜀", 0, 1]);
  eq(j2.result.saved_ids, [], "넣은 줄이 없으면 빈 목록");
  // 읽은 글이 200자 미만이면 시작 전에 막음
  await sql`update admission.exemplar_files set parsed_text = ${"가상 짧은 글"} where id = ${F.b}`;
  eq((await W(T.ad, "admExExtractStart", { file_id: F.b, redo: true })).json.error, "읽은 글이 너무 짧아(200자 미만) 문장을 모을 수 없습니다. 원본 PDF를 확인해 주세요.");
  await sql`update admission.exemplar_files set parsed_text = ${"학교 표시 없는 가상 글 ".repeat(20)} where id = ${F.b}`;
}});

Deno.test({ name: "같은 파일 두 번 추출 막기: 이미 사례가 있으면 redo 없이는 막음 · 동시에 두 요청이면 작업 하나 · 두 번째 거르기(ex_keep)", ...opts, fn: async () => {
  const dup = await W(T.ad, "admExExtractStart", { file_id: F.a });
  eq([dup.status, dup.json.code], [409, "already_extracted"]);
  // 다시 추출(redo): 동시에 두 번 → 작업 하나. 모두 이미 있는 사례라 0건 저장
  let open!: () => void;
  AI.gate = new Promise((r) => { open = r; });
  const both = (await race(["admExExtractStart"], { ok: 2, calls: same(2, () => W(T.ad, "admExExtractStart", { file_id: F.a, redo: true })) })).last.map((r) => r.json);
  eq([both[0].job_id === both[1].job_id, both.map((x) => x.running).sort()], [true, [false, true]]);
  eq((await sql`select count(*)::int as n from core.jobs where kind = 'ex_extract' and target->>'exemplar_file_id' = ${String(F.a)} and status in ('queued', 'running')`)[0].n, 1);
  open(); AI.gate = null;
  const j = await waitJob(both[0].job_id);
  eq([j.message, j.result.added, j.result.skipped], ["문장 모으기를 마쳤습니다: 0개 저장 · 5개는 이미 있는 문장과 겹쳐 건너뜀", 0, 5]);
  // (사례를 지워도 추출한 기록이 있으니 다시 하려면 redo) 두 번째 거르기: 지시문 ex_keep 이 있으면 문장형(행동특성 빼고) 중 AI 가 고른 번호만 남김
  await sql`delete from admission.exemplars`;
  await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', 'ex_keep', 1, '<<KEEP>> 가상 거르기 지시')`;
  AI.keep = [0]; AI.calls.length = 0;
  const k = await waitJob(ok200(await W(T.ad, "admExExtractStart", { file_id: F.a, redo: true })).job_id);
  eq([k.result.added, k.result.plain_dropped, k.result.keep], [3, 2, "done"]);
  const keepCall = AI.calls.find((c) => c.kind === "KEEP")!;
  ok(keepCall.text.includes(`0. 가상 탐구 문장으로 물의 끓는점을 조사함\n1. ${S2}\n2. ${S5}`) && !keepCall.text.includes(S6), "번호 목록(행동특성 빼고)");
  eq((await sql`select category from admission.exemplars order by id`).map((r) => r.category), ["sci_research", "behavior_gifted", "clubs"]);
  // 거르기 답이 빈 목록이고 보낸 문장이 5개 이하면 모두 뺌(원본 규칙)
  await sql`delete from admission.exemplars`;
  AI.keep = [];
  const k2 = await waitJob(ok200(await W(T.ad, "admExExtractStart", { file_id: F.a, redo: true })).job_id);
  eq([k2.result.added, k2.result.plain_dropped], [2, 3]);
  await sql`delete from ai.prompts where key = 'ex_keep'`;
  await sql`delete from admission.exemplars`;
  eq((await waitJob(ok200(await W(T.ad, "admExExtractStart", { file_id: F.a, redo: true })).job_id)).result.added, 5);
  // 다시 모으기(redo)여도 본 뒤에 다른 분이 새로 모았으면(seen_done 이 지금 것과 다름) 시작하지 않고 AI 도 부르지 않음. 두 목록이 같은 표시를 줌
  const mark = async () => { const v = [ok200(await W(T.ad, "admExFiles", {})).files, ok200(await W(T.ad, "admExView", {})).files].map((x: J[]) => x.find((f) => f.id === F.a)!.done_job as string); eq(v[0], v[1]); return v[0]; };
  const old = await mark(), n = async () => (await sql`select count(*)::int as n from core.jobs where kind = 'ex_extract'`)[0].n as number;
  eq((await waitJob(ok200(await W(T.ad, "admExExtractStart", { file_id: F.a, redo: true, seen_done: old })).job_id)).status, "done", "본 그대로면 시작"); ok(await mark() !== old, "새로 마치면 표시가 바뀜");
  const had = await n(); AI.calls.length = 0;
  for (const seen_done of [old, ""]) { const no = await W(T.ad, "admExExtractStart", { file_id: F.a, redo: true, seen_done }); eq([no.status, no.json.code, no.json.error], [409, "already_extracted", "그사이 다른 분이 이미 문장을 모았습니다. 다시 시작하지 않았습니다."], seen_done ? "앞 표시" : "마친 적 없다고 봄"); }
  eq([await n(), AI.calls.length], [had, 0]);
}});

Deno.test({ name: "진단지 합격자 근거 창: 한 분류에 사례가 많아도 최근 것만이 아니라 전체에서 무작위로 500개(응답 크기는 그대로)", ...opts, fn: async () => {
  // 가상 문장 5,200개 — 먼저 넣은 200개('가상 오래된')는 최근 500개 · 최근 5,000개 어느 쪽에도 들지 않는다. 같은 문장이 여러 번 저장된 것('가상 겹침' 300줄)은 한 번만
  await sql`insert into admission.exemplars (workspace_id, category, kind, content, created_at)
    select 'weiz', 'sci_awards', 'name', case when g <= 200 then '가상 오래된 ' || g when g <= 500 then '가상 겹침' else '가상 새 ' || g end, now() - interval '30 days' + g * interval '1 second' from generate_series(1, 5500) g`;
  try {
    const no = 6; // 항목 6 = 과학 대회(sci_awards, lib/admission_plan.ts ITEM_CATS)
    const draw = async () => ok200(await W(T.vw, "admExemplars", { no })).items as string[];
    const [a, b] = [await draw(), await draw()];
    eq([a.length, new Set(a).size], [500, 500], "겹침 없이 500개");
    eq(a.some((x) => x.startsWith("가상 오래된")) && b.some((x) => x.startsWith("가상 오래된")), true, "가장 오래된 문장도 뽑힌다");
    eq([...a].sort().join() === [...b].sort().join(), false, "열 때마다 다시 뽑는다");
  } finally { await sql`delete from admission.exemplars where category = 'sci_awards' and content like '가상 %'`; }
}});

Deno.test({ name: "저장된 사례: 보기(분류·구분·검색·개수)·고치기(2~800자·겹침 막음)·삭제 · 진단지 합격자 근거 창이 이 사례를 씀", ...opts, fn: async () => {
  const l = ok200(await W(T.ad, "admExList", { category: "sci_research" }));
  eq([l.total, l.rows.length, l.counts, l.rows[0].file_name, l.rows[0].school_name], [1, 1, { sci_research: 1, math_research: 1, seteuk_math: 1, behavior_gifted: 1, clubs: 1 }, "[생기부] 가상합격", "가상중"]);
  eq(ok200(await W(T.ad, "admExList", { q: "피보나치" })).rows.map((r: J) => r.category), ["math_research"]);
  eq(ok200(await W(T.ad, "admExList", { outcome: "gifted_final" })).total, 0);
  eq(ok200(await W(T.ad, "admExList", { outcome: "none" })).total, 0, "기존 요약(구분 없음)");
  eq((await W(T.ad, "admExList", { category: "nope" })).json.error, "분류를 고르세요.");
  const id = l.rows[0].id;
  eq((await W(T.ad, "admExUpdate", { id, category: "sci_research", content: "가" })).json.error, "내용은 2~800자로 넣으세요.");
  eq((await W(T.ad, "admExUpdate", { id, category: "arts_sports", content: "가상 글" })).json.error, "분류를 고르세요.");
  const m = ok200(await W(T.ad, "admExList", { category: "math_research" })).rows[0];
  eq((await W(T.ad, "admExUpdate", { id, category: "math_research", content: `  ${m.content} ` })).json.error, "같은 내용이 이미 있습니다.");
  ok200(await W(T.ad, "admExUpdate", { id, category: "clubs", content: "가상  고친   동아리" }));
  eq((await sql`select category, kind, content, ver from admission.exemplars where id = ${id}`)[0], { category: "clubs", kind: "name", content: "가상 고친 동아리", ver: 2 });
  // 진단지 합격자 근거 창(6-4 admExemplars, 열람 이상): 항목 4 = 동아리 이름
  eq(ok200(await W(T.vw, "admExemplars", { no: 4 })).items.sort(), ["가상 고친 동아리", "가상 과학 동아리"]);
  eq(ok200(await W(T.vw, "admExemplars", { no: 10 })).items, [S5], "항목 10 = 수학 세특");
  // 다른 분이 방금 고친 문장(판 2)을 옛 판을 본 화면에서 삭제: 지우지 않음(목록 98번)
  const dc = await W(T.ad, "admExDelete", { id, ver: 1 });
  eq([dc.status, dc.json.code, (await sql`select count(*)::int as n from admission.exemplars where id = ${id}`)[0].n], [409, "conflict", 1]);
  ok200(await W(T.ad, "admExDelete", { id, ver: 2 }));
  eq((await W(T.ad, "admExDelete", { id })).status, 404);
  eq(ok200(await W(T.vw, "admExemplars", { no: 4 })).items, ["가상 과학 동아리"]);
  const logs = await sql`select action, detail::text as d from core.audit_log where action in ('합격 사례 고치기', '합격 사례 삭제') order by id`;
  eq([logs.map((x) => x.action), logs.some((x) => x.d.includes("가상"))], [["합격 사례 고치기", "합격 사례 삭제"], false], "기록에 사례 글 없음");
}});

Deno.test({ name: "파일: 이름·학교·구분 고치기(구분은 사례에도) · 원본 보기 10분 주소(이름 없음) · 숨기기(지우지 않음, 사례는 남음) · PDF 다시 읽기", ...opts, fn: async () => {
  ok200(await W(T.ad, "admExFileSave", { file_id: F.b, person: "가상 둘:째", school: "새가상중학교", outcome: "gifted_doc" }));
  eq((await sql`select display_name, school_name, outcome from admission.exemplar_files where id = ${F.b}`)[0], { display_name: "가상 둘째", school_name: "새가상중", outcome: "gifted_doc" });
  eq((await W(T.ad, "admExFileSave", { file_id: F.b, person: " ", outcome: "gifted_doc" })).json.error, "합격자 이름을 넣으세요.");
  // 틀96: 넘친 이름 · 학교를 자르지 않고 몇 자까지인지 알리며 거절. 한도까지는 그대로 저장
  const was = (await sql`select display_name, school_name, outcome from admission.exemplar_files where id = ${F.b}`)[0];
  for (const [over, msg] of [[{ person: "가".repeat(201), school: "가상중" }, "합격자 이름은 200자까지입니다(지금 201자). 줄여서 다시 저장해 주세요."], [{ person: "가상", school: "가".repeat(41) }, "학교 이름은 40자까지입니다(지금 41자). 줄여서 다시 저장해 주세요."]] as const) {
    const r = await W(T.ad, "admExFileSave", { file_id: F.b, ...over, outcome: "sci_doc" });
    eq([r.status, r.json.error], [400, msg]);
    const n = await W(T.ad, "admExAdd", { path: "1700000000000_0123456789ab.pdf", ...over, outcome: "sci_doc" });
    eq([n.status, n.json.error], [400, msg], "올릴 때도");
  }
  eq((await sql`select display_name, school_name, outcome from admission.exemplar_files where id = ${F.b}`)[0], was, "거절하면 하나도 바뀌지 않음");
  ok200(await W(T.ad, "admExFileSave", { file_id: F.b, person: "가".repeat(200), school: "나".repeat(40), outcome: "gifted_doc" }));
  eq((await sql`select display_name, school_name from admission.exemplar_files where id = ${F.b}`)[0], { display_name: "가".repeat(200), school_name: "나".repeat(40) }, "한도까지는 그대로");
  ok200(await W(T.ad, "admExFileSave", { file_id: F.b, person: "가상 둘째", school: "새가상중학교", outcome: "gifted_doc" }));
  ok200(await W(T.ad, "admExFileSave", { file_id: F.a, person: "[생기부] 가상합격", school: "가상중", outcome: "sci_final" }));
  eq([...new Set((await sql`select outcome from admission.exemplars where file_id = ${F.a}`).map((r) => r.outcome))], ["sci_final"], "구분을 바꾸면 사례도");
  // 창을 연 뒤 다른 분이 구분을 바꿈(목록 98번): 이름만 고친 저장이 구분(과 문장들의 구분)을 되돌리지 않고 409
  const fa = async () => ({ ...(await sql`select display_name as person, school_name as school, outcome from admission.exemplar_files where id = ${F.a}`)[0] }) as Record<string, string>;
  const old = await fa();
  await sql`update admission.exemplar_files set outcome = 'gifted_doc' where id = ${F.a}`;
  const cl = await W(T.ad, "admExFileSave", { file_id: F.a, ...old, person: "가상 이름만", seen: old });
  eq([cl.status, cl.json.code, await fa()], [409, "conflict", { ...old, outcome: "gifted_doc" }], "하나도 바뀌지 않음");
  eq(ok200(await W(T.ad, "admExFileSave", { file_id: F.a, ...old, seen: await fa() })), { ok: true, ...old }, "새 값을 본 저장은 됨");
  eq(ok200(await W(T.ad, "admExFileSave", { file_id: F.a, ...old, seen: { ...old, outcome: "gifted_doc" } })).ok, true, "답을 잃어 다시 보낸 저장은 거절하지 않음");
  const u = ok200(await W(T.ad, "admExFileUrl", { file_id: F.a }));
  eq([u.seconds, u.url.includes("download="), store.signs.at(-1)!.seconds, decodeURIComponent(u.url).includes("가상")], [600, false, 600, false], "보기 주소에는 이름 없음");
  // [내려받기]: 옛 생기부분석(7f88baf index.html 1100 · 1162)과 같은 받는 파일 이름. 이름 칸에 [생기부] 가 이미 있어도 한 번만 · 주소는 그대로 10분
  const dn = async (id: number) => { const r = ok200(await W(T.ad, "admExFileUrl", { file_id: id, download: true })); return [r.seconds, store.signs.at(-1)!.seconds, decodeURIComponent(r.url.split("&download=")[1] ?? "")]; };
  eq(await dn(F.a), [600, 600, "[생기부] 가상합격 가상중 과학고 최종 합격.pdf"]);
  eq(await dn(F.b), [600, 600, "[생기부] 가상 둘째 새가상중 영재학교 서류 합격.pdf"]);
  const lg = await sql`select action, detail::text as d from core.audit_log where action like '합격 사례 원본 %' order by id desc limit 3`;
  eq([lg.map((x) => x.action), lg.some((x) => x.d.includes("가상"))], [["합격 사례 원본 내려받기", "합격 사례 원본 내려받기", "합격 사례 원본 보기"], false], "기록은 파일 번호만");
  ok200(await W(T.ad, "admExFileArchive", { file_id: F.a, archived: true }));
  eq(ok200(await W(T.ad, "admExFiles")).files.map((x: J) => x.id), [F.b]);
  eq(ok200(await W(T.ad, "admExFiles", { archived: true })).files.map((x: J) => [x.id, x.cases]), [[F.a, 4]]);
  eq((await W(T.ad, "admExExtractStart", { file_id: F.a, redo: true })).json.error, "숨긴 파일입니다. 다시 보이게 한 뒤 해 주세요.");
  eq(ok200(await W(T.vw, "admExemplars", { no: 7 })).items.length, 1, "숨긴 파일의 사례도 계속 쓰임");
  ok200(await W(T.ad, "admExFileArchive", { file_id: F.a, archived: false }));
  eq((await sql`select count(*)::int as n from admission.exemplar_files`)[0].n, 2, "아무것도 지우지 않음");
  // 글자 바꾸기 실패 → 다시 바꾸기
  AI.pdf = "";
  const pdf = new TextEncoder().encode("가상 PDF 아님");
  const up = ok200(await W(T.ad, "admExUploadUrl", { size: pdf.length }));
  await real(up.url, { method: "PUT", body: pdf, headers: { "content-type": "application/pdf", "x-upsert": "false" } });
  const add = ok200(await W(T.ad, "admExAdd", { path: up.path, outcome: "sci_doc", person: "가상셋" }));
  const bad = await waitJob(add.job_id);
  eq([bad.status, bad.error, (await sql`select parse_status from admission.exemplar_files where id = ${add.file_id}`)[0].parse_status],
    ["failed", "올린 파일이 PDF가 아닙니다. 합격생 생기부 PDF 파일을 다시 올려 주세요.", "failed"]);
  eq((await W(T.ad, "admExExtractStart", { file_id: add.file_id })).json.code, "not_ready");
  store.files.set(`exemplars/${up.path}`, new TextEncoder().encode("%PDF-1.4 가상 셋"));
  AI.pdf = DOC;
  const re = await waitJob(ok200(await W(T.ad, "admExParseStart", { file_id: add.file_id })).job_id);
  eq([re.status, (await sql`select parse_status from admission.exemplar_files where id = ${add.file_id}`)[0].parse_status], ["done", "done"]);
  eq((await W(T.ad, "admExParseStart", { file_id: add.file_id })).json.code, "already_text");
  eq((await W(T.ad, "admJobGet", { job_id: add.job_id })).status, 404, "생기부 작업 진행 보기로는 합격 사례 작업을 못 봄");
}});

Deno.test({ name: "검수 고치기(PR #54): 끊긴 글자 바꾸기는 파일도 실패로 · 실패하면 후보 문장 지움 · 0건 저장도 '이미 추출' · 영역 꺼짐이면 막힘", ...opts, fn: async () => {
  // 1) 글자 바꾸기가 두 번 끊김 → 작업 실패 + 파일 parse_status 도 failed(화면이 '변환 중'에 멈추지 않음)
  const [pf] = await sql`insert into admission.exemplar_files (workspace_id, display_name, school_name, outcome, storage_bucket, storage_path, parse_status, created_by)
    values ('weiz', '가상끊김', '', 'sci_doc', 'exemplars', ${`${Date.now()}_aaaaaaaaaaaa.pdf`}, 'parsing', 'xad@test.kr') returning id::int as id`;
  const stale = async (kind: string, fid: number, step: number, steps: number, result: J) => (await sql`insert into core.jobs (workspace_id, area, kind, target, status, step, steps, message, result, created_by, started_at, heartbeat_at)
    values ('weiz', 'admission', ${kind}, ${sql.json({ exemplar_file_id: fid })}, 'running', ${step}, ${steps}, '가상', ${sql.json(result)}, 'xad@test.kr', now() - interval '1 hour', now() - interval '1 hour') returning id::text as id`)[0].id as string;
  const pj = await stale("ex_parse", pf.id, 0, 1, { plan: ["ex_parse"], exemplar_file_id: pf.id, tries: 2, run: "x" });
  const pg = ok200(await W(T.ad, "admExJobGet", { job_id: pj })).job;
  eq([pg.status, (await sql`select parse_status from admission.exemplar_files where id = ${pf.id}`)[0].parse_status], ["failed", "failed"]);
  const fl = ok200(await W(T.ad, "admExFiles")).files.find((x: J) => x.id === pf.id);
  eq([fl.parse_status, fl.job_id], ["failed", null], "화면은 [PDF 다시 읽기]를 보여 줌");
  // 학생 생기부에서 고른 사례는 글이 학생 생기부 쪽에만 있다 — 글자 수가 0 으로 나오지 않는다
  const [rs] = await sql`insert into people.students (workspace_id, name, school_name) values ('weiz', '가상글자수', '가상중') returning id`;
  const [rf] = await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text) values (${rs.id}, 'B', ${`${rs.id}/n.pdf`}, '가상.pdf', '가상 생기부 글') returning id`;
  const [lf] = await sql`insert into admission.exemplar_files (workspace_id, display_name, school_name, outcome, storage_path, record_file_id, parse_status, created_by)
    values ('weiz', '가상글자수', '', 'sci_doc', ${`${rs.id}/n.pdf`}, ${rf.id}, 'done', 'xad@test.kr') returning id::int as id`;
  eq(ok200(await W(T.ad, "admExFiles")).files.find((x: J) => x.id === lf.id).chars, 8);
  await sql`delete from admission.exemplar_files where id = ${lf.id}`;
  await sql`delete from admission.record_files where id = ${rf.id}`;
  await sql`delete from people.students where id = ${rs.id}`;
  // 2) 추출 저장 단계가 두 번 끊김 → 실패, 후보 문장(cand)은 작업 줄에 남지 않음
  const ej = await stale("ex_extract", F.b, 1, 2, { plan: ["ex_extract", "ex_save"], exemplar_file_id: F.b, tries: 2, run: "x", cand: { rows: ["가상 후보 문장"] } });
  eq(ok200(await W(T.ad, "admExJobGet", { job_id: ej })).job.status, "failed");
  eq((await sql`select (result ? 'cand') as c, result::text like '%가상 후보%' as t from core.jobs where id = ${ej}`)[0], { c: false, t: false }, "후보 문장 지움");
  // 3) 0건 저장으로 끝난 추출도 '이미 추출' — 다시 하려면 redo(화면은 요금 확인 창)
  const dup = await W(T.ad, "admExExtractStart", { file_id: F.b });
  eq([dup.status, dup.json.code], [409, "already_extracted"]);
  eq(ok200(await W(T.ad, "admExFiles")).files.find((x: J) => x.id === F.b).extracted, true);
  eq(ok200(await W(T.ad, "admExFiles")).files.find((x: J) => x.id === pf.id).extracted, false);
  // 4) 영역이 꺼지면 합격 사례 동작은 관리도 막힘(원장 말고)
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  try {
    for (const a of ["admExUploadUrl", "admExAdd", "admExJobGet", "admExFiles", "admExFileSave", "admExParseStart", "admExExtractStart", "admExFileUrl", "admExFileArchive", "admExList", "admExUpdate", "admExDelete", "admExemplars"]) {
      eq((await W(T.ad, a, { file_id: F.b, id: 1, job_id: ej, no: 4, size: 10 })).json.code, "area_closed", `영역 꺼짐 ${a}`);
    }
  } finally { await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`; }
  await sql`delete from core.jobs where id in (${pj}, ${ej})`;
  await sql`delete from admission.exemplar_files where id = ${pf.id}`;
}});

Deno.test({ name: "학생 목록(admList)의 끝나지 않은 작업: 한 번 훑는 새 모양과 학생 줄마다 훑던 옛 모양의 결과가 같음(무작위 작업 20번)", ...opts, fn: async () => {
  const sids: string[] = [];
  for (let i = 0; i < 6; i++) {
    const id = ok200(await W(T.owner, "studentSave", { name: `가상목록${i}`, center_id: C["weiz:송도"], school_name: "가상중" })).id;
    ok200(await W(T.owner, "studentTrackSave", { student_id: id, school_year: 2028 }));
    sids.push(id);
  }
  const r = rng(66), ST = ["queued", "running", "done", "failed", "stopped"];
  for (let round = 0; round < 20; round++) {
    await sql`delete from core.jobs where target->>'student_id' = any(${sids}) or kind = 'ex_parse' and target->>'exemplar_file_id' = '999999'`;
    const n = Math.floor(r() * 14);
    for (let k = 0; k < n; k++) {
      const sid = sids[Math.floor(r() * sids.length)], st = ST[Math.floor(r() * ST.length)], ago = Math.floor(r() * 100000) + k * 0.001;
      await sql`insert into core.jobs (workspace_id, area, kind, target, status, created_at)
        values ('weiz', 'admission', 'record_diag', ${sql.json({ student_id: sid })}, ${st}, now() - make_interval(secs => ${ago}))`;
    }
    // 학생 없는 합격 사례 작업이 섞여도 같음
    await sql`insert into core.jobs (workspace_id, area, kind, target, status) values ('weiz', 'admission', 'ex_parse', ${sql.json({ exemplar_file_id: 999999 })}, 'running')`;
    const old = await sql`select s.id::text as sid, (select j.status from core.jobs j where j.workspace_id = 'weiz' and j.area = 'admission' and j.target->>'student_id' = s.id::text
        and j.status in ('queued', 'running') order by j.created_at desc limit 1) as job from people.students s where s.id = any(${sids}::uuid[])`;
    const want = Object.fromEntries(old.map((x) => [x.sid, x.job ?? null]));
    const got = Object.fromEntries(ok200(await W(T.ad, "admList")).rows.filter((x: J) => sids.includes(x.student_id)).map((x: J) => [x.student_id, x.job]));
    eq(got, want, `round ${round}`);
  }
  await sql`delete from core.jobs where target->>'student_id' = any(${sids}) or target->>'exemplar_file_id' = '999999'`;
}});

Deno.test({ name: "입시 SV2: admExList ver 반환 · admExUpdate ver 일치 200 · 불일치 409(재조회 최신 확인) · 생략 호환 200 · 잘못된 타입 400", ...opts, fn: async () => {
  const list0 = ok200(await W(T.ad, "admExList", { category: "math_research" }));
  const row0 = list0.rows[0] as J;
  eq(typeof row0.ver, "number", "admExList 각 항목에 ver 포함");
  // ver 잘못된 타입 → 400
  for (const bad of [null, true, false, "abc", -1, 1.5, [], {}]) {
    const r = await W(T.ad, "admExUpdate", { id: row0.id, category: row0.category, content: row0.content, ver: bad });
    eq(r.status, 400, `잘못된 ver=${JSON.stringify(bad)}`);
  }
  // ver 일치 → 200 + 새 ver 반환
  const u1 = ok200(await W(T.ad, "admExUpdate", { id: row0.id, category: row0.category, content: "가상 버전 일치 수정", ver: row0.ver }));
  eq(u1.ver, row0.ver + 1, "새 ver 반환");
  // 옛 ver → 409 conflict, 재조회 시 최신 내용·ver 확인
  const clash = await W(T.ad, "admExUpdate", { id: row0.id, category: row0.category, content: "가상 옛 버전 덮어쓰기", ver: row0.ver });
  eq([clash.status, clash.json.code], [409, "conflict"], "옛 ver 409 conflict");
  const latest = (ok200(await W(T.ad, "admExList", { category: row0.category })).rows as J[]).find((x) => x.id === row0.id)!;
  eq([latest.content, latest.ver], ["가상 버전 일치 수정", u1.ver], "재조회 시 최신 행·ver 확인");
  // ver 생략 → 기존 호환 200
  const u2 = ok200(await W(T.ad, "admExUpdate", { id: row0.id, category: row0.category, content: "가상 생략 호환 수정" }));
  eq(u2.ver, u1.ver + 1, "ver 생략 호환 200");
}});

Deno.test({ name: "끝: 시험 DB 영역 다시 끄기·연결 닫기", ...opts, fn: async () => {
  globalThis.fetch = real;
  await sql`update core.workspace_areas set ready = false where area = 'admission'`;
  await sql.end();
  await jwks.shutdown(); // 같은 JWKS 포트를 다음 시험 파일이 다시 연다: 앞 서버를 닫아 남은 연결과 부딪히지 않게(검수 PR #96 낮음-1)
  await store.close();
}});
