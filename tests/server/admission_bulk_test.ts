// 6-5 서버 시험: 입시 › 생기부 일괄 올리기·일괄 진단(admRecordAdd bulk·admRecordCheck·admPending) + 설정(admSettings·admScoringSave·admPromptGet·admPromptSave·admPromptRestore).
// 권한(설정·진단 대상은 관리만, 이름 확인은 입력 이상), 센터 범위, 이름·학교 확인은 '있음/없음'만(읽은 글을 보내지 않음),
// 일괄 진단은 학생마다 따로(한 명이 실패해도 다른 학생 진단은 남음·실패한 학생은 다시 진단 대상), 구간 기준 저장 → 다음 진단부터 새 구간,
// 지시문 저장 = 새 버전(덮어쓰기 막음·바뀐 것 없으면 막음), 되돌리기 = 옛 글로 새 버전(이력 그대로), 기록(감사)에 지시문 글이 남지 않음.
// 자료는 모두 지어낸 가상 자료(가상 학생·가상 생기부 글·지어낸 짧은 지시문). 실제 AI 는 부르지 않는다(가짜 응답). 저장소도 가짜.
// 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { makeExtract, rng } from "./wadmission/gen.ts";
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
const T: Record<string, string> = {}, C: Record<string, number> = {}, S: Record<string, string> = {}, F: Record<string, number> = {};
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function waitJob(token: string, id: string): Promise<J> {
  for (let i = 0; i < 200; i++) {
    const j = ok200(await W(token, "admJobGet", { job_id: id })).job;
    if (j.status === "done" || j.status === "failed") return j;
    await sleep(50);
  }
  throw new Error("작업이 끝나지 않음");
}

// ---- 가짜 AI(지어낸 응답). PDF 글자는 시험마다 바꿔 넣는다(이름·학교 확인용) ----
const FULL = makeExtract(rng(65), true);
const keys = Object.keys(FULL), part = (i: number) => Object.fromEntries(keys.filter((_, k) => k % 4 === i).map((k) => [k, FULL[k]]));
const AI = { pdf: "", failFor: "" };
const real = globalThis.fetch;
globalThis.fetch = ((u: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const url = String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
  const body = JSON.parse(String(init?.body)), parts = body.contents[0].parts as J[];
  const text = parts.map((p) => p.text ?? "").join("");
  const kind = parts[0].inline_data ? "pdf" : (text.match(/<<(A1|A2|A3|GATE)>>/)?.[1] ?? (text.startsWith("ADVICE") ? "advice" : "?"));
  // 일괄 진단 중 한 학생만 실패시키기: 그 학생의 생기부 글이 들어간 요청만 오류
  if (AI.failFor && text.includes(AI.failFor)) return Promise.resolve(new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 }));
  const out = kind === "pdf" ? AI.pdf
    : kind === "advice" ? JSON.stringify({ summary: "가상 요약", itemAdvice: [], plan: [{ id: 1, what: "가상 할 일", how: "가상 방법" }], finalChecks: ["가상 점검"] })
    : JSON.stringify(part({ A1: 0, A2: 1, A3: 2, GATE: 3 }[kind as "A1"] ?? 0));
  return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: out }] } }] })));
}) as typeof fetch;

/** 진단 대상 중 이 시험의 학생만(앞 시험이 남긴 생기부는 빼고 봄) */
async function pending(token: string): Promise<J[]> {
  const mine = new Set(Object.values(S));
  return ok200(await W(token, "admPending")).items.filter((x: J) => mine.has(x.student_id));
}
/** 일괄 화면과 같은 올리기(주소 → 저장소 → 등록 bulk) + 글자 바꾸기 작업 끝까지 */
async function bulkUpload(token: string, sid: string, pdfText: string, stage = "B"): Promise<J> {
  AI.pdf = pdfText;
  const pdf = new TextEncoder().encode("%PDF-1.4 가상 생기부 " + sid);
  const u = ok200(await W(token, "admUploadUrl", { student_id: sid, stage, size: pdf.length }));
  eq((await real(u.url, { method: "PUT", body: pdf, headers: { "content-type": "application/pdf", "x-upsert": "false" } })).status, 200);
  const a = ok200(await W(token, "admRecordAdd", { student_id: sid, stage, path: u.path, bulk: true }));
  eq((await waitJob(token, a.job_id)).status, "done");
  return a;
}

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정(열람·입력·관리·소라만 관리)·가상 학생·AI 키·지어낸 지시문", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const m = (role: string, cids: number[] | null = null) => ({ workspace_id: "weiz", area: "admission", role, center_ids: cids });
  for (const [u, ms] of [["vw", [m("viewer")]], ["ed", [m("editor")]], ["ad", [m("admin")]], ["sad", [m("admin", [C["weiz:송도"]])]]] as [string, J[]][]) {
    await login(`b${u}@test.kr`, `일괄${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `b${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`b${u}@test.kr`, `일괄${u}`);
  }
  for (const [k, n, c, sc] of [["A", "일괄가", "송도", "가상중학교"], ["B", "일괄나", "청라", "나무중학교"], ["E", "일괄마", "송도", ""], ["N", "일괄바", "송도", "가상중학교"]]) {
    S[k] = ok200(await W(T.owner, "studentSave", { name: n, center_id: C["weiz:" + c], school_name: sc })).id;
  }
  for (const k of ["A", "B", "E"]) ok200(await W(T.owner, "studentTrackSave", { student_id: S[k], school_year: 2028 }));
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  // 같은 시험 DB 를 앞 시험(admission_api_test)이 쓴 뒤에도 돌도록: 이 시험이 보는 것만 비우고 시작(시험 DB 만)
  await sql`delete from core.settings where key in ('admission_scoring', 'gemini_key', 'gemini_model')`;
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission'`;
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`;
  const txt: J = { pdf: "가상 PDF 지시", common: "가상 공통 지시", area1: "<<A1>>", area2: "<<A2>>", area3: "<<A3>>", gate: "<<GATE>>", advice: "ADVICE {{PLAN}} 값={{PAYLOAD}}" };
  for (const k of Object.keys(txt)) await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 1, ${txt[k]})`;
}});

Deno.test({ name: "권한: 설정·진단 대상은 관리만, 이름 확인은 입력 이상(열람 막음)", ...opts, fn: async () => {
  for (const a of ["admSettings", "admScoringSave", "admPromptGet", "admPromptSave", "admPromptRestore", "admPending"]) {
    for (const u of ["vw", "ed"]) eq((await W(T[u], a, { key: "common" })).status, 403, `${u} ${a}`);
  }
  eq((await W(T.vw, "admRecordCheck", { record_file_id: 1 })).status, 403);
  eq((await W(T.ad, "admSettings", {}, "yonsei")).status, 403, "작업공간 B는 입시 영역 없음");
}});

Deno.test({ name: "일괄 올리기: via_bulk·'일괄 올리기' 기록, 이름·학교 확인은 있음/없음만(글자 안 보냄)·센터 범위", ...opts, fn: async () => {
  const a = await bulkUpload(T.ed, S.A, "가상 생기부 학생부\n성 명 일 괄 가  학교 가상중  수학 A");
  const e = await bulkUpload(T.ed, S.E, "가상 생기부 일괄마 가상하 학교 없음");
  const b = await bulkUpload(T.ad, S.B, "가상 생기부 일괄나 가상중학교");
  Object.assign(F, { A: a.record_file_id, E: e.record_file_id, B: b.record_file_id });
  const ca = ok200(await W(T.ed, "admRecordCheck", { record_file_id: F.A }));
  eq(ca, { ok: true, ready: true, name_ok: true, school_ok: true, has_school: true, read_name: "일괄가", check: "ok" }, "빈칸 빼고 비교(원본 nm), 학교는 '중학교' → '중'");
  eq(ok200(await W(T.ed, "admRecordCheck", { record_file_id: F.E })), { ok: true, ready: true, name_ok: true, school_ok: true, has_school: false, read_name: "", check: "ok" }, "학교 없는 학생은 학교 확인 통과");
  eq(ok200(await W(T.ad, "admRecordCheck", { record_file_id: F.B })), { ok: true, ready: true, name_ok: true, school_ok: false, has_school: true, read_name: "", check: "ask" }, "등록한 학교가 글에 없으면 확인 필요");
  eq((await W(T.sad, "admRecordCheck", { record_file_id: F.B })).status, 404, "소라만 맡은 관리는 다래 학생 파일 못 봄");
  const rows = await sql`select id::int as id, via_bulk from admission.record_files where student_id = any(${Object.values(S)}::uuid[]) order by id`;
  eq(rows.map((r) => r.via_bulk), [true, true, true]);
  const logs = await sql`select action, detail::text as d from core.audit_log where area = 'admission' and action like '생기부%올리기' and email like 'b%@test.kr' order by id`;
  eq(logs.map((x) => x.action), ["생기부 일괄 올리기", "생기부 일괄 올리기", "생기부 일괄 올리기"]);
  eq(logs.some((x) => x.d.includes("가상 생기부")), false, "기록에 생기부 글 없음");
}});

Deno.test({ name: "진단 대상(admPending): 글자로 바꿨고 진단 안 된 것·관리 중 등록 학생·맡은 센터만", ...opts, fn: async () => {
  const p = (await pending(T.ad));
  eq(p.map((x: J) => [x.record_file_id, x.name, x.stage, x.via_bulk, x.job_id]), [[F.B, "일괄나", "B", true, null], [F.E, "일괄마", "B", true, null], [F.A, "일괄가", "B", true, null]], "최근 올린 것부터");
  eq(Object.keys(p[0]).includes("parsed_text"), false, "글자는 보내지 않음");
  eq((await pending(T.sad)).map((x: J) => x.name), ["일괄마", "일괄가"], "소라만");
  // 등록을 끝낸 학생·보관한 학생은 빠짐
  await sql`update people.student_tracks set status = 'done' where student_id = ${S.B}`;
  eq((await pending(T.ad)).map((x: J) => x.name), ["일괄마", "일괄가"]);
  await sql`update people.student_tracks set status = 'active' where student_id = ${S.B}`;
}});

Deno.test({ name: "진단 대상(admPending): 1,000개를 넘으면 오래된 것이 빠지고 방금 올린 것은 남는다(옛 서버와 같음)", ...opts, fn: async () => {
  // 가상 생기부 1,001개: 1분 간격으로 먼저 올린 것부터(1 = 가장 오래됨, 1001 = 방금). 모두 앞 시험의 파일보다 뒤에 올린 것
  const made = await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text, uploaded_at)
    select ${S.E}::uuid, 'B', 'many/' || g || '.pdf', '가상 많음 ' || g || '.pdf', '가상 글', now() + g * interval '1 minute' from generate_series(1, 1001) g returning id::int as id`;
  try {
    const items = ok200(await W(T.ad, "admPending")).items as J[];
    eq([items.length, items[0].file_name, items.at(-1)!.file_name], [1000, "가상 많음 1001.pdf", "가상 많음 2.pdf"]);
  } finally { await sql`delete from admission.record_files where id = any(${made.map((r) => r.id)}::bigint[])`; }
}});

Deno.test({ name: "점수 구간 기준: 처음 값 → 잘못된 값 막음 → 저장 → 다음 진단부터 새 구간", ...opts, fn: async () => {
  const s0 = ok200(await W(T.ad, "admSettings"));
  eq([s0.scoring.target, s0.scoring.cutoffs.map((c: J) => c.min), s0.scoring_saved], [310, [310, 290, 270, 250, null], false]);
  eq(s0.prompts.map((p: J) => [p.key, p.version, typeof p.content]), [["pdf", 1, "undefined"], ["common", 1, "undefined"], ["area1", 1, "undefined"], ["area2", 1, "undefined"], ["area3", 1, "undefined"], ["gate", 1, "undefined"], ["advice", 1, "undefined"], ["ex_keep", 0, "undefined"], ["essay_help", 0, "undefined"], ["essay_check", 0, "undefined"], ["iq_ps", 0, "undefined"], ["iq_record", 0, "undefined"], ["guard", 0, "undefined"], ["sci_report", 0, "undefined"]], "글은 보내지 않음");
  const bad = async (b: J, msg: string) => { const r = await W(T.ad, "admScoringSave", b); eq([r.status, r.json.error], [400, msg]); };
  const two = [{ min: 200, label: "가상 위" }, { min: null, label: "가상 나머지" }];
  await bad({ target: "", cutoffs: two }, "목표 점수는 0~400 사이 정수로 넣으세요.");
  await bad({ target: 401, cutoffs: two }, "목표 점수는 0~400 사이 정수로 넣으세요.");
  for (const t of [350.5, -5, "350.5"]) await bad({ target: t, cutoffs: two }, "목표 점수는 0~400 사이 정수로 넣으세요."); // 정수만(총괄 결정 12-23)
  await bad({ target: 300, cutoffs: two.slice(0, 1) }, "구간은 2~10줄이어야 합니다.");
  await bad({ target: 300, cutoffs: [{ min: 200, label: "" }, two[1]] }, "1번째 구간의 문구를 넣으세요.");
  await bad({ target: 300, cutoffs: [{ min: 200, label: "가".repeat(41) }, two[1]] }, "1번째 구간의 문구는 40자까지입니다.");
  await bad({ target: 300, cutoffs: [{ min: "", label: "가상" }, two[1]] }, "1번째 구간의 점수를 -999~400 사이 숫자로 넣으세요.");
  await bad({ target: 300, cutoffs: [{ min: 200, label: "가상" }, { min: 200, label: "가상2" }, two[1]] }, "200점 구간이 두 줄입니다. 점수를 서로 다르게 넣으세요.");
  await bad({ target: 300, cutoffs: [{ min: 200, label: "가상" }, { min: 250, label: "가상2" }, { min: 200, label: "가상3" }, two[1]] }, "200점 구간이 두 줄입니다. 점수를 서로 다르게 넣으세요."); // 떨어져 있어도 막음
  eq((await sql`select count(*)::int as n from core.settings where key = 'admission_scoring'`)[0].n, 0, "막힌 저장은 남지 않음");
  // 차례가 뒤섞여 있으면 원본(setScoring)처럼 높은 점수부터 세워 저장하고, 세운 차례를 바로 돌려준다. 문구는 점수를 따라가고 '나머지' 줄은 늘 맨 아래
  const mix = ok200(await W(T.ad, "admScoringSave", { target: 300, cutoffs: [{ min: 250, label: "가상 셋째" }, { min: 310, label: "가상 첫째" }, { min: -5, label: "가상 넷째" }, { min: 290.5, label: "가상 둘째" }, { min: null, label: "가상 나머지" }] }));
  const want = [[310, "가상 첫째"], [290.5, "가상 둘째"], [250, "가상 셋째"], [-5, "가상 넷째"], [null, "가상 나머지"]];
  eq(mix.scoring.cutoffs.map((c: J) => [c.min, c.label]), want);
  eq(ok200(await W(T.ad, "admSettings")).scoring.cutoffs.map((c: J) => [c.min, c.label]), want, "다시 열어도 같은 차례");
  const sv = ok200(await W(T.ad, "admScoringSave", { target: 100, cutoffs: [{ min: -999, label: "가상 모두 위" }, { min: 5, label: "가상 나머지" }] }));
  eq(sv.scoring, { target: 100, cutoffs: [{ min: -999, label: "가상 모두 위" }, { min: null, label: "가상 나머지" }] });
  const [row] = await sql`select value from core.settings where key = 'admission_scoring'`;
  eq(row.value.cutoffs.at(-1), { min: -1000, label: "가상 나머지" }, "마지막 줄은 '나머지'(min -1000)로 저장");
  eq(ok200(await W(T.vw, "admList")).target, 100, "목록의 목표도 새 값");
  // 다음 진단부터 새 구간
  const j = await waitJob(T.ad, ok200(await W(T.ad, "admDiagStart", { record_file_id: F.A })).job_id);
  eq(j.status, "done");
  const [d] = await sql`select scores_json from admission.diagnoses where record_file_id = ${F.A}`;
  eq(d.scores_json.currentBand, "가상 모두 위");
  const logs = await sql`select detail from core.audit_log where action = '생기부 점수 기준 저장' order by id`;
  eq(logs.map((x) => x.detail), [{ target: 300, cutoffs: 5 }, { target: 100, cutoffs: 2 }]);
}});

Deno.test({ name: "일괄 진단: 학생마다 따로 — 한 명이 실패해도 다른 학생 진단은 남고, 실패한 학생은 다시 진단 대상", ...opts, fn: async () => {
  eq((await pending(T.ad)).map((x: J) => x.name), ["일괄나", "일괄마"], "진단한 학생은 빠짐");
  const hold = await W(T.ad, "admDiagStart", { record_file_id: F.B }); // 일괄나는 학교만 없음 → [맞음] 뒤에야 진단
  eq([hold.status, hold.json.code], [409, "name_check"]);
  ok200(await W(T.ad, "admRecordOwnerOk", { record_file_id: F.B }));
  AI.failFor = "가상하"; // 일괄마 생기부 글에만 있는 글자
  const [je, jb] = [ok200(await W(T.ad, "admDiagStart", { record_file_id: F.E })).job_id, ok200(await W(T.ad, "admDiagStart", { record_file_id: F.B })).job_id];
  // 화면처럼 두 작업의 진행 확인을 번갈아 부른다
  const [re, rb] = await Promise.all([waitJob(T.ad, je), waitJob(T.ad, jb)]);
  eq([re.status, rb.status], ["failed", "done"]);
  AI.failFor = "";
  eq((await sql`select count(*)::int as n from admission.diagnoses where record_file_id = ${F.B}`)[0].n, 1);
  const p = (await pending(T.ad));
  eq(p.map((x: J) => [x.name, x.job_id]), [["일괄마", null]], "실패한 작업은 끝난 것으로(다시 진단 가능)");
  eq((await waitJob(T.ad, ok200(await W(T.ad, "admDiagStart", { record_file_id: F.E })).job_id)).status, "done", "다시 진단하면 됨");
  eq((await pending(T.ad)), []);
}});

Deno.test({ name: "진단 대상(admPending): 쉬던 DB 접속이 끊겨 있어도 500 이 아니라 새 접속으로 답함(항목 117 A26), 쓰기도 한 번만", ...opts, fn: async () => {
  const before = (await pending(T.ad)).map((x: J) => x.record_file_id);
  // 서버 함수가 들고 있는 쉬는 접속을 DB 쪽에서 끊는다(DB 다시 켜짐·쉬는 접속 정리와 같은 꼴). 이 시험의 접속(sql)은 남김
  const kill = () => sql`select pg_terminate_backend(pid) from pg_stat_activity
    where pid <> pg_backend_pid() and datname = current_database() and backend_type = 'client backend'`;
  await kill();
  eq((await pending(T.ad)).map((x: J) => x.record_file_id), before, "끊긴 뒤 첫 요청도 200");
  // 쓰기: 끊긴 접속으로 시작도 못 한 것만 다시 하므로 같은 저장이 두 번 들어가지 않는다(AI 지시문 저장 = 새 버전 하나)
  const cur = ok200(await W(T.ad, "admPromptGet", { key: "area3" }));
  const n0 = (await sql`select count(*)::int as n from ai.prompts`)[0].n;
  await kill();
  ok200(await W(T.ad, "admPromptSave", { key: "area3", content: `${cur.content} 가상 덧붙임`, base: cur.version }));
  eq((await sql`select count(*)::int as n from ai.prompts`)[0].n, n0 + 1, "새 버전 하나만");
  // 뒤 시험(AI 지시문 기록 수)이 보는 것을 그대로 두려고 이 시험이 넣은 버전·기록을 지움(시험 DB)
  await sql`delete from ai.prompts where key = 'area3' and version > ${cur.version}`;
  await sql`delete from core.audit_log where action = 'AI 지시문 저장'`;
}});

Deno.test({ name: "진단 대상에 끝나지 않은 작업이 같이 옴(창을 닫았다 열어도 이어 보기)", ...opts, fn: async () => {
  const a = await bulkUpload(T.ed, S.A, "가상 생기부 일괄가 가상중", "C");
  const id = ok200(await W(T.ad, "admDiagStart", { record_file_id: a.record_file_id })).job_id;
  const p = (await pending(T.ad));
  eq(p.map((x: J) => [x.record_file_id, x.job_id, x.job_kind, ["queued", "running"].includes(x.job_status)]), [[a.record_file_id, id, "record_diag", true]]);
  eq((await waitJob(T.ad, id)).status, "done");
}});

Deno.test({ name: "같은 생기부 두 번 진단 막기(PR #53 검수): 동시에 두 요청이 와도 작업 하나·끝난 뒤에는 '이미 진단됨'·redo 로만 다시·올리기 응답이 끊겨 다시 등록해도 이어 감", ...opts, fn: async () => {
  // 올리기: 등록 응답이 끊긴 것처럼 같은 위치로 두 번 등록 → 두 번째는 새 줄·새 작업 없이 앞 등록을 알려 줌
  AI.pdf = "가상 생기부 일괄마 두 번째";
  const pdf = new TextEncoder().encode("%PDF-1.4 가상 생기부 두번 " + S.E);
  const u = ok200(await W(T.ed, "admUploadUrl", { student_id: S.E, stage: "C", size: pdf.length }));
  eq((await real(u.url, { method: "PUT", body: pdf, headers: { "content-type": "application/pdf", "x-upsert": "false" } })).status, 200);
  const a1 = ok200(await W(T.ed, "admRecordAdd", { student_id: S.E, stage: "C", path: u.path, bulk: true }));
  const a2 = ok200(await W(T.ed, "admRecordAdd", { student_id: S.E, stage: "C", path: u.path, bulk: true }));
  eq([a2.again, a2.record_file_id, a2.job_id === a1.job_id || a2.job_id === null], [true, a1.record_file_id, true], "이미 등록된 파일과 (돌고 있으면) 그 작업");
  eq((await waitJob(T.ed, a1.job_id)).status, "done");
  const rf = a1.record_file_id;
  const n = async (q: "jobs" | "diag") => (q === "jobs"
    ? await sql`select count(*)::int as n from core.jobs where kind = 'record_diag' and target->>'record_file_id' = ${String(rf)}`
    : await sql`select count(*)::int as n from admission.diagnoses where record_file_id = ${rf}`)[0].n;
  eq([(await sql`select count(*)::int as n from admission.record_files where storage_path = ${u.path}`)[0].n], [1]);
  // 진단: 관리자 둘이 같은 파일을 동시에 → 작업은 하나(한쪽은 그 작업을 이어 봄)
  const both = (await race(["admDiagStart"], { ok: 2, calls: same(2, () => W(T.ad, "admDiagStart", { record_file_id: rf })) })).last.map((r) => r.json);
  eq([both[0].job_id === both[1].job_id, both.map((x) => x.running).sort(), await n("jobs")], [true, [false, true], 1], "동시에 두 요청 → 한 번만 시작");
  eq((await waitJob(T.ad, both[0].job_id)).status, "done");
  eq(await n("diag"), 1);
  // 끝난 뒤 일괄 화면에서 또 누름(목록을 열어 둔 다른 창) → 막힘, 작업 안 생김
  const dup = await W(T.ad, "admDiagStart", { record_file_id: rf });
  eq([dup.status, dup.json.code, await n("jobs")], [409, "already_diagnosed", 1]);
  // 일부러 다시 진단(한 명 화면의 확인 뒤 redo): 동시에 두 번 눌러도 하나
  const re = (await race(["admDiagStart"], { ok: 2, calls: same(2, () => W(T.ad, "admDiagStart", { record_file_id: rf, redo: true })) })).last.map((r) => r.json);
  eq([re[0].job_id === re[1].job_id, await n("jobs")], [true, 2]);
  eq((await waitJob(T.ad, re[0].job_id)).status, "done");
  eq(await n("diag"), 2, "다시 진단은 이력에 한 줄 더");
}});

Deno.test({ name: "이름 확인(틀49): 학생 이름이 글에 없으면 진단 막음·기록은 그대로 두고 표시·[맞음] 뒤 풀림·동시에 눌러도 한 번", ...opts, fn: async () => {
  const [{ center_id }] = await sql`select center_id::int as center_id from people.students where id = ${S.A}`;
  const mk = async (name: string) => {
    const id = ok200(await W(T.owner, "studentSave", { name, center_id, school_name: "가상중학교" })).id as string;
    ok200(await W(T.owner, "studentTrackSave", { student_id: id, school_year: 2028 }));
    return id;
  };
  const file = async (sid: string) => ok200(await W(T.ad, "admStudent", { student_id: sid })).files[0];
  const last = async (sid: string) => ok200(await W(T.vw, "admList")).rows.find((r: J) => r.student_id === sid)?.last;
  S.O = await mk("가민준"); S.P = await mk("나서연");
  // ① 가운데 글자만 다름 ② 이름이 아예 없음(담임 이름은 학생 이름이 아님). 진단까지 고른 올리기도 진단은 시작하지 않음
  const o = await bulkUpload(T.ed, S.O, "학교생활기록부\n성명 가빈준 성별 남\n가상중학교\n담임 다하늘"), p = await bulkUpload(T.ed, S.P, "학교생활기록부 담임 성명 다하늘 나무중학교");
  eq(ok200(await W(T.ad, "admRecordCheck", { record_file_id: o.record_file_id })), { ok: true, ready: true, name_ok: false, school_ok: true, has_school: true, read_name: "가빈준", check: "ask" });
  eq([(await file(S.O)).check, (await file(S.O)).read_name, (await file(S.O)).check_why, (await file(S.P)).check, (await file(S.P)).check_why], ["ask", "가빈준", "name", "ask", "name,school"]);
  eq((await pending(T.ad)).filter((x: J) => [S.O, S.P].includes(x.student_id)).map((x: J) => [x.check, x.read_name]), [["ask", ""], ["ask", "가빈준"]], "최근 올린 것부터");
  for (const redo of [false, true]) {
    const d = await W(T.ad, "admDiagStart", { record_file_id: o.record_file_id, redo });
    eq([d.status, d.json.code, /읽은 이름 가빈준 \/ 학생 이름 가민준/.test(d.json.error)], [409, "name_check", true]);
  }
  const j = await sql`select status, message, result from core.jobs where id = ${o.job_id}`;
  eq([j[0].status, j[0].result.owner_ask, /가민준|가빈준/.test(JSON.stringify(j[0]))], ["done", true, false], "작업 줄에 학생 이름 없음");
  // 이 기능 앞에 올려 이미 진단된 파일(owner_check 빈칸): 진단 · 이력은 그대로, 표시만. 다시 진단은 막힘
  await sql`update admission.record_files set owner_check = '', owner_why = '', owner_read = '' where id = ${p.record_file_id}`;
  const [dg] = await sql`insert into admission.diagnoses (student_id, record_file_id, stage, engine, total, scores_json) select ${S.P}, ${p.record_file_id}, 'B', engine, total, scores_json from admission.diagnoses where record_file_id = ${F.A} limit 1 returning id::int as id`;
  const seen = async () => [(await last(S.P))?.owner_ask === true, ok200(await W(T.ad, "admDiagGet", { diagnosis_id: dg.id })).diagnosis.owner_ask, ok200(await W(T.ad, "admReport", { diagnosis_id: dg.id, mode: "parent" })).diagnosis.owner_ask,
    ok200(await W(T.ad, "admStudent", { student_id: S.P })).diagnoses[0].owner_ask];
  eq(await seen(), [true, true, true, true]);
  eq((await last(S.P)).id, dg.id, "진단은 목록에 그대로");
  eq((await W(T.ad, "admDiagStart", { record_file_id: p.record_file_id, redo: true })).json.code, "name_check");
  // 등록 이름의 오타를 고치면 이름은 풀리고 학교만 남음 → 등록 학교까지 고치면 저절로 풀림
  await sql`update people.students set name = '다하늘' where id = ${S.P}`;
  eq([await seen(), (await file(S.P)).check, (await file(S.P)).check_why], [[true, true, true, true], "ask", "school"]);
  await sql`update people.students set school_name = '나무중학교' where id = ${S.P}`;
  eq([await seen(), (await file(S.P)).check], [[false, false, false, false], ""]);
  await sql`update people.students set name = '나서연', school_name = '가상중학교' where id = ${S.P}`;
  // [맞음, 그대로 사용]: 열람은 못 누름 · 둘이 동시에 눌러도 기록 한 줄 · 풀린 뒤 진단됨
  eq((await W(T.vw, "admRecordOwnerOk", { record_file_id: o.record_file_id })).status, 403);
  const rs = (await race(["admRecordOwnerOk"], { ok: 2, calls: same(2, () => W(T.ed, "admRecordOwnerOk", { record_file_id: o.record_file_id })) })).last.map((r) => r.json.already);
  eq(rs.sort(), [false, true]);
  const logs = await sql`select email, detail from core.audit_log where action = '생기부 이름 확인(맞음, 그대로 사용)' and detail->>'student_id' = ${S.O}`;
  eq(logs.map((x) => [x.email, x.detail]), [["bed@test.kr", { student_id: S.O, record_file_id: o.record_file_id }]], "기록에 이름 없음");
  const f = await file(S.O);
  eq([f.check, f.check_by, f.read_name, !!f.check_at], ["yes", "일괄ed", "가빈준", true]);
  eq((({ check, check_by }) => [check, check_by])(ok200(await W(T.ad, "admRecordCheck", { record_file_id: o.record_file_id }))), ["yes", "일괄ed"], "일괄 화면에도 누른 사람 이름");
  const p2 = (ok200(await W(T.ad, "admPending")).items as J[]).find((x) => x.record_file_id === o.record_file_id);
  eq([p2?.check, p2?.check_by, !!p2?.check_at], ["yes", "일괄ed", true], "아래 진단 표에도 누른 사람 이름과 날짜");
  eq((await waitJob(T.ad, ok200(await W(T.ad, "admDiagStart", { record_file_id: o.record_file_id })).job_id)).status, "done");
  eq((await last(S.O)).owner_ask, undefined);
  ok200(await W(T.ed, "admRecordOwnerOk", { record_file_id: p.record_file_id }));
  eq(await seen(), [false, false, false, false]);
  delete S.O; delete S.P;
}});

Deno.test({ name: "학교 확인: 이름은 있는데 등록 학교가 글에 없으면 막음(까닭에 학교 이름)·등록 학교가 비면 안 막음·학교를 고치면 저절로 풀림·[맞음]·있는 진단은 표시만", ...opts, fn: async () => {
  const [{ center_id }] = await sql`select center_id::int as center_id from people.students where id = ${S.A}`;
  const id = S.Q = ok200(await W(T.owner, "studentSave", { name: "라온유", center_id, school_name: "숲속중학교" })).id as string;
  ok200(await W(T.owner, "studentTrackSave", { student_id: id, school_year: 2028 }));
  const text = "학교생활기록부\n성명 라온유 성별 남\n가상중학교\n담임 다하늘";
  const r = await bulkUpload(T.ed, id, text), rf = r.record_file_id;
  const file = async () => ok200(await W(T.ad, "admStudent", { student_id: id })).files.find((x: J) => x.id === rf);
  const school = (v: string) => sql`update people.students set school_name = ${v} where id = ${id}`;
  eq([(await file()).check, (await file()).check_why], ["ask", "school"]);
  const d = await W(T.ad, "admDiagStart", { record_file_id: rf });
  eq([d.status, d.json.code, d.json.error.includes("학생 학교 숲속중 — 생기부 글에 없음"), d.json.error.includes("읽은 이름")], [409, "name_check", true, false]);
  const [j] = await sql`select status, message, result from core.jobs where id = ${r.job_id}`;
  eq([j.status, j.result.owner_ask, j.message.includes("학교가 생기부 글에 없음"), /라온유|숲속/.test(JSON.stringify(j))], ["done", true, true, false], "작업 줄에 이름 · 학교 값 없음");
  // 등록 학교가 비어 있으면 학교로는 막지 않음 · 고치면 풀림(빈칸 무시, '중학교' → '중') · 되돌리면 다시 확인 필요
  for (const [v, c] of [["", "ok"], ["가상 중학교", "ok"], ["가상중", "ok"], ["숲속중학교", "ask"]]) { await school(v); eq((await file()).check, c, `학교 '${v}'`); }
  // 이 기능 앞에 'ok'로 남은 줄(그때 학교 없음을 적어 둠)과 확인 칸이 빈 줄도 지금 조건으로 · 있는 진단은 그대로 두고 표시만
  const [dg] = await sql`insert into admission.diagnoses (student_id, record_file_id, stage, engine, total, scores_json) select ${id}, ${rf}, 'B', engine, total, scores_json from admission.diagnoses where record_file_id = ${F.A} limit 1 returning id::int as id`;
  const mark = async () => { const x = ok200(await W(T.vw, "admList")).rows.find((y: J) => y.student_id === id).last; return [x.id, x.owner_ask === true]; };
  for (const [c, w] of [["ok", "school"], ["", ""]]) {
    await sql`update admission.record_files set owner_check = ${c}, owner_why = ${w} where id = ${rf}`;
    eq([(await file()).check, await mark()], ["ask", [dg.id, true]], `앞 줄 '${c}'`);
  }
  ok200(await W(T.ed, "admRecordOwnerOk", { record_file_id: rf }));
  eq([(await file()).check, (await file()).check_why, await mark()], ["yes", "school", [dg.id, false]]);
  // [맞음] 뒤에 학교를 고치면 까닭도 지금 학교로(글에 있으면 없어짐 — 틀77). 확인은 풀리지 않고 표시도 안 붙음
  for (const [v, w] of [["가상중학교", ""], ["", ""], ["바람중학교", "school"], ["숲속중학교", "school"]]) {
    await school(v);
    eq([(await file()).check, (await file()).check_why, await mark()], ["yes", w, [dg.id, false]], `맞음 뒤 학교 '${v}'`);
  }
  // 이름 · 학교가 둘 다 없어도 [맞음] 한 번에 풀림
  const b = await bulkUpload(T.ed, id, "학교생활기록부 성명 다른이 가상중학교", "C");
  eq((await W(T.ad, "admDiagStart", { record_file_id: b.record_file_id })).json.error.includes("학생 이름 라온유 · 학생 학교 숲속중학교 — 생기부 글에 없음"), true);
  ok200(await W(T.ed, "admRecordOwnerOk", { record_file_id: b.record_file_id }));
  eq((await waitJob(T.ad, ok200(await W(T.ad, "admDiagStart", { record_file_id: b.record_file_id })).job_id)).status, "done");
  delete S.Q;
}});

Deno.test({ name: "AI 지시문: 보기·저장(새 버전)·덮어쓰기 막음·바뀐 것 없으면 막음·되돌리기(이력 그대로)·기록에 글 없음", ...opts, fn: async () => {
  const g = ok200(await W(T.ad, "admPromptGet", { key: "common" }));
  eq([g.name, g.version, g.current, g.content, g.history.map((h: J) => [h.version, h.chars])], ["공통 지침", 1, 1, "가상 공통 지시", [[1, 8]]]);
  eq((await W(T.ad, "admPromptGet", { key: "nope" })).status, 400);
  eq((await W(T.ad, "admPromptGet", { key: "common", version: 9 })).status, 404);
  const save = (b: J) => W(T.ad, "admPromptSave", { key: "common", ...b });
  eq([(await save({ content: "  ", base: 1 })).json.error], ["지시문 내용을 넣으세요."]);
  eq([(await save({ content: "가".repeat(100_001), base: 1 })).json.error], ["지시문은 100,000자까지입니다."]);
  eq([(await save({ content: "가상 공통 지시", base: 1 })).json.error], ["바뀐 내용이 없습니다."]);
  eq((await save({ content: "가상 둘째 지시", base: 0 })).json.code, "conflict", "그새 다른 사람이 고친 경우");
  const s2 = ok200(await save({ content: "가상 둘째 지시", note: "가상 메모", base: 1 }));
  eq([s2.version, s2.plan_ok], [2, true]);
  ok200(await save({ content: "가상 셋째 지시", base: 2 }));
  // 조언 지시문: {{PAYLOAD}}(학생 자료 자리)가 없으면 저장을 막음(원본 setPrompt 와 같음, PR #53 검수 낮음 1). {{PLAN}} 이 없으면 알림(저장은 됨)
  const np = await W(T.ad, "admPromptSave", { key: "advice", content: "ADVICE 가상 {{PLAN}} 자리 없음", base: 1 });
  eq([np.status, np.json.error], [400, "조언 지시문에는 학생 자료 자리 표시 {{PAYLOAD}}가 꼭 있어야 합니다(학생 점수·항목이 들어갈 자리)."]);
  eq(ok200(await W(T.ad, "admPromptSave", { key: "advice", content: "ADVICE 가상 {{PAYLOAD}} 표시 없음", base: 1 })).plan_ok, false);
  const r = (b: J) => W(T.ad, "admPromptRestore", { key: "common", ...b });
  eq((await r({ base: 2 })).json.code, "conflict");
  eq((await r({ base: 3, version: 3 })).json.error, "되돌릴 버전을 고르세요.");
  const r1 = ok200(await r({ base: 3 }));
  eq([r1.version, r1.from], [4, 2], "버전을 안 고르면 바로 앞 버전");
  eq(ok200(await W(T.ad, "admPromptGet", { key: "common" })).content, "가상 둘째 지시");
  const r2 = ok200(await r({ base: 4, version: 1 }));
  eq([r2.version, r2.from], [5, 1], "어느 옛 버전으로든");
  const h = ok200(await W(T.ad, "admPromptGet", { key: "common" }));
  eq([h.content, h.history.map((x: J) => [x.version, x.note, x.by_name])],
    ["가상 공통 지시", [[5, "1번째 버전으로 되돌림", "일괄ad"], [4, "2번째 버전으로 되돌림", "일괄ad"], [3, "", "일괄ad"], [2, "가상 메모", "일괄ad"], [1, "", ""]]]);
  eq(ok200(await W(T.ad, "admPromptGet", { key: "common", version: 3 })).content, "가상 셋째 지시", "옛 버전 글 보기");
  const s = ok200(await W(T.ad, "admSettings"));
  eq(s.prompts.find((p: J) => p.key === "common").version, 5);
  eq((await sql`select count(*)::int as n from ai.prompts where key = 'common'`)[0].n, 5, "이력은 지우지 않음");
  eq((await W(T.ad, "admPromptRestore", { key: "pdf", base: 1 })).json.error, "되돌릴 이전 버전이 없습니다.");
  const logs = await sql`select action, detail::text as d from core.audit_log where action like 'AI 지시문%' order by id`;
  eq(logs.map((x) => x.action), ["AI 지시문 저장", "AI 지시문 저장", "AI 지시문 저장", "AI 지시문 되돌리기", "AI 지시문 되돌리기"]);
  ok(!logs.some((x) => x.d.includes("가상")), "기록에 지시문 글이 남지 않음(키·버전·글자 수만)");
  // 새 버전이 다음 진단에 쓰임: 지금 버전(가장 큰 버전)
  const [cur] = await sql`select content from ai.prompts where key = 'common' order by version desc limit 1`;
  eq(cur.content, "가상 공통 지시");
}});

Deno.test({ name: "입시 SV4: admSettings updated_at · admScoringSave base_at 일치 200 · 불일치 409(재조회 최신) · 생략 호환 200 · 잘못된 타입 400", ...opts, fn: async () => {
  await sql`delete from core.settings where key = 'admission_scoring'`;
  const s0 = ok200(await W(T.ad, "admSettings"));
  eq([s0.updated_at, s0.scoring_at], [null, null], "미저장 시 updated_at=null");
  const cuts = (t: number) => [{ min: t, label: "가상 목표 위" }, { min: null, label: "가상 나머지" }];
  for (const bad of [123, true, false, null, [], {}]) {
    eq((await W(T.ad, "admScoringSave", { target: 300, cutoffs: cuts(300), base_at: bad })).status, 400, `잘못된 base_at=${JSON.stringify(bad)}`);
  }
  const sv1 = ok200(await W(T.ad, "admScoringSave", { target: 305, cutoffs: cuts(305), base_at: "" }));
  ok(typeof sv1.updated_at === "string" && sv1.updated_at.length > 0, "저장 후 updated_at 반환");
  const s1 = ok200(await W(T.ad, "admSettings"));
  eq([s1.scoring.target, s1.updated_at], [305, sv1.updated_at]);
  // base_at 일치 → 200
  const sv2 = ok200(await W(T.ad, "admScoringSave", { target: 315, cutoffs: cuts(315), base_at: s1.updated_at }));
  ok(sv2.updated_at !== s1.updated_at);
  // 옛 base_at → 409 conflict + 재조회 시 최신 값·updated_at 확인
  const sc = await W(T.ad, "admScoringSave", { target: 299, cutoffs: cuts(299), base_at: s1.updated_at });
  eq([sc.status, sc.json.code], [409, "conflict"]);
  const s2 = ok200(await W(T.ad, "admSettings"));
  eq([s2.scoring.target, s2.updated_at], [315, sv2.updated_at], "재조회 시 최신 점수 기준·updated_at");
  // base_at 생략 → 기존 호환 200
  const sv3 = ok200(await W(T.ad, "admScoringSave", { target: 320, cutoffs: cuts(320) }));
  eq(sv3.scoring.target, 320);
}});

// 동시 저장 시험 틀(race.ts)로 [입시] AI 지시문·점수 기준 저장: 같은 base 로 둘 → 하나만(다른 쪽 conflict), 버전 번호 겹침 없음.
Deno.test({ name: "동시 저장(틀): AI 지시문 저장 두 창 · 되돌리기 두 창 · 점수 기준 두 창", ...opts, fn: async () => {
  const cur = async () => ok200(await W(T.ad, "admPromptGet", { key: "common" })).version as number;
  const vers = async () => (await sql`select version from ai.prompts where key = 'common' order by version`).map((r) => r.version as number);
  await race(["admPromptSave"], { rounds: 3, ok: 1, setup: cur,
    calls: ["가", "나"].map((v) => (base: number) => W(T.ad, "admPromptSave", { key: "common", content: `가상 동시 지시 ${base} ${v}`, base })),
    check: async (rs, base) => { eq(rs.find((r) => r.status !== 200)!.json.code, "conflict"); eq(await cur(), base + 1, "버전 하나만 늘어남"); } });
  await race(["admPromptRestore"], { rounds: 3, ok: 1, setup: cur,
    calls: [1, 2].map(() => (base: number) => W(T.ad, "admPromptRestore", { key: "common", base })),
    check: async (_, base) => { eq(await cur(), base + 1); const v = await vers(); eq(new Set(v).size, v.length, "버전 번호 겹침 없음"); } });
  const cuts = (t: number) => [{ min: t, label: "가상 목표 위" }, { min: null, label: "가상 나머지" }];
  await race(["admScoringSave"], { rounds: 3, statuses: [200, 409],
    setup: async (i) => ({ i, at: ok200(await W(T.ad, "admSettings")).updated_at as string }),
    calls: [0, 1].map((k) => ({ i, at }: { i: number; at: string }) => W(T.ad, "admScoringSave", { target: 330 + 2 * i + k, cutoffs: cuts(330 + 2 * i + k), base_at: at })) });
}});

Deno.test({ name: "끝: 시험 DB 영역 다시 끄기·연결 닫기", ...opts, fn: async () => {
  globalThis.fetch = real;
  await sql`update core.workspace_areas set ready = false where area = 'admission'`;
  await sql.end();
  await jwks.shutdown(); // 같은 JWKS 포트를 다음 시험 파일이 다시 연다: 앞 서버를 닫아 남은 연결과 부딪히지 않게(검수 PR #96 낮음-1)
  await store.close();
}});
