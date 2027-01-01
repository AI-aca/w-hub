// 실제 사이트 점검 프로그램(tools/live-check/admission.ts) 시험 — 내 PC 시험 서버(시험 DB · 가짜 보관함 · 가짜 AI)에 끝까지 돌리고,
// 세션은 session.sql 과 같은 꼴(점검 전용 원장 계정 + 지문만 넣은 1시간 세션)으로 만들고, 지우기는 cleanup.sql 로 한 뒤 남는 것이 감사 기록뿐인지 본다.
// 자료는 모두 지어낸 가상 자료. 실제 AI·실서버는 부르지 않는다. 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects, throws } from "node:assert";
import postgres from "postgres";
import { serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { portFree } from "./port_free.ts";
import { makeExtract, rng } from "./wadmission/gen.ts";
import { cleanupSql, fakePdf, isPromptMissing, run, storageCmds } from "../../tools/live-check/admission.ts";
import { BY as STUDENT } from "../../supabase/functions/api/lib/admission_studentlink.ts";
// 화면 점검 도구(ui.mjs)의 순수 부분 시험 — CI 가 이 파일만 돌리므로 여기서 함께 불러 돌린다
import "./live_check_ui_test.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;

const free = () => { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; };
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const JWKS_PORT = free(), STORE_PORT = free(), API_PORT = free();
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
const { handle } = await import("../../supabase/functions/api/handler.ts");
portFree(API_PORT, "시험 API 서버", "live-check 요청이 엉뚱한 곳으로 갑니다");
const ac = new AbortController();
const server = Deno.serve({ port: API_PORT, signal: ac.signal, onListen: () => {} }, (req) => handle(req));
const API = `http://localhost:${API_PORT}/api`;
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
const opts = { sanitizeOps: false, sanitizeResources: false };

// ---- 가짜 AI(지어낸 응답). 지시문에 표시를 넣어 어느 호출인지 안다 ----
const FULL = makeExtract(rng(77), true), keys = Object.keys(FULL);
const part = (i: number) => Object.fromEntries(keys.filter((_, k) => k % 4 === i).map((k) => [k, FULL[k]]));
const Q = [{ qNum: "1", mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 질문", intention: "가상 의도", tailQuestions: ["가상 꼬리"] }];
const calls: string[] = [];
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return await real(u, init);
  const body = JSON.parse(String(init?.body)), parts = body.contents[0].parts as J[];
  const text = parts.map((p) => p.text ?? "").join("");
  const kind = parts.some((p) => p.inline_data) ? "pdf" : (text.match(/<<(A1|A2|A3|GATE|HELP|CHECK|IQ)>>/)?.[1] ?? (text.includes("ADVICE") ? "advice" : "?"));
  calls.push(kind);
  const out = kind === "pdf" ? "가상 생기부 글자: 1학년 1학기 수학 A"
    : kind === "advice" ? JSON.stringify({ summary: "가상 요약", itemAdvice: [], plan: [{ id: 1, what: "가상 할 일", how: "가상 방법" }], finalChecks: ["가상 점검"], penaltyWarnings: ["가상 주의"] })
    : kind === "HELP" || kind === "CHECK" ? "가상 AI 글"
    : kind === "IQ" ? "```json\n" + JSON.stringify(Q) + "\n```"
    : JSON.stringify(part({ A1: 0, A2: 1, A3: 2, GATE: 3 }[kind as "A1"] ?? 0));
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: out }] } }] }));
}) as typeof fetch;

const EMAIL = "live-check@w-hub.invalid";
const TOKEN = "f".repeat(64);
const counts = async () => (await sql`select
  (select count(*) from people.students)::int st, (select count(*) from people.student_tracks)::int tr, (select count(*) from people.student_access)::int ac,
  (select count(*) from admission.profiles)::int pr, (select count(*) from admission.targets)::int tg, (select count(*) from admission.essays)::int es,
  (select count(*) from admission.ai_results)::int ai, (select count(*) from admission.interviews)::int iv, (select count(*) from admission.record_files)::int rf,
  (select count(*) from admission.diagnoses)::int dg, (select count(*) from core.jobs)::int jb`)[0];
const OUT = Deno.makeTempDirSync({ prefix: "whub-live-check-test-" });
let before: J, auditBefore = 0;

Deno.test({ name: "준비: 점검 전용 원장 계정·1시간 세션(session.sql 꼴 — 지문만)·AI 키·지어낸 지시문·자소서 문항(시험 DB 만)", ...opts, fn: async () => {
  const s = await Deno.readTextFile(new URL("../../tools/live-check/session.sql", import.meta.url));
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(TOKEN))), (x) => x.toString(16).padStart(2, "0")).join("");
  await sql.unsafe(s.replace("<지문>", hash)).simple();
  eq((await sql`select is_owner, status from core.users where email = ${EMAIL}`)[0], { is_owner: true, status: "approved" });
  ok(!(await sql`select 1 from core.sessions where token_hash = ${TOKEN}`).length, "세션 글자 자체는 저장하지 않음(지문만)");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  const P: J = { pdf: "<<PDF>>", common: "가상 공통", area1: "<<A1>>", area2: "<<A2>>", area3: "<<A3>>", gate: "<<GATE>>", advice: "ADVICE {{PLAN}} {{PAYLOAD}}",
    essay_help: "<<HELP>>", essay_check: "<<CHECK>>", iq_ps: "<<IQ>>", iq_record: "<<IQ>>" };
  for (const [k, v] of Object.entries(P)) await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 1, ${v})`;
  const [sc] = await sql`insert into admission.essay_schools (workspace_id, school_name, include_spaces, updated_by) values ('weiz', '가상시험과학고', true, 'owner@test.kr') returning id`;
  await sql`insert into admission.essay_questions (school_id, label, content, limit_chars, sort) values (${sc.id}, '1', '가상 문항', 300, 0)`;
  before = await counts();
  auditBefore = (await sql`select count(*)::int n from core.audit_log`)[0].n;
}});

Deno.test({ name: "가상 PDF 는 그 자리에서 만듦(PDF 머리·끝)", fn: () => {
  const t = new TextDecoder().decode(fakePdf("Gasang (x)"));
  ok(t.startsWith("%PDF-1.4") && t.trimEnd().endsWith("%%EOF") && !t.includes("(x)"));
}});

let rep1: J, rep2: J;
Deno.test({ name: "영역 꺼짐 + AI 켜짐: 모든 단계 통과(학생 링크·자소서 예상질문만 '건너뜀') · 기록에 이름·글·세션 없음", ...opts, fn: async () => {
  rep1 = await run({ api: API, session: TOKEN, out: OUT, pollTries: 400, pollMs: 50, runId: "t1", quiet: true });
  const bad = rep1.steps.filter((s: J) => s.result !== "통과").map((s: J) => [s.name, s.result]);
  eq(bad, [["학생 링크(자소서 화면 열기·최종 제출)", "건너뜀"], ["예상질문(자소서)(AI)", "건너뜀"]],
    "영역이 꺼져 있으면 학생 링크가 닫혀 최종 제출을 못 하고, 자소서 예상질문은 최종제출 뒤에만 됨");
  eq([rep1.area_ready, rep1.ai, rep1.students.length, rep1.files.length], [false, true, 101, 3]);
  eq(rep1.ai_unchecked, 1, "AI 는 점검하지 못함 = 자소서 예상질문(최종제출 전이라 건너뜀)");
  eq(rep1.steps.filter((s: J) => s.ai_unchecked).map((s: J) => s.name), ["예상질문(자소서)(AI)"]);
  eq(calls.filter((c) => c === "?"), [], "모든 AI 호출이 알맞은 지시문으로");
  const saved = Deno.readTextFileSync(`${OUT}/live-check-t1-report.json`);
  ok(!/가상시험t1|가상 시험 글|가상 요약|ffffffff/.test(saved), "기록 파일에 학생 이름·글·세션 글자 없음");
  const xl = Deno.readFileSync(`${OUT}/입시_백업_점검_t1.xlsx`);
  eq([xl[0], xl[1]], [0x50, 0x4b], "엑셀 파일(zip)로 저장");
  eq((await sql`select count(*)::int n from people.student_tracks t join people.students s on s.id = t.student_id where t.school_year = 2099 and s.name not like '가상시험%'`)[0].n, 0,
    "백업 학년도(2099)에는 가상 학생만");
}});

Deno.test({ name: "영역 켜짐 + --no-ai: AI·올리기 단계는 건너뜀, 학생 링크는 열림", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  const n = calls.length;
  rep2 = await run({ api: API, session: TOKEN, out: OUT, noAi: true, bulk: 3, pollTries: 400, pollMs: 50, runId: "t2", quiet: true });
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  eq(calls.length, n, "AI 를 부르지 않음");
  const st = Object.fromEntries(rep2.steps.map((s: J) => [s.name, s.result]));
  eq([st["학생 링크(자소서 화면 열기·최종 제출)"], st["자소서 저장"], st["생기부 PDF 올리기(작은 것)"], st["진단·조언(AI)"], st["20MB 넘는 PDF 거절"], st["여러 명 등록 3줄"]],
    ["통과", "통과", "건너뜀", "건너뜀", "통과", "통과"]);
  eq(rep2.steps.filter((s: J) => s.result === "실패"), []);
  ok(rep2.ai_unchecked >= 6, "--no-ai 면 AI 단계가 모두 'AI 는 점검하지 못함'으로 셈 " + rep2.ai_unchecked);
}});

let rep3: J;
Deno.test({ name: "지시문 없음(409 prompt_missing)은 실패가 아니라 '건너뜀(지시문 없음)' · 요약에 AI 는 점검하지 못함 · 다른 409 는 그대로 실패", ...opts, fn: async () => {
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and key = 'essay_check'`;
  try {
    rep3 = await run({ api: API, session: TOKEN, out: OUT, bulk: 2, pollTries: 400, pollMs: 50, runId: "t3", quiet: true });
  } finally {
    await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', 'essay_check', 1, '<<CHECK>>')`;
  }
  const c = rep3.steps.find((s: J) => s.name === "자소서 체크리스트(AI)");
  eq([c.result, c.status, c.code, c.ai_unchecked], ["건너뜀", 409, "prompt_missing", true]);
  eq(rep3.steps.filter((s: J) => s.result === "실패"), [], "지시문 없음은 실패로 세지 않음");
  eq(rep3.ai_unchecked, 2, "체크리스트(지시문 없음) + 자소서 예상질문(최종제출 전)");
  // 다른 409(작업 중·덮어쓰기 막음 등)·다른 응답의 prompt_missing 글자는 건너뜀이 아님(그대로 실패)
  eq([isPromptMissing(409, "prompt_missing"), isPromptMissing(409, "job_running"), isPromptMissing(409, "conflict"), isPromptMissing(400, "prompt_missing"), isPromptMissing(409, "")],
    [true, false, false, false, false]);
  const r3 = ((await sql.unsafe(cleanupSql(rep3.students, "t3")).simple()) as unknown as J[][]).at(-1)![0].result;
  eq([r3.students, r3.unlisted_fake_students], [3, 0]);
}});

Deno.test({ name: "지우기(cleanup.sql): 가상시험 학생만 · 아니면 멈춤 · 지운 뒤 남는 것은 감사 기록과 보관함 파일 경로 목록뿐", ...opts, fn: async () => {
  // 가상시험이 아닌 학생 번호가 섞이면 아무것도 지우지 않음
  const [other] = await sql`insert into people.students (workspace_id, name, center_id, school_name, created_by) values
    ('weiz', '가상다른학생', (select id from org.centers where workspace_id = 'weiz' and name = '송도'), '가상중', 'owner@test.kr') returning id::text as id`;
  await rejects(sql.unsafe(cleanupSql([...rep1.students, other.id], "t1")).simple(), /가상시험 학생이 아닌 번호가 1개/);
  // 다른 점검 번호의 학생이 섞여도(이름이 '가상시험t1-' 이 아님) 멈춤 — 검수 #72 낮음 2
  await rejects(sql.unsafe(cleanupSql([...rep1.students, rep2.students[0]], "t1")).simple(), /가상시험 학생이 아닌 번호가 1개/);
  throws(() => cleanupSql(rep1.students, ""), /점검 번호/);
  await rejects(sql.unsafe(cleanupSql(rep1.students, "t1").replace("'t1'", "''")).simple(), /점검 번호가 없거나/, "SQL 쪽도 점검 번호가 없으면 멈춤");
  // 옮겨 온 학생(별칭)이 섞여도 멈춤
  await sql`insert into people.student_aliases (student_id, source, source_key) values (${rep2.students[0]}, 'sci', 'gasang-live-alias')`;
  await rejects(sql.unsafe(cleanupSql(rep2.students, "t2")).simple(), /옛 사이트에서 옮겨 온 학생/);
  await sql`delete from people.student_aliases where source_key = 'gasang-live-alias'`;
  eq((await counts()).st, before.st + 101 + 4 + 1, "멈춘 동안 아무것도 지우지 않음");
  const last = async (ids: string[], run: string) => ((await sql.unsafe(cleanupSql(ids, run)).simple()) as unknown as J[][]).at(-1)![0].result;
  // 목록에 없는 가상 학생(점검 중 연결이 끊겨 번호를 못 받은 학생)은 지우지 않고 수만 — 검수 #72 낮음 1
  const lost = rep1.students.at(-1)!;
  const r1 = await last(rep1.students.slice(0, -1), "t1");
  eq(r1.unlisted_fake_students, 1);
  eq((await sql`select count(*)::int n from people.students where id = ${lost}`)[0].n, 1, "목록에 없는 학생은 지우지 않음");
  await last([lost], "t1");
  const r2 = await last(rep2.students, "t2");
  eq([r1.students, r1.record_files, r1.diagnoses, r2.students, r2.unlisted_fake_students], [100, 3, 3, 4, 0]);
  eq([...r1.storage_paths_to_delete_by_hand].sort(), rep1.files.map((f: string) => "records/" + f).sort(), "보관함 경로 = 올린 파일");
  ok(r1.storage_paths_to_delete_by_hand.every((p: string) => store.files.has(p)), "가짜 보관함에 그 파일이 있음");
  // 보관함 지우기 명령: 그 점검의 가상 학생 폴더만(다른 경로·다른 학생 폴더는 넣지 않음)
  const cmds = storageCmds(rep1.students, [...rep1.files, "../etc/x.pdf", `${other.id}/x.pdf`, `${rep1.students[0]}/a b.pdf`]);
  eq(cmds.length, 3);
  ok(cmds.every((c) => /^supabase storage rm --linked --experimental "ss:\/\/\/records\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+\.pdf"$/.test(c)));
  const sqlText = cleanupSql(rep1.students, "t1");
  ok(/-- delete from core\.users where email = 'live-check@w-hub\.invalid';/.test(sqlText), "SQL 끝에 점검 계정 지우기 안내(주석)");
  await sql`delete from people.students where id = ${other.id}`;
  eq(await counts(), before, "학생·입시 자료·작업 줄이 처음과 같음");
  const au = await sql`select action, email, detail from core.audit_log order by id offset ${auditBefore}`;
  ok(au.length > 0 && au.every((a) => a.email === EMAIL || (a.email === STUDENT && a.action === "자소서 최종 제출") || (a.email === "" && a.action === "AI 호출")), "남는 것은 점검 계정(과 학생 링크 제출)의 감사 기록 · AI 호출 기록뿐");
  ok(!/가상시험|records\//.test(JSON.stringify(au.filter((a) => a.action === "AI 호출"))), "AI 호출 기록에 학생 이름 · 파일 경로 없음");
  // 점검 계정 지우기(session.sql 2번): 세션도 함께
  await sql`delete from core.users where email = ${EMAIL}`;
  eq((await sql`select count(*)::int n from core.sessions where email = ${EMAIL}`)[0].n, 0);
  ok(!/ffffffff/.test(JSON.stringify(au)), "감사 기록에 세션 글자 없음");
}});

Deno.test({ name: "정리", ...opts, fn: async () => {
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission'`;
  await sql`delete from admission.essay_schools where school_name = '가상시험과학고'`;
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  Deno.removeSync(OUT, { recursive: true });
  ac.abort(); await server.finished; await store.close(); await sql.end();
}});
