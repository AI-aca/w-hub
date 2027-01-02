// 6-3 서버 시험: 입시 › 생기부 진단 — admList·admStudent·admUploadUrl·admRecordAdd·admRecordUrl·admRecordText·admDiagStart·admJobGet·admDiagGet.
// 6-4: 진단지 3종 admReport(보기마다 서버가 고른 값)·합격자 근거 admExemplars·조언 다시 만들기 admAdviceRedo, 목록의 진행 표시(job).
// 권한(열람·입력·관리·영역 없음·영역 꺼짐·작업공간 B), 센터 범위(다른 센터 학생 못 봄), 등록 안 된 학생 안 보임·끝낸 등록은 찾을 때만,
// 올리기(저장소에 바로 → 크기 확인 → 목록·작업), 작업(글자 바꾸기 → 근거 뽑기·채점 → 조언, 한 번 실행에 한 단계 · 다음 단계는 진행 확인 admJobGet 이 시작 · 창 두 개여도 한 번만),
// 채점은 6-2 계산과 같은 값, AI 키·지시문 없으면 미리 멈춤, 조언 지시문만 없으면 진단 저장·조언 건너뜀, AI 오류면 실패·조언 실패여도 진단 남음,
// 학생마다 작업 하나, 7분 소식 없는 단계는 한 번 더·또 끊기면 실패(다시 시작 가능), PDF 가 아니면 AI 전에 멈춤, 저장소 제한 맞춤, 보기 주소 10분, 읽은 글은 관리만, 기록(감사)에 생기부 글이 남지 않음.
// 자료는 모두 지어낸 가상 자료(가상 학생·가상 생기부 글). 실제 AI 는 부르지 않는다(가짜 응답). 저장소도 가짜(fake_storage.ts).
// 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { makeExtract, rng } from "./wadmission/gen.ts";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score.ts";
import { mergeExtract } from "../../supabase/functions/api/lib/admission_termtag.ts";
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
const T: Record<string, string> = {}, C: Record<string, number> = {}, S: Record<string, string> = {};
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function waitJob(token: string, id: string): Promise<J> {
  for (let i = 0; i < 200; i++) {
    const j = ok200(await W(token, "admJobGet", { job_id: id })).job;
    if (j.status === "done" || j.status === "failed") return j;
    await sleep(50);
  }
  throw new Error("작업이 끝나지 않음");
}

// ---- 가짜 AI(지어낸 응답) ----
const FULL = mergeExtract([makeExtract(rng(63), true)]); // 진단이 저장하는 꼴(봉사활동 학년별 칸을 채움) // 가상 근거(6-2 무작위 자료 만들기)
const keys = Object.keys(FULL), part = (i: number) => Object.fromEntries(keys.filter((_, k) => k % 4 === i).map((k) => [k, FULL[k]]));
const AI = { mode: "ok" as "ok" | "err" | "adviceErr", calls: [] as { kind: string; key: string | null; cfg: J; text: string }[], gate: null as Promise<void> | null };
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
  const body = JSON.parse(String(init?.body)), parts = body.contents[0].parts as J[];
  const text = parts.map((p) => p.text ?? "").join("");
  const kind = parts[0].inline_data ? "pdf" : (text.match(/<<(A1|A2|A3|GATE)>>/)?.[1] ?? (text.startsWith("ADVICE") ? "advice" : "?"));
  AI.calls.push({ kind, key: new Headers(init?.headers).get("x-goog-api-key"), cfg: { ...body.generationConfig, safety: !!body.safetySettings }, text });
  if (AI.gate) await AI.gate;
  if (AI.mode === "err" || (AI.mode === "adviceErr" && kind === "advice")) return new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 });
  const out = kind === "pdf" ? "가상 생기부 글자: 1학년 1학기 수학 A · 가상가 가상나 가상다 가상라 가상마 가상바 가상사 가상아 가상중"
    : kind === "advice" ? JSON.stringify({ summary: "가상 요약", itemAdvice: [], plan: [{ id: 1, what: "가상 할 일", how: "가상 방법" }], finalChecks: ["가상 점검"], penaltyWarnings: ["가상 주의"] })
    : JSON.stringify(part({ A1: 0, A2: 1, A3: 2, GATE: 3 }[kind as "A1"] ?? 0));
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: out }] } }] }));
}) as typeof fetch;

const putPrompts = async (ks: string[]) => {
  const txt: J = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", area2: "<<A2>>", area3: "<<A3>>", gate: "<<GATE>>", advice: "ADVICE {{PLAN}} 값={{PAYLOAD}}" };
  for (const k of ks) await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 1, ${txt[k]})`;
};
/** 올리기 세 단계(주소 → 저장소에 PUT → 등록) */
async function upload(token: string, sid: string, o: J = {}, pdf = new TextEncoder().encode("%PDF-1.4 가상 생기부")) {
  const u = ok200(await W(token, "admUploadUrl", { student_id: sid, stage: "B", size: pdf.length, ...o }));
  eq((await real(u.url, { method: "PUT", body: pdf, headers: { "content-type": "application/pdf", "x-upsert": "false" } })).status, 200, "화면과 같게 파일 그대로 올림");
  return { u, add: await W(token, "admRecordAdd", { student_id: sid, stage: "B", path: u.path, ...o }) };
}

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정(열람·입력·관리·소라만 관리·영역 없음)·가상 학생(등록·미등록·끝냄·다른 센터)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const m = (role: string, cids: number[] | null = null, area = "admission", ws = "weiz") => ({ workspace_id: ws, area, role, center_ids: cids });
  for (const [u, ms] of [["vw", [m("viewer")]], ["ed", [m("editor")]], ["ad", [m("admin")]], ["sad", [m("admin", [C["weiz:송도"]])]],
    ["no", [m("viewer", null, "students")]], ["yvw", [m("viewer", null, "admission", "yonsei")]]] as [string, J[]][]) {
    await login(`j${u}@test.kr`, `입시${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `j${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`j${u}@test.kr`, `입시${u}`);
  }
  for (const [k, n, c] of [["A", "가상가", "송도"], ["B", "가상나", "청라"], ["C", "가상다", "송도"], ["D", "가상라", "송도"], ["E", "가상마", "송도"]]) {
    S[k] = ok200(await W(T.owner, "studentSave", { name: n, center_id: C["weiz:" + c], school_name: "가상중학교" })).id;
  }
  for (const k of ["A", "B", "D", "E"]) ok200(await W(T.owner, "studentTrackSave", { student_id: S[k], school_year: k === "D" ? 2027 : 2028 }));
  const [g] = await sql`select ver from people.student_tracks where student_id = ${S.D}`;
  ok200(await W(T.owner, "studentTrackSave", { student_id: S.D, school_year: 2027, status: "done", ver: g.ver }));
  // 영역이 꺼져 있으면 원장만(운영 화면 변화 0)
  eq((await W(T.vw, "admList")).json.code, "area_closed");
  ok200(await W(T.owner, "admList"));
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
}});

Deno.test({ name: "목록: 등록한 학생만·끝낸 등록은 찾을 때만·센터 범위·권한·작업공간 B 꺼짐 막음", ...opts, fn: async () => {
  const l = ok200(await W(T.vw, "admList"));
  eq(l.rows.map((r: J) => r.name).sort(), ["가상가", "가상나", "가상마"], "미등록(다)·끝냄(라) 안 보임");
  eq([l.target, l.ai, l.years], [310, false, [{ school_year: 2028, active: 3, all: 3 }, { school_year: 2027, active: 0, all: 1 }]]);
  eq(ok200(await W(T.vw, "admList", { include_done: true })).rows.map((r: J) => [r.name, r.school_year, r.track_status]).sort(),
    [["가상가", 2028, "active"], ["가상나", 2028, "active"], ["가상라", 2027, "done"], ["가상마", 2028, "active"]]);
  eq(ok200(await W(T.sad, "admList")).rows.map((r: J) => r.name).sort(), ["가상가", "가상마"], "소라만 맡은 관리는 다래 학생 못 봄");
  eq((await W(T.no, "admList")).status, 403, "입시 영역 권한 없음");
  eq((await W(T.yvw, "admList", {}, "yonsei")).status, 403, "작업공간 B 입시 영역은 꺼져 있음");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'yonsei' and area = 'admission'`;
  // 7-A-2 부터 켜면 작업공간 B 목록이 열림 — A 학생은 섞이지 않음
  eq(ok200(await W(T.yvw, "admList", {}, "yonsei")).rows.filter((r: J) => r.name.startsWith("가상")), [], "켜면 열림 · 작업공간 A 학생 없음");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'yonsei' and area = 'admission'`;
  // 학생 한 명
  const st = ok200(await W(T.vw, "admStudent", { student_id: S.A }));
  eq([st.student.name, st.student.school_name, st.regs.map((r: J) => [r.school_year, r.status]), st.files, st.diagnoses, st.job_id], ["가상가", "가상중", [[2028, "active"]], [], [], null]);
  eq((await W(T.vw, "admStudent", { student_id: S.C })).status, 404, "등록 안 된 학생");
  eq(ok200(await W(T.vw, "admStudent", { student_id: S.D })).student.name, "가상라", "끝낸 등록은 찾아서 열 수 있음");
  eq((await W(T.sad, "admStudent", { student_id: S.B })).status, 404, "다른 센터");
  eq((await W(T.vw, "admStudent", { student_id: "x" })).status, 400);
}});

Deno.test({ name: "올리기 전 확인: 권한·크기·AI 키·지시문이 없으면 올리기 전에 멈춤", ...opts, fn: async () => {
  eq((await W(T.vw, "admUploadUrl", { student_id: S.A, stage: "B", size: 10 })).status, 403, "열람은 올리기 못 함");
  eq((await W(T.ed, "admUploadUrl", { student_id: S.A, stage: "B", size: 10, diagnose: true })).status, 403, "입력은 진단 못 함");
  eq((await W(T.ed, "admUploadUrl", { student_id: S.A, stage: "Z", size: 10 })).status, 400);
  eq((await W(T.ed, "admUploadUrl", { student_id: S.A, stage: "B", size: 20 * 1024 * 1024 + 1 })).json.error, "파일이 20MB를 넘습니다(지금 20.1MB). 용량을 줄여 주세요.");
  eq((await W(T.ed, "admUploadUrl", { student_id: S.A, stage: "B", size: 20 * 1024 * 1024 })).json.code, "ai_off", "딱 20MB 는 크기로 막지 않음(다음 확인으로 넘어감)");
  eq((await W(T.ed, "admUploadUrl", { student_id: S.C, stage: "B", size: 10 })).status, 404, "등록 안 된 학생");
  eq((await W(T.ed, "admUploadUrl", { student_id: S.A, stage: "B", size: 10 })).json.code, "ai_off");
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`;
  const r = await W(T.ed, "admUploadUrl", { student_id: S.A, stage: "B", size: 10 });
  eq([r.json.code, r.json.error], ["prompt_missing", "AI 지시문이 아직 없습니다(PDF 읽기). 원장님이 생기부 › 생기부 설정의 'AI 지시문'에서 넣은 뒤 다시 해 주세요."]);
  eq(AI.calls.length, 0);
}});

Deno.test({ name: "올리기(입력): 비공개 저장소 → 크기 확인 → 목록 → PDF 읽기 작업", ...opts, fn: async () => {
  await putPrompts(["pdf"]);
  // 저장소가 이미 비공개로 있지만 제한이 다르면(예: 50MB·형식 제한 없음) 30MB·PDF 로 맞춘다
  store.buckets.set("records", { public: false, limit: 50 * 1024 * 1024, mime: [] });
  const { u, add } = await upload(T.ed, S.A);
  eq([store.buckets.get("records"), u.path.startsWith(`${S.A}/`), u.path.endsWith("_B_" + u.path.split("_B_")[1])], [{ public: false, limit: 30 * 1024 * 1024, mime: ["application/pdf"] }, true, true], "비공개 저장소의 제한을 30MB·PDF 로 맞춤");
  const a = ok200(add);
  const j = await waitJob(T.vw, a.job_id);
  eq([j.status, j.kind, j.steps, j.step, j.message, j.result.chars], ["done", "record_parse", 1, 1, "PDF 읽기를 마쳤습니다.", "가상 생기부 글자: 1학년 1학기 수학 A · 가상가 가상나 가상다 가상라 가상마 가상바 가상사 가상아 가상중".length]);
  eq([AI.calls.length, AI.calls[0].kind, AI.calls[0].key, AI.calls[0].cfg], [1, "pdf", "test-key", { temperature: 0, maxOutputTokens: 65536, safety: true }], "PDF 는 서버가 저장소에서 직접 읽어 보냄");
  const [f] = await sql`select file_name, file_size, sha256, parsed_text, uploaded_by, stage from admission.record_files where id = ${a.record_file_id}`;
  eq([f.file_name, Number(f.file_size), f.sha256.length, f.parsed_text.startsWith("가상 생기부"), f.uploaded_by, f.stage], ["[생기부] 가상가 가상중 2학년 1학기까지.pdf", new TextEncoder().encode("%PDF-1.4 가상 생기부").length, 64, true, "jed@test.kr", "B"]);
  const st = ok200(await W(T.vw, "admStudent", { student_id: S.A }));
  eq(st.files.map((x: J) => [x.id, x.stage, x.has_file, x.has_text, x.diagnosed, x.by_name]), [[a.record_file_id, "B", true, true, 0, "입시ed"]]);
  // 같은 위치를 다시 등록(앞 등록의 응답만 끊긴 경우, PR #53 검수 낮음 3) = 새 줄·새 작업 없이 이미 등록된 파일을 알려 줌. 다른 학생 폴더·없는 파일은 막음
  const files0 = (await sql`select count(*)::int as n from admission.record_files`)[0].n, jobs0 = (await sql`select count(*)::int as n from core.jobs`)[0].n;
  eq(ok200(await W(T.ed, "admRecordAdd", { student_id: S.A, stage: "B", path: u.path })), { ok: true, again: true, record_file_id: a.record_file_id, job_id: null, has_text: true });
  eq([(await sql`select count(*)::int as n from admission.record_files`)[0].n, (await sql`select count(*)::int as n from core.jobs`)[0].n], [files0, jobs0], "새 줄·새 작업 없음");
  eq((await W(T.ed, "admRecordAdd", { student_id: S.E, stage: "B", path: u.path })).status, 400, "다른 학생 폴더");
  eq((await W(T.ed, "admRecordAdd", { student_id: S.A, stage: "B", path: `${S.A}/없는파일.pdf` })).status, 400, "서버가 만든 모양이 아닌 위치");
  eq((await W(T.ed, "admRecordAdd", { student_id: S.A, stage: "B", path: `${S.A}/1_B_000000.pdf` })).status, 404, "저장소에 없는 파일");
  const logs = await sql`select action, detail::text as d from core.audit_log where area = 'admission' order by id`;
  eq(logs.map((x) => x.action), ["생기부 올리기", "생기부 글자로 바꾸기"]);
  eq(logs.some((x) => x.d.includes("가상 생기부")), false, "기록에 생기부 글이 남지 않음");
}});

Deno.test({ name: "보기: 원본 10분 주소(열람)·읽은 글(관리만)·센터 범위", ...opts, fn: async () => {
  const [f] = await sql`select id::int as id from admission.record_files where student_id = ${S.A}`;
  const v = ok200(await W(T.vw, "admRecordUrl", { record_file_id: f.id }));
  eq([v.seconds, v.url.startsWith(store.url + "/storage/v1/object/sign/records/"), store.signs.at(-1)!.seconds], [600, true, 600]);
  const dl = async () => new URL(ok200(await W(T.vw, "admRecordUrl", { record_file_id: f.id, download: true })).url).searchParams.get("download");
  eq(new URL(v.url).searchParams.get("download"), null, "보기 주소에는 이름이 없음");
  const [st] = await sql`select name, school_name from people.students where id = ${S.A}`;
  eq(await dl(), `[생기부] ${st.name}(${st.school_name}).pdf`, "받는 이름 = 옛 외고 사이트 꼴");
  await sql`update people.students set school_name = '' where id = ${S.A}`;
  eq(await dl(), `[생기부] ${st.name}(소속미상).pdf`, "학교가 없으면 소속미상");
  await sql`update people.students set school_name = ${st.school_name} where id = ${S.A}`;
  eq((await sql`select action from core.audit_log where area = 'admission' order by id desc limit 1`)[0].action, "생기부 원본 내려받기");
  eq((await W(T.ed, "admRecordText", { record_file_id: f.id })).status, 403, "입력은 읽은 글 못 봄(원본 화면과 같음)");
  eq(ok200(await W(T.ad, "admRecordText", { record_file_id: f.id })).text.startsWith("가상 생기부"), true);
  await sql`update people.students set center_id = ${C["weiz:청라"]} where id = ${S.A}`;
  eq((await W(T.sad, "admRecordUrl", { record_file_id: f.id })).status, 404, "다른 센터가 된 학생");
  await sql`update people.students set center_id = ${C["weiz:송도"]} where id = ${S.A}`;
  eq((await W(T.vw, "admRecordUrl", { record_file_id: 999999 })).status, 404);
}});

Deno.test({ name: "진단(관리): 근거 뽑기 4번 → 6-2 채점과 같은 값 → 조언 지시문 없으면 건너뜀 → 지시문 넣고 다시 하면 조언까지", ...opts, fn: async () => {
  const [f] = await sql`select id::int as id from admission.record_files where student_id = ${S.A}`;
  eq((await W(T.ed, "admDiagStart", { record_file_id: f.id })).status, 403, "입력은 진단 못 함");
  eq((await W(T.ad, "admDiagStart", { record_file_id: f.id })).json.code, "prompt_missing");
  await putPrompts(["common", "area1", "area2", "area3", "gate"]);
  AI.calls.length = 0;
  const j = await waitJob(T.vw, ok200(await W(T.ad, "admDiagStart", { record_file_id: f.id })).job_id);
  eq([j.status, j.steps, j.result.advice, j.message], ["done", 2, "skipped", "진단을 마쳤습니다. 조언 지시문이 아직 없어 조언은 건너뛰었습니다."], "글자가 있으면 바꾸기를 건너뜀");
  eq(AI.calls.map((c) => c.kind).sort(), ["A1", "A2", "A3", "GATE"]);
  eq([AI.calls[0].cfg, AI.calls.every((c) => c.text.startsWith("공통 지시문") && c.text.includes("2학년 1학기까지 완료") && c.text.includes("가상 생기부 글자"))],
    [{ temperature: 0, responseMimeType: "application/json", maxOutputTokens: 65536, safety: true }, true]);
  const want = { ...scoreByStage(FULL, "B", DEFAULT_SCORING), gate: gateByStage(FULL, "B") };
  const [d] = await sql`select id::int as id, total::float8 as total, gate_status, scores_json, extracted_json, advice_json, engine, stage, job_id::text as job_id from admission.diagnoses where student_id = ${S.A}`;
  eq([d.scores_json, d.extracted_json, d.total, d.gate_status, d.advice_json, d.engine, d.stage, d.job_id], [JSON.parse(JSON.stringify(want)), JSON.parse(JSON.stringify(FULL)), want.currentTotal, want.gate.status, null, "record", "B", j.id], "채점 = 6-2 계산");
  // 결과 요약(열람): 진단지 1쪽 값만, 30항목 점수는 없음
  const g = ok200(await W(T.vw, "admDiagGet", { diagnosis_id: d.id })).diagnosis;
  eq([g.total, g.stage_label, g.scores.bestCaseTotal, g.scores.areaMax, g.gate.status, "items" in g.scores, g.has_advice], [want.currentTotal, "2학년 1학기까지 완료", want.bestCaseTotal, [210, 75, 115], want.gate.status, false, false]);
  const l = ok200(await W(T.vw, "admList")).rows.find((r: J) => r.student_id === S.A);
  eq([l.last.id, l.last.stage, l.last.total, l.last.gate, l.files], [d.id, "B", want.currentTotal, "blank", 1], "목록은 최근 진단 1건(반영 과목 0개라 관문은 성적 없음 — 저장 값은 통과 그대로)");
  // 조언 지시문을 넣고 다시 진단 → 조언까지(원본 모양), 마지막 점검은 3개까지 채움
  await putPrompts(["advice"]);
  // 같은 파일 두 번 진단 막기(PR #53 검수 중간): 진단이 이미 있으면 redo(한 명 화면의 확인 뒤) 없이는 막음 — 작업도 AI 도 안 부름
  const n0 = AI.calls.length, jobs0 = (await sql`select count(*)::int as n from core.jobs`)[0].n;
  const dup = await W(T.ad, "admDiagStart", { record_file_id: f.id });
  eq([dup.status, dup.json.code, dup.json.error], [409, "already_diagnosed", "이 생기부 파일은 이미 진단했습니다. 같은 파일을 다시 진단하면 AI 요금이 한 번 더 듭니다. 꼭 다시 하려면 학생 화면의 [다시 진단하기]에서 확인한 뒤 진행해 주세요."]);
  eq([AI.calls.length, (await sql`select count(*)::int as n from core.jobs`)[0].n], [n0, jobs0], "막히면 작업·AI 없음");
  // 시작 전 물음(check): 고른 반영 학기(2-1)가 글에 없으면(가상 글은 1학년 1학기뿐) 시작하지 않고 되묻고, 저장 안 됨 표시(need_ack)를 붙인다. 없는 학기가 없으면 표시 없이 시작
  eq(ok200(await W(T.ad, "admDiagStart", { record_file_id: f.id, redo: true, check: true })), { ok: true, need_ack: true, short_terms: ["2-1"], stage: "B" });
  eq([AI.calls.length, (await sql`select count(*)::int as n from core.jobs`)[0].n], [n0, jobs0], "되묻기만 하면 작업·AI 없음");
  const [{ t: text0 }] = await sql`select parsed_text as t from admission.record_files where id = ${f.id}`;
  await sql`update admission.record_files set parsed_text = ${text0 + " 2학년 1학기"} where id = ${f.id}`;
  const go = ok200(await W(T.ad, "admDiagStart", { record_file_id: f.id, redo: true, check: true }));
  eq("need_ack" in go, false, "시작한 답에는 없음");
  const j2 = await waitJob(T.vw, go.job_id);
  await sql`update admission.record_files set parsed_text = ${text0} where id = ${f.id}`;
  eq([j2.status, j2.steps, j2.result.advice, j2.message], ["done", 2, "done", "진단을 마쳤습니다."]);
  const adv = AI.calls.find((c) => c.kind === "advice")!;
  eq([adv.text.includes("{{PAYLOAD}}"), adv.text.includes(`"currentTotal":${want.currentTotal}`)], [false, true]);
  const [d2] = await sql`select advice_json from admission.diagnoses where id = ${j2.result.diagnosis_id}`;
  eq([d2.advice_json.summary, d2.advice_json.finalChecks.length, d2.advice_json.penaltyWarnings, d2.advice_json.roadmap[0].what], ["가상 요약", 3, ["가상 주의"], "가상 할 일"]);
  eq(ok200(await W(T.vw, "admStudent", { student_id: S.A })).diagnoses.map((x: J) => x.has_advice), [true, false], "최신순");
  // 결과 요약의 종합 의견은 선생님용 규칙으로 거름('(+N점)' 지움, 52번 4-2 P-1): 열람·관리 모두. 목록·학생·작업 진행 응답에도 AI 문장이 없음
  const raw = "가상 요약 (최대 +3점) 하기 (연결 항목 4·5번)";
  await sql`update admission.diagnoses set advice_json = jsonb_set(advice_json, '{summary}', to_jsonb(${raw}::text)) where id = ${j2.result.diagnosis_id}`;
  for (const t of [T.vw, T.ad]) {
    const r = ok200(await W(t, "admDiagGet", { diagnosis_id: j2.result.diagnosis_id }));
    eq([r.diagnosis.summary, JSON.stringify(r).includes("+3점")], ["가상 요약 하기 (연결 항목 4·5번)", false], "결과 요약 거름");
  }
  const others = [ok200(await W(T.vw, "admList")), ok200(await W(T.vw, "admStudent", { student_id: S.A })), ok200(await W(T.vw, "admJobGet", { job_id: j2.id }))];
  for (const o of others) eq([JSON.stringify(o).includes("+3점"), JSON.stringify(o).includes("가상 요약")], [false, false], "목록·학생·작업 진행에 AI 문장 없음");
  await sql`update admission.diagnoses set advice_json = jsonb_set(advice_json, '{summary}', to_jsonb('가상 요약'::text)) where id = ${j2.result.diagnosis_id}`;
}});

Deno.test({ name: "작업: 학생마다 하나·AI 오류면 실패(이어서 다시)·조언만 실패면 진단 남음·한 번 실행에 한 단계·끊긴 단계는 한 번 더 그다음 실패", ...opts, fn: async () => {
  const [f] = await sql`select id::int as id from admission.record_files where student_id = ${S.A}`;
  let open!: () => void;
  AI.gate = new Promise((ok) => { open = ok; });
  const id = ok200(await W(T.ad, "admDiagStart", { record_file_id: f.id, redo: true })).job_id;
  const same = ok200(await W(T.ad, "admDiagStart", { record_file_id: f.id, redo: true }));
  eq([same.job_id, same.running], [id, true], "같은 파일 진단이 돌고 있으면 새로 만들지 않고 그 작업을 알려 줌(redo 여도)");
  eq((await W(T.ed, "admUploadUrl", { student_id: S.A, stage: "B", size: 10 })).json.code, "job_running");
  eq(ok200(await W(T.vw, "admStudent", { student_id: S.A })).job_id, id, "화면을 다시 열면 진행 중인 작업을 이어서 보여 줌");
  const run = ok200(await W(T.vw, "admJobGet", { job_id: id })).job;
  eq([run.status, run.message], ["running", "② 영역별 근거를 뽑고 채점하는 중…"]);
  open(); AI.gate = null;
  eq((await waitJob(T.vw, id)).status, "done");
  // AI 오류(두 번 다 500) → 실패, 진단 줄 없음
  const before = (await sql`select count(*)::int as n from admission.diagnoses`)[0].n;
  AI.mode = "err";
  const bad = await waitJob(T.vw, ok200(await W(T.ad, "admDiagStart", { record_file_id: f.id, redo: true })).job_id);
  eq([bad.status, bad.error], ["failed", "AI 오류: boom"]);
  eq((await sql`select count(*)::int as n from admission.diagnoses`)[0].n, before);
  // 조언만 실패 → 진단은 남음
  AI.mode = "adviceErr";
  const half = await waitJob(T.vw, ok200(await W(T.ad, "admDiagStart", { record_file_id: f.id, redo: true })).job_id);
  eq([half.status, half.result.advice, half.message], ["done", "failed", "진단을 마쳤습니다. 조언을 만들지 못했습니다(AI 오류: boom). 진단은 저장했습니다."]);
  AI.mode = "ok";
  // 한 번 실행에 한 단계: ② 가 끝나면 '다음 단계 대기'로 쉬고, 진행 확인(admJobGet)이 불러야 ③ 이 돈다
  AI.calls.length = 0;
  const one = ok200(await W(T.ad, "admDiagStart", { record_file_id: f.id, redo: true })).job_id;
  for (let i = 0; i < 200 && (await sql`select status from core.jobs where id = ${one}`)[0].status !== "queued"; i++) await sleep(20);
  const [q1] = await sql`select status, step, message from core.jobs where id = ${one}`;
  eq([q1.status, q1.step, q1.message, AI.calls.map((c) => c.kind).includes("advice")], ["queued", 1, "③ 조언 단계 대기", false], "② 만 돌고 멈춰 기다림");
  await sleep(100);
  eq(AI.calls.some((c) => c.kind === "advice"), false, "진행 확인 전에는 ③ 을 시작하지 않음");
  eq((await waitJob(T.vw, one)).status, "done");
  // 끊긴 단계(7분 넘게 소식 없음): 한 번 더. 창 두 개가 같이 불러도 한 번만 잡힘
  const stale = (step: number, plan: string[], tries: number, extra: J = {}) => sql`insert into core.jobs (workspace_id, area, kind, target, status, step, steps, result, heartbeat_at, started_at, created_by)
    values ('weiz', 'admission', 'record_diag', ${sql.json({ student_id: S.A, record_file_id: f.id, stage: "B", diagnose: true })}, 'running', ${step}, ${plan.length},
            ${sql.json({ plan, record_file_id: f.id, student_id: S.A, run: "x", tries, ...extra })}, now() - interval '8 minutes', now() - interval '9 minutes', 'jad@test.kr') returning id::text as id`;
  let open2!: () => void;
  AI.gate = new Promise((ok) => { open2 = ok; });
  AI.calls.length = 0;
  const [s1] = await stale(0, ["extract", "advice"], 1);
  // 여기서 실패해도 가짜 AI 문을 연다 — 닫힌 채 끝나면 이 학생 작업이 '진행 중'으로 남아 뒤 시험 셋이 job_running 으로 줄줄이 떨어진다(예행 보고 Fw1223)
  try {
    await race(["admJobGet"], { ok: 2, calls: [1, 2].map(() => () => W(T.vw, "admJobGet", { job_id: s1.id })), check: (both) => {
      eq(both.map((r) => r.json.job.status), ["running", "running"]);
      eq(both.map((r) => r.json.job.message).filter((m: string) => m.includes("(끊겨서 다시 하는 중)")).length, 2);
    } });
    // 정해진 100ms 대신 AI 요청 4개가 닿을 때까지 기다린 뒤, 조금 더 두어 더 오지 않는지(한 번만) 본다 — 느린 PC 에서는 100ms 안에 다 닿지 않았다
    for (let i = 0; i < 400 && AI.calls.length < 4; i++) await sleep(25);
    await sleep(200);
    eq(AI.calls.length, 4, "② 근거 뽑기를 한 번만 다시 시작(AI 4번)");
    const s1same = ok200(await W(T.ad, "admDiagStart", { record_file_id: f.id, redo: true }));
    eq([s1same.job_id, s1same.running], [s1.id, true], "다시 하는 중에는 새 작업을 만들지 않고 그 작업을 알려 줌");
  } finally {
    open2(); AI.gate = null;
  }
  const s1done = await waitJob(T.vw, s1.id);
  eq([s1done.status, (await sql`select count(*)::int as n from admission.diagnoses where job_id = ${s1.id}`)[0].n], ["done", 1]);
  // 같은 작업의 진단이 이미 있으면(끊기기 전에 저장됨) ② 를 다시 해도 새로 만들지 않음
  AI.calls.length = 0;
  const [s2] = await stale(0, ["extract", "advice"], 1);
  await sql`update admission.diagnoses set job_id = ${s2.id} where id = ${s1done.result.diagnosis_id}`;
  const s2done = await waitJob(T.vw, s2.id);
  eq([s2done.status, s2done.result.diagnosis_id, AI.calls.filter((c) => c.kind !== "advice").length], ["done", s1done.result.diagnosis_id, 0]);
  // 두 번째로도 끊기면: ② 는 쉬운 말로 실패(다시 시작 가능), ③ 은 진단을 남기고 끝
  const [s3] = await stale(0, ["extract", "advice"], 2);
  const f3 = ok200(await W(T.vw, "admJobGet", { job_id: s3.id })).job;
  eq([f3.status, f3.error, f3.result.record_file_id, "run" in f3.result], ["failed", "② 근거 뽑기·채점 단계가 두 번 끊겨 멈췄습니다. [다시 시작]을 눌러 주세요(이미 끝난 단계는 다시 하지 않습니다).", f.id, false]);
  eq(ok200(await W(T.vw, "admStudent", { student_id: S.A })).job_id, null, "멈춘 뒤에는 바로 다시 시작할 수 있음");
  const again = await waitJob(T.vw, ok200(await W(T.ad, "admDiagStart", { record_file_id: f.id, redo: true })).job_id);
  eq(again.status, "done", "[다시 시작] = 같은 파일로 진단 다시");
  const [s4] = await stale(1, ["extract", "advice"], 2, { diagnosis_id: s1done.result.diagnosis_id });
  const f4 = ok200(await W(T.vw, "admJobGet", { job_id: s4.id })).job;
  eq([f4.status, f4.result.advice, f4.message], ["done", "failed", "진단을 마쳤습니다. 조언 단계가 두 번 끊겨 조언은 만들지 못했습니다. 진단은 저장했습니다."]);
  // 단계 정보가 없는 작업 줄(옛 모양)은 쉬운 말로 실패
  const [old] = await sql`insert into core.jobs (workspace_id, area, kind, target, status, heartbeat_at, started_at)
    values ('weiz', 'admission', 'record_diag', ${sql.json({ student_id: S.E, record_file_id: f.id, stage: "B", diagnose: true })}, 'running', now() - interval '13 minutes', now() - interval '20 minutes') returning id::text as id`;
  const st = ok200(await W(T.vw, "admJobGet", { job_id: old.id })).job;
  eq([st.status, st.error], ["failed", "작업 정보가 올바르지 않아 멈췄습니다. [다시 시작]을 눌러 주세요."]);
  eq(ok200(await W(T.vw, "admStudent", { student_id: S.E })).job_id, null);
  eq((await W(T.sad, "admJobGet", { job_id: old.id })).status, 200, "소라 학생 작업");
  await sql`update people.students set center_id = ${C["weiz:청라"]} where id = ${S.E}`;
  eq((await W(T.sad, "admJobGet", { job_id: old.id })).status, 404, "다른 센터 학생 작업은 못 봄");
  eq((await W(T.vw, "admJobGet", { job_id: "00000000-0000-0000-0000-000000000000" })).status, 404);
}});

Deno.test({ name: "PDF 읽기만 다시(입력)·진단과 결과 요약의 범위", ...opts, fn: async () => {
  const { add } = await upload(T.ed, S.B);
  const a = ok200(add);
  AI.mode = "err";
  eq((await waitJob(T.vw, a.job_id)).status, "failed");
  AI.mode = "ok";
  const re = await waitJob(T.vw, ok200(await W(T.ed, "admDiagStart", { record_file_id: a.record_file_id, diagnose: false })).job_id);
  eq([re.status, re.kind], ["done", "record_parse"]);
  const already = await W(T.ed, "admDiagStart", { record_file_id: a.record_file_id, diagnose: false });
  eq([already.status, already.json.code, already.json.error], [409, "already_text", "이 파일은 이미 읽어 두었습니다. 다시 시작하지 않아도 됩니다."], "이미 바꾼 파일(재검수 낮음 2: 쉬운 말)");
  const [d] = await sql`select id::int as id from admission.diagnoses where student_id = ${S.A} limit 1`;
  eq((await W(T.sad, "admDiagGet", { diagnosis_id: d.id })).status, 200);
  await sql`update people.students set center_id = ${C["weiz:청라"]} where id = ${S.A}`;
  eq((await W(T.sad, "admDiagGet", { diagnosis_id: d.id })).status, 404, "다른 센터");
  await sql`update people.students set center_id = ${C["weiz:송도"]} where id = ${S.A}`;
  // 내용이 PDF 가 아니면 AI 를 부르기 전에 서버가 멈춤(쉬운 말)
  const n0 = AI.calls.length;
  const { add: addX } = await upload(T.ed, S.B, {}, new TextEncoder().encode("가상 글자 파일(PDF 아님)"));
  const bad = await waitJob(T.vw, ok200(addX).job_id);
  eq([bad.status, bad.error, AI.calls.length], ["failed", "올린 파일이 PDF가 아닙니다. 생기부 PDF 파일을 다시 올려 주세요.", n0]);
  // 관리가 올리면서 바로 진단(원본 '업로드하고 진단하기')
  const { add: add2 } = await upload(T.ad, S.E, { diagnose: true });
  const j = await waitJob(T.vw, ok200(add2).job_id);
  eq([j.kind, j.steps, j.status, j.result.advice], ["record_diag", 3, "done", "done"]);
  eq(AI.calls.every((c) => c.key === "test-key"), true);
  const keyLeak = (await sql`select count(*)::int as n from core.jobs where result::text like '%test-key%' or coalesce(error, '') like '%test-key%'`)[0].n;
  eq(keyLeak, 0, "키는 작업 기록에 없음");
}});

Deno.test({ name: "진단지 2종(6-4): 보기마다 서버가 고른 값만·없앤 관리자용은 누구에게나 410·센터 범위·옛 과학고 결과 막음·열람 기록", ...opts, fn: async () => {
  const [d] = await sql`select id::int as id, scores_json from admission.diagnoses where student_id = ${S.A} and advice_json is not null order by id desc limit 1`;
  // AI 문장에 '+N점'·'연결 항목' 모양을 넣어 거르기를 본다(가상 문장)
  await sql`update admission.diagnoses set advice_json = jsonb_set(jsonb_set(advice_json, '{summary}', '"가상 요약 (최대 +3점) (연결 항목 4·5번)"'),
    '{exampleShortage}', '[{"label":"가상 분류","have":1,"need":3}]') where id = ${d.id}`;
  const par = ok200(await W(T.vw, "admReport", { diagnosis_id: d.id, mode: "parent" }));
  const tea = ok200(await W(T.vw, "admReport", { diagnosis_id: d.id, mode: "teacher" }));
  eq([par.report.items, par.report.advice.summary, "shortage" in par.report.advice, par.report.roadmap.tasks.every((t: J) => t.why === "")], [null, "가상 요약", false, true], "학부모용: 30항목 없음·'+N점'·'연결 항목' 지움·왜 없음");
  eq([tea.report.items.length, tea.report.items.some((i: J) => "current" in i || "max" in i), tea.report.advice.summary, "shortage" in tea.report.advice],
    [30, false, "가상 요약 (연결 항목 4·5번)", false], "선생님용: 30항목은 % 만(점수·배점 숫자 없음), '+N점'만 지움");
  ok(!JSON.stringify(tea.report.items).includes('"current"'));
  eq([par.student.name, par.diagnosis.stage, par.diagnosis.has_file, par.diagnosis.has_advice, par.report.scores.areaMax], ["가상가", "B", true, true, [210, 75, 115]]);
  // 관리자용은 없앰(원장님 12-29): 관리 권한이 있어도 서버가 값을 주지 않는다. 항목 점수·배점·사례 부족은 점수 근거(관리 권한만)에서
  for (const t of [T.vw, T.ed, T.ad]) { const x = await W(t, "admReport", { diagnosis_id: d.id, mode: "admin" }); eq([x.status, x.json.code, x.json.report], [410, "gone", undefined], "없앤 관리자용"); }
  for (const t of [T.vw, T.ed]) { const x = ok200(await W(t, "admSciBasis", { student_id: S.A, diagnosis_id: d.id })).basis; eq([x.cards.length, x.cards.every((c: J) => Object.keys(c).sort().join() === "quote,title"), x.shortage, x.recomputed], [30, true, [], false], "점수 근거(그 밖): 점수 · 배점 · 사례 부족 없이 30개 카드"); }
  const a = ok200(await W(T.ad, "admSciBasis", { student_id: S.A, diagnosis_id: d.id })).basis, s30 = d.scores_json.items.find((i: J) => i.no === 4);
  eq([a.shortage, a.cards[3].score, a.cards[3].max], [["가상 분류 1/3건"], s30.current, s30.max], "점수 근거(관리): 점수·배점·사례 부족");
  eq((await W(T.vw, "admReport", { diagnosis_id: d.id, mode: "x" })).status, 400);
  eq((await W(T.no, "admReport", { diagnosis_id: d.id, mode: "parent" })).status, 403, "입시 영역 권한 없음");
  await sql`update people.students set center_id = ${C["weiz:청라"]} where id = ${S.A}`;
  eq((await W(T.sad, "admReport", { diagnosis_id: d.id, mode: "parent" })).status, 404, "다른 센터 학생");
  await sql`update people.students set center_id = ${C["weiz:송도"]} where id = ${S.A}`;
  const [sci] = await sql`insert into admission.diagnoses (student_id, engine, stage, total, scores_json) values (${S.A}, 'sci', 'ALL', 100, '{}') returning id::int as id`;
  eq((await W(T.vw, "admReport", { diagnosis_id: sci.id, mode: "parent" })).json.code, "engine", "옛 과학고 채점 결과는 아직 진단지 없음");
  await sql`delete from admission.diagnoses where id = ${sci.id}`;
  const logs = await sql`select email as actor, detail from core.audit_log where action = '생기부 진단 결과표 보기' order by id`;
  eq(logs.map((x) => [x.actor, x.detail.mode]), [["jvw@test.kr", "parent"], ["jvw@test.kr", "teacher"]], "열람 기록(누가·어느 보기)");
  // 등록 안 된 학생(가상다)의 진단은 진단지도 막힘(admStudent 와 같은 범위), 영역이 꺼지면 원장 말고는 막힘(공통 장치)
  const [un] = await sql`insert into admission.diagnoses (student_id, engine, stage, total, scores_json) values (${S.C}, 'record', 'B', 100, ${sql.json(d.scores_json)}) returning id::int as id`;
  for (const mode of ["parent", "teacher"]) eq((await W(T.vw, "admReport", { diagnosis_id: un.id, mode })).status, 404, `등록 안 된 학생 ${mode}`);
  eq((await W(T.ad, "admReport", { diagnosis_id: un.id, mode: "teacher" })).status, 404, "등록 안 된 학생(관리)");
  await sql`delete from admission.diagnoses where id = ${un.id}`;
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  try {
    for (const [t, mode] of [[T.vw, "parent"], [T.vw, "teacher"], [T.ad, "teacher"]]) eq((await W(t, "admReport", { diagnosis_id: d.id, mode })).json.code, "area_closed", `영역 꺼짐 ${mode}`);
    eq((await W(T.vw, "admExemplars", { no: 4 })).json.code, "area_closed", "영역 꺼짐 합격자 근거");
  } finally { await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`; }
  eq((await sql`select count(*)::int as n from core.audit_log where action = '생기부 진단 결과표 보기'`)[0].n, 2, "막힌 요청은 열람 기록 없음");
  // 이름을 바꾸기 전('생기부 진단지 보기')에 쌓인 기록 행은 그대로 두고, 변경 기록에서는 지금 이름 하나로 보이며 같은 종류로 세어짐(항목 117)
  await sql`insert into core.audit_log (email, workspace_id, area, action, detail) values ('jvw@test.kr', 'weiz', 'admission', '생기부 진단지 보기', '{"mode":"parent"}'::jsonb)`;
  const lg = (await W(T.owner, "logList", { filter_action: "생기부 진단 결과표 보기" })).json;
  eq([lg.rows.length, new Set(lg.rows.map((r: J) => r.action)).size, lg.rows[0].action], [3, 1, "생기부 진단 결과표 보기"], "옛 이름 행 + 새 이름 행 = 한 종류 3건");
  eq([lg.actions.includes("생기부 진단지 보기"), lg.actions.includes("생기부 진단 결과표 보기")], [false, true], "종류 목록에는 새 이름만");
  eq((await W(T.owner, "logList", { filter_action: "생기부 진단지 보기" })).json.rows.length, 3, "옛 이름으로 걸러도 같은 3건");
}});

Deno.test({ name: "합격자 근거 창(6-4): 항목 → 분류 → 저장된 사례(날짜 지움·겹침 없이), 연결 없는 항목은 막음", ...opts, fn: async () => {
  for (const c of ["가상탐구반", "가상탐구반", "가상과학반 (2025.03.02 활동)", "가상 동아리 2025.03.02."]) {
    await sql`insert into admission.exemplars (workspace_id, category, kind, content) values ('weiz', 'clubs', 'name', ${c})`;
  }
  await sql`insert into admission.exemplars (workspace_id, category, kind, content) values ('weiz', 'sci_awards', 'name', '가상 대회')`;
  const x = ok200(await W(T.vw, "admExemplars", { no: 4 }));
  eq([x.no, x.items.sort()], [4, ["가상 동아리", "가상과학반", "가상탐구반"]]);
  eq(ok200(await W(T.vw, "admExemplars", { no: 8 })).items, [], "사례가 아직 없음 → 빈 목록(화면 빈 상태 안내)");
  eq((await W(T.vw, "admExemplars", { no: 1 })).status, 400, "1번은 사례 연결 없음");
  eq((await W(T.no, "admExemplars", { no: 4 })).status, 403);
}});

Deno.test({ name: "조언 다시 만들기(6-4): 관리만 · 점수 그대로 · 실패하면 이전 조언 그대로 · 학생마다 작업 하나 · 지시문 확인 · 두 번 끊기면 실패", ...opts, fn: async () => {
  const [d] = await sql`select id::int as id, scores_json, advice_json from admission.diagnoses where student_id = ${S.A} and advice_json is not null order by id desc limit 1`;
  eq((await W(T.vw, "admAdviceRedo", { diagnosis_id: d.id })).status, 403);
  eq((await W(T.ed, "admAdviceRedo", { diagnosis_id: d.id })).status, 403);
  AI.calls.length = 0;
  const j = await waitJob(T.vw, ok200(await W(T.ad, "admAdviceRedo", { diagnosis_id: d.id })).job_id);
  eq([j.kind, j.steps, j.status, j.message, j.result.only_advice, AI.calls.map((c) => c.kind)], ["record_advice", 1, "done", "조언을 새로 만들었습니다.", true, ["advice"]]);
  const [d1] = await sql`select scores_json, advice_json from admission.diagnoses where id = ${d.id}`;
  eq([d1.scores_json, d1.advice_json.summary], [d.scores_json, "가상 요약"], "점수는 그대로, 조언만 새로");
  // AI 오류 → 실패, 이전 조언 그대로
  await sql`update admission.diagnoses set advice_json = jsonb_set(advice_json, '{summary}', '"이전 가상 요약"') where id = ${d.id}`;
  AI.mode = "adviceErr";
  const bad = await waitJob(T.vw, ok200(await W(T.ad, "admAdviceRedo", { diagnosis_id: d.id })).job_id);
  AI.mode = "ok";
  eq([bad.status, bad.error], ["failed", "조언을 만들지 못했습니다(AI 오류: boom). 이전 조언은 그대로입니다."]);
  eq((await sql`select advice_json->>'summary' as s from admission.diagnoses where id = ${d.id}`)[0].s, "이전 가상 요약");
  // 진행 중이면 막음
  let open!: () => void;
  AI.gate = new Promise((ok) => { open = ok; });
  const id = ok200(await W(T.ad, "admAdviceRedo", { diagnosis_id: d.id })).job_id;
  eq((await W(T.ad, "admAdviceRedo", { diagnosis_id: d.id })).json.code, "job_running");
  const row = ok200(await W(T.vw, "admList")).rows.find((r: J) => r.student_id === S.A);
  eq(row.job, "running", "목록에 '진단 중' 표시(재검수 낮음 3)");
  open(); AI.gate = null;
  eq((await waitJob(T.vw, id)).status, "done");
  eq(ok200(await W(T.vw, "admList")).rows.find((r: J) => r.student_id === S.A).job, null);
  // 다음 단계 대기 작업 → 목록에 '진단 대기'
  const [q] = await sql`insert into core.jobs (workspace_id, area, kind, target, status, step, steps, result) values ('weiz', 'admission', 'record_diag',
    ${sql.json({ student_id: S.B, record_file_id: 1, stage: "B", diagnose: true })}, 'queued', 1, 2, ${sql.json({ plan: ["extract", "advice"] })}) returning id::text as id`;
  eq(ok200(await W(T.vw, "admList")).rows.find((r: J) => r.student_id === S.B).job, "queued");
  await sql`update core.jobs set status = 'stopped' where id = ${q.id}`;
  // 조언 지시문이 새 형식이 아니면 시작 전에 멈춤
  await sql`update ai.prompts set content = '옛 지시문' where workspace_id = 'weiz' and key = 'advice'`;
  eq((await W(T.ad, "admAdviceRedo", { diagnosis_id: d.id })).json.code, "prompt_missing");
  await sql`update ai.prompts set content = 'ADVICE {{PLAN}} 값={{PAYLOAD}}' where workspace_id = 'weiz' and key = 'advice'`;
  // 두 번 끊기면 실패(이전 조언 그대로, 다시 시작 가능)
  const [s1] = await sql`insert into core.jobs (workspace_id, area, kind, target, status, step, steps, result, heartbeat_at, started_at, created_by)
    values ('weiz', 'admission', 'record_advice', ${sql.json({ student_id: S.A, record_file_id: 0, stage: "B", diagnose: true, diagnosis_id: d.id })}, 'running', 0, 1,
            ${sql.json({ plan: ["advice"], diagnosis_id: d.id, only_advice: true, run: "x", tries: 2 })}, now() - interval '8 minutes', now() - interval '9 minutes', 'jad@test.kr') returning id::text as id`;
  const f = ok200(await W(T.vw, "admJobGet", { job_id: s1.id })).job;
  eq([f.status, f.error], ["failed", "조언 만들기가 두 번 끊겨 멈췄습니다. 이전 조언은 그대로입니다. 잠시 뒤 [조언 다시 만들기]를 눌러 주세요."]);
  eq((await waitJob(T.vw, ok200(await W(T.ad, "admAdviceRedo", { diagnosis_id: d.id })).job_id)).status, "done", "바로 다시 시작");
  const logs = await sql`select action from core.audit_log where action = '생기부 조언 다시 만들기'`;
  eq(logs.length, 3, "다시 만들 때마다 기록(성공 3번)");
}});

Deno.test({ name: "조언 다시 만들기: 본 조언의 표시(advice_sum)가 지금 것과 다르면 시작하지 않고 AI 도 부르지 않음 · 같으면 시작 · 표시를 안 보내는 옛 화면은 전처럼", ...opts, fn: async () => {
  const [d] = await sql`select id::int as id, advice_json from admission.diagnoses where student_id = ${S.A} and advice_json is not null order by id desc limit 1`;
  const sum = async () => ok200(await W(T.ad, "admReport", { diagnosis_id: d.id, mode: "teacher" })).diagnosis.advice_sum as string, n = async () => (await sql`select count(*)::int as n from core.jobs where kind = 'record_advice'`)[0].n as number;
  const seen = await sum(); ok(/^[0-9a-f]{32}$/.test(seen), "표시가 옴");
  await sql`update admission.diagnoses set advice_json = jsonb_set(advice_json, '{summary}', '"다른 분이 만든 가상 요약"') where id = ${d.id}`;
  const before = await n(); AI.calls.length = 0;
  const no = await W(T.ad, "admAdviceRedo", { diagnosis_id: d.id, seen });
  eq([no.status, no.json.code, await n(), AI.calls.length], [409, "advice_changed", before, 0]);
  eq((await sql`select advice_json->>'summary' as s from admission.diagnoses where id = ${d.id}`)[0].s, "다른 분이 만든 가상 요약", "못 본 새 조언은 그대로");
  // 새 조언을 보고 다시 누름. 멈춘 작업을 [다시 시작]할 때 쓰게 그 작업에도 표시가 남음
  const now = await sum(), j = await waitJob(T.vw, ok200(await W(T.ad, "admAdviceRedo", { diagnosis_id: d.id, seen: now })).job_id);
  eq([j.status, j.result.advice_sum], ["done", now]); ok(await sum() !== now, "새로 만들면 표시가 바뀜");
  eq((await W(T.ad, "admAdviceRedo", { diagnosis_id: d.id, seen: j.result.advice_sum })).json.code, "advice_changed", "앞 작업이 본 것으로는 시작하지 않음");
  eq((await waitJob(T.vw, ok200(await W(T.ad, "admAdviceRedo", { diagnosis_id: d.id })).job_id)).status, "done", "표시 없음 = 옛 화면");
}});

// ── 품질 고치기 1차: 진단 숨기기·원본 PDF 숨기기(원본 deleteAnalysis·deleteOriginal·'목록에서 삭제' — 지우지 않음) ──
Deno.test({ name: "숨기기(품질 1차): 관리만 · 지금 진단은 남은 것 중 최근(없으면 진단 전) · 숨긴 진단은 목록·이력·진단지에서 빠짐 · 다시 보이기 · 원본 PDF 숨기기", ...opts, fn: async () => {
  const sid = ok200(await W(T.owner, "studentSave", { name: "가상바", center_id: C["weiz:송도"], school_name: "가상중학교" })).id as string;
  ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: 2028 }));
  const file = async (stage: string, ago: string) => (await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text, uploaded_at)
    values (${sid}, ${stage}, ${`${sid}/q6${stage}.pdf`}, ${`가상 ${stage}.pdf`}, '가상 바꾼 글 가상바 가상아 가상중', now() - ${ago}::interval) returning id::int as id`)[0].id as number;
  const diag = async (s: string, f: number | null, stage: string, total: number, ago: string) => (await sql`insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, scores_json, created_at)
    values (${s}, ${f}, 'record', ${stage}, ${total}, '{}', now() - ${ago}::interval) returning id::int as id`)[0].id as number;
  const f1 = await file("A", "3 days"), f2 = await file("B", "1 day");
  const d1 = await diag(sid, f1, "A", 200, "2 days"), d2 = await diag(sid, f2, "B", 250, "1 hour");
  const dB = await diag(S.B, null, "B", 100, "1 hour"); // 다래 학생
  const row = async () => ok200(await W(T.vw, "admList")).rows.find((r: J) => r.student_id === sid);
  /** 목록의 '지금 진단'(학생마다 가장 최근 진단) */
  const last = async () => { const l = (await row()).last; return l ? [l.id, l.stage, l.total] : null; };
  const stu = async () => ok200(await W(T.vw, "admStudent", { student_id: sid }));
  eq(await last(), [d2, "B", 250], "처음: 가장 최근 진단");

  // 권한·범위·입력 검사
  eq((await W(T.ed, "admDiagHide", { diagnosis_id: d2, hidden: true })).status, 403, "입력은 못 숨김");
  eq((await W(T.vw, "admRecordHide", { record_file_id: f2, hidden: true })).status, 403, "열람은 못 숨김");
  eq((await W(T.ed, "admHiddenList", { student_id: sid })).status, 403, "숨긴 것 보기도 관리만");
  eq((await W(T.sad, "admDiagHide", { diagnosis_id: dB, hidden: true })).status, 404, "소라만 맡은 관리는 다래 학생 진단 못 숨김");
  eq((await W(T.ad, "admDiagHide", { diagnosis_id: "x", hidden: true })).status, 400);
  eq((await W(T.ad, "admDiagHide", { diagnosis_id: 99999999, hidden: true })).status, 404);
  eq((await W(T.ad, "admRecordHide", { record_file_id: 99999999, hidden: true })).status, 404);

  // 최근 진단 숨기기 → 지금 진단은 그 전 진단으로(원본에서 줄을 지운 것과 같음)
  ok200(await W(T.sad, "admDiagHide", { diagnosis_id: d2, hidden: true }));
  eq(ok200(await W(T.ad, "admDiagHide", { diagnosis_id: d2, hidden: true })).unchanged, true, "이미 숨김");
  eq(await last(), [d1, "A", 200], "남은 것 중 최근 진단");
  let s = await stu();
  eq([s.diagnoses.map((d: J) => d.id), s.hidden, s.files.map((f: J) => [f.id, f.diagnosed])], [[d1], 1, [[f2, 0], [f1, 1]]], "이력에서 빠지고 그 파일은 '진단 안 됨'");
  eq((await W(T.vw, "admReport", { diagnosis_id: d2 })).status, 404, "숨긴 진단의 진단지 막음");
  eq((await W(T.vw, "admDiagGet", { diagnosis_id: d2 })).status, 404, "숨긴 진단의 결과 요약 막음");
  eq((await W(T.ad, "admAdviceRedo", { diagnosis_id: d2 })).status, 404, "숨긴 진단의 조언 다시 만들기 막음");
  ok(ok200(await W(T.ad, "admPending")).items.some((r: J) => r.record_file_id === f2), "진단을 숨긴 파일은 다시 일괄 진단 대상(원본도 진단 줄이 없으면 대상)");
  // 둘 다 숨기면 진단 전
  ok200(await W(T.ad, "admDiagHide", { diagnosis_id: d1, hidden: true }));
  eq(await last(), null, "남은 진단이 없으면 진단 전");
  eq(ok200(await W(T.ad, "admHiddenList", { student_id: sid })).diagnoses.map((d: J) => [d.id, d.stage, d.total]), [[d2, "B", 250], [d1, "A", 200]]);
  // 다시 보이기
  ok200(await W(T.ad, "admDiagHide", { diagnosis_id: d2, hidden: false }));
  ok200(await W(T.ad, "admDiagHide", { diagnosis_id: d1, hidden: false }));
  eq([(await last())?.[0], (await stu()).hidden, (await stu()).diagnoses.map((d: J) => d.id)], [d2, 0, [d2, d1]], "되돌리면 처음과 같음");

  // 원본 PDF 숨기기: 목록·보기·글자·다시 진단에서 빠지고, 그 파일로 만든 진단은 이력에 남음(원본과 같음)
  ok200(await W(T.ad, "admRecordHide", { record_file_id: f2, hidden: true }));
  s = await stu();
  eq([s.files.map((f: J) => f.id), s.diagnoses.map((d: J) => d.id), s.hidden], [[f1], [d2, d1], 1]);
  eq([(await row()).files, (await last())?.[0]], [1, d2], "목록의 파일 수만 줄고 지금 진단은 그대로");
  eq((await W(T.vw, "admRecordUrl", { record_file_id: f2 })).status, 404, "숨긴 원본 보기 막음");
  eq((await W(T.ad, "admRecordText", { record_file_id: f2 })).status, 404, "숨긴 파일 글자 보기 막음");
  eq((await W(T.ad, "admDiagStart", { record_file_id: f2, redo: true })).status, 404, "숨긴 파일로 다시 진단 막음");
  ok(!ok200(await W(T.ad, "admPending")).items.some((r: J) => r.record_file_id === f2), "숨긴 파일은 일괄 진단 대상 아님");
  eq(ok200(await W(T.ad, "admHiddenList", { student_id: sid })).files.map((f: J) => [f.id, f.file_name, f.diagnosed]), [[f2, "가상 B.pdf", 1]]);
  // 그 파일로 작업이 돌고 있으면 막음
  const [jb] = await sql`insert into core.jobs (workspace_id, area, kind, target, status, heartbeat_at, started_at)
    values ('weiz', 'admission', 'record_diag', ${sql.json({ student_id: sid, record_file_id: f1, stage: "A", diagnose: true })}, 'running', now(), now()) returning id`;
  eq((await W(T.ad, "admRecordHide", { record_file_id: f1, hidden: true })).json.code, "job_running");
  await sql`delete from core.jobs where id = ${jb.id}`;
  ok200(await W(T.ad, "admRecordHide", { record_file_id: f2, hidden: false }));
  eq((await stu()).files.map((f: J) => f.id), [f2, f1], "다시 보이기");

  // 기록: 누가·무엇(번호만, 글자·파일 이름 없음)
  const logs = await sql`select action, email as actor, detail::text as d from core.audit_log where action like '생기부 진단 %보이기' or action like '생기부 진단 숨기기' or action like '생기부 원본 %보이기' or action = '생기부 원본 숨기기' order by id`;
  eq(logs.map((l) => l.action), ["생기부 진단 숨기기", "생기부 진단 숨기기", "생기부 진단 다시 보이기", "생기부 진단 다시 보이기", "생기부 원본 숨기기", "생기부 원본 다시 보이기"]);
  eq(logs[0].actor, "jsad@test.kr");
  ok(logs.every((l) => !l.d.includes("가상")), "기록에 파일 이름·글자 없음");
  await sql`delete from admission.diagnoses where id = ${dB}`;
}});

Deno.test({ name: "목록 '빠진 학기'(2027-01-01): 성적이 하나도 없음 · 일부 학기만 없음 · 없음을 가름 · 옮겨 온 채점은 학기 모름 · 점수는 그대로", ...opts, fn: async () => {
  const [{ center_id }] = await sql`select center_id from people.students where id = ${S.A}`;
  const sid = ok200(await W(T.owner, "studentSave", { name: "가상자", center_id, school_name: "가상중학교" })).id as string;
  ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: 2028 }));
  const g = (ts: string[], sub: string) => ts.map((t) => `${t} ${sub} A (0점)`), all = ["2-1", "2-2", "3-1"];
  for (const [engine, stage, total, ex, scores, miss, want] of [
    ["record", "ALL", 380, { mathGrades: g(all, "수학"), sciGrades: g(all, "과학"), allGrades: [] }, { gate: { counted: 6 } }, false, {}],
    ["record", "ALL", 390, { mathGrades: g(["2-1", "2-2"], "수학"), sciGrades: g(["2-1"], "과학"), allGrades: [] }, { gate: { counted: 3 } }, false, { no_terms: ["2-2 과학", "3-1"] }],
    ["record", "ALL", 400, { mathGrades: [], sciGrades: [], allGrades: [] }, { gate: { counted: 0 } }, false, { no_terms: all, no_grade: true }],
    ["record", "C", 385, { mathGrades: g(["2-1", "2-2"], "수학"), sciGrades: g(["2-1", "2-2"], "과학"), allGrades: [] }, { gate: { counted: 4 } }, false, {}], // 2학년 2학기까지의 진단은 3-1 을 세지 않는다
    ["sci", "ALL", 301, {}, {}, true, { miss: true }],
    ["sci", "ALL", 302, {}, {}, false, {}],
  ] as [string, string, number, J, J, boolean, J][]) {
    const [{ id }] = await sql`insert into admission.diagnoses (student_id, engine, stage, total, extracted_json, scores_json, missing_terms)
      values (${sid}, ${engine}, ${stage}, ${total}, ${sql.json(ex)}, ${sql.json(scores)}, ${miss}) returning id::int as id`;
    const l = ok200(await W(T.vw, "admList")).rows.find((r: J) => r.student_id === sid).last;
    eq([l.id, l.total, Object.fromEntries(["no_terms", "no_grade", "miss"].filter((k) => k in l).map((k) => [k, l[k]]))], [id, total, want], `${engine} ${total}`);
    await sql`delete from admission.diagnoses where id = ${id}`; // 이 시험이 넣은 가상 줄만
  }
}});

// ── 품질 고치기 2차(검수 중간 1): 숨기기와 작업 시작을 동시에 보내도 숨긴 것으로 작업이 돌지 않음 ──
Deno.test({ name: "숨기기 ↔ 작업 시작 동시(품질 2차): 다시 진단·조언 다시 만들기와 같이 보내도 늦은 쪽이 거부됨 · 조언 중 진단 숨기기 막음 · 되풀이 어긋남 0", ...opts, fn: async () => {
  const sid = ok200(await W(T.owner, "studentSave", { name: "가상아", center_id: C["weiz:송도"], school_name: "가상중학교" })).id as string;
  ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: 2028 }));
  const N = Number(Deno.env.get("ADMISSION_RACE_ROUNDS") ?? 20);
  const out = { hideWon: 0, startWon: 0, bad: [] as string[] };
  /** 끝나지 않은 작업을 끝까지 돌림(다음 판이 '진행 중 작업'에 막히지 않게) */
  const settle = async () => {
    for (const j of await sql`select id::text as id from core.jobs where target->>'student_id' = ${sid} and status in ('queued', 'running')`) await waitJob(T.vw, j.id);
  };
  // 순서를 번갈아 보낸다(어느 쪽이 먼저 잠금을 잡든) — 틀 기본(flip): 짝수 회는 숨기기 먼저, 홀수 회는 시작 먼저
  await race(["admRecordHide", "admDiagStart"], {
    rounds: N, ok: 1,
    setup: async (i) => (await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text)
      values (${sid}, 'B', ${`${sid}/race${i}.pdf`}, ${`가상 경합 ${i}.pdf`}, '가상 바꾼 글 가상바 가상아 가상중') returning id::int as id`)[0].id as number,
    calls: [(fid) => W(T.ad, "admRecordHide", { record_file_id: fid, hidden: true }), (fid) => W(T.ad, "admDiagStart", { record_file_id: fid, redo: true })],
    check: async ([hd, st], fid) => {
      const [ff] = await sql`select status from admission.record_files where id = ${fid}`;
      const jobs = await sql`select status from core.jobs where target->>'record_file_id' = ${String(fid)}`;
      if (hd.status === 200 && st.status === 404 && ff.status === "archived" && jobs.length === 0) out.hideWon++;
      else if (st.status === 200 && hd.json.code === "job_running" && ff.status === "active" && jobs.length === 1) out.startWon++;
      else out.bad.push(`시작 ${st.status}/${st.json.code ?? ""} 숨기기 ${hd.status}/${hd.json.code ?? ""} 파일 ${ff.status} 작업 ${jobs.length}`);
      await settle();
    },
  });
  // 조언 다시 만들기 ↔ 진단 숨기기
  let [fd] = await sql`select id::int as id from admission.record_files where student_id = ${sid} and status = 'active' order by id limit 1`;
  // 진짜 진단(앞 판에서 진단이 먼저 된 것)을 본떠 만든다 — 조언 단계가 읽는 채점·근거 모양이 그대로이게
  const pickReal = async () => (await sql`select id from admission.diagnoses where student_id = ${sid} and status = 'active' and scores_json <> '{}' order by id limit 1`)[0];
  let real = await pickReal();
  // 모든 판에서 숨기기가 먼저 이길 수도 있다(어느 쪽이 이기는지는 운 — CI 에서 스무 판 모두 숨기기가 이겨 여기서 떨어진 일). 그때는 겨루지 않고 진단 하나를 끝까지 돌려 쓴다
  if (!real) {
    [fd] = await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text)
      values (${sid}, 'B', ${`${sid}/race-real.pdf`}, '가상 경합 뒤.pdf', '가상 바꾼 글 가상바 가상아 가상중') returning id::int as id`;
    ok200(await W(T.ad, "admDiagStart", { record_file_id: fd.id, redo: true }));
    await settle();
    real = await pickReal();
  }
  ok(real, "본뜰 진단 하나");
  const adv = { hideWon: 0, startWon: 0 };
  await race(["admAdviceRedo", "admDiagHide"], {
    rounds: Math.ceil(N / 2), ok: 1,
    setup: async () => (await sql`insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, scores_json, extracted_json)
      select student_id, record_file_id, engine, stage, total, scores_json, extracted_json from admission.diagnoses where id = ${real.id} returning id::int as id`)[0].id as number,
    calls: [(did) => W(T.ad, "admAdviceRedo", { diagnosis_id: did }), (did) => W(T.ad, "admDiagHide", { diagnosis_id: did, hidden: true })],
    check: async ([st, hd], did, i) => {
      const [dd] = await sql`select status from admission.diagnoses where id = ${did}`;
      const jobs = await sql`select 1 from core.jobs where target->>'diagnosis_id' = ${String(did)}`;
      if (hd.status === 200 && st.status === 404 && dd.status === "archived" && jobs.length === 0) adv.hideWon++;
      else if (st.status === 200 && hd.json.code === "job_running" && dd.status === "active" && jobs.length === 1) adv.startWon++;
      else out.bad.push(`조언 ${i}: 시작 ${st.status}/${st.json.code ?? ""} 숨기기 ${hd.status}/${hd.json.code ?? ""} 진단 ${dd.status} 작업 ${jobs.length}`);
      await settle();
    },
  });
  console.log(`동시 보내기: 다시 진단 ${N}판(숨기기가 먼저 ${out.hideWon} · 진단이 먼저 ${out.startWon}) · 조언 ${Math.ceil(N / 2)}판(${adv.hideWon} · ${adv.startWon}) · 어긋남 ${out.bad.length}`);
  eq(out.bad, [], "숨긴 것으로 작업이 돈 판 0");
  // 한 번에 하나씩: 조언 작업이 도는 동안 그 진단 숨기기 막음(검수 낮음), 끝난 뒤에는 숨길 수 있음
  const [d] = await sql`insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, scores_json, extracted_json)
    select student_id, record_file_id, engine, stage, total, scores_json, extracted_json from admission.diagnoses where id = ${real.id} returning id::int as id`;
  const [jb] = await sql`insert into core.jobs (workspace_id, area, kind, target, status, heartbeat_at, started_at)
    values ('weiz', 'admission', 'record_advice', ${sql.json({ student_id: sid, record_file_id: fd.id, stage: "B", diagnose: true, diagnosis_id: d.id })}, 'running', now(), now()) returning id`;
  eq((await W(T.ad, "admDiagHide", { diagnosis_id: d.id, hidden: true })).json.code, "job_running", "조언 중 진단 숨기기 막음");
  await sql`update core.jobs set status = 'done' where id = ${jb.id}`;
  ok200(await W(T.ad, "admDiagHide", { diagnosis_id: d.id, hidden: true }));
}});

// ── 품질 고치기 1차: 입시 엑셀 백업(옛 과학고 '데이터베이스 전체 백업 (CSV)') ──
Deno.test({ name: "엑셀 백업(품질 1차): 관리만 · 학생 시트에만 연락처(원장님 12-28) · 센터 범위 · 긴 글은 옆 칸으로 이어 씀 · 내려받은 기록", ...opts, fn: async () => {
  const sid = ok200(await W(T.owner, "studentSave", { name: "가상사", center_id: C["weiz:송도"], school_name: "가상중학교", student_phone: "010-0000-1111", parent_phone: "010-0000-2222" })).id as string;
  ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: 2028 }));
  await sql`update people.students set student_phone = '010-0000-1111', parent_phone = '010-0000-2222' where id = ${sid}`;
  const [tr] = await sql`select id from people.student_tracks where student_id = ${sid} and track = 'sci'`;
  const long = "가".repeat(32000) + "나".repeat(32000) + "다".repeat(5);
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${tr.id}, '가상과학고', '1번', ${long}, '학생')`;
  // 6-14 후속: 예상질문 답 첨삭(0022)도 시트로 — 자소서 첨삭과 같은 칸
  const IQT = "📝 Q1. [가상 대분류 - 가상 중분류] 가상 소제목", XT = "Q1. [가상 대분류 - 가상 중분류] 가상 소제목";
  await sql`insert into admission.interview_annotations (workspace_id, track_id, kind, question_title, quote, occurrence, color, memo, created_by, updated_by)
    values ('weiz', ${tr.id}, 'record', ${IQT}, '가상 고른 답', 1, 'green', '가상 답 첨삭 메모', 'jed@test.kr', 'jed@test.kr')`;
  await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${tr.id}, 'record', ${IQT}, '가상 백업 답')`;
  eq((await W(T.ed, "admBackup")).status, 403, "입력은 못 받음");
  eq((await W(T.vw, "admBackup")).status, 403, "열람은 못 받음");
  const b = ok200(await W(T.ad, "admBackup"));
  eq(b.sheets.map((x: J) => x.name), ["학생", "자소서", "피드백", "AI 결과", "첨삭", "예상질문", "예상질문 답", "예상질문 첨삭", "모의면접 일정", "생기부 파일", "진단", "자소서 문항 설정"]);
  ok((b.sheets as J[]).every((x) => x.head === 1), "시트마다 머리 줄 하나(화면 xlsx.ts 가 굵게 · 틀 고정)");
  const ia = (b.sheets as J[]).find((x) => x.name === "예상질문 첨삭")!.rows as unknown[][];
  eq(ia[0], ["학생", "입시 학년도", "종류", "질문 제목", "고른 글", "몇 번째", "색", "메모", "쓴 사람", "만든 시각"]);
  eq(ia.filter((r) => r[0] === "가상사").map((r) => r.slice(0, 9)), [["가상사", 2028, "생기부(과학고용)", XT, "가상 고른 답", 1, "green", "가상 답 첨삭 메모", "jed@test.kr"]],
    "예상질문 답 첨삭 한 줄(종류는 쉬운 말 · 질문 제목 앞 그림 글자 없음)");
  const an = ((b.sheets as J[]).find((x) => x.name === "예상질문 답")!.rows as unknown[][]).filter((r) => r[0] === "가상사");
  eq(an.map((r) => [r[2], r[3], r[5]]), [["생기부(과학고용)", XT, "가상 백업 답"]], "예상질문 답 시트도 제목 앞 그림 글자 없음");
  eq((await sql`select question_title from admission.interview_answers where track_id = ${tr.id}`).map((r) => r.question_title), [IQT], "저장된 제목(답을 잇는 열쇠)은 그대로");
  const stu = b.sheets[0].rows as unknown[][];
  eq(stu[0].slice(0, 6), ["학생", "센터", "학교", "학생 연락처", "학부모 연락처", "입시 학년도"]);
  eq(stu.find((r) => r[0] === "가상사")!.slice(3, 5), ["010-0000-1111", "010-0000-2222"], "학생 정보에 있는 값 그대로");
  ok(!JSON.stringify(b.sheets.slice(1)).includes("010-0000") && !/연락|전화/.test(JSON.stringify((b.sheets as J[]).slice(1).map((x) => x.rows[0]))), "다른 시트에는 연락처 없음");
  eq(stu[0].slice(8, 20), ["참고용", "영재학교 지원학교", "과학고 지원학교", "수학 담당", "과학 담당", "담당 선생님", "영재학교 1차", "영재학교 2차", "영재학교 최종", "과학고 1차", "과학고 2차", "과학고 최종"],
    "영재학교 지원 칸 4개(0017) — 영재학교가 과학고 앞");
  ok(stu.some((r) => r[0] === "가상사") && stu.some((r) => r[0] === "가상나"), "전체 관리는 모든 센터");
  const es = b.sheets[1].rows as string[][];
  eq(es[0].slice(-3), ["내용", "내용 (이어서 2)", "내용 (이어서 3)"], "긴 글은 3칸으로");
  const mine = es.find((r) => r[0] === "가상사")!;
  eq([mine.slice(-3).map((x) => x.length), mine.slice(-3).join("") === long], [[32000, 32000, 5], true], "자르지 않고 이어 씀");
  const sad = ok200(await W(T.sad, "admBackup"));
  ok(!(sad.sheets[0].rows as unknown[][]).some((r) => r[0] === "가상나"), "소라만 맡은 관리는 다래 학생 없음");
  const logs = await sql`select email as actor, detail from core.audit_log where action = '입시 엑셀 백업' order by id`;
  eq(logs.map((l) => l.actor), ["jad@test.kr", "jsad@test.kr"], "내려받은 사람마다 기록");
  ok(!JSON.stringify(logs[0].detail).includes("가가가"), "기록에는 시트 이름·줄 수만(글 없음)");
  ok((logs[0].detail as J).sheets.includes("자소서:" + (es.length - 1)));
  ok((logs[0].detail as J).sheets.includes("예상질문 첨삭:" + (ia.length - 1)), "기록에 예상질문 첨삭 시트 줄 수");
  ok(!JSON.stringify(logs[0].detail).includes("가상 답 첨삭 메모"), "기록에 첨삭 글 없음");
}});

Deno.test({ name: "엑셀 백업: 합불 여섯 칸은 화면과 같은 낱말(합격 · 불합격 · 발표 전), 넣지 않은 칸은 빈 채로 — DB 값은 그대로", ...opts, fn: async () => {
  const [ct] = await sql`select id::int as id from org.centers where workspace_id = 'weiz' order by id limit 1`;
  const id = ok200(await W(T.owner, "studentSave", { name: "가상합불", center_id: ct.id, school_name: "가상중학교" })).id as string;
  ok200(await W(T.owner, "studentTrackSave", { student_id: id, school_year: 2028 }));
  const [t] = await sql`select id from people.student_tracks where student_id = ${id}`, v = ["합", "대기", "", "불", "합", "대기"];
  await sql`insert into admission.profiles (track_id, gifted_1st, gifted_2nd, gifted_final, result_1st, result_2nd, result_final) values (${t.id}, ${v[0]}, ${v[1]}, ${v[2]}, ${v[3]}, ${v[4]}, ${v[5]})
    on conflict (track_id) do update set gifted_1st = excluded.gifted_1st, gifted_2nd = excluded.gifted_2nd, gifted_final = excluded.gifted_final, result_1st = excluded.result_1st, result_2nd = excluded.result_2nd, result_final = excluded.result_final`;
  const rows = (ok200(await W(T.ad, "admBackup")).sheets as J[]).find((x) => x.name === "학생")!.rows as unknown[][], at = rows[0].indexOf("영재학교 1차");
  eq(rows[0].slice(at, at + 6), ["영재학교 1차", "영재학교 2차", "영재학교 최종", "과학고 1차", "과학고 2차", "과학고 최종"]);
  eq(rows.find((r) => r[0] === "가상합불")!.slice(at, at + 6), ["합격", "발표 전", "", "불합격", "합격", "발표 전"]);
  const [p] = await sql`select gifted_1st a, gifted_2nd b, gifted_final c, result_1st d, result_2nd e, result_final f from admission.profiles where track_id = ${t.id}`;
  eq(Object.values(p), v, "DB 값");
  await sql`delete from admission.profiles where track_id = ${t.id}`; await sql`delete from people.student_tracks where id = ${t.id}`; await sql`delete from people.students where id = ${id}`;
}});

Deno.test({ name: "엑셀 백업: 이름 · 번호가 같은 학생이 둘이면 모든 시트의 이름에 학교와 센터를 붙여 가름 · 하나뿐인 학생은 이름 그대로", ...opts, fn: async () => {
  const ids: string[] = [], [ct] = await sql`select id::int as id, name from org.centers where workspace_id = 'weiz' order by id limit 1`;
  for (const school of ["가상첫중", "가상둘중"]) {
    const id = ok200(await W(T.owner, "studentSave", { name: "가상쌍둥", center_id: ct.id, school_name: school })).id as string;
    ok200(await W(T.owner, "studentTrackSave", { student_id: id, school_year: 2028 }));
    await sql`insert into admission.essays (track_id, school_name, question_label, content, writer) select id, '가상과학고', '1번', ${`${school} 글`}, '학생' from people.student_tracks where student_id = ${id} and track = 'sci'`;
    ids.push(id);
  }
  const b = ok200(await W(T.ad, "admBackup"));
  const rows = (n: string) => ((b.sheets as J[]).find((x) => x.name === n)!.rows as unknown[][]);
  const want = [`가상쌍둥 (가상둘중 · ${ct.name})`, `가상쌍둥 (가상첫중 · ${ct.name})`];
  eq(rows("학생").map((r) => String(r[0])).filter((x) => x.startsWith("가상쌍둥")).sort(), want);
  eq(rows("자소서").filter((r) => String(r[0]).startsWith("가상쌍둥")).map((r) => [r[0], r.includes(String(r[0]).includes("가상첫중") ? "가상첫중 글" : "가상둘중 글")]).sort(), want.map((x) => [x, true]), "글마다 제 학생");
  ok(rows("학생").some((r) => r[0] === "가상사"), "하나뿐이면 이름 그대로");
  await sql`delete from admission.essays where track_id in (select id from people.student_tracks where student_id = any(${ids}::uuid[]))`;
  await sql`delete from people.student_tracks where student_id = any(${ids}::uuid[])`;
  await sql`delete from people.students where id = any(${ids}::uuid[])`;
}});

Deno.test({ name: "엑셀 백업 학생 시트의 연락처(원장님 12-28): 두 작업공간 · 빈 값 · 한쪽만 · 0 으로 시작하는 번호 글자 그대로 · 맡은 센터만 · 기록에는 번호 없음", ...opts, fn: async () => {
  const P: [string, string, string][] = [["가상번호둘", "01000003333", "010-0000-4444"], ["가상번호빈", "", ""], ["가상번호학생", "010-0000-5555", ""], ["가상번호부모", "", "0320006666"]];
  const [far] = await sql`select center_id::int as id from people.students where name = '가상나'`; // T.sad 가 맡지 않은 센터
  for (const [ws, cid, tk] of [["weiz", far.id, T.ad], ["yonsei", C[Object.keys(C).find((k) => k.startsWith("yonsei:"))!], T.owner]] as const) {
    for (const [name, a, b] of P) {
      const id = ok200(await W(T.owner, "studentSave", { name, center_id: cid, school_name: "가상중학교" }, ws)).id;
      ok200(await W(T.owner, "studentTrackSave", { student_id: id, school_year: 2028 }, ws));
      await sql`update people.students set student_phone = ${a}, parent_phone = ${b} where id = ${id}`;
    }
    const b = ok200(await W(tk, "admBackup", {}, ws)), rows = b.sheets[0].rows as unknown[][], at = rows[0].indexOf("학생 연락처");
    eq(rows[0].slice(at, at + 2), ["학생 연락처", "학부모 연락처"], ws);
    for (const [name, x, y] of P) eq(rows.find((r) => r[0] === name)!.slice(at, at + 2), [x, y], `${ws} ${name}(글자 칸 — 앞 0 그대로)`);
    const [l] = await sql`select detail from core.audit_log where action = '입시 엑셀 백업' and workspace_id = ${ws} order by id desc limit 1`;
    ok(!/0000|0006666/.test(JSON.stringify(l.detail)), "기록에 번호 없음");
  }
  eq((await W(T.ed, "admBackup")).status, 403, "입력은 못 받음");
  eq((await W(T.vw, "admBackup")).status, 403, "열람은 못 받음");
  ok(!JSON.stringify(ok200(await W(T.sad, "admBackup")).sheets[0]).includes("가상번호"), "다른 센터 학생의 연락처는 가지 않음");
}});

// ── 품질 고치기 2차(검수 중간 2): 백업 크기 한도 — 넘으면 자르지 않고 학년도(그래도 크면 갈래)별로 나눠 받게 ──
Deno.test({ name: "엑셀 백업 크기 한도(품질 2차): 20MB 넘으면 글 없이 학년도별 크기만 · 학년도·갈래를 골라 나눠 받음 · 글은 자르지 않음 · 기록에 크기", ...opts, fn: async () => {
  const mk = async (name: string, year: number) => {
    const id = ok200(await W(T.owner, "studentSave", { name, center_id: C["weiz:송도"], school_name: "가상중학교" })).id as string;
    ok200(await W(T.owner, "studentTrackSave", { student_id: id, school_year: year }));
    const [tr] = await sql`select id from people.student_tracks where student_id = ${id} and track = 'sci'`;
    return { id, tid: tr.id };
  };
  const big = (ch: string) => ch.repeat(4_200_000); // 한글 420만 자 = UTF-8 약 12MB
  const p = await mk("가상큰하나", 2026), q = await mk("가상큰둘", 2025);
  await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text) values (${p.id}, 'B', ${`${p.id}/big.pdf`}, '가상 큰 파일.pdf', ${big("가")})`;
  await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text) values (${q.id}, 'B', ${`${q.id}/big.pdf`}, '가상 큰 파일.pdf', ${big("나")})`;
  // 자소서 한 줄은 10만 자까지(표 검사) → 10만 자 × 42줄 = 420만 자(이력이 길게 쌓인 학생)
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer)
    select ${q.tid}, '가상과학고', i || '번', repeat('다', 100000), '학생' from generate_series(1, 42) i`;
  const t0 = performance.now();
  const all = ok200(await W(T.ad, "admBackup"));
  eq([all.too_big, all.sheets, all.limit_mb], [true, undefined, 20], "넘으면 시트(글)를 주지 않음");
  const y = Object.fromEntries((all.years as J[]).map((r) => [r.school_year, r]));
  eq([y[2026].fits, y[2025].fits, y[2025].essay_fits, y[2025].record_fits], [true, false, true, true], "2026 은 한 번에, 2025 는 갈래로 나눠야");
  ok(y[2025].essay_mb > 11 && y[2025].record_mb > 11, "학년도·갈래별 크기(MB)");
  // 학년도를 골라 받음: 그 학년도 학생만, 글은 자르지 않고 이어 씀
  // 한 번에 받는 가장 큰 경우(약 12.6MB)의 메모리 — 5ms 마다 재어 가장 큰 값(보고서의 한도 근거)
  const rss0 = Deno.memoryUsage().rss;
  let peak = rss0;
  const tick = setInterval(() => { peak = Math.max(peak, Deno.memoryUsage().rss); }, 5);
  const a = ok200(await W(T.ad, "admBackup", { school_year: 2026 }));
  clearInterval(tick);
  console.log(`12.6MB 학년도 받기: 메모리 늘어난 최대 ${Math.round((peak - rss0) / 1048576)}MB · 응답 ${Math.round(JSON.stringify(a).length / 1048576)}M 글자`);
  ok(!a.too_big && (a.sheets[0].rows as unknown[][]).slice(1).every((r) => r[5] === 2026), "2026 학년도 학생만");
  const fr = (a.sheets as J[]).find((x) => x.name === "생기부 파일")!.rows as Cell[][];
  const mine = fr.find((r) => r[0] === "가상큰하나")!;
  eq((mine.slice(5) as string[]).join("").length, 4_200_000, "읽은 글 그대로(잘리지 않음)");
  eq(ok200(await W(T.ad, "admBackup", { school_year: 2025 })).too_big, true, "2025 는 한 학년도도 큼");
  const e = ok200(await W(T.ad, "admBackup", { school_year: 2025, part: "essay" }));
  eq((e.sheets as J[]).map((x) => x.name), ["학생", "자소서", "피드백", "AI 결과", "첨삭", "예상질문", "예상질문 답", "예상질문 첨삭", "모의면접 일정", "자소서 문항 설정"], "자소서 쪽");
  const qe = (e.sheets[1].rows as Cell[][]).filter((r) => r[0] === "가상큰둘");
  eq([qe.length, qe.every((r) => (r.slice(6) as string[]).join("").length === 100000)], [42, true], "자소서 42줄 모두 그대로");
  const r = ok200(await W(T.ad, "admBackup", { school_year: 2025, part: "record" }));
  eq((r.sheets as J[]).map((x) => x.name), ["학생", "생기부 파일", "진단", "자소서 문항 설정"], "생기부 쪽");
  console.log(`큰 백업(가상 36MB): 크기 재기·나눠 받기 5번 ${Math.round(performance.now() - t0)}ms`);
  eq((await W(T.ad, "admBackup", { school_year: "x" })).status, 400);
  eq((await W(T.ad, "admBackup", { part: "x" })).status, 400);
  const logs = await sql`select detail from core.audit_log where action = '입시 엑셀 백업' order by id desc limit 3`;
  eq(logs.map((l) => [(l.detail as J).school_year, (l.detail as J).part]).reverse(), [[2026, null], [2025, "essay"], [2025, "record"]], "받은 것만 기록(넘쳐서 못 받은 것은 기록 안 함)");
  ok(logs.every((l) => (l.detail as J).mb > 11 && !JSON.stringify(l.detail).includes("가가")), "기록에 크기(MB)만, 글 없음");
  // 큰 생기부 글은 비워 둔다(자소서 이력은 고칠 수 없는 표라 그대로 — 시험 DB 는 시작 때 db_reset 으로 새로 만듦)
  await sql`update admission.record_files set parsed_text = null where student_id in (${p.id}, ${q.id})`;
  // 검수 Tz4K 1-3 낮음: 두 학년도에 등록된 학생의 생기부 쪽은 '전체'에서 한 번만 센다(학년도별로 더하면 두 번 세져 한도를 넘지 않는데도 나눠 받으라고 했음)
  const w = await mk("가상두해", 2027);
  ok200(await W(T.owner, "studentTrackSave", { student_id: w.id, school_year: 2028 }));
  await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text) values (${w.id}, 'B', ${`${w.id}/big.pdf`}, '가상 큰 파일.pdf', ${big("라")})`;
  const wr = ok200(await W(T.ad, "admBackup", { part: "record" }));
  ok(!wr.too_big, `학년도마다 약 12MB 지만 한 학생 것이라 전체 생기부 쪽은 약 12MB — 한 번에 받음 (${wr.size_mb ?? ""})`);
  eq(((wr.sheets as J[]).find((x) => x.name === "생기부 파일")!.rows as Cell[][]).filter((r) => r[0] === "가상두해").length, 1, "파일은 한 번만");
  eq(ok200(await W(T.ad, "admBackup", { school_year: 2027 })).too_big, undefined, "학년도 하나도 그대로 받음");
  await sql`update admission.record_files set parsed_text = null where student_id = ${w.id}`;
}});
type Cell = string | number | null;

Deno.test({ name: "끝: 시험 DB 정리", ...opts, fn: async () => {
  globalThis.fetch = real;
  await sql`update core.workspace_areas set ready = false where area = 'admission'`;
  await sql.end();
  await jwks.shutdown(); // 같은 JWKS 포트를 다음 시험 파일이 다시 연다: 앞 서버를 닫아 남은 연결과 부딪히지 않게(검수 PR #96 낮음-1)
  await store.close();
}});
