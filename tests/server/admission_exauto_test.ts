// 항목 169 서버 시험: 생기부 합격 사례 자동 등록(lib/admission_exauto.ts · migration 0039) + 합격 사례 보기(admExView) · 이미 합격한 학생 채우기(admExAutoFill) · 올리기·진단 기록(admRecLog).
//   지원·합격 최종 '합'(admPassSave) → 그 학생 생기부를 가리키는 자동 사례(파일·글자·이름 복사 없음) + 뽑기 작업(반영 학기 = 합격 종류) ·
//   합격이 빠지면 보관(진단 묶음에서 그 문장 빠짐) · 다시 '합'이면 되살림(다시 뽑지 않음) · 영재학교 최종 합격이면 구분이 바뀜 ·
//   생기부 없이 합격 → 나중에 생기부가 글자로 바뀌면 그때 등록 · 채우기(세기 → 등록, 뽑기 안 함, 다시 돌려도 같음) · 센터 제한 관리는 이름이 보이지 않음.
// 자료는 모두 지어낸 가상 자료(가상 학생·가상 생기부 글·지어낸 짧은 지시문). 실제 AI 는 부르지 않는다(가짜 응답). 저장소도 가짜.
// 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { OUT_KO } from "../../supabase/functions/api/lib/admission_exwords.ts";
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
const login = async (email: string, name = email) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name }) });
  eq(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return r.json.token as string;
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {}, S: Record<string, string> = {}, K: Record<string, number> = {}, R: Record<string, number> = {}, V: Record<string, number> = {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** 작업 끝까지(진행 확인이 다음 단계를 잡음) — 합격 사례 작업은 admExJobGet(관리), 생기부 작업은 admJobGet */
async function waitJob(id: string, action = "admExJobGet", token = T.ad): Promise<J> {
  for (let i = 0; i < 200; i++) {
    const j = ok200(await W(token, action, { job_id: id })).job;
    if (j.status === "done" || j.status === "failed") return j;
    await sleep(50);
  }
  throw new Error("작업이 끝나지 않음");
}

/** 진행을 묻지 않고(서버 동작을 부르지 않고) DB 만 보며 끝을 기다린다 */
async function waitDb(id: string): Promise<string> {
  for (let i = 0; i < 200; i++) {
    const [j] = await sql`select status from core.jobs where id = ${id}`;
    if (j.status === "done" || j.status === "failed") return j.status;
    await sleep(50);
  }
  throw new Error("화면이 묻지 않으면 끝나지 않음");
}

// ---- 가짜 AI(지어낸 응답) ----
const S1 = "가상 탐구 문장으로 빛의 굴절을 조사함", S2 = "가상 수학 탐구로 소수의 분포를 정리함";
const DOC = ["가상 학교생활기록부 가상자동일 가상자동이 가상자동삼 가상자동사", "학교명 가상별중학교", S1, S2, "가상 채움 글 ".repeat(30)].join("\n");
const AI = { calls: [] as { kind: string; text: string }[], broken: false };
const real = globalThis.fetch;
globalThis.fetch = ((u: string | URL | Request, init?: RequestInit) => {
  const url = String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
  const body = JSON.parse(String(init?.body)), parts = body.contents[0].parts as J[];
  const text = parts.map((p) => p.text ?? "").join("");
  const kind = parts[0].inline_data ? "pdf" : (text.match(/<<(A1|A2|A3)>>/)?.[1] ?? "?");
  AI.calls.push({ kind, text });
  if (AI.broken && kind !== "pdf") return Promise.resolve(new Response("{}", { status: 400 }));
  const out = kind === "pdf" ? DOC : kind === "A1" ? JSON.stringify({ sciResearchExtracted: [S1], mathResearchExtracted: [S2] }) : "{}";
  return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: out }] } }] })));
}) as typeof fetch;

/** 합불 저장(편집) — 화면과 같이 ver 를 이어 보냄 */
async function pass(k: string, key: string, value: string, token = T.ed): Promise<J> {
  const r = ok200(await W(token, "admPassSave", { track_id: K[k], key, value, ver: V[k] ?? 0 }));
  V[k] = r.ver;
  return r;
}
const autoOf = async (k: string) => (await sql`select id::int as id, source, status, outcome, record_file_id::int as record_file_id, storage_bucket, storage_path,
    display_name, parsed_text, parse_status from admission.exemplar_files where track_id = ${K[k]} and source = 'auto'`)[0];
const exJobs = async (fid: number) => (await sql`select id::text as id, status from core.jobs where kind = 'ex_extract' and target->>'exemplar_file_id' = ${String(fid)} order by created_at`);
const pool8 = async () => ok200(await W(T.vw, "admExemplars", { no: 8 })).items as string[]; // 8 = sci_research(진단지 합격자 근거 창)

Deno.test({ name: "준비: 계정(열람·입력·관리·센터 제한 관리)·AI 키·지어낸 지시문·가상 학생 4명(트랙·생기부)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const cs = ((await call({ action: "me", token: T.owner })).json.centers as J[]).filter((c) => c.workspace_id === "weiz").map((c) => c.id as number);
  const c1 = cs[0], c2 = cs[1];
  const m = (role: string, ids: number[] | null = null) => ({ workspace_id: "weiz", area: "admission", role, center_ids: ids });
  for (const [u, ms] of [["vw", m("viewer")], ["ed", m("editor")], ["ad", m("admin")], ["cad", m("admin", [c1])]] as [string, J][]) {
    await login(`z${u}@test.kr`, `자동${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `z${u}@test.kr`, status: "approved", memberships: [ms] }));
    T[u] = await login(`z${u}@test.kr`, `자동${u}`);
  }
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  await sql`delete from admission.exemplars`;
  await sql`delete from admission.exemplar_files`;
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission'`;
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`;
  for (const [k, v] of [["pdf", "가상 PDF 지시"], ["common", "가상 공통 지시"], ["area1", "<<A1>>"], ["area2", "<<A2>>"], ["area3", "<<A3>>"]]) {
    await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 1, ${v})`;
  }
  // P1: 센터 1 · 생기부 C·ALL(과학고 합격이면 ALL, 영재학교면 C) / P2: 센터 2 · 생기부 ALL / P3: 센터 1 · 생기부 없음 / P4: 합격 없음
  for (const [k, n, c] of [["P1", "가상자동일", c1], ["P2", "가상자동이", c2], ["P3", "가상자동삼", c1], ["P4", "가상자동사", c1]] as [string, string, number][]) {
    const [s] = await sql`insert into people.students (workspace_id, name, school_name, center_id) values ('weiz', ${n}, '가상별중', ${c}) returning id::text as id`;
    S[k] = s.id;
    K[k] = (await sql`insert into people.student_tracks (student_id, track, school_year) values (${S[k]}, 'sci', 2028) returning id::int as id`)[0].id;
  }
  // 합불은 그 구분의 지원학교가 있어야 고를 수 있다: P1·P3 은 과학고·영재학교 모두 지원
  for (const k of ["P1", "P3"]) {
    await sql`insert into admission.targets (track_id, school_name) values (${K[k]}, '가상과고')`;
    V[k] = (await sql`insert into admission.profiles (track_id, gifted_school) values (${K[k]}, '가상영재고') returning ver::int as ver`)[0].ver;
  }
  const rec = async (k: string, stage: string, ago: string) => (await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text, uploaded_at)
    values (${S[k]}, ${stage}, ${`${S[k]}/${stage}.pdf`}, ${`[생기부] 가상 ${stage}.pdf`}, ${DOC}, now() - ${ago}::interval) returning id::int as id`)[0].id as number;
  R.P1C = await rec("P1", "C", "1 day");
  R.P1ALL = await rec("P1", "ALL", "2 days"); // 더 오래됐어도 과학고 합격이면 ALL 을 먼저
  R.P2 = await rec("P2", "ALL", "1 day");
}});

Deno.test({ name: "권한: 보기·채우기는 관리만 · 채우기는 센터 제한 관리 막음 · 기록은 입력 이상", ...opts, fn: async () => {
  for (const a of ["admExView", "admExAutoFill"]) for (const u of ["vw", "ed"]) eq((await W(T[u], a, { dry: true })).status, 403, `${u} ${a}`);
  eq((await W(T.cad, "admExAutoFill", { dry: true })).status, 403, "센터 제한 관리는 채우기 못 함");
  eq((await W(T.vw, "admRecLog")).status, 403, "기록은 입력 이상");
  eq((await W(T.owner, "admExView", {}, "yonsei")).status, 404, "작업공간 B 에는 합격 사례가 없음");
}});

Deno.test({ name: "과학고 최종 합 → 자동 사례(생기부 ALL 을 가리킴·복사 없음) + 뽑기(3학년 1학기까지) · 1차·2차 합은 등록 안 함 · 기록에 이름 없음", ...opts, fn: async () => {
  eq((await pass("P1", "result_1st", "합")).exemplar, "none");
  eq((await pass("P1", "result_2nd", "합")).exemplar, "none");
  eq(await autoOf("P1"), undefined, "최종 전에는 없음");
  AI.calls.length = 0;
  const r = await pass("P1", "result_final", "합");
  eq([r.exemplar, "claim" in r], ["added", false], "응답에 내부 잡기 표는 없음");
  const f = await autoOf("P1");
  eq([f.source, f.status, f.outcome, f.record_file_id, f.storage_bucket, f.storage_path, f.display_name, f.parsed_text, f.parse_status],
    ["auto", "active", "sci_final", R.P1ALL, "records", `${S.P1}/ALL.pdf`, "", null, "done"], "학생 생기부(ALL)를 가리킴 · 이름·글자 복사 없음");
  R.f1 = f.id;
  // 합격을 넣은 입력 권한은 합격 사례 화면을 열 수 없다: 아무 화면도 진행을 묻지 않아도(admExJobGet 없이) 서버가 뽑기 → 저장까지 끝낸다
  const [j0] = await exJobs(f.id);
  await waitDb(j0.id);
  const j = await waitJob(j0.id);
  eq([j.status, j.result.added], ["done", 2]);
  ok(AI.calls.filter((c) => c.kind !== "pdf").every((c) => c.text.includes("3학년 1학기까지 완료") && c.text.includes(S1)), "과학고 = 3학년 1학기까지 · 학생 생기부 글자를 읽음");
  eq((await sql`select outcome, file_id::int as f from admission.exemplars order by id`).map((x) => `${x.outcome}|${x.f}`), [`sci_final|${f.id}`, `sci_final|${f.id}`]);
  eq((await pool8()).includes(S1), true, "진단 묶음에 들어감");
  const logs = await sql`select action, detail::text as d from core.audit_log where action like '합격 사례 자동%' order by id`;
  eq(logs.map((x) => x.action), ["합격 사례 자동 등록"]);
  eq(logs.some((x) => x.d.includes("가상")), false, "기록에 이름·글 없음");
  // 같은 값을 다시 저장해도 한 줄·작업 하나
  eq((await pass("P1", "result_final", "합")).exemplar, "kept");
  eq((await sql`select count(*)::int as n from admission.exemplar_files where track_id = ${K.P1}`)[0].n, 1);
  eq((await exJobs(f.id)).length, 1);
}});

Deno.test({ name: "합격이 빠지면 보관(진단 묶음에서 빠짐) → 다시 합이면 되살림(다시 뽑지 않음) · 영재학교 최종 합 = 구분 바뀜", ...opts, fn: async () => {
  eq((await pass("P1", "result_final", "불")).exemplar, "archived");
  eq((await autoOf("P1")).status, "archived");
  eq((await pool8()).includes(S1), false, "보관된 자동 사례 문장은 근거 창에서 빠짐");
  eq((await sql`select count(*)::int as n from admission.exemplars where file_id = ${R.f1}`)[0].n, 2, "문장은 지우지 않음");
  eq((await pass("P1", "result_final", "합")).exemplar, "revived");
  eq([(await autoOf("P1")).status, (await pool8()).includes(S1), (await exJobs(R.f1)).length], ["active", true, 1], "되살림 · 다시 뽑지 않음");
  await pass("P1", "gifted_1st", "합");
  await pass("P1", "gifted_2nd", "합");
  eq((await pass("P1", "gifted_final", "합")).exemplar, "changed");
  eq([(await autoOf("P1")).outcome, (await sql`select distinct outcome from admission.exemplars where file_id = ${R.f1}`).map((x) => x.outcome)], ["gifted_final", ["gifted_final"]]);
  eq((await sql`select count(*)::int as n from admission.exemplar_files where source = 'auto' and track_id = ${K.P1}`)[0].n, 1, "트랙마다 하나");
}});

Deno.test({ name: "생기부 없이 합격 → 목록 '생기부 없음' · 생기부를 올려 PDF를 다 읽으면 그때 등록(영재학교 = 2학년 2학기까지)", ...opts, fn: async () => {
  await pass("P3", "gifted_1st", "합");
  await pass("P3", "gifted_2nd", "합");
  eq((await pass("P3", "gifted_final", "합")).exemplar, "no_record");
  const v = ok200(await W(T.ad, "admExView"));
  eq(v.waiting.filter((w: J) => w.track_id === K.P3).map((w: J) => [w.outcome, w.has_record, w.name]), [["gifted_final", false, "가상자동삼"]]);
  const pdf = new TextEncoder().encode("%PDF-1.4 가상 생기부");
  const u = ok200(await W(T.ed, "admUploadUrl", { student_id: S.P3, stage: "C", size: pdf.length }));
  eq((await real(u.url, { method: "PUT", body: pdf, headers: { "content-type": "application/pdf", "x-upsert": "false" } })).status, 200);
  const a = ok200(await W(T.ed, "admRecordAdd", { student_id: S.P3, stage: "C", path: u.path }));
  AI.calls.length = 0;
  eq((await waitJob(a.job_id, "admJobGet", T.ed)).status, "done");
  const f = await autoOf("P3");
  eq([f?.outcome, f?.record_file_id], ["gifted_final", a.record_file_id], "글자로 바뀌자 등록");
  R.f3 = f.id;
  const [j0] = await exJobs(f.id);
  eq((await waitJob(j0.id)).status, "done");
  ok(AI.calls.filter((c) => /<<A[123]>>/.test(c.text)).every((c) => c.text.includes("2학년 2학기까지 완료")), "영재학교 = 2학년 2학기까지");
}});

Deno.test({ name: "이미 합격한 학생 채우기: 세기 → 등록(뽑기 안 함) · 다시 돌려도 같음 · 보기: 센터 제한 관리는 이름 없음·다른 센터 원본 막음", ...opts, fn: async () => {
  // 이 기능 전에 합격이 들어간 학생(합불 저장을 거치지 않은 값)
  await sql`insert into admission.profiles (track_id, result_1st, result_2nd, result_final) values (${K.P2}, '합', '합', '합')`;
  eq(ok200(await W(T.ad, "admExAutoFill", { dry: true })), { ok: true, can: 1, missing: 0 });
  eq(ok200(await W(T.ad, "admExView")).fill, 1, "보기의 채우기 수 = 세기와 같음(0 이면 화면이 단추를 그리지 않음)");
  eq(await autoOf("P2"), undefined, "세기만 하면 등록 안 함");
  eq(ok200(await W(T.ad, "admExAutoFill")), { ok: true, added: 1, shared: 0, missing: 0 });
  const f = await autoOf("P2");
  eq([f.outcome, f.record_file_id, (await exJobs(f.id)).length], ["sci_final", R.P2, 0], "뽑기는 걸지 않음(목록의 [문장 모으기 시작])");
  eq(ok200(await W(T.ad, "admExAutoFill")), { ok: true, added: 0, shared: 0, missing: 0 }, "다시 돌려도 같음");
  const v = ok200(await W(T.ad, "admExView"));
  eq(v.fill, 0, "채운 뒤 채우기 수 0");
  const row = v.files.find((x: J) => x.id === f.id);
  eq([row.source, row.name, row.school_year, row.cases, row.job_id, row.chars > 200, v.wide], ["auto", "가상자동이", 2028, 0, null, true, true]);
  eq(Object.keys(row).includes("parsed_text"), false, "글자는 보내지 않음");
  // [문장 모으기 시작]은 있는 동작(admExExtractStart) 그대로 — 자동 사례도 학생 생기부 글자로
  const st = ok200(await W(T.ad, "admExExtractStart", { file_id: f.id }));
  eq((await waitJob(st.job_id)).status, "done");
  // 센터 제한 관리(센터 1): 이름 칸이 빈 값 · 센터 2 학생(P2) 원본은 막음 · 센터 1 학생(P3, 가짜 저장소에 올린 생기부) 원본은 열림
  const c = ok200(await W(T.cad, "admExView"));
  eq([c.wide, c.files.every((x: J) => x.name === "" && x.name_no == null), c.fill], [false, true, 0]);
  eq((await W(T.cad, "admExFileUrl", { file_id: f.id })).status, 403);
  eq((await W(T.cad, "admExFileUrl", { file_id: R.f3 })).status, 200);
  // 받는 파일 이름: 자동 사례는 학생 이름으로. 센터 제한 관리에게는 목록처럼 이름을 가림
  const dn = async (t: string) => decodeURIComponent(String(ok200(await W(t, "admExFileUrl", { file_id: R.f3, download: true })).url).split("&download=")[1] ?? "");
  const [s3] = await sql`select s.name, x.school_name, x.outcome from admission.exemplar_files x join people.student_tracks t on t.id = x.track_id join people.students s on s.id = t.student_id where x.id = ${R.f3}`;
  const tail = [String(s3.school_name).replace(/중학교$/, "중"), OUT_KO[s3.outcome as string]].filter(Boolean).join(" ");
  eq([await dn(T.ad), await dn(T.cad)], [`[생기부] ${s3.name} ${tail}.pdf`, `[생기부] ${tail}.pdf`]);
}});

Deno.test({ name: "뽑기 실패는 합격 사례 보기에 까닭이 남고 다시 하기로 끝남 · 끊긴 채 남은 뽑기는 다음 진단이 이어 돌림", ...opts, fn: async () => {
  const f = await autoOf("P2");
  const view = async () => (ok200(await W(T.ad, "admExView")).files as J[]).find((x) => x.id === f.id)!;
  eq((await view()).failed, null, "실패 없음");
  AI.broken = true;
  try {
    const st = ok200(await W(T.ad, "admExExtractStart", { file_id: f.id, redo: true }));
    eq(await waitDb(st.job_id), "failed");
  } finally { AI.broken = false; }
  ok(String((await view()).failed).length > 0, "실패 까닭");
  const again = ok200(await W(T.ad, "admExExtractStart", { file_id: f.id, redo: true }));
  eq([await waitDb(again.job_id), (await view()).failed], ["done", null], "다시 하기로 끝남");
  // 끊긴 뽑기(대기로 남음): 학생 진단을 시작하면 서버가 이어서 끝낸다
  await sql`update core.jobs set status = 'queued', step = 0, result = result - 'run' where id = ${again.job_id}`;
  for (const k of ["gate", "advice"]) await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 1, '가상 지시')`;
  const [rf] = await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text) values (${S.P4}, 'C', ${S.P4 + "/C.pdf"}, '[생기부] 가상.pdf', ${DOC}) returning id::int as id`;
  const dj = ok200(await W(T.ad, "admDiagStart", { student_id: S.P4, record_file_id: rf.id, stage: "C" }));
  eq(await waitDb(again.job_id), "done", "진단이 끊긴 뽑기를 이음");
  await sql`delete from core.jobs where id = ${dj.job_id}`;
}});

Deno.test({ name: "이름 가리기: 파일 목록(admExFiles)·저장된 사례(admExList)도 보기(admExView)와 같게 센터 제한 관리는 빈 값 · 다른 칸과 줄 수는 전체 관리와 같음", ...opts, fn: async () => {
  const NAME = "가상손올림이름";
  const [f] = await sql`insert into admission.exemplar_files (workspace_id, source, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parse_status, created_by)
    values ('weiz', 'manual', 'sci_final', ${NAME}, '가상별중', 'exemplars', 'name-mask.pdf', 10, 'done', 'zad@test.kr') returning id::int as id`;
  await sql`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content) values ('weiz', ${f.id}, 'math_research', 'text', 'sci_final', '가상 이름 가리기 문장')`;
  try {
    const blank = (rows: J[], k: string) => rows.map((x) => ({ ...x, [k]: "" }));
    const af = ok200(await W(T.ad, "admExFiles")).files as J[], cf = ok200(await W(T.cad, "admExFiles")).files as J[];
    eq(af.find((x) => x.id === f.id)!.display_name, NAME, "전체 관리는 이름을 봄");
    eq(cf, blank(af, "display_name"), "센터 제한 관리는 이름만 빈 값");
    const al = ok200(await W(T.ad, "admExList", { file_id: f.id })).rows as J[], cl = ok200(await W(T.cad, "admExList", { file_id: f.id })).rows as J[];
    eq(al.map((x) => x.file_name), [NAME], "전체 관리는 이름을 봄");
    eq(cl, blank(al, "file_name"), "센터 제한 관리는 이름만 빈 값");
    for (const a of ["admExView", "admExFiles", "admExList"]) ok(!JSON.stringify(ok200(await W(T.cad, a))).includes(NAME), `${a}: 이름 없음`);
    await sql`update admission.exemplar_files set status = 'archived' where id = ${f.id}`;
    eq((ok200(await W(T.cad, "admExFiles", { archived: true })).files as J[]).filter((x) => x.id === f.id).map((x) => x.display_name), [""], "숨긴 파일 목록도 같음");
  } finally {
    await sql`delete from admission.exemplars where file_id = ${f.id}`;
    await sql`delete from admission.exemplar_files where id = ${f.id}`;
  }
}});

Deno.test({ name: "채우기 두 번이 같은 순간에 와도 트랙마다 자동 사례 하나(트랙 잠금 · 고유 색인) — 3회", ...opts, fn: async () => {
  // 3회: 잠금이 없으면 두 부름이 모두 '없음'을 보고 넣으려다 고유 색인에 걸려 한쪽이 500 이 된다(틀이 5xx 를 막음). 회마다 새 트랙이라 결과가 서로 섞이지 않는다
  await race(["admExAutoFill"], {
    rounds: 3,
    setup: async (i) => {
      const [s] = await sql`insert into people.students (workspace_id, name, school_name) values ('weiz', ${"가상채움" + i}, '가상별중') returning id::text as id`;
      const [t] = await sql`insert into people.student_tracks (student_id, track, school_year) values (${s.id}, 'sci', 2027) returning id::int as id`;
      await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text) values (${s.id}, 'ALL', ${s.id + "/ALL.pdf"}, '[생기부] 가상.pdf', ${`가상채움${i} ${DOC}`})`;
      await sql`insert into admission.profiles (track_id, result_1st, result_2nd, result_final) values (${t.id}, '합', '합', '합')`;
      return t.id as number;
    },
    calls: same(2, () => W(T.ad, "admExAutoFill")),
    ok: 2,
    check: async (rs, tid: number) => {
      eq((await sql`select count(*)::int as n from admission.exemplar_files where track_id = ${tid} and source = 'auto'`)[0].n, 1, "트랙마다 하나");
      eq(rs.map((r) => r.json.added).sort(), [0, 1], "한쪽만 등록");
    },
  });
}});

Deno.test({ name: "올리기·진단 기록: 올림·PDF 읽기·합격 사례 뽑기 줄 · 실패만 거르기 · 기간 확인", ...opts, fn: async () => {
  const r = ok200(await W(T.ed, "admRecLog", { days: 30 }));
  const mine = r.rows.filter((x: J) => x.student_id === S.P3);
  eq(mine.map((x: J) => x.label).sort(), ["PDF 읽기", "올림"]);
  eq(r.rows.some((x: J) => x.label === "합격생 문장 모으기"), true, "센터 제한 없는 입력은 합격 사례 뽑기 줄도");
  eq(r.rows.some((x: J) => x.student_id === S.P1), true, "SQL 로 넣은 생기부(옛 것 아님)도 올림 줄");
  const bad = ok200(await W(T.ed, "admRecLog", { days: 30, failed: true })).rows as J[];
  eq([bad.every((x) => x.status === "failed"), bad.some((x) => [S.P1, S.P2, S.P3].includes(x.student_id))], [true, false], "실패 줄만(이 시험 학생은 실패 없음)");
  eq((await W(T.ed, "admRecLog", { days: 3 })).json.error, "기간을 고르세요.");
  // 센터 고르기(화면 제목 옆 centerPick): 그 센터 학생 줄만 · 학생 없는 합격 사례 뽑기 줄은 빠짐 · 센터 제한 계정이 맡지 않은 센터를 고르면 403
  const [c1, c2] = ((await call({ action: "me", token: T.owner })).json.centers as J[]).filter((c) => c.workspace_id === "weiz").map((c) => c.id as number);
  const one = ok200(await W(T.ed, "admRecLog", { days: 30, center: c2 })).rows as J[];
  eq([one.some((x) => x.student_id === S.P2), one.some((x) => [S.P1, S.P3].includes(x.student_id)), one.some((x) => x.label === "합격생 문장 모으기")], [true, false, false], "센터 2 학생 줄만");
  const p2 = one.find((x) => x.student_id === S.P2 && x.label === "올림");
  eq([p2?.center_id, p2?.stage], [c2, "ALL"], "줄마다 센터 · 반영 학기");
  eq((await W(T.cad, "admRecLog", { days: 30, center: c2 })).status, 403, "맡지 않은 센터");
  eq(ok200(await W(T.cad, "admRecLog", { days: 30, center: c1 })).rows.some((x: J) => x.student_id === S.P3), true, "맡은 센터는 그대로");
}});

Deno.test({ name: "끝: 시험 DB 영역 다시 끄기·연결 닫기", ...opts, fn: async () => {
  globalThis.fetch = real;
  await sql`update core.workspace_areas set ready = false where area = 'admission'`;
  await sql.end();
  await jwks.shutdown();
  await store.close();
}});
