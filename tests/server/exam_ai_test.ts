// 항목 150 서버 시험: 시험지 사진·PDF 올려 분석 — 0033(표·멱등·RLS) · anaAiReady·anaAiCheck·anaAiStart·anaAiUploaded·anaAiGet·anaAiRotate·anaAiMeta·anaAiRedo·anaAiCancel·anaAiImage
//   · anaAiDraft·anaAiPageEdit·anaAiConfirm·anaAiPrompts·anaAiPromptSave 를 handler 로 끝까지.
//   ① 정상 4쪽(① 방향 → ② 읽기 → ③ 분석 → 검수 → 확정 = writePaper, 바뀐 내역 kind ai → 확정한 문항으로 ④ 총평 → 총평 칸) ② 회전 쪽(보정 그림을 읽음) ③ 미스매칭: 학교·시기·과목 각각 → 시험지 정보로 바꾸기,
//   명부에 없는 학교는 멈춤, 인쇄 안 된 칸은 unknown 으로 진행 ④ 중복(저장된 시험 409 duplicate·dup_ok·진행 중 409 run_open) ⑤ 쪽 하나 실패 → 그 쪽만 다시 읽기
//   ⑥ 확정 충돌(시작 뒤 다른 저장 → conflict·force·직전 저장본) · 목록 밖 값 400 ⑦ 권한(열람·입력·관리, 타 센터 403, 센터 제한 관리는 지시문 못 고침)
//   ⑧ 확정 뒤 anaPushHomepage 페이로드 = 같은 내용을 anaSave 로 저장했을 때 페이로드(멱등 키 빼고, fake_homepage) ⑨ 동시(race): 저장 동작 11개.
//   ⑩ 스캔 PDF 바로 분석(쪽 그림 없이 PDF 만 → ① 건너뜀 → ② application/pdf 한 번에 쪽 배열 → 미스매칭 → ③④ → 확정·홈페이지 페이로드).
//   ⑫ 한글 파일 문항 그림(검수 Rv267 3차): 확정 때 원문 그림 ↔ 저장 문항(내용 지문) · 번호 맞바꿈·통째 바꿈·오타 고침·통째 저장·서답형 번호·쪽 넘김·위치 오류·열람·PDF 쪽·타 센터·번호 겹침·두 번 확정·다른 작업공간.
//   ⑬ 스캔 PDF 쪽 번호(검수 Rv273): AI 가 쪽을 건너뛰어도 실제 쪽에서 그림 · 빠진 쪽 알림 · 쪽 번호 없는 응답은 그림만 뺌 · PDF 쪽 수 세기.
//   ⑪ 큰 PDF(검수 Rv268): 결과 끊김·시간 초과는 원인 + 나누어 올리기 안내 · PDF 읽기는 안전 필터 끔 · '%PDF-' 머리는 앞 1024바이트 안(바이트로).
//   자료는 모두 가상(가상 학교·가상 시험지 그림). 실제 AI·저장소·홈페이지는 부르지 않는다(가짜 AI = 이 파일 · fake_storage.ts · fake_homepage.ts).
//   rounds: 경합마다 1~2회 — 같은 줄 잠금(분석 줄 for update·열쇠 advisory lock)으로 순서가 정해지는 것이라 회마다 결과 모양이 같다(결과 쪽 불변 조건을 본다).
//   실행: bash tests/local/db_reset.sh && cd tests/server && deno test -A exam_ai_test.ts
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { race, same, watch } from "./race.ts";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { serveHomepage } from "./fake_homepage.ts";
import { CENTER_CODES } from "../../supabase/functions/api/lib/homepage_push.ts";
import { judgeMeta, mergeMeta, normField, normSchool } from "../../supabase/functions/api/lib/exam_ai_meta.ts";
import type { Question } from "../../supabase/functions/api/lib/paper_calc.ts";
import { testPort } from "../local/ports.mjs";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8090), STORE_PORT = testPort("WHUB_TEST_STORE_PORT", 8091), HP_PORT = testPort("WHUB_TEST_HOMEPAGE_PORT", 8092);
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
const SECRET = "test-secret-homepage-0123456789abcdef0123456789";
const hp = serveHomepage(HP_PORT, SECRET);
const jwks = serveJwks(JWKS_PORT);
void jwks;

// ---- 가짜 AI: 지시문 표지(<<ORIENT>> 등)로 단계를, 쪽 그림 안의 가상 표지(JSON)로 쪽마다 답을 고른다 ----
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const AI = { calls: [] as { kind: string; page: string; fixed: boolean; text: string; mime: string; safety: boolean }[], failRead: new Map<string, number>(), failPdf: 0, cutPdf: 0, unit: "", gate: null as Promise<void> | null,
  echo: false, drop: -1, dupe: -1, subject: null as string | null };
const QS = [
  { id: "q1", number: "1", question_format: "객관식", content: "가상 일차함수 그래프를 보고 기울기와 y절편을 구하는 문항", unit: "[중2] 일차함수 (22개정)", difficulty: "중", category: "일반", difficulty_reason: "기본", note: "", uncertain: [] },
  { id: "q2", number: "2", question_format: "객관식", content: "가상 연립방정식 활용", unit: "[중2] 연립방정식 (22개정)", difficulty: "상", category: "일반", difficulty_reason: "계산", note: "", uncertain: [] },
  { id: "q3", number: "서답형 1", question_format: "서답형", content: "가상 확률 서술", unit: "[중2] 확률 (22개정)", difficulty: "특상", category: "융합", difficulty_reason: "서술", note: "", uncertain: ["difficulty"] },
];
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = u instanceof Request ? u.url : String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
  const req = JSON.parse(String(init?.body)), parts = req.contents[0].parts as J[];
  const text = parts.map((p) => p.text ?? "").join("");
  let spec: J = {};
  const mime = String(parts[0].inline_data?.mime_type ?? "");
  // 쪽 그림 = FF D8 FF + 표지 JSON · 스캔 PDF(application/pdf) = '%PDF-1.4' 한 줄 + 표지 JSON({ pages: [쪽마다 표지] })
  if (parts[0].inline_data) { const raw = new TextDecoder().decode(Uint8Array.from(atob(parts[0].inline_data.data), (c) => c.charCodeAt(0))); spec = JSON.parse(mime === "application/pdf" ? raw.slice(raw.indexOf("\n") + 1) : raw.slice(3)); }
  const kind = text.match(/<<(ORIENT|READ|ANALYZE|SUMMARY)>>/)?.[1] ?? "?";
  AI.calls.push({ kind, page: spec.page ?? "", fixed: !!spec.fixed, text: text.slice(0, 4000), mime, safety: Array.isArray(req.safetySettings) });
  if (AI.gate) await AI.gate;
  const out = (o: unknown) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof o === "string" ? o : JSON.stringify(o) }] } }] }), { headers: { "content-type": "application/json" } });
  if (kind === "ORIENT") return out({ page_id: spec.page, rotate_cw: "rot" in spec ? spec.rot : 0, review_reason: spec.rot === null ? "글자가 흐려 방향을 모름" : "" });
  if (kind === "READ" && mime === "application/pdf") {
    if (AI.failPdf > 0) { AI.failPdf--; return new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 }); }
    if (AI.cutPdf > 0) { AI.cutPdf--; return out('[{"page_id":"f1p1","kind":"시험문항","questions":[{"number":"1","blocks":[{"type":"te'); } // 출력 한도에서 끊긴 결과
    // 쪽 배열(일부러 거꾸로 — 서버가 page_id 끝 숫자 차례로 맞춘다)
    const file = String(JSON.parse(text.slice(text.lastIndexOf("[입력]") + 4)).file);
    // 쪽 표지: skip = 이 쪽을 읽지 않음(건너뜀) · pid = 적을 쪽 번호(null 이면 page_id 를 안 적음 — 옛 판 지시문 응답) · no = 문항 번호 · fig = 그림 상자
    return out((spec.pages as J[]).map((pg, i) => ({ pg, i })).filter(({ pg }) => !pg.skip).map(({ pg, i }) => ({ ...(pg.pid === null ? {} : { page_id: `${file}p${pg.pid ?? i + 1}` }), kind: "시험문항", exam_title: "가상 시험",
      questions: [{ number: String(pg.no ?? i + 1), blocks: [{ type: "text", text: `가상 PDF 문항 글 ${i + 1}` }, ...(pg.fig ? [{ type: "figure", box: pg.fig }] : [])] }], detected_meta: pg.meta ?? null })).reverse());
  }
  if (kind === "READ") {
    const n = AI.failRead.get(spec.page) ?? 0;
    if (n > 0) { AI.failRead.set(spec.page, n - 1); return new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 }); }
    return out({ page_id: spec.page, kind: spec.kind ?? "시험문항", exam_title: "가상 시험", questions: spec.qs ?? [{ number: "1", blocks: [{ type: "text", text: "가상 문항 글" }] }],
      ...(spec.shared ? { shared: spec.shared } : {}), ...(spec.review ? { review: spec.review } : {}), detected_meta: spec.meta ?? null });
  }
  // AI.echo: 입력 문항(앱 id·번호)마다 하나씩 원장님 지시문 모양 그대로(uncertain 불리언) — AI.drop 번째는 빼고, AI.dupe 번째는 두 번
  if (kind === "ANALYZE" && AI.echo) {
    const inp = JSON.parse(text.slice(text.lastIndexOf("[입력]") + 4)) as J;
    const qs = (inp.questions as J[]).flatMap((q, i) => i === AI.drop ? [] : Array(i === AI.dupe ? 2 : 1).fill({ id: q.id, number: q.number, question_format: "객관식", content: `가상 분석 ${q.number}`,
      unit: null, difficulty: "중", difficulty_reason: "가상", category: i === 0 ? "신경향" : "일반/교과", note: "", uncertain: i === 1 }));
    return out({ subject_check: AI.subject ?? "match", cover_scope_text: "", scope_units: [], questions: qs });
  }
  if (kind === "ANALYZE") return out({ subject_check: "match", scope_units: [], questions: AI.unit ? QS.map((q) => ({ ...q, unit: AI.unit })) : QS });
  if (kind === "SUMMARY") return out("가상 총평: 고르게 출제되었습니다.");
  return new Response(JSON.stringify({ error: { message: "가짜 AI: 모르는 지시문" } }), { status: 400 });
}) as typeof fetch;

const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
type R = { status: number; json: J };
async function call(body: J): Promise<R> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => { const r = await call({ action: "login", credential: await googleToken({ email, name: email }) }); eq(r.status, 200, JSON.stringify(r.json)); return r.json.token as string; };
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {}, C: Record<string, number> = {}, SC: Record<string, number> = {};
const W0 = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
/** 확정(anaAiConfirm)은 확정 전 확인 거리(checks.todo)를 모두 확인했다고(acks) 보내야 된다 — acks 를 따로 주지 않은 시험은 그때의 확인 거리를 모두 확인한 것으로 보낸다.
 *  확인 거리 자체는 ⑮ 가 따로 본다 */
async function W(u: string, action: string, b: J = {}): Promise<R> {
  if (action === "anaAiConfirm" && !("acks" in b) && b.run_id) {
    const g = await W0(u, "anaAiGet", { run_id: b.run_id });
    return await W(u, action, { ...b, acks: (g.json.checks?.todo ?? []).map((t: J) => t.key) });
  }
  // 원문 고치기(anaAiPageEdit)는 창을 연 때의 고친 시각(base)을 보내야 된다(검수 Rv286 ③) — base 를 따로 주지 않은 시험은 지금 값을 보낸다. 충돌은 exam_ai_more_test.ts 가 본다
  if (action === "anaAiPageEdit" && !("base" in b) && b.run_id) {
    const g = await W0(u, "anaAiGet", { run_id: b.run_id, with_text: true });
    return await W0(u, action, { ...b, base: (g.json.pages ?? []).find((p: J) => p.page_key === b.page_key)?.ea ?? "" });
  }
  const res = await W0(u, action, b);
  // 확정하면 확정한 문항으로 ④ 총평 작업이 걸린다(원장님 순서 — lib/exam_ai_sum.ts). 따로 보지 않는 시험은 총평이 끝날 때까지 기다린다(총평 중 홈페이지 막음은 ⑧ 이 본다)
  if (action === "anaAiConfirm" && res.status === 200 && res.json.job_id) await wait(b.run_id, ["confirmed"], u);
  return res;
}
/** 확인 거리 열쇠의 종류(지문·개수를 뺀 앞부분 — 검수 Rv286 ④) */
const kind = (k: string) => k.split(":")[0];
const ok200 = (r: R, m = "") => { eq(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
const code = (r: R, status: number, c: string, m = "") => eq([r.status, r.json.code], [status, c], `${m} ${JSON.stringify(r.json)}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const Y = 2026;
const key = (school: string, o: J = {}) => ({ school_id: SC[school], school_year: Y, subject: "수학", grade: 2, semester: 1, period: "중간", ...o });
const META = (o: J = {}) => ({ school: { text: "가람 중학교" }, year: { text: "2026학년도", value: 2026 }, grade: { text: "2학년", value: 2 }, semester: { text: "1학기", value: 1 },
  period: { text: "1학기 중간고사", value: "중간" }, subject: { text: "수학", value: "수학" }, ...o });
const PDF = new TextEncoder().encode("%PDF-1.4 가상 시험지");
const img = (spec: J): Uint8Array<ArrayBuffer> => new Uint8Array([0xff, 0xd8, 0xff, ...new TextEncoder().encode(JSON.stringify(spec))]);
async function put(url: string, bytes: Uint8Array<ArrayBuffer>) { const r = await real(url, { method: "PUT", body: bytes }); eq(r.status, 200, await r.text()); }
let ckN = 0;
const ck = () => `ck-test-${Date.now()}-${++ckN}`;

/** 시작 + 올리기(원본 PDF 하나 + 쪽 그림). specs[i] = 쪽마다 가짜 AI 표지(rot·meta) */
async function start(u: string, k: J, specs: J[], o: J = {}): Promise<number> {
  const r = ok200(await W(u, "anaAiStart", { ...k, files: [{ kind: "pdf", size: PDF.length }], pages: specs.map(() => ({ file: 1, width: 1000, height: 1400 })), client_key: ck(), ...o }), "시작");
  await put(r.files[0].url, PDF);
  for (const [i, p] of (r.pages as J[]).entries()) { await put(p.thumb_url, img({ ...specs[i], page: p.page_key })); await put(p.image_url, img({ ...specs[i], page: p.page_key })); }
  return r.run_id;
}
/** 진행 확인을 되풀이해 run 이 그 상태에 닿고 작업이 쉬면 돌려줌 */
async function wait(id: number, want: string[], u = "ed"): Promise<J> {
  for (let i = 0; i < 400; i++) {
    const g = ok200(await W(u, "anaAiGet", { run_id: id }));
    const busy = g.job && ["queued", "running"].includes(g.job.status);
    if (!busy && (want.includes(g.run.status) || g.job?.status === "failed")) return g;
    await sleep(25);
  }
  throw new Error(`분석 ${id} 이(가) ${want} 에 닿지 않음`);
}
async function toReview(k: J, specs: J[], u = "ed", o: J = {}) {
  const id = await start(u, k, specs, o);
  ok200(await W(u, "anaAiUploaded", { run_id: id }), "올림");
  const g = await wait(id, ["review", "meta", "rotate"]);
  return { id, g };
}
const four = (meta: J | null = META()) => [{ meta }, {}, {}, {}];

Deno.test({ name: "0033: 표 셋·멱등(두 번 더 돌려도 같음)·RLS·whub_app 권한·공개 키 없음·바뀐 내역 kind ai", ...opts, fn: async () => {
  const path = new URL("../../supabase/migrations/0033_exam_ai.sql", import.meta.url);
  await sql.file(path.pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  await sql.file(path.pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  const t = await sql`select c.relname, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'exam_analysis' and c.relname in ('ai_runs', 'ai_files', 'ai_pages') and c.relkind = 'r' order by 1`;
  eq(t.map((x) => [x.relname, x.rls]), [["ai_files", true], ["ai_pages", true], ["ai_runs", true]]);
  const pol = await sql`select tablename from pg_policies where schemaname = 'exam_analysis' and policyname = 'whub_app_all' and tablename in ('ai_files', 'ai_pages', 'ai_runs') order by 1`;
  eq(pol.map((x) => x.tablename), ["ai_files", "ai_pages", "ai_runs"]);
  for (const tb of ["ai_runs", "ai_files", "ai_pages"]) {
    const [p] = await sql`select has_table_privilege('whub_app', ${"exam_analysis." + tb}, 'insert') as app, has_table_privilege('anon', ${"exam_analysis." + tb}, 'select') as anon,
      has_table_privilege('authenticated', ${"exam_analysis." + tb}, 'select') as auth`;
    eq([p.app, p.anon, p.auth], [true, false, false], tb);
  }
  const ck = await sql`select pg_get_constraintdef(oid) as d from pg_constraint where conrelid = 'exam_analysis.paper_log'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%'`;
  eq(ck.length, 1, "kind 제약은 하나");
  ok(ck[0].d.includes("'ai'") && ck[0].d.includes("'import'"));
  const tr = await sql`select tgname from pg_trigger where tgrelid = 'exam_analysis.ai_runs'::regclass and not tgisinternal`;
  eq(tr.map((x) => x.tgname), ["ai_runs_workspace"]);
}});

Deno.test({ name: "판정 규칙(순수): 학교 이름 줄이기·쪽마다 엇갈림·인쇄 안 된 칸·과목 글자 안의 과목", ...opts, fn: () => {
  eq([normSchool("가람 중학교"), normSchool("나래고등학교"), normSchool("다온중")], ["가람중", "나래고", "다온중"]);
  const m = mergeMeta([{ page_key: "f1p1", meta: { grade: { value: 2 }, period: { text: "1차 지필" } } }, { page_key: "f1p2", meta: { grade: { text: "3학년" }, subject: { text: "중2 수학" } } }]);
  eq([m.grade.conflict, m.period.value, m.subject.value], [true, "중간", "중2수학"], "1차 지필 → 중간(총괄 결정 7)");
  const c = judgeMeta(m, { school_id: 1, school: "가람중", year: 2026, grade: 2, semester: 1, period: "중간", subject: "수학", center_id: 1 }, [{ id: 1, name: "가람중", center_id: 1 }], ["수학", "과학"]);
  // 학년 2·3 이 같은 수로 갈림 → 어느 값인지 정할 수 없어 멈춤(split — 하나가 고른 값과 같아도, 검수 Rv304 중간 1)
  eq([c.fields.grade.state, c.fields.grade.reason, c.fields.period.state, c.fields.subject.state, c.fields.school.state, c.mismatch, c.blocked], ["mismatch", "split", "match", "match", "unknown", true, true]);
  // 학년·학기 글자만 있을 때: 학년도 숫자 끝자리(2023 의 3)·'학년도' 를 학년으로 잡지 않는다
  eq([normField("grade", { text: "2023학년도 2학년" }), normField("grade", { text: "2023학년도" }), normField("grade", { text: "3 학년 1학기" }), normField("grade", { text: "2021학년" })],
    [2, null, 3, null]);
  eq([normField("semester", { text: "2022학년도 2학기" }), normField("semester", { text: "2012학기" }), normField("year", { text: "2023학년도 2학년" })], [2, null, 2023]);
  const g = judgeMeta(mergeMeta([{ page_key: "f1p1", meta: { grade: { text: "2023학년도 2학년 1학기 중간고사" } } }]),
    { school_id: 1, school: "가람중", year: 2023, grade: 2, semester: 1, period: "중간", subject: "수학", center_id: 1 }, [{ id: 1, name: "가람중", center_id: 1 }], ["수학"]);
  eq([g.fields.grade.state, g.mismatch], ["match", false]);
}});

Deno.test({ name: "준비: 영역 켜기·계정(열람·입력·관리·센터 B 입력·센터 A 만 관리)·과목·학교·선택 목록·AI 키·지시문", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const cs = await sql`select id::int as id from org.centers where workspace_id = 'weiz' and kind = 'current' and active order by sort, id limit 2`;
  C.A = cs[0].id; C.B = cs[1].id;
  await sql`update core.workspace_areas set ready = true where area = 'analysis'`;
  const m = (role: string, cids: number[] | null = null) => [{ workspace_id: "weiz", area: "analysis", role, center_ids: cids }];
  for (const [u, ms] of [["vw", m("viewer")], ["ed", m("editor")], ["ed2", m("editor")], ["ad", [...m("admin"), { workspace_id: "weiz", area: "homepage_push", role: "admin", center_ids: null }]], ["bed", m("editor", [C.B])], ["cad", m("admin", [C.A])]] as [string, J[]][]) {
    await login(`x${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `x${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`x${u}@test.kr`);
  }
  for (const [c, n] of [[C.A, "수학"], [C.A, "과학"], [C.B, "수학"]] as [number, string][]) {
    await sql`insert into exam_analysis.subjects (workspace_id, center_id, name, layout, sort) values ('weiz', ${c}, ${n}, 'basic', 1)`;
  }
  for (const [c, n] of [[C.A, "가람중"], [C.A, "나래중"], [C.A, "라온중"], [C.A, "마루중"], [C.A, "바다중"], [C.A, "사랑중"], [C.B, "다온중"]] as [number, string][]) {
    const [s] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${c}, ${n}, '중', 1) returning id::int as id`;
    SC[n] = s.id;
  }
  const codes: [string, string[]][] = [["form", ["객관식", "서답형"]], ["difficulty", ["하", "중", "상", "특상"]], ["unit", ["[중2] 일차함수 (22개정)", "[중2] 연립방정식 (22개정)", "[중2] 확률 (22개정)"]]];
  for (const [kind, names] of codes) for (const [i, n] of names.entries()) await sql`insert into exam_analysis.codes (workspace_id, kind, subject, level, name, sort) values ('weiz', ${kind}, '수학', '중', ${n}, ${i})`;
  // AI 키 없음 → 준비 안 됨(키 값은 돌려주지 않음)
  eq(ok200(await W("vw", "anaAiReady")).basic.code, "ai_off");
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  const r0 = ok200(await W("vw", "anaAiReady"));
  eq([r0.basic.code, r0.basic.exam_keys], ["prompt_missing", ["common", "orient", "read", "analyze_basic", "summary"]]);
  ok(!JSON.stringify(r0).includes("test-key"));
  code(await W("ed", "anaAiStart", { ...key("가람중"), files: [{ kind: "pdf", size: 10 }], pages: [{ file: 1 }] }), 409, "prompt_missing");
  for (const [k, c] of [["common", "공통 지시문"], ["orient", "<<ORIENT>>"], ["read", "<<READ>>"], ["analyze_basic", "<<ANALYZE>>"], ["analyze_english", "<<ANALYZE>>"], ["summary", "<<SUMMARY>>"]]) {
    ok200(await W("owner", "anaAiPromptSave", { key: k, content: c, base: 0 }));
  }
  eq(ok200(await W("vw", "anaAiReady")).basic, null);
  const ps = ok200(await W("ad", "anaAiPrompts")).prompts as J[];
  eq(ps.map((p) => [p.key, p.version]), [["common", 1], ["orient", 1], ["read", 1], ["analyze_basic", 1], ["analyze_english", 1], ["summary", 1]]);
}});

Deno.test({ name: "① 정상 4쪽: 방향 → 읽기 → 시험 정보 일치 → 분석 → 총평 → 검수 고침 → 확정(writePaper·바뀐 내역 ai·감사 기록)", ...opts, fn: async () => {
  AI.calls.length = 0;
  const k = key("가람중");
  const { id, g } = await toReview(k, four());
  eq(g.run.status, "review", JSON.stringify(g.run));
  eq(g.pages.map((p: J) => [p.page_key, p.status, p.rotate_cw]), [["f1p1", "read", 0], ["f1p2", "read", 0], ["f1p3", "read", 0], ["f1p4", "read", 0]]);
  eq(Object.values(g.run.meta_check.fields).map((f) => (f as J).state), ["match", "match", "match", "match", "match", "match"]);
  eq(AI.calls.map((c) => c.kind).sort(), ["ANALYZE", "ORIENT", "ORIENT", "ORIENT", "ORIENT", "READ", "READ", "READ", "READ"], "④ 총평은 확정 뒤");
  ok(AI.calls.find((c) => c.kind === "ANALYZE")!.text.includes("[중2] 확률 (22개정)"), "③ 에 이 학년·개정 단원 목록");
  const { EXAM_ADDON } = await import("../../supabase/functions/api/lib/exam_ai.ts");
  // 말투(원장님 12-29): 저장한 지시문 뒤 · [입력] 앞에 '~입니다 · ~합니다' 덧붙임. 가짜 AI 의 세부 내용은 '~문항'으로 끝나서 번호를 알림
  const tail = (kind: string, add: string) => { const t = AI.calls.find((c) => c.kind === kind)!.text, i = t.indexOf(add); ok(i > t.indexOf(`<<${kind}>>`) && i < t.indexOf("[입력]"), `${kind} 말투 덧붙임의 자리`); };
  tail("ANALYZE", EXAM_ADDON.tone_analyze);
  eq(g.checks.tone, g.run.draft.questions.filter((q: J) => q.content).map((q: J) => q.no), "말투가 다른 문항 번호");
  eq(g.run.draft.questions.map((q: J) => [q.no, q.form, q.unit, q.difficulty]), QS.map((q) => [q.number, q.question_format, q.unit, q.difficulty]));
  eq([g.run.draft.comment, g.ai.info[2].uncertain, g.ai.info[2].category], ["", ["difficulty"], "융합"], "검수 초안에 총평 없음");
  // 쪽 그림 보기(10분)·원문 고치기·원문 포함 보기
  const im = ok200(await W("vw", "anaAiImage", { run_id: id, page_key: "f1p1", which: "image" }));
  ok(im.url.includes("/object/sign/exam-papers/weiz/") && store.signs.at(-1)!.seconds === 600);
  ok200(await W("ed", "anaAiPageEdit", { run_id: id, page_key: "f1p2", transcript: { page_id: "f1p2", kind: "시험문항", questions: [], note: "사람이 고침" } }));
  eq(ok200(await W("vw", "anaAiGet", { run_id: id, with_text: true })).pages[1].transcript_edit.note, "사람이 고침");
  // 검수 고침(작성자) → 확정
  const qs = g.run.draft.questions;
  const d1 = ok200(await W("ed", "anaAiDraft", { run_id: id, draft_ver: g.run.draft_ver, questions: qs, comment: "초안에 적은 총평(쓰지 않음)", author: "가상T" }));
  eq(ok200(await W("ed", "anaAiDraft", { run_id: id, draft_ver: g.run.draft_ver, questions: [], comment: "", author: "" })).conflict, true, "옛 초안 번호면 쓰지 않음");
  const cf = ok200(await W("ed", "anaAiConfirm", { run_id: id, draft_ver: d1.draft_ver }));
  eq([cf.n, cf.ver], [3, 1]);
  // ④ 총평: 확정한 문항(저장된 표)으로 앱이 센 통계 → 총평 칸(초안 총평은 쓰지 않음) · 바뀐 내역에 '총평(AI)' 한 줄
  eq(AI.calls.filter((c) => c.kind === "SUMMARY").length, 1);
  ok(AI.calls.find((c) => c.kind === "SUMMARY")!.text.includes('"total":3'), "④ 에 앱이 센 통계");
  tail("SUMMARY", EXAM_ADDON.tone_summary);
  const pg = ok200(await W("vw", "anaGet", k));
  // 총평 작성자 = 확정한 계정의 이름(총괄 결정 12-22 — 초안에 적은 작성자는 쓰지 않음. 시험 계정 이름은 메일)
  eq([pg.paper.author, pg.paper.comment, pg.questions.map((q: J) => q.no)], ["xed@test.kr", "가상 총평: 고르게 출제되었습니다.", ["1", "2", "서답형 1"]]);
  const lgs = await sql`select kind, label, field from exam_analysis.paper_log where paper_id = ${cf.paper_id} order by id desc limit 2`;
  eq(lgs.map((x) => [x.kind, x.label, x.field]), [["edit", "총평(AI)", "comment"], ["ai", "AI 분석 확정", "*"]]);
  const sm = ok200(await W("vw", "anaAiGet", { run_id: id }));
  eq([sm.run.status, sm.job.status, sm.job.message], ["confirmed", "done", "확정한 문항으로 총평을 써서 총평 칸에 넣었습니다."]);
  // [총평 다시]: 확정한 분석만(검수 중이면 409) · 선생님이 고친 총평은 덮어쓰지 않음
  ok200(await W("ed", "anaCell", { id: cf.paper_id, field: "comment", value: "선생님이 고친 총평", from: pg.paper.comment }));
  ok200(await W("ed", "anaAiRedo", { run_id: id, what: "summary" }));
  const sm2 = await wait(id, ["confirmed"]);
  eq([sm2.job.status, ok200(await W("vw", "anaGet", k)).paper.comment], ["done", "선생님이 고친 총평"]);
  ok(String(sm2.job.message).includes("넣지 않았습니다"), sm2.job.message);
  const [au] = await sql`select detail from core.audit_log where action = '문항 분석 AI 확정' order by id desc limit 1`;
  eq([au.detail.run_id, au.detail.paper_id, au.detail.n], [id, cf.paper_id, 3]);
  eq(ok200(await W("ed", "anaAiConfirm", { run_id: id, draft_ver: d1.draft_ver })).again, true, "다시 보내도 같은 결과");
  const g2 = ok200(await W("vw", "anaAiGet", { run_id: id }));
  eq([g2.run.status, g2.run.paper_id], ["confirmed", cf.paper_id]);
  code(await W("ed", "anaAiCancel", { run_id: id }), 409, "bad_state");
}});

Deno.test({ name: "② 회전 쪽: 방향 확인 뒤 rotate 에서 멈춤 → 보정 그림 올림 → 그 쪽은 보정 그림을 읽음", ...opts, fn: async () => {
  AI.calls.length = 0;
  const { id, g } = await toReview(key("나래중"), [{ meta: META({ school: { text: "나래중" } }) }, { rot: 90 }, {}]);
  eq([g.run.status, g.pages.map((p: J) => p.rotate_cw)], ["rotate", [0, 90, 0]]);
  code(await W("ed", "anaAiRotate", { run_id: id, step: "done" }), 400, "upload_missing");
  const s = ok200(await W("ed", "anaAiRotate", { run_id: id, step: "sign" }));
  eq(s.pages.map((p: J) => [p.page_key, p.rotate_cw]), [["f1p2", 90]]);
  await put(s.pages[0].url, img({ page: "f1p2", fixed: true }));
  ok200(await W("ed", "anaAiRotate", { run_id: id, step: "done" }));
  const g2 = await wait(id, ["review"]);
  eq([g2.run.status, g2.pages[1].fixed], ["review", true]);
  eq(AI.calls.filter((c) => c.kind === "READ").map((c) => [c.page, c.fixed]).sort(), [["f1p1", false], ["f1p2", true], ["f1p3", false]]);
  ok200(await W("ed", "anaAiCancel", { run_id: id }));
}});

Deno.test({ name: "③ 미스매칭: 학교·시기·과목 각각 → 시험지 정보로 바꾸기, 명부에 없는 학교는 멈춤 → 원문 고쳐 다시 판정, 인쇄 안 된 칸은 unknown 으로 진행", ...opts, fn: async () => {
  // 학교: 고른 값 라온중, 시험지 = 마루중(같은 센터 명부)
  const a = await toReview(key("라온중"), four(META({ school: { text: "마루 중학교" } })));
  eq([a.g.run.status, a.g.run.meta_check.fields.school.state, a.g.run.meta_check.fields.school.sheet_id], ["meta", "mismatch", SC.마루중]);
  code(await W("ed", "anaAiMeta", { run_id: a.id, choice: "keep" }), 400, "bad_request");
  ok200(await W("ed", "anaAiMeta", { run_id: a.id, choice: "sheet" }));
  const a2 = await wait(a.id, ["review"]);
  eq([a2.run.school_id, a2.run.meta_choice], [SC.마루중, "sheet"]);
  // 시기: 중간 → 시험지 기말
  const b = await toReview(key("바다중"), four(META({ school: { text: "바다중" }, period: { text: "1학기 기말고사" } })));
  eq([b.g.run.status, b.g.run.meta_check.fields.period.sheet], ["meta", "기말"]);
  ok200(await W("ed", "anaAiMeta", { run_id: b.id, choice: "sheet" }));
  eq((await wait(b.id, ["review"])).run.period, "기말");
  // 과목: 수학 → 시험지 과학
  const c = await toReview(key("사랑중"), four(META({ school: { text: "사랑중" }, subject: { text: "과학", value: "과학" } })));
  eq([c.g.run.status, c.g.run.meta_check.fields.subject.sheet], ["meta", "과학"]);
  ok200(await W("ed", "anaAiMeta", { run_id: c.id, choice: "sheet" }));
  eq((await wait(c.id, ["review"])).run.subject, "과학");
  // 명부에 없는 학교: 바꿀 수 없음
  const d = await toReview(key("사랑중", { semester: 2 }), four(META({ school: { text: "없는 중학교" }, semester: { value: 2 } })));
  eq([d.g.run.status, d.g.run.meta_check.blocked, d.g.run.meta_check.fields.school.reason], ["meta", true, "not_in_roster"]);
  code(await W("ed", "anaAiMeta", { run_id: d.id, choice: "sheet" }), 409, "not_in_roster");
  // AI 가 잘못 읽은 경우: 고치지 않고 다시 판정하면 그대로 meta(AI 를 다시 부르지 않음)
  const reads = AI.calls.length;
  const d1 = ok200(await W("ed", "anaAiMeta", { run_id: d.id, choice: "recheck" }));
  eq([d1.mismatch, d1.meta_check.blocked, d1.job_id ?? null], [true, true, null]);
  eq((await wait(d.id, ["meta"])).run.status, "meta");
  // 원문의 시험 정보를 고친 뒤 다시 판정 → 같음 → ③④ → 검수, 열쇠는 그대로(사랑중)
  ok200(await W("ed", "anaAiPageEdit", { run_id: d.id, page_key: "f1p1",
    transcript: { page_id: "f1p1", kind: "시험문항", questions: [], detected_meta: META({ school: { text: "사랑 중학교" }, semester: { value: 2 } }) } }));
  const d2 = ok200(await W("ed", "anaAiMeta", { run_id: d.id, choice: "recheck" }));
  eq([d2.mismatch, d2.meta_check.fields.school.state, typeof d2.job_id], [false, "match", "string"]);
  const d3 = await wait(d.id, ["review"]);
  eq([d3.run.status, d3.run.school_id, d3.run.meta_choice], ["review", SC.사랑중, ""]);
  eq(AI.calls.slice(reads).map((x) => x.kind).sort(), ["ANALYZE"], "다시 판정은 AI 를 부르지 않고, ③ 만(④ 는 확정 뒤)");
  code(await W("ed", "anaAiMeta", { run_id: d.id, choice: "recheck" }), 409, "bad_state");
  ok200(await W("ed", "anaAiCancel", { run_id: d.id }));
  // 인쇄 안 된 칸(시기 없음)은 멈추지 않고 unknown
  const e = await toReview(key("사랑중", { semester: 2, period: "기말" }), four(META({ school: { text: "사랑중" }, semester: { value: 2 }, period: null })));
  eq([e.g.run.status, e.g.run.meta_check.fields.period.state, e.g.run.meta_check.unknown], ["review", "unknown", ["period"]]);
  for (const x of [a.id, b.id, c.id, e.id]) ok200(await W("ed", "anaAiCancel", { run_id: x }));
}});

Deno.test({ name: "④ 중복: 저장된 시험 → 확인 요약·409 duplicate·dup_ok 로 진행 / 진행 중 분석 → 409 run_open / client_key 다시 보내기", ...opts, fn: async () => {
  const k = key("가람중");
  const ch = ok200(await W("ed", "anaAiCheck", k));
  eq([ch.paper.n, ch.open_run, ch.block], [3, null, null]);
  code(await W("ed", "anaAiStart", { ...k, files: [{ kind: "pdf", size: 10 }], pages: [{ file: 1 }] }), 409, "duplicate");
  const c1 = ck();
  const s1 = ok200(await W("ed", "anaAiStart", { ...k, files: [{ kind: "pdf", size: 10 }], pages: [{ file: 1 }], dup_ok: true, client_key: c1 }));
  const s2 = ok200(await W("ed", "anaAiStart", { ...k, files: [{ kind: "pdf", size: 10 }], pages: [{ file: 1 }], dup_ok: true, client_key: c1 }));
  eq([s2.run_id, s2.again, s2.files.length], [s1.run_id, true, 1], "같은 요청 표 = 같은 분석");
  eq(ok200(await W("ed", "anaAiCheck", k)).open_run.id, s1.run_id);
  code(await W("ed2", "anaAiStart", { ...k, files: [{ kind: "pdf", size: 10 }], pages: [{ file: 1 }], dup_ok: true, client_key: ck() }), 409, "run_open");
  code(await W("ed", "anaAiUploaded", { run_id: s1.run_id }), 400, "upload_missing");
  ok200(await W("ed", "anaAiCancel", { run_id: s1.run_id }));
  eq(ok200(await W("ed", "anaAiCheck", k)).open_run, null);
  // 모양 검사
  code(await W("ed", "anaAiStart", { ...key("나래중"), files: [{ kind: "gif", size: 10 }], pages: [{ file: 1 }] }), 400, "bad_request");
  code(await W("ed", "anaAiStart", { ...key("나래중"), files: [{ kind: "pdf", size: 31 * 1024 * 1024 }], pages: [{ file: 1 }] }), 400, "bad_request");
  code(await W("ed", "anaAiStart", { ...key("나래중"), files: [{ kind: "pdf", size: 10 }], pages: [{ file: 2 }] }), 400, "bad_request");
}});

Deno.test({ name: "⑤ 쪽 하나 실패: 나머지는 저장, 멈춤·까닭 → [다시 하기]는 그 쪽만 다시 읽음", ...opts, fn: async () => {
  AI.calls.length = 0;
  AI.failRead.set("f1p3", 2); // 5xx 한 번 더 하기까지 실패
  const k = key("나래중", { period: "기말" });
  const id = await start("ed", k, four(META({ school: { text: "나래중" }, period: { text: "기말" } })));
  ok200(await W("ed", "anaAiUploaded", { run_id: id }));
  const g = await wait(id, ["reading"]);
  eq([g.run.status, g.pages.map((p: J) => p.status)], ["reading", ["read", "read", "failed", "read"]]);
  ok(g.run.error.includes("1쪽을 읽지 못했습니다"), g.run.error);
  code(await W("ed", "anaAiRedo", { run_id: id, what: "analyze" }), 409, "bad_state");
  AI.calls.length = 0;
  ok200(await W("ed", "anaAiRedo", { run_id: id, what: "read" }));
  const g2 = await wait(id, ["review"]);
  eq([g2.run.status, g2.run.error], ["review", ""]);
  eq(AI.calls.filter((c) => c.kind === "READ").map((c) => c.page), ["f1p3"], "실패한 쪽만");
  // 총평만 다시는 확정한 분석만(④ 는 확정한 문항으로)
  code(await W("ed", "anaAiRedo", { run_id: id, what: "summary" }), 409, "bad_state");
  ok200(await W("ed", "anaAiCancel", { run_id: id }));
}});

Deno.test({ name: "⑥ 확정 충돌: 시작 뒤 다른 저장 → conflict, force 로 덮어쓰기(직전 저장본 보관) · 목록 밖 값 400 bad_value", ...opts, fn: async () => {
  const k = key("다온중", { semester: 2 });
  ok200(await W("owner", "anaAiPromptSave", { key: "common", content: "공통 지시문 2", base: 1 }));
  const { id, g } = await toReview(k, four(META({ school: { text: "다온중" }, semester: { value: 2 } })), "owner");
  ok200(await W("owner", "anaSave", { ...k, base: 0, author: "", comment: "다른 길 저장", memo: "", questions: [{ no: "1", form: "객관식", unit: "[중2] 일차함수", difficulty: "하", content: "다른 문항" }] }));
  const c1 = ok200(await W("owner", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver }));
  eq([c1.conflict, c1.exists, c1.ver], [true, true, 1]);
  const c2 = ok200(await W("owner", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver, force: true }));
  eq(c2.ver, 2);
  const [bk] = await sql`select data from exam_analysis.paper_backups where school_id = ${SC.다온중} and semester = 2`;
  eq(bk.data.comment, "다른 길 저장", "덮어쓰기 전 내용은 직전 저장본");
  // 목록 밖 단원
  AI.unit = "목록밖 단원";
  const b = await toReview(key("다온중", { semester: 2, period: "기말" }), four(META({ school: { text: "다온중" }, semester: { value: 2 }, period: { value: "기말" } })), "owner");
  AI.unit = "";
  const no = await W("owner", "anaAiConfirm", { run_id: b.id, draft_ver: b.g.run.draft_ver });
  code(no, 400, "bad_value");
  ok(/번째 줄 (형태|단원|난이도) '/.test(no.json.error) && !/[a-z]{3,}/.test(no.json.error.replace(/'[^']*'/g, "")), `칸 이름은 우리말로: ${no.json.error}`);
  ok200(await W("owner", "anaAiCancel", { run_id: b.id }));
}});

Deno.test({ name: "⑦ 권한: 열람(보기만)·입력(시작·확정)·관리(지시문), 타 센터 403, 센터 제한 관리는 지시문 저장 403", ...opts, fn: async () => {
  const k = key("마루중", { semester: 2 });
  code(await W("vw", "anaAiStart", { ...k, files: [{ kind: "pdf", size: 10 }], pages: [{ file: 1 }] }), 403, "forbidden");
  code(await W("vw", "anaAiCheck", k), 403, "forbidden");
  code(await W("bed", "anaAiStart", { ...k, files: [{ kind: "pdf", size: 10 }], pages: [{ file: 1 }] }), 403, "forbidden");
  const { id, g } = await toReview(k, four(META({ school: { text: "마루중" }, semester: { value: 2 } })));
  ok200(await W("vw", "anaAiGet", { run_id: id }));
  ok200(await W("vw", "anaAiImage", { run_id: id, page_key: "f1p1", which: "thumb" }));
  code(await W("bed", "anaAiGet", { run_id: id }), 403, "forbidden");
  code(await W("bed", "anaAiImage", { run_id: id, page_key: "f1p1" }), 403, "forbidden");
  code(await W("bed", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver }), 403, "forbidden");
  code(await W("vw", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver }), 403, "forbidden");
  code(await W("vw", "anaAiDraft", { run_id: id, draft_ver: g.run.draft_ver, questions: [] }), 403, "forbidden");
  code(await W("vw", "anaAiCancel", { run_id: id }), 403, "forbidden");
  code(await W("ed", "anaAiPrompts"), 403, "forbidden");
  code(await W("ed", "anaAiPromptSave", { key: "common", content: "x", base: 2 }), 403, "forbidden");
  code(await W("cad", "anaAiPromptSave", { key: "common", content: "x", base: 2 }), 403, "forbidden");
  code(await W("ad", "anaAiPromptSave", { key: "common", content: "x", base: 1 }), 409, "conflict");
  code(await W("ed", "anaAiGet", { run_id: 999999 }), 404, "not_found");
  ok200(await W("ad", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver }));
  // 지시문 되돌리기 = 옛 글로 새 버전
  const rv = ok200(await W("ad", "anaAiPromptSave", { key: "common", restore: 1, base: 2 }));
  const p = (ok200(await W("ad", "anaAiPrompts")).prompts as J[]).find((x) => x.key === "common")!;
  eq([rv.version, p.version, p.content, p.versions.length], [3, 3, "공통 지시문", 3]);
}});

Deno.test({ name: "⑧ 홈페이지 호환: AI 확정 뒤 anaPushHomepage 페이로드 = 같은 내용을 anaSave 로 저장했을 때 페이로드(멱등 키만 다름)", ...opts, fn: async () => {
  Deno.env.set("WHUB_HOMEPAGE_INGEST_URL", hp.url);
  Deno.env.set("WHUB_HOMEPAGE_INGEST_SECRET", SECRET);
  Deno.env.set("WHUB_HOMEPAGE_CENTER_MAP", JSON.stringify({ [String(C.A)]: CENTER_CODES[0] }));
  const k = key("나래중", { semester: 2 });
  const { id, g } = await toReview(k, four(META({ school: { text: "나래중" }, semester: { value: 2 } })), "ad");
  const d = g.run.draft;
  // 같은 내용을 수동 저장(총평은 확정 뒤 AI 가 쓸 글) → 보내기 → 시험 삭제(직전 저장본에 남음)
  ok200(await W("ad", "anaSave", { ...k, base: 0, author: d.author, comment: "가상 총평: 고르게 출제되었습니다.", memo: "", questions: d.questions }));
  ok200(await W("ad", "anaPushHomepage", k));
  const viaSave = hp.received.at(-1)!.body as J;
  ok200(await W("ad", "anaDelete", k));
  // AI 확정(시작 때 저장된 시험 없음 = ver 0 → 지운 뒤라 충돌 없음). ④ 총평을 쓰는 동안은 보내기 409(총평 없는 확정본이 나가지 않게) → 끝나면 보내기
  let open = () => {};
  AI.gate = new Promise<void>((r) => { open = r; });
  const acks = (ok200(await W("ad", "anaAiGet", { run_id: id })).checks?.todo ?? []).map((t: J) => t.key);
  ok200(await W0("ad", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver, acks }));
  const n0 = hp.received.length;
  code(await W("ad", "anaPushHomepage", k), 409, "job_running");
  eq(hp.received.length, n0, "보내지 않음");
  AI.gate = null; open();
  await wait(id, ["confirmed"], "ad");
  const pushed = ok200(await W("ad", "anaPushHomepage", k));
  eq(pushed.deduplicated, false);
  const viaAi = hp.received.at(-1)!.body as J;
  const strip = (b: J) => { const { idempotency_key: _k, ...rest } = b; return rest; };
  eq(strip(viaAi), strip(viaSave));
  ok(viaAi.idempotency_key !== viaSave.idempotency_key, "시험 번호·저장 표시가 달라 멱등 키는 다름");
  eq([viaAi.kind, viaAi.analysis.total_questions], ["exam_analysis", 3]);
}});

Deno.test({ name: "⑨ 동시(race): 시작·올림·진행 보기·회전·미스매칭·다시·초안·원문·확정·취소·지시문", ...opts, fn: async () => {
  const files = [{ kind: "pdf", size: PDF.length }], pages = [{ file: 1 }];
  // 같은 열쇠 동시 시작 → 하나만
  await race(["anaAiStart"], {
    rounds: 2, calls: same(2, () => W("ed", "anaAiStart", { ...key("바다중", { semester: 2 }), files, pages, client_key: ck() })),
    check: async (rs) => {
      eq(rs.map((r) => r.status).sort(), [200, 409]);
      const ok1 = rs.find((r) => r.status === 200)!;
      ok200(await W("ed", "anaAiCancel", { run_id: ok1.json.run_id }));
    },
  });
  // 올림 확인 두 번 동시 → 작업 하나 · 진행 보기 셋 동시 → 쪽마다 방향 확인 한 번
  const id = await start("ed", key("바다중", { semester: 2 }), [{ meta: META({ school: { text: "바다중" }, semester: { value: 2 } }), rot: 180 }]);
  AI.calls.length = 0;
  await race(["anaAiUploaded"], { calls: same(2, () => W("ed", "anaAiUploaded", { run_id: id })), ok: 2 });
  eq((await sql`select count(*)::int as n from core.jobs where target->>'run_id' = ${String(id)} and kind = 'exam_orient'`)[0].n, 1);
  await race(["anaAiGet"], { calls: same(3, () => W("vw", "anaAiGet", { run_id: id })), ok: 3 });
  await wait(id, ["rotate"]);
  eq(AI.calls.filter((c) => c.kind === "ORIENT").length, 1, "한 단계는 한 번만");
  // 회전 완료 두 번 동시 → 읽기 작업 하나
  const s = ok200(await W("ed", "anaAiRotate", { run_id: id, step: "sign" }));
  await put(s.pages[0].url, img({ page: "f1p1", fixed: true, meta: META({ school: { text: "바다중" }, semester: { value: 2 } }) }));
  await race(["anaAiRotate"], { calls: same(2, () => W("ed", "anaAiRotate", { run_id: id, step: "done" })), ok: 2 });
  eq((await sql`select count(*)::int as n from core.jobs where target->>'run_id' = ${String(id)} and kind = 'exam_read'`)[0].n, 1);
  const g = await wait(id, ["review"]);
  // 초안 두 번 동시(같은 번호) → 하나만 쓰고 하나는 conflict / 원문 고치기 동시 → 둘 다 받음
  await race(["anaAiDraft"], {
    calls: same(2, (_s, i) => W("ed", "anaAiDraft", { run_id: id, draft_ver: g.run.draft_ver, questions: g.run.draft.questions, comment: `동시${i}`, author: "" })),
    check: (rs) => eq(rs.filter((r) => r.json.conflict).length, 1),
  });
  await race(["anaAiPageEdit"], { calls: same(2, (_s, i) => W("ed", "anaAiPageEdit", { run_id: id, page_key: "f1p1", transcript: { n: i } })), ok: 2 });
  // 다시 하기 두 번 동시 → 하나만 작업, 하나는 409
  let open = () => {};
  AI.gate = new Promise<void>((r) => { open = r; }); // 첫 작업이 AI 를 기다리는 동안 둘째가 오게(작업이 먼저 끝나 둘 다 통과하는 흔들림 막기)
  await race(["anaAiRedo"], { calls: same(2, () => W("ed", "anaAiRedo", { run_id: id, what: "analyze" })), statuses: [200, 409] });
  AI.gate = null;
  open();
  const g2 = await wait(id, ["review"]);
  // 확정 두 번 동시 → 한 번만 저장(하나는 again)
  await race(["anaAiConfirm"], {
    calls: same(2, () => W("ed", "anaAiConfirm", { run_id: id, draft_ver: g2.run.draft_ver })), ok: 2,
    check: (rs) => eq(rs.filter((r) => r.json.again).length, 1),
  });
  const pid = ok200(await W("ed", "anaAiGet", { run_id: id })).run.paper_id;
  eq((await sql`select count(*)::int as n from exam_analysis.paper_log where kind = 'ai' and paper_id = ${pid}`)[0].n, 1);
  // 확정 × 수동 저장 같은 순간 → 하나는 충돌(덮어쓰지 않음)
  const k2 = key("사랑중", { semester: 1, period: "기말" });
  const m2 = four(META({ school: { text: "사랑중" }, period: { value: "기말" } }));
  await race(["anaAiConfirm", "anaSave"], {
    setup: async () => (await toReview(k2, m2)).g,
    calls: [(x: J) => W("ed", "anaAiConfirm", { run_id: x.run.id, draft_ver: x.run.draft_ver }),
      () => W("ed2", "anaSave", { ...k2, base: 0, author: "", comment: "수동", memo: "", questions: [{ no: "1", form: "객관식", content: "수동 문항" }] })],
    check: async (rs, x: J) => {
      eq(rs.filter((r) => r.json.conflict).length, 1, "둘 중 하나만 저장");
      const p = ok200(await W("ed", "anaGet", k2));
      eq(p.questions.length, rs[0].json.conflict ? 1 : 3);
      if (rs[0].json.conflict) ok200(await W("ed", "anaAiCancel", { run_id: x.run.id }));
      ok200(await W("ad", "anaDelete", k2));
    },
    rounds: 2,
  });
  // 미스매칭 바꾸기 두 번 동시 → 하나만 / 취소 × 확정 같은 순간 → 하나만
  await race(["anaAiMeta"], {
    setup: async () => (await toReview(key("라온중", { semester: 2 }), four(META({ school: { text: "가람중" }, semester: { value: 2 } })))).id,
    calls: same(2, (rid: number) => W("ed", "anaAiMeta", { run_id: rid, choice: "sheet" })), statuses: [200, 409],
    check: async (_rs, rid: number) => { await wait(rid, ["review"]); ok200(await W("ed", "anaAiCancel", { run_id: rid })); },
  });
  await race(["anaAiCancel", "anaAiConfirm"], {
    setup: async () => (await toReview(key("라온중", { semester: 2, period: "기말" }), four(META({ school: { text: "라온중" }, semester: { value: 2 }, period: { value: "기말" } })))).g,
    calls: [(x: J) => W("ed", "anaAiCancel", { run_id: x.run.id }), (x: J) => W("ed", "anaAiConfirm", { run_id: x.run.id, draft_ver: x.run.draft_ver })],
    check: async (rs, x: J) => {
      const st = ok200(await W("ed", "anaAiGet", { run_id: x.run.id })).run.status;
      eq(st === "cancelled" ? [rs[0].status, rs[1].status] : [rs[1].status, rs[0].status], [200, 409]);
      if (st === "confirmed") ok200(await W("ad", "anaDelete", key("라온중", { semester: 2, period: "기말" })));
    },
  });
  // 지시문 두 분이 같은 버전을 보고 저장 → 하나만
  const base = (ok200(await W("ad", "anaAiPrompts")).prompts as J[]).find((p) => p.key === "summary")!.version;
  await race(["anaAiPromptSave"], { calls: same(2, (_s, i) => W(i ? "ad" : "owner", "anaAiPromptSave", { key: "summary", content: `<<SUMMARY>> ${i}`, base })), statuses: [200, 409] });
}});

Deno.test({ name: "⑩ 스캔 PDF 바로 분석: 쪽 그림 없이 PDF 만 → ① 건너뜀 → ② PDF 한 번에 쪽 배열 → 미스매칭 → 시험지 정보로 → ③④ → 확정 = writePaper · 홈페이지 페이로드 같음", ...opts, fn: async () => {
  AI.calls.length = 0;
  const k = key("가람중", { period: "기말" }), k2 = key("가람중", { semester: 2, period: "기말" });
  const sheet = META({ semester: { text: "2학기", value: 2 }, period: { text: "2학기 기말고사", value: "기말" } });
  const pdf = (pages: J[]) => new TextEncoder().encode(`%PDF-1.4\n${JSON.stringify({ pages })}`) as Uint8Array<ArrayBuffer>;
  const body = pdf([{ meta: sheet }, {}, { meta: sheet }]);
  // 막는 것: 쪽 그림 없이 JPG 만 · 18MB 넘는 PDF
  code(await W("ed", "anaAiStart", { ...k, files: [{ kind: "jpg", size: 10 }], pages: [] }), 400, "bad_request");
  code(await W("ed", "anaAiStart", { ...k, files: [{ kind: "pdf", size: 19 * 1024 * 1024 }] }), 400, "bad_request");
  // PDF 가 아닌 내용이면 올림 확인에서 막힘(그 분석은 취소) — 머리가 1024바이트 밖이어도 막힘
  const bad = ok200(await W("ed", "anaAiStart", { ...k, files: [{ kind: "pdf", size: 20 }], client_key: ck() }), "시작");
  await put(bad.files[0].url, new TextEncoder().encode("가상 그림 아님") as Uint8Array<ArrayBuffer>);
  code(await W("ed", "anaAiUploaded", { run_id: bad.run_id }), 400, "bad_request");
  ok200(await W("ed", "anaAiCancel", { run_id: bad.run_id }));
  const far = ok200(await W("ed", "anaAiStart", { ...k, files: [{ kind: "pdf", size: 1030 }], client_key: ck() }), "시작");
  await put(far.files[0].url, new TextEncoder().encode(`${" ".repeat(1020)}%PDF-1.4`) as Uint8Array<ArrayBuffer>);
  code(await W("ed", "anaAiUploaded", { run_id: far.run_id }), 400, "bad_request", "머리가 1024바이트 밖");
  ok200(await W("ed", "anaAiCancel", { run_id: far.run_id }));
  const s = ok200(await W("ed", "anaAiStart", { ...k, files: [{ kind: "pdf", size: body.length }], client_key: ck() }), "시작");
  eq([s.files.length, s.pages], [1, []]);
  await put(s.files[0].url, body);
  AI.failPdf = 2; // 첫 읽기는 실패(5xx 두 번) → [다시 하기] read 는 그 PDF 를 다시 읽음
  ok200(await W("ed", "anaAiUploaded", { run_id: s.run_id }), "올림");
  const f1 = await wait(s.run_id, ["meta", "review"]);
  eq([f1.run.status, f1.job.status, f1.pages], ["reading", "failed", []], JSON.stringify(f1.run));
  ok200(await W("ed", "anaAiRedo", { run_id: s.run_id, what: "read" }));
  const g = await wait(s.run_id, ["meta", "review"]);
  eq(AI.calls.filter((c) => c.kind === "ORIENT").length, 0, "① 쪽 방향 건너뜀");
  eq(AI.calls.filter((c) => c.kind === "READ").map((c) => c.mime), ["application/pdf", "application/pdf", "application/pdf"], "PDF 를 그대로(실패 2 + 성공 1)");
  eq(g.pages.map((p: J) => [p.page_key, p.seq, p.status, p.rotate_cw]), [["f1p1", 1, "read", null], ["f1p2", 2, "read", null], ["f1p3", 3, "read", null]]);
  eq([g.run.status, g.run.meta_check.fields.semester.state, g.run.meta_check.fields.semester.sheet], ["meta", "mismatch", 2]);
  const t = ok200(await W("vw", "anaAiGet", { run_id: s.run_id, with_text: true }));
  eq(t.pages.map((p: J) => p.transcript.questions[0].blocks[0].text), ["가상 PDF 문항 글 1", "가상 PDF 문항 글 2", "가상 PDF 문항 글 3"], "page_id 차례로 맞춤");
  const im = ok200(await W("vw", "anaAiImage", { run_id: s.run_id, page_key: "f1p2", which: "image" }));
  ok(im.pdf === true && im.url.includes("/src/1.pdf"), "쪽 그림 대신 PDF 원본 주소");
  // 미스매칭 → 시험지 정보로 바꾸기 → ③④ → 검수
  ok200(await W("ed", "anaAiMeta", { run_id: s.run_id, choice: "sheet" }));
  const r = await wait(s.run_id, ["review"]);
  eq([r.run.status, r.run.period, r.run.semester], ["review", "기말", 2]);
  const an = AI.calls.find((c) => c.kind === "ANALYZE")!.text;
  ok(an.includes('"id":"f1p1#1"') && an.includes("가상 PDF 문항 글 3"), "③ 에 PDF 쪽 원문");
  // 같은 내용을 수동 저장 → 홈페이지 보내기 → 지움, 그 뒤 AI 확정 → 보내기: 페이로드가 같아야 함(⑧ 과 같은 방법)
  const d = r.run.draft;
  ok200(await W("ad", "anaSave", { ...k2, base: 0, author: d.author, comment: "가상 총평: 고르게 출제되었습니다.", memo: "", questions: d.questions }));
  ok200(await W("ad", "anaPushHomepage", k2));
  const viaSave = hp.received.at(-1)!.body as J;
  ok200(await W("ad", "anaDelete", k2));
  const cf = ok200(await W("ed", "anaAiConfirm", { run_id: s.run_id, draft_ver: r.run.draft_ver }));
  eq(cf.n, 3);
  const pg = ok200(await W("vw", "anaGet", k2));
  eq([pg.paper.comment, pg.questions.map((q: J) => q.no)], ["가상 총평: 고르게 출제되었습니다.", ["1", "2", "서답형 1"]]);
  ok200(await W("ad", "anaPushHomepage", k2));
  const viaAi = hp.received.at(-1)!.body as J;
  const strip = (b: J) => { const { idempotency_key: _k, ...rest } = b; return rest; };
  eq(strip(viaAi), strip(viaSave));
  const [au] = await sql`select detail from core.audit_log where action = '문항 분석 AI 올림' order by id desc limit 1`;
  eq([au.detail.run_id, au.detail.pages, au.detail.pdf_direct], [s.run_id, 0, true]);
}});

Deno.test({ name: "⑪ 큰 PDF(검수 Rv268): 결과 끊김 → 원인·나누어 올리기 안내로 멈춤 → [다시 하기] · 시간 초과 안내 · 안전 필터 끔 · '%PDF-' 머리 앞 1024바이트 안", ...opts, fn: async () => {
  const { PDF_CUT, PDF_SLOW, PDF_SPLIT_HINT, pdfJson } = await import("../../supabase/functions/api/lib/exam_ai.ts");
  const { pdfHeadOk } = await import("../../supabase/functions/api/lib/exam_ai_store.ts");
  const at = (n: number) => new Uint8Array([...new Uint8Array(n).fill(0x20), ...new TextEncoder().encode("%PDF-1.7")]);
  eq([0, 1, 1019, 1020, 4000].map((n) => pdfHeadOk(at(n))), [true, true, true, false, false], "머리 시작 자리 0·1·1019 는 통과, 1020 부터는 5바이트가 1024 밖");
  eq([pdfHeadOk(new TextEncoder().encode("%PDF")), pdfHeadOk(new Uint8Array()), pdfHeadOk(new TextEncoder().encode("가상 %PD F-"))], [false, false, false]);
  ok(PDF_CUT.includes(PDF_SPLIT_HINT) && PDF_SLOW.includes(PDF_SPLIT_HINT) && PDF_CUT.length <= 300 && PDF_SLOW.length <= 300, "작업 멈춤 글(300자) 안에 안내가 다 들어감");
  // 시간 초과: 남은 시간이 모자라면 AI 를 부르기 전에 원인·안내 글로 멈춘다(504 ai_timeout)
  const n0 = AI.calls.length;
  await pdfJson({ key: "가상", model: "가상" }, PDF, "<<READ>>", Date.now() + 1000).then(() => ok(false, "멈춰야 함"), (e) => eq([e.message, e.status, e.code], [PDF_SLOW, 504, "ai_timeout"]));
  eq(AI.calls.length, n0, "AI 를 부르지 않음");
  // 결과 끊김: 앞 쓰레기 바이트 100개 뒤 머리(통과) → 읽기에서 끊긴 결과 → 멈춤 글 = 원인 + 안내 → [다시 하기] 로 읽힘
  const k = key("가람중", { semester: 2, period: "중간" });
  const body = new TextEncoder().encode(`${" ".repeat(100)}%PDF-1.4\n${JSON.stringify({ pages: [{ meta: META() }, {}] })}`) as Uint8Array<ArrayBuffer>;
  const s = ok200(await W("ed", "anaAiStart", { ...k, files: [{ kind: "pdf", size: body.length }], client_key: ck() }), "시작");
  await put(s.files[0].url, body);
  AI.cutPdf = 1;
  ok200(await W("ed", "anaAiUploaded", { run_id: s.run_id }), "올림(머리 100바이트 뒤)");
  const f = await wait(s.run_id, ["meta", "review"]);
  eq([f.job.status, f.job.message, f.run.error], ["failed", PDF_CUT, PDF_CUT], JSON.stringify(f.job));
  ok200(await W("ed", "anaAiRedo", { run_id: s.run_id, what: "read" }));
  const g = await wait(s.run_id, ["meta", "review"]);
  eq(g.pages.map((p: J) => [p.page_key, p.status]), [["f1p1", "read"], ["f1p2", "read"]]);
  const pdfCalls = AI.calls.slice(n0).filter((c) => c.mime === "application/pdf");
  eq(pdfCalls.map((c) => c.safety), [true, true], "PDF 읽기는 안전 필터 끔(끊김 1 + 성공 1)");
  ok(AI.calls.slice(n0).filter((c) => c.mime !== "application/pdf").every((c) => !c.safety), "③④ 등 다른 호출 설정은 그대로");
  ok200(await W("ed", "anaAiCancel", { run_id: s.run_id }));
}});

Deno.test({ name: "⑫ 한글 파일 문항 그림: 확정 때 원문 그림을 저장 문항·내용 지문으로 잇고, 내려받을 때 내용이 그대로인 줄에만 · 못 넣은 그림은 까닭별 개수", ...opts, fn: async () => {
  const fig = (box: number[]) => ({ type: "figure", box });
  const q = (number: string, ...figs: J[]) => ({ number, blocks: [{ type: "text", text: `가상 원문 ${number}` }, ...figs] });
  const A = [100, 100, 400, 400], B = [500, 100, 900, 400], Cx = [100, 500, 400, 900], D = [500, 500, 900, 900], E = [50, 50, 300, 300];
  // 쪽1: 1번(A) · 2번(B) / 쪽2: 2번 이어짐(C, 쪽 넘김) · 서답형1(D, 띄어쓰기만 다름) · 3번(E, 저장 문항에 없음) · 4번(위치 오류 2개)
  const k = key("마루중", { period: "기말" });
  const m = META({ school: { text: "마루중" }, period: { text: "1학기 기말고사", value: "기말" } });
  const { id, g } = await toReview(k, [{ meta: m, qs: [q("1", fig(A)), q("2", fig(B))] }, { qs: [q("2", fig(Cx)), q("서답형1", fig(D)), q("3", fig(E)), q("4", fig([0, 0, 2000, 10]), fig([10, 10, 12, 500]))] }]);
  eq(g.run.status, "review", JSON.stringify(g.run));
  eq(ok200(await W("vw", "anaAiFigures", k)).run, false, "확정 전에는 없음");
  ok200(await W("ed", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver }));
  const [{ paper_id: pid }] = await sql`select paper_id::int as paper_id from exam_analysis.ai_runs where id = ${id}`;
  const rows = async () => (await sql`select id::int as id, no, content from exam_analysis.paper_questions where paper_id = ${pid} order by seq`) as unknown as J[];
  const [r1, r2, r3] = await rows();
  eq([r1.no, r2.no, r3.no], ["1", "2", "서답형 1"]);
  const figs = (x: J) => (x.figs as J[]).map((f) => [f.row_id, f.page, f.box]);
  // 열람 권한으로 받음(anaAiCheck 는 입력 그대로) · 쪽 그림 주소 · 까닭별 개수
  code(await W("vw", "anaAiCheck", k), 403, "forbidden");
  const f0 = ok200(await W("vw", "anaAiFigures", k));
  eq(figs(f0), [[r1.id, "f1p1", A], [r2.id, "f1p1", B], [r2.id, "f1p2", Cx], [r3.id, "f1p2", D]]);
  eq([f0.total, f0.lost], [7, { nolink: 1, bad: 2, changed: 0, same: 0, pdfno: 0 }]);
  ok(f0.urls.f1p1.includes("/object/sign/exam-papers/weiz/") && f0.urls.f1p2 && !("pages" in f0));
  ok(!JSON.stringify(f0).includes("@test.kr"), "만든 사람 메일 없음");
  code(await W("bed", "anaAiFigures", k), 403, "forbidden", "타 센터");
  // 한글 파일 본문(원문 docs — 독립 점검 Rvk98 꼭 고칠 것 1·11): 줄마다 원문 블록 · 쪽 넘김으로 이어진 2번은 뒤쪽 그림까지 본문 자리에 · 정답 없음
  const docOf = (x: J, rid: number) => (x.docs as J[]).find((d) => d.row_id === rid) as J;
  eq(docOf(f0, r2.id).blocks, [{ type: "text", text: "가상 원문 2" }, { type: "figure", f: 1, label: "" }, { type: "text", text: "가상 원문 2" }, { type: "figure", f: 2, label: "" }]);
  eq([docOf(f0, r1.id).blocks.length, docOf(f0, r3.id).blocks.length, f0.src_lost], [2, 2, 0]);
  // 확정 뒤 원문 쪽 안 차례가 바뀌어(사람이 고친 원문) 원문 id 의 번호가 확정 때와 다르면 그 줄은 원문 본문을 주지 않는다(다른 문항 본문이 붙지 않게)
  await sql`update exam_analysis.ai_pages set transcript_edit = jsonb_set(transcript, '{questions}', jsonb_build_array(transcript->'questions'->1, transcript->'questions'->0)) where run_id = ${id} and page_key = 'f1p1'`;
  const fsw = ok200(await W("vw", "anaAiFigures", k));
  eq([docOf(fsw, r1.id), docOf(fsw, r2.id), !!docOf(fsw, r3.id), fsw.src_lost], [undefined, undefined, true, 2]);
  await sql`update exam_analysis.ai_pages set transcript_edit = null where run_id = ${id} and page_key = 'f1p1'`;
  // 번호 맞바꿈(1↔2): 그림은 번호가 아니라 내용을 따라감
  await sql`update exam_analysis.paper_questions set no = case no when '1' then '2' else '1' end where paper_id = ${pid} and no in ('1', '2')`;
  eq(figs(ok200(await W("vw", "anaAiFigures", k))), figs(f0));
  eq((await rows()).map((r) => r.no), ["2", "1", "서답형 1"]);
  // 내용 고침 → 그 문항 그림만 빠짐 · 같은 내용 줄이 둘 → 그 내용 그림 빠짐
  await sql`update exam_analysis.paper_questions set content = '가상 확률 서술(고침)' where id = ${r3.id}`;
  await sql`update exam_analysis.paper_questions set content = ${r1.content} where id = ${r2.id}`;
  const f1 = ok200(await W("vw", "anaAiFigures", k));
  eq([figs(f1), f1.total, f1.lost], [[], 7, { nolink: 1, bad: 2, changed: 3, same: 1, pdfno: 0 }]);
  // 통째로 바꿈(같은 번호·다른 내용) → 그림 없음
  await sql`update exam_analysis.paper_questions set content = '가상 다른 문항 ' || seq where paper_id = ${pid}`;
  const f2 = ok200(await W("vw", "anaAiFigures", k));
  eq([figs(f2), f2.lost.changed], [[], 4]);
  // 되돌림(원래 내용) + 쪽 그림 없는 PDF 쪽(스캔 PDF 바로 분석의 쪽 위치 모양)
  for (const r of [r1, r2, r3]) await sql`update exam_analysis.paper_questions set no = ${r.no}, content = ${r.content} where id = ${r.id}`;
  const [p2] = await sql`select image_path from exam_analysis.ai_pages where run_id = ${id} and page_key = 'f1p2'`;
  const pdfPath = String(p2.image_path).replace(/\/page\/.*$/, "/src/1.pdf");
  await sql`update exam_analysis.ai_pages set image_path = ${pdfPath}, fixed_path = '' where run_id = ${id} and page_key = 'f1p2'`;
  // 서버가 믿은 실제 쪽 번호(원문 pdf_page)가 없는 PDF 쪽(옛 판 응답 — 쪽 번호 없음): 그 쪽 그림은 넣지 않고 개수로(검수 Rv273 높음 1)
  const fx = ok200(await W("vw", "anaAiFigures", k));
  eq([figs(fx), fx.lost, Object.keys(fx.urls), fx.pdf_no], [figs(f0).slice(0, 2), { nolink: 1, bad: 2, changed: 0, same: 0, pdfno: 2 }, ["f1p1"], {}]);
  // 쪽 열쇠(f1p2)의 숫자가 아니라 원문 pdf_page(실제 쪽) 를 쓴다
  await sql`update exam_analysis.ai_pages set transcript = transcript || '{"pdf_page": 5, "pdf_pages": 5}'::jsonb where run_id = ${id} and page_key = 'f1p2'`;
  const f3 = ok200(await W("vw", "anaAiFigures", k));
  // PDF 쪽 그림도 그대로 주고, 그 쪽은 PDF 원본 주소 + 실제 쪽 번호(pdf_no) — 화면이 pdf.js 로 그 쪽을 그려 자름
  eq([figs(f3), f3.lost, Object.keys(f3.urls), f3.pdf_no], [figs(f0), { nolink: 1, bad: 2, changed: 0, same: 0, pdfno: 0 }, ["f1p1", "f1p2"], { f1p2: 5 }]);
  ok(f3.urls.f1p2.includes("/src/1.pdf") && !f3.urls.f1p1.includes(".pdf"));
  // 오타 고침(칸 저장은 줄 번호 id 를 지킴): 1번 내용 한 글자 → 그대로 이어짐 · 번호까지 바뀌면 잇지 않음
  const typo = String(r1.content).replace("그래프", "그레프");
  ok(typo !== r1.content);
  await sql`update exam_analysis.paper_questions set content = ${typo} where id = ${r1.id}`;
  eq(figs(ok200(await W("vw", "anaAiFigures", k))), figs(f0));
  await sql`update exam_analysis.paper_questions set no = '5' where id = ${r1.id}`;
  const f5 = ok200(await W("vw", "anaAiFigures", k));
  eq([figs(f5), f5.lost.changed], [figs(f0).slice(1), 1]);
  await sql`update exam_analysis.paper_questions set no = ${r1.no} where id = ${r1.id}`;
  // 짧은 문항(20자 미만)은 한 글자 차이여도 오타로 보지 않음(검수 Rv273 낮음 — 짧으면 글자 두어 개로 다른 문항이 됨)
  await sql`update exam_analysis.paper_questions set content = ${String(r3.content) + "!"} where id = ${r3.id}`;
  const fs1 = ok200(await W("vw", "anaAiFigures", k));
  eq([figs(fs1).some((x) => x[0] === r3.id), fs1.lost.changed], [false, 1]);
  await sql`update exam_analysis.paper_questions set content = ${r3.content} where id = ${r3.id}`;
  // 통째 저장(anaSave — 줄을 새로 만들어 줄 번호가 바뀜): 지문이 같은 문항은 그대로, 오타 고친 1번은 확실하지 않아 잇지 않음
  const sv = ok200(await W("vw", "anaGet", k));
  ok200(await W("ed", "anaSave", { ...k, force: true, author: sv.paper.author, comment: `${sv.paper.comment} (다시 저장)`, memo: sv.paper.memo, questions: sv.questions }));
  const n2 = await rows();
  ok(n2[0].id !== r1.id && n2[0].content === typo);
  const f6 = ok200(await W("vw", "anaAiFigures", k));
  eq([figs(f6), f6.lost.changed], [[[n2[1].id, "f1p1", B], [n2[1].id, "f1p2", Cx], [n2[2].id, "f1p2", D]], 1]);
  // 옛 모양 q_map(번호만) → 그림 없이 old
  await sql`update exam_analysis.ai_runs set q_map = '[{"seq":1,"no":"1"}]'::jsonb where id = ${id}`;
  eq(ok200(await W("vw", "anaAiFigures", k)), { ok: true, run: true, old: true });
  // 서답형을 원문이 '1'로 적음(1번이 쪽 넘김 아닌 자리에 둘) → 어느 '1'도 잇지 않음(객관식 1번에 붙지 않음)
  const k2 = key("마루중", { semester: 2, period: "기말" });
  const m2 = META({ school: { text: "마루중" }, semester: { text: "2학기", value: 2 }, period: { text: "2학기 기말고사", value: "기말" } });
  const b = await toReview(k2, [{ meta: m2, qs: [q("1", fig(A)), q("2")] }, { qs: [q("1", fig(B))] }]);
  ok200(await W("ed", "anaAiConfirm", { run_id: b.id, draft_ver: b.g.run.draft_ver }));
  const f4 = ok200(await W("vw", "anaAiFigures", k2));
  eq([figs(f4), f4.total, f4.lost.nolink], [[], 2, 2]);
  // 저장 문항 번호가 겹침(1번 둘) → 그 번호 그림은 잇지 않음
  const k3 = key("라온중", { period: "기말" });
  const m3 = META({ school: { text: "라온중" }, period: { text: "1학기 기말고사", value: "기말" } });
  const c1 = await toReview(k3, [{ meta: m3, qs: [q("1", fig(A)), q("2", fig(B))] }]);
  const dq = (c1.g.run.draft.questions as J[]).map((x, i) => (i === 2 ? { ...x, no: "1" } : x));
  const dv = ok200(await W("ed", "anaAiDraft", { run_id: c1.id, draft_ver: c1.g.run.draft_ver, questions: dq, comment: "", author: "" })).draft_ver;
  ok200(await W("ed", "anaAiConfirm", { run_id: c1.id, draft_ver: dv }));
  const s1 = await sql`select id::int as id, no from exam_analysis.paper_questions where paper_id = (select paper_id from exam_analysis.ai_runs where id = ${c1.id}) order by seq`;
  eq(s1.map((x) => x.no), ["1", "2", "1"]);
  const f7 = ok200(await W("vw", "anaAiFigures", k3));
  eq([figs(f7), f7.total, f7.lost.nolink], [[[s1[1].id, "f1p1", B]], 2, 1]);
  // 같은 시험을 두 번 확정 → 나중 확정의 그림만
  const c2 = await toReview(k3, [{ meta: m3, qs: [q("1"), q("2", fig(D))] }], "ed", { dup_ok: true });
  const twin = (c2.g.run.draft.questions as J[]).map((x, i) => (i < 2 ? { ...x, content: `가상 쌍둥이 문항 ${i ? "나" : "가"} — 같은 지문을 읽고 답하는 문항` } : x)); // 1·2번 내용이 한 글자 차이
  const dv2 = ok200(await W("ed", "anaAiDraft", { run_id: c2.id, draft_ver: c2.g.run.draft_ver, questions: twin, comment: "", author: "" })).draft_ver;
  ok200(await W("ed", "anaAiConfirm", { run_id: c2.id, draft_ver: dv2 }));
  const s2 = await sql`select id::int as id from exam_analysis.paper_questions where paper_id = (select paper_id from exam_analysis.ai_runs where id = ${c2.id}) order by seq`;
  const f8 = ok200(await W("vw", "anaAiFigures", k3));
  eq([figs(f8), f8.total], [[[s2[1].id, "f1p1", D]], 1]);
  // 다른 작업공간의 확정 분석(같은 시험 번호를 가리켜도)은 보지 않음 — 더 나중 확정에 1번 그림을 넣은 줄을 다른 작업공간(그곳 가상 학교)으로 넣어 봄
  const [yc] = await sql`select id from org.centers where workspace_id = 'yonsei' order by id limit 1`;
  const [ys] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('yonsei', ${yc.id}, '가상별중', '중', 1) returning id`;
  await sql`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, paper_id, q_map, confirmed_at)
    select 'yonsei', ${ys.id}, school_year, subject, grade, semester, period, picked, 'confirmed', paper_id,
      jsonb_set(q_map, '{qs,0,figs}', ${sql.json([{ page: "f1p1", box: A }])}), now() + interval '1 hour' from exam_analysis.ai_runs where id = ${c2.id}`;
  eq(figs(ok200(await W("vw", "anaAiFigures", k3))), figs(f8));
  // 2번 줄 내용을 1번 문항 내용으로 바꿈(한 글자 차이라 오타처럼 보여도, 다른 확정 문항의 지문이면 잇지 않음)
  await sql`update exam_analysis.paper_questions set content = '가상 쌍둥이 문항 가 — 같은 지문을 읽고 답하는 문항' where id = ${s2[1].id}`;
  const f9 = ok200(await W("vw", "anaAiFigures", k3));
  eq([figs(f9), f9.lost.changed], [[], 1]);
}});

Deno.test({ name: "⑬ 스캔 PDF 쪽 번호(검수 Rv273 높음 1): AI 가 쪽을 건너뛰어도 그림은 실제 쪽에서 · 빠진 쪽을 검수 화면에 · 쪽 번호 없는 옛 응답은 멈추지 않고 그림만 뺌 · PDF 쪽 수 세기", ...opts, fn: async () => {
  const { pdfGaps, pdfNumbers, pdfPageCount } = await import("../../supabase/functions/api/lib/exam_ai_pdf.ts");
  const te = (x: string) => new TextEncoder().encode(x);
  const deflate = async (x: string) => new Uint8Array(await new Response(new Blob([te(x)]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  // 쪽 수: 쪽 나무 맨 위 /Count(가장 큰 값) · 목차(/Outlines)의 /Count 는 보지 않음 · 안에 사전이 겹쳐도 · 압축 객체 묶음(/ObjStm) 안도 · 없으면 null
  eq(await pdfPageCount(te("%PDF-1.4\n1 0 obj << /Type /Outlines /Count 50 >> endobj 2 0 obj << /Type /Pages /Kids [3 0 R] /Count 2 >> endobj 3 0 obj << /Type /Pages /Parent 2 0 R /Count 1 >> endobj")), 2);
  eq(await pdfPageCount(te("%PDF-1.4 2 0 obj << /Type /Pages /Resources << /Font << /F1 5 0 R >> >> /Count 4 /Kids [] >> endobj")), 4);
  const zs = await deflate("2 0 3 40 << /Type /Pages /Kids [] /Count 7 >> << /Type /Outlines /Count 90 >>");
  const head = te(`%PDF-1.5\n9 0 obj << /Type /ObjStm /N 2 /First 8 /Filter /FlateDecode /Length ${zs.length} >>stream\n`);
  eq(await pdfPageCount(new Uint8Array([...head, ...zs, ...te("\nendstream endobj")])), 7);
  eq(await pdfPageCount(te("%PDF-1.4 가상")), null);
  // 쪽 번호 판정
  const P = (...ids: (string | undefined)[]) => ids.map((page_id) => ({ transcript: page_id === undefined ? {} : { page_id } }));
  eq(pdfNumbers(P("f1p3", "f1p1"), 3).nums, [1, 3], "실제 쪽 번호 차례");
  eq([pdfNumbers(P("f1p1", undefined), 3).why, pdfNumbers(P("f1p1", "f1p1"), 3).why, pdfNumbers(P("f1p1", "f1p4"), 3).why, pdfNumbers(P("f1p1", "f1p4"), null).why],
    ["쪽 번호 없음", "쪽 번호 겹침", "PDF 쪽 수(3) 밖의 쪽 번호", ""]);
  eq(pdfGaps([{ file: 1, page: 1, pages: 4 }, { file: 1, page: 3, pages: 4 }, { file: 2, page: 1, pages: null }, { file: 2, page: 2, pages: null }, { file: 3, page: null, pages: 2 }]),
    [{ file: 1, missing: [2, 4], pages: 4, untrusted: false }, { file: 3, missing: [], pages: 2, untrusted: true }]);

  // 끝까지: 3쪽 PDF(쪽 나무 /Count 3) 에서 AI 가 2쪽을 건너뜀 → 쪽 줄은 f1p1·f1p3 · 3쪽의 2번 문항 그림은 PDF 3쪽에서 자름(전에는 받은 차례 2 → PDF 2쪽)
  const k = key("바다중", { period: "기말" }), m = META({ school: { text: "바다중" }, period: { text: "1학기 기말고사", value: "기말" } });
  const pdf3 = (pages: J[]) => te(`%PDF-1.4 << /Type /Pages /Kids [] /Count 3 >>\n${JSON.stringify({ pages })}`) as Uint8Array<ArrayBuffer>;
  const body = pdf3([{ meta: m, no: "1" }, { skip: true }, { no: "2", fig: [100, 100, 500, 500] }]);
  const s = ok200(await W("ed", "anaAiStart", { ...k, files: [{ kind: "pdf", size: body.length }], client_key: ck() }), "시작");
  await put(s.files[0].url, body);
  ok200(await W("ed", "anaAiUploaded", { run_id: s.run_id }), "올림");
  const g = await wait(s.run_id, ["review", "meta"]);
  eq([g.run.status, g.pages.map((p: J) => p.page_key)], ["review", ["f1p1", "f1p3"]], JSON.stringify(g.run));
  eq(g.pdf_gaps, [{ file: 1, missing: [2], pages: 3, untrusted: false }], "검수 화면: AI 가 읽지 않은 쪽");
  const rd = AI.calls.filter((c) => c.kind === "READ").at(-1)!.text;
  ok(rd.includes('"pdf_pages":3') && rd.includes("PDF 의 실제 쪽 번호"), "AI 에게 실제 쪽 번호·쪽 수를 줌");
  ok200(await W("ed", "anaAiConfirm", { run_id: s.run_id, draft_ver: g.run.draft_ver }));
  const f = ok200(await W("vw", "anaAiFigures", k));
  eq([f.figs.map((x: J) => [x.page, x.box]), f.pdf_no, f.lost.pdfno], [[["f1p3", [100, 100, 500, 500]]], { f1p3: 3 }, 0]);

  // 쪽 번호를 안 적은 응답(옛 판 지시문): 멈추지 않고 받은 차례 열쇠로 읽음 · 검수 화면에 '쪽 번호 확인 못 함' · 그 PDF 의 그림은 넣지 않고 개수로
  const k2 = key("바다중", { semester: 2, period: "기말" }), m2 = META({ school: { text: "바다중" }, semester: { text: "2학기", value: 2 }, period: { text: "2학기 기말고사", value: "기말" } });
  const body2 = pdf3([{ meta: m2, no: "1", pid: null }, { pid: null, skip: true }, { no: "2", pid: null, fig: [100, 100, 500, 500] }]);
  const s2 = ok200(await W("ed", "anaAiStart", { ...k2, files: [{ kind: "pdf", size: body2.length }], client_key: ck() }), "시작");
  await put(s2.files[0].url, body2);
  ok200(await W("ed", "anaAiUploaded", { run_id: s2.run_id }), "올림");
  const g2 = await wait(s2.run_id, ["review", "meta"]);
  eq([g2.run.status, g2.pages.map((p: J) => p.page_key), g2.pdf_gaps], ["review", ["f1p1", "f1p2"], [{ file: 1, missing: [], pages: 3, untrusted: true }]]);
  ok200(await W("ed", "anaAiConfirm", { run_id: s2.run_id, draft_ver: g2.run.draft_ver }));
  const f2 = ok200(await W("vw", "anaAiFigures", k2));
  eq([f2.figs, f2.pdf_no, f2.total, f2.lost.pdfno], [[], {}, 1, 1]);
}});

Deno.test({ name: "⑮ 원문이 근거(총괄 ㉮~㉲): 앱 문항 id(이어진 문항 합침)·③ 입력·결과 대조 · 배점 합계/미확인 · 원문 점검(선지 수·review·〔판독 확인〕) · 확정 전 확인(acks) · 원문 고침 이력·낡음 · 총평 낡음 · 덧붙인 지시문 · 확정 충돌(시험 번호) · 학교 작업공간 막기(ai_runs)", ...opts, fn: async () => {
  AI.calls.length = 0; AI.echo = true;
  try {
    const k = key("가람중", { semester: 2, period: "기말" }), m = META({ semester: { text: "2학기", value: 2 }, period: { text: "2학기 기말고사", value: "기말" } });
    const p1 = { meta: m, shared: [{ applies_to: "1~2", blocks: [{ type: "text", text: "가상 공통 지문" }] }], review: [{ number: "2", location: "선지", reason: "흐림" }],
      qs: [{ number: "1", points: "4", answer: "③", blocks: [{ type: "text", text: "가상 1번 글" }] }, { number: "2", points: "", blocks: [{ type: "choices", labels: ["㉮", "㉯"], items: ["가", "나", "다"] }] }] };
    const p2 = { shared: [{ applies_to: "7~8", blocks: [{ type: "text", text: "가상 모호한 공통 자료" }] }], qs: [{ number: "", continued: true, points: "", blocks: [{ type: "text", text: "가상 2번 이어짐" }] }, { number: "3", points: "5점", blocks: [{ type: "text", text: "〔판독 확인〕 가상 3번" }] }] };
    const { id, g } = await toReview(k, [p1, p2], "ed", { dup_ok: true });
    eq(g.run.status, "review", JSON.stringify(g.run.error));
    // ② 지시문 뒤 앱 덧붙임(원장님 지시문은 그대로) · ③ 입력 = 앱 문항(id·번호·배점·원문, 정답 뺌) + 공통 자료
    ok(AI.calls.filter((c) => c.kind === "READ").every((c) => c.text.includes("[앱 덧붙임]") && c.text.includes("detected_meta")), "② 에 시험 정보 칸 덧붙임");
    const an = JSON.parse(AI.calls.find((c) => c.kind === "ANALYZE")!.text.split("[입력]").pop()!) as J;
    eq(an.questions.map((q: J) => [q.id, q.number, q.points]), [["f1p1#1", "1", "4"], ["f1p1#2", "2", ""], ["f1p2#2", "3", "5점"]], "이어진 문항은 첫 조각 id 하나로");
    eq(an.questions[1].blocks.map((b: J) => [b.type, b.page]), [["choices", "f1p1"], ["text", "f1p2"]], "두 쪽 조각이 한 문항에(쪽 표시 남음)");
    ok(!JSON.stringify(an).includes("③\""), "정답(answer)은 ③ 에 보내지 않음");
    eq(an.shared.map((x: J) => x.applies_to), ["1~2"], "적용 문항을 못 찾은 공통 자료(7~8)는 붙이지 않음");
    // 검수 확인 거리
    const c = g.checks;
    eq(c.points, { n: 3, sum: 9, known: 2, missing: ["2"] }, "배점 합계 · 미확인은 100점으로 채우지 않음");
    eq(c.issues, { missing: [], dup: [], extra: [] });
    eq([c.stale, c.items], [false, 3]);
    ok(c.read.some((x: J) => x.number === "2" && x.reason.includes("선지 기호 2개와 항목 3개")), JSON.stringify(c.read));
    ok(c.read.some((x: J) => x.review && x.reason.includes("흐림")) && c.read.some((x: J) => x.review && x.reason.includes("〔판독 확인〕 1곳")), "AI 확인 요청 · 〔판독 확인〕");
    ok(c.read.some((x: J) => x.loose && x.page === "f1p2" && x.number === "공통 7~8"), "적용 문항이 목록에 없는 공통 자료는 선생님이 고르게");
    eq(c.todo.map((t: J) => kind(t.key)), ["unc", "review", "loose"], JSON.stringify(c.todo));
    eq(g.run.draft.ids, ["f1p1#1", "f1p1#2", "f1p2#2"], "초안 줄마다 AI 문항 id");
    eq(g.ai.info.map((x: J) => [x.id, x.category, x.uncertain.length > 0]), [["f1p1#1", "신경향", false], ["f1p1#2", "일반/교과", true], ["f1p2#2", "일반/교과", false]]);
    // 확인하지 않으면 확정 안 됨(남은 것을 돌려줌) · 하나만 확인해도 안 됨
    const n1 = ok200(await W("ed", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver, acks: [] }));
    eq([n1.need_ack, n1.todo.length, !!n1.paper_id], [true, 3, false]);
    const n2 = ok200(await W("ed", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver, acks: c.todo.map((t: J) => t.key).filter((k: string) => !k.startsWith("unc:")) }));
    eq(n2.todo.map((t: J) => t.key), ["unc:f1p1#2"]);
    // 초안 줄을 지우고 사람이 한 줄 더함 — ids 도 같이(메모는 id 로) → 줄 수가 원문과 다름이 확인 거리에
    const d = structuredClone(g.run.draft);
    d.questions.splice(0, 1); d.ids.splice(0, 1); d.questions.push({ ...d.questions[0], no: "4" }); d.ids.push("");
    const sv = ok200(await W("ed", "anaAiDraft", { run_id: id, draft_ver: g.run.draft_ver, ...d }));
    const g2 = ok200(await W("ed", "anaAiGet", { run_id: id }));
    eq(g2.run.draft.ids, ["f1p1#2", "f1p2#2", ""]);
    eq(g2.checks.todo.map((t: J) => kind(t.key)), ["unc", "review", "loose"], "총평은 확정 뒤라 '총평 낡음' 확인 거리는 없음");
    const bad = ok200(await W("ed", "anaAiDraft", { run_id: id, draft_ver: sv.draft_ver, ...d, ids: ["x"] }));
    eq((await sql`select draft->'ids' as ids from exam_analysis.ai_runs where id = ${id}`)[0].ids, null, "줄 수와 다른 ids 는 버림(저장은 됨)");
    ok200(await W("ed", "anaAiDraft", { run_id: id, draft_ver: bad.draft_ver, ...d }));
    // 원문 고침 → 이력 한 줄 · 분석이 낡음(확인 거리 stale)
    ok200(await W("ed", "anaAiPageEdit", { run_id: id, page_key: "f1p2", transcript: { ...p2, page_id: "f1p2", kind: "시험문항", qs: undefined, questions: p2.qs.map((q) => ({ ...q, points: "6" })) } }));
    ok200(await W("ed", "anaAiPageEdit", { run_id: id, page_key: "f1p2", transcript: null }));
    eq((await sql`select page_key, transcript is null as reset, edited_by from exam_analysis.ai_page_edits where run_id = ${id} order by id`).map((x) => [x.page_key, x.reset, x.edited_by]),
      [["f1p2", false, "xed@test.kr"], ["f1p2", true, "xed@test.kr"]], "고친 이력(0037)");
    const g3 = ok200(await W("ed", "anaAiGet", { run_id: id }));
    ok(g3.checks.stale && g3.checks.todo.some((t: J) => kind(t.key) === "stale"), "분석한 뒤 원문을 고침");
    // 확정 충돌: 시작 때 시험 번호와 지금 번호가 다르면(지워지고 다시 만들어짐 — 판은 우연히 같음) 판만 같아도 conflict(검수 Rv265 L-1)
    const [b0] = await sql`select base_paper_id from exam_analysis.ai_runs where id = ${id}`;
    await sql`update exam_analysis.ai_runs set base_paper_id = 987654 where id = ${id}`;
    const cf = ok200(await W("ed", "anaAiConfirm", { run_id: id, draft_ver: g3.run.draft_ver }));
    eq(cf.conflict, true, JSON.stringify(cf));
    await sql`update exam_analysis.ai_runs set base_paper_id = ${b0.base_paper_id} where id = ${id}`;
    const okc = ok200(await W("ed", "anaAiConfirm", { run_id: id, draft_ver: g3.run.draft_ver }));
    ok(okc.paper_id > 0, JSON.stringify(okc));
    const [qm] = await sql`select q_map from exam_analysis.ai_runs where id = ${id}`;
    eq([qm.q_map.v, qm.q_map.qs.map((q: J) => q.src ?? "")], [3, ["f1p1#2", "f1p2#2", ""]], "확정 q_map: 줄마다 원문 문항 id");
    // 설정 화면: ② 지시문에 앱 덧붙임 글이 보임
    const pr = ok200(await W("ad", "anaAiPrompts"));
    ok(pr.prompts.find((p: J) => p.key === "read").addon.includes("detected_meta") && pr.prompts.find((p: J) => p.key === "orient").addon === "");
    ok(["analyze_basic", "analyze_english", "summary"].every((k) => pr.prompts.find((p: J) => p.key === k).addon.includes("'~입니다' · '~합니다'")), "분석 · 총평 지시문에 말투 덧붙임이 보임");
    // 학교 작업공간 바꾸기: AI 분석만 있는 학교도 막음(검수 Rv265 L-4, 0037)
    const [sc] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${C.A}, '가상L4중', '중', 9) returning id::int as id`;
    await sql`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, client_key, created_by)
      values ('weiz', ${sc.id}, 2026, '수학', 2, 1, '중간', '{}'::jsonb, ${ck()}, 'ed@test.kr')`;
    await sql`update org.schools set workspace_id = 'yonsei' where id = ${sc.id}`.then(() => ok(false, "막혀야 함"), (e) => ok(String(e.message).includes("기록이 있는 학교"), e.message));
  } finally { AI.echo = false; }
}});

Deno.test({ name: "⑯ 방향을 못 정한 쪽은 선생님 확인(자동 회전 안 함) · 열람은 단계를 잡지 않음 · 30분 넘게 올리는 중이면 자동 취소 · 취소한 분석의 같은 client_key · 원장님 지시문 한 쪽 모양 PDF 응답", ...opts, fn: async () => {
  // 방향 null → rotate 에서 멈춤 → 선생님이 각도(0)를 고름 → 돌릴 쪽 없음 → 읽기
  const { id, g } = await toReview(key("나래중", { semester: 2, period: "기말" }), [{ meta: META({ school: { text: "나래중" }, semester: { text: "2학기", value: 2 }, period: { text: "기말고사", value: "기말" } }), rot: null }, {}], "ed", { dup_ok: true });
  eq([g.run.status, g.pages.map((p: J) => p.rotate_cw)], ["rotate", [null, 0]]);
  const s = ok200(await W("ed", "anaAiRotate", { run_id: id, step: "sign", rotations: { f1p1: 0, f1p2: 0 } }));
  eq(s.pages, []);
  ok200(await W("ed", "anaAiRotate", { run_id: id, step: "done" }));
  eq((await wait(id, ["review"])).run.status, "review");
  ok200(await W("ed", "anaAiCancel", { run_id: id }));
  // 열람(vw)의 진행 보기는 대기 단계를 잡지 않음(검수 Rv265 L-3)
  const id2 = await start("ed", key("나래중", { semester: 2, period: "중간" }), [{}], { dup_ok: true });
  AI.gate = new Promise(() => {}); // 잡히면 멈춰 보이게(잡히지 않아야 함)
  try {
    await sql`update exam_analysis.ai_runs set status = 'orienting' where id = ${id2}`;
    const [j] = await sql`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, result, created_by)
      values ('weiz', 'exam_analysis', 'exam_orient', ${sql.json({ run_id: id2 })}, 'queued', 1, '', ${sql.json({ plan: ["orient"], run_id: id2 })}, 'ed@test.kr') returning id::text as id`;
    await sql`update exam_analysis.ai_runs set job_id = ${j.id} where id = ${id2}`;
    const gv = ok200(await W("vw", "anaAiGet", { run_id: id2 }));
    eq(gv.job.status, "queued", "열람은 잡지 않음");
  } finally { AI.gate = null; }
  ok200(await W("ed", "anaAiCancel", { run_id: id2 }));
  // 취소한 분석과 같은 client_key 로 다시 시작 → 409 run_cancelled(화면이 새 열쇠로 다시)
  const kk = key("나래중", { semester: 1, period: "중간", grade: 3 }), ck1 = ck();
  const st = ok200(await W("ed", "anaAiStart", { ...kk, files: [{ kind: "pdf", size: PDF.length }], pages: [{ file: 1, width: 1000, height: 1400 }], client_key: ck1, dup_ok: true }));
  ok200(await W("ed", "anaAiCancel", { run_id: st.run_id }));
  code(await W("ed", "anaAiStart", { ...kk, files: [{ kind: "pdf", size: PDF.length }], pages: [{ file: 1, width: 1000, height: 1400 }], client_key: ck1, dup_ok: true }), 409, "run_cancelled");
  // 30분 넘게 올리는 중인 분석은 새 시작이 자동 취소(같은 열쇠를 계속 막지 않음 — 검수 Rv265 L-5)
  const st2 = ok200(await W("ed", "anaAiStart", { ...kk, files: [{ kind: "pdf", size: PDF.length }], pages: [{ file: 1, width: 1000, height: 1400 }], client_key: ck(), dup_ok: true }));
  await sql`update exam_analysis.ai_runs set updated_at = now() - interval '31 minutes' where id = ${st2.run_id}`;
  const st3 = ok200(await W("ed", "anaAiStart", { ...kk, files: [{ kind: "pdf", size: PDF.length }], pages: [{ file: 1, width: 1000, height: 1400 }], client_key: ck(), dup_ok: true }));
  const [old] = await sql`select status, error from exam_analysis.ai_runs where id = ${st2.run_id}`;
  eq(old.status, "cancelled"); ok(String(old.error).includes("30분"));
  ok200(await W("ed", "anaAiCancel", { run_id: st3.run_id }));
  // 스캔 PDF 응답이 쪽 객체 하나(원장님 지시문 그대로의 모양)여도 한 쪽으로 받음
  const { readPdfOf } = await import("../../supabase/functions/api/lib/exam_ai.ts");
  eq(readPdfOf({ page_id: "f1p1", kind: "시험문항", questions: [] }, 10).map((x) => x.page_kind), ["시험문항"]);
  eq(readPdfOf({ pages: [{ page_id: "f1p1" }, { page_id: "f1p2" }] }, 10).length, 2);
}});

Deno.test({ name: "⑭ 교착(검수 dialog159 의 DB 기록): 분석 취소(분석 줄 → 작업 줄)와 작업 단계 저장(작업 줄 → 분석 줄)이 겹쳐도 서로 기다리다 끊기지 않음 · 취소가 남고 멈춘 작업이 없음", ...opts, fn: async () => {
  // 두 접속을 겹친다: 단계 저장이 쪽 줄(ai_pages)에서 막혀 기다리는 동안 취소가 들어오게, 시험 접속(gate)이 쪽 줄을 쥐었다가 푼다.
  //   고치기 전: 단계 저장 = 작업 줄 잠금 → (쪽 줄 기다림) · 취소 = 분석 줄 잠금 → 작업 줄 기다림 → 쪽 줄이 풀리면 단계 저장이 분석 줄을 기다려 교착(40P01) →
  //   둘 중 하나가 되돌려짐(취소가 지면 선생님 화면에 '서버 오류', 단계가 지면 그 쪽 결과가 사라짐). 고친 뒤: 둘 다 분석 줄 → 작업 줄 차례라 취소는 단계 저장이 끝나기를 기다렸다가 취소한다
  const id = await start("ed", key("바다중", { semester: 2, period: "기말" }), [{}, {}], { dup_ok: true });
  const gate = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
  let release!: () => void, locked!: () => void, open!: () => void;
  const isLocked = new Promise<void>((r) => { locked = r; });
  const hold = gate.begin(async (tx) => {
    await tx`select id from exam_analysis.ai_pages where run_id = ${id} for update`;
    locked();
    await new Promise<void>((r) => { release = r; });
  });
  const waiting = async () => (await sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)[0].n as number;
  const until = async (n: number) => { for (let i = 0; i < 300 && (await waiting()) < n; i++) await sleep(50); return await waiting(); };
  let c: R | null = null;
  try {
    await isLocked;
    AI.gate = new Promise<void>((r) => { open = r; });
    ok200(await W("ed", "anaAiUploaded", { run_id: id }), "올림 = ① 단계 잡기(뒤에서 돎, 가짜 AI 는 문 앞에서 기다림)");
    open(); AI.gate = null;
    eq(await until(1), 1, "단계 저장이 쪽 줄에서 기다림");
    const cancel = W("ed", "anaAiCancel", { run_id: id });
    eq(await until(2), 2, "취소도 기다림(고치기 전 = 작업 줄 · 고친 뒤 = 분석 줄)");
    release();
    await hold;
    c = await cancel;
  } finally {
    release?.();
    await hold.catch(() => {});
    await gate.end();
  }
  eq(c!.status, 200, `취소가 교착으로 끊기지 않음(끊기면 선생님 화면에 서버 오류) ${JSON.stringify(c!.json)}`);
  for (let i = 0; i < 200 && (await waiting()) > 0; i++) await sleep(25);
  const ps = await sql`select status from exam_analysis.ai_pages where run_id = ${id} order by seq`;
  eq(ps.map((p) => p.status), ["oriented", "oriented"], "단계 저장도 교착으로 되돌려지지 않음(쪽 방향 결과가 남음)");
  const g = ok200(await W("ed", "anaAiGet", { run_id: id }));
  eq(g.run.status, "cancelled", "취소가 마지막");
  ok(!g.job || !["queued", "running"].includes(g.job.status), `멈춘 채 남은 작업 없음 ${JSON.stringify(g.job)}`);
  const open2 = await sql`select count(*)::int as n from core.jobs where area = 'exam_analysis' and (target->>'run_id')::bigint = ${id} and status in ('queued', 'running')`;
  eq(open2[0].n, 0, "이 분석의 작업이 모두 끝남");
}});

Deno.test("영어 총평 통계: 단원 없이 유형 · 출처, 하나도 적지 않은 칸은 뺌", async () => {
  const { englishStats } = await import("../../supabase/functions/api/lib/exam_ai.ts");
  const e = (x: Partial<Question>) => ({ no: "1", form: "객관식", source: "", qtype: "어법", unit: "", difficulty: "중", variant: "", content: "", note: "", ...x }) as Question;
  const st = englishStats([e({}), e({ qtype: "어휘" }), e({ difficulty: "상" }), e({})], ["상", "중", "하"]);
  eq(Object.keys(st).sort(), ["difficulty", "form", "qtype", "total"]);
  eq((st as unknown as { qtype: unknown }).qtype, [{ name: "어법", count: 3, ratio: 75 }, { name: "어휘", count: 1, ratio: 25 }]);
});

Deno.test({ name: "정리", ...opts, fn: async () => {
  await sql.end();
  await store.close();
  await hp.close();
}});
