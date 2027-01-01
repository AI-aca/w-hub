// 항목 150 서버 시험(덧붙임 — 총괄 결정 1~13 · 검수 Rv286): 시험지 사진·PDF 올려 분석의 0037 기능을 handler 로 끝까지.
//   Rv286 ① 분석 중 원문을 고치면 낡음(stale) ② 원문 점검 91건이어도 확인 거리에 'loose' 가 남음(화면 목록만 줄임) ③ 같은 쪽 원문 동시 저장 → 뒤 사람 conflict
//   ④ 확인 거리 열쇠에 개수·지문(내용이 바뀌면 다시 확인) ⑤ 분석 다시 하는 중에는 확정 409 job_running
//   · ③ 출력 한도(MAX_TOKENS) → 문항을 나눠 다시 부르고 합침 · ② 잘림은 읽기 실패와 다른 글 · ③ 응답 점검(허용 값 아님 → an_checks)
//   · 한글 변환 전용(mode hwpx): ①② 뒤 검수(원문) · 확정 막음 · anaAiHwpx 원문 · [분석·총평 이어 하기]로 ③ → 보통 검수(④ 는 확정 뒤)
//   · AI 대상 과목(기본값 · 설정 · 대상 아님 409 subject_off · 센터 제한 관리 403) · 단원 설명이 ③ 입력에 · 범위 단원 저장 · 범주(category) 확정·anaSave 유지
//   · 같은 학교 확인(school_ok) · 올리기 멈춤(서버 시각 up_stalled) · PDF 쪽 번호(pages[].no → f1p3) · 동시(race): anaAiSubjectsSave · anaUnitNoteSave.
//   자료는 모두 가상(가상 학교·가상 시험지 그림). 실제 AI·저장소는 부르지 않는다(가짜 AI = 이 파일 · fake_storage.ts).
//   rounds: 경합마다 1회 — 설정 줄 하나(on conflict)·단원 설명 줄 하나라 순서와 무관하게 결과 모양이 같다.
//   실행: bash tests/local/db_reset.sh && cd tests/server && deno test -A exam_ai_more_test.ts
import "../local/guard_first.ts";
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { race, same, watch } from "./race.ts";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { judgeMeta, mergeMeta, orderTerm, schoolCore } from "../../supabase/functions/api/lib/exam_ai_meta.ts";
import { testPort } from "../local/ports.mjs";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8090), STORE_PORT = testPort("WHUB_TEST_STORE_PORT", 8091);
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

// ---- 가짜 AI: 지시문 표지로 단계를, 쪽 그림 안의 가상 표지(JSON)로 쪽마다 답을 고른다 ----
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const AI = {
  calls: [] as { kind: string; n: number }[], inputs: [] as J[], gate: null as Promise<void> | null, gateKind: "",
  /** ③ 입력 문항이 이보다 많으면 출력 한도에서 잘림(MAX_TOKENS) */ cutOver: 0,
  /** ③ 난이도를 허용 값이 아닌 것으로 */ badDiff: false,
  /** ③ 내용을 LaTeX 로 */ tex: false,
  /** ③ 부름마다 함께 보낸 그림 수와 그림 설명 글 */ figs: [] as { n: number; text: string }[],
};
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = u instanceof Request ? u.url : String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
  const req = JSON.parse(String(init?.body)), parts = req.contents[0].parts as J[];
  const text = parts.map((p) => p.text ?? "").join("");
  let spec: J = {};
  if (parts[0].inline_data) { const raw = new TextDecoder().decode(Uint8Array.from(atob(parts[0].inline_data.data), (c) => c.charCodeAt(0))); spec = JSON.parse(raw.slice(3)); }
  const kind = text.match(/<<(ORIENT|READ|ANALYZE|SUMMARY)>>/)?.[1] ?? "?";
  const t0 = String(parts[0].text ?? ""), inp = kind === "ANALYZE" ? JSON.parse(t0.slice(t0.lastIndexOf("[입력]") + 4)) as J : null; // 첫 부분 = 지시문 + 입력(그 뒤는 그림)
  AI.calls.push({ kind, n: inp?.questions?.length ?? 0 });
  if (inp) { AI.inputs.push(inp); AI.figs.push({ n: parts.filter((p) => p.inline_data).length, text: parts.slice(1).map((p) => p.text ?? "").join("") }); }
  if (AI.gate && (!AI.gateKind || AI.gateKind === kind)) await AI.gate;
  const res = (o: unknown, finishReason = "STOP") => new Response(JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ text: typeof o === "string" ? o : JSON.stringify(o) }] } }] }), { headers: { "content-type": "application/json" } });
  if (kind === "ORIENT") return res({ page_id: spec.page, rotate_cw: 0 });
  if (kind === "READ") {
    if (spec.cut) return res('{"page_id":"' + spec.page + '","kind":"시험문항","questions":[{"number":"1","blocks":[{"type":"te', "MAX_TOKENS");
    return res({ page_id: spec.page, kind: "시험문항", exam_title: "가상 시험", questions: spec.qs ?? [{ number: "1", blocks: [{ type: "text", text: "가상 문항 글" }] }],
      ...(spec.shared ? { shared: spec.shared } : {}), ...(spec.review ? { review: spec.review } : {}), detected_meta: spec.meta ?? null });
  }
  if (kind === "ANALYZE") {
    if (AI.cutOver && inp!.questions.length > AI.cutOver) return res('{"questions":[{"id":"', "MAX_TOKENS");
    return res({ subject_check: "match", cover_scope_text: "가상 범위 글", scope_units: ["[중2] 일차함수 (22개정)"],
      questions: (inp!.questions as J[]).map((q) => ({ id: q.id, number: q.number, question_format: "객관식", content: AI.tex ? "$x^{2}-4x+3=0$ 의 두 근 $\\frac{1}{2}$" : `가상 분석 ${q.number}`, unit: "[중2] 일차함수 (22개정)",
        difficulty: AI.badDiff ? "아주어려움" : "중", difficulty_reason: "가상", category: "융합", note: "", uncertain: false })) });
  }
  if (kind === "SUMMARY") return res("가상 총평입니다.");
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
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: R, m = "") => { eq(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
const code = (r: R, status: number, c: string, m = "") => eq([r.status, r.json.code], [status, c], `${m} ${JSON.stringify(r.json)}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kind = (k: string) => k.split(":")[0];
const key = (school: string, o: J = {}) => ({ school_id: SC[school], school_year: 2026, subject: "수학", grade: 2, semester: 1, period: "중간", ...o });
const META = (o: J = {}) => ({ school: { text: "가람 중학교" }, year: { text: "2026학년도", value: 2026 }, grade: { text: "2학년", value: 2 }, semester: { text: "1학기", value: 1 },
  period: { text: "1학기 중간고사", value: "중간" }, subject: { text: "수학", value: "수학" }, ...o });
const img = (spec: J): Uint8Array<ArrayBuffer> => new Uint8Array([0xff, 0xd8, 0xff, ...new TextEncoder().encode(JSON.stringify(spec))]);
async function put(url: string, bytes: Uint8Array<ArrayBuffer>) { const r = await real(url, { method: "PUT", body: bytes }); eq(r.status, 200, await r.text()); }
let ckN = 0;
const ck = () => `ck-more-${Date.now()}-${++ckN}`;
const PDF = new TextEncoder().encode("%PDF-1.4 가상 시험지");

/** 시작 + 올리기(PDF 원본 하나 + 쪽 그림 — 브라우저가 PDF 를 쪽 그림으로 만든 모양). specs[i].no = PDF 안 쪽 번호 */
async function start(u: string, k: J, specs: J[], o: J = {}): Promise<number> {
  const r = ok200(await W(u, "anaAiStart", { ...k, files: [{ kind: "pdf", size: PDF.length }], client_key: ck(),
    pages: specs.map((s) => ({ file: 1, width: 1000, height: 1400, ...(s.no ? { no: s.no } : {}) })), ...o }), "시작");
  await put(r.files[0].url, PDF);
  for (const [i, p] of (r.pages as J[]).entries()) { await put(p.thumb_url, img({ ...specs[i], page: p.page_key })); await put(p.image_url, img({ ...specs[i], page: p.page_key })); }
  ok200(await W(u, "anaAiUploaded", { run_id: r.run_id }), "올림");
  return r.run_id;
}
async function wait(id: number, want: string[]): Promise<J> {
  for (let i = 0; i < 400; i++) {
    const g = ok200(await W("ed", "anaAiGet", { run_id: id, with_text: true }));
    const busy = g.job && ["queued", "running"].includes(g.job.status);
    if (!busy && (want.includes(g.run.status) || g.job?.status === "failed")) return g;
    await sleep(25);
  }
  throw new Error(`분석 ${id} 이(가) ${want} 에 닿지 않음`);
}
const qs = (n: number, from = 1) => Array.from({ length: n }, (_, i) => ({ number: String(from + i), points: "4", blocks: [{ type: "text", text: `가상 문항 ${from + i}` }] }));
const cancel = async (id: number) => { await W("ed", "anaAiCancel", { run_id: id }); };

Deno.test({ name: "판정 규칙(순수): 1차·2차 지필 · 시·도 이름 떼기(한쪽만 · 학교 종류만 남으면 안 뗌)", ...opts, fn: () => {
  eq([orderTerm("1차 지필평가"), orderTerm("2차 지필"), orderTerm("1차·2차"), orderTerm("3차 지필"), orderTerm("중간고사")], ["중간", "기말", null, null, null]);
  eq([orderTerm("1·2차 지필"), orderTerm("1,2차"), orderTerm("1~2차 지필평가")], [null, null, null], "묶어 적은 1·2차는 둘 다(검수 Rv286 2차 5)");
  eq([schoolCore("인천가람중학교"), schoolCore("서울특별시 가람중"), schoolCore("가람중학교"), schoolCore("경기중")], ["가람중", "가람중", "가람중", "경기중"]);
  eq([schoolCore("서울여자고등학교"), schoolCore("부산여고"), schoolCore("대구남중")], ["서울여자고", "부산여고", "대구남중"], "뗀 뒤 학교 종류뿐이면 안 뗌");
  // 검수 Rv286 2차 꼭 1: 고른 학교 '부산여자고', 시험지 '서울여자고등학교'(명부에 없음) → 같은 학교로 보지 않음
  const cur = (name: string) => ({ school_id: 1, school: name, year: 2026, grade: 2, semester: 1, period: "중간", subject: "수학", center_id: 1 });
  const j = (sheet: string, roster: string[], pick = 0) => judgeMeta(mergeMeta([{ page_key: "f1p1", meta: { school: { text: sheet } } }]), cur(roster[pick]), roster.map((n, i) => ({ id: i + 1, name: n, center_id: 1 })), ["수학"]).fields.school;
  eq([j("서울여자고등학교", ["부산여자고"]).state, j("서울여자고등학교", ["부산여자고"]).reason], ["mismatch", "not_in_roster"]);
  eq([j("인천 가람중학교", ["가람중"]).state, j("가람중학교", ["인천가람중"]).state], ["match", "match"], "한쪽만 떼면 같음(시험지만 · 명부만)");
  eq(j("서울가람중", ["부산가람중"]).state, "mismatch", "양쪽을 다 떼지 않음");
  // 쪽마다 다르게 읽힌 칸(실제 기출 시험으로 돌려 본 일): 쪽 셋은 '가람중학교', 한 쪽은 꼬리말을 '가랑중학교'로 잘못 읽음
  const pg = (names: string[]) => mergeMeta(names.map((n, i) => ({ page_key: `f1p${i + 1}`, meta: { school: { text: n } } })));
  const roster = (ns: string[]) => ns.map((n, i) => ({ id: i + 1, name: n, center_id: 1 }));
  const m3 = pg(["가람중학교", "가랑중학교", "가람중학교", "가람중학교"]);
  eq([m3.school.conflict, m3.school.value, m3.school.top, m3.school.vals], [true, null, "가람중", ["가람중", "가랑중"]]);
  // 고른 학교가 읽은 값 어느 것과도 다르면 멈춤(전에는 '쪽마다 다름'으로 경고 없이 지나감) — 가장 많은 쪽의 값으로 판정
  const a = judgeMeta(m3, cur("나래중"), roster(["나래중"]), ["수학"]);
  eq([a.fields.school.state, a.fields.school.reason, a.fields.school.sheet, a.mismatch, a.blocked], ["mismatch", "not_in_roster", "가람중", true, true]);
  ok(a.fields.school.note?.includes("가장 많은 쪽의 값"), a.fields.school.note);
  const b = judgeMeta(m3, cur("나래중"), roster(["나래중", "가람중"]), ["수학"]);
  eq([b.fields.school.state, b.fields.school.sheet_id, b.blocked], ["mismatch", 2, false], "명부에 있으면 [시험지 정보로 바꾸기]");
  const ok1 = judgeMeta(m3, cur("나래중"), roster(["나래중"]), ["수학"], "가람중");
  eq([ok1.fields.school.state, ok1.mismatch], ["conflict", false], "선생님이 같은 학교라고 확인한 값(top)이 있으면 멈추지 않음(쪽마다 다름은 검수에서 확인)");
  eq(ok1.fields.school.ok_by_teacher, true, "검수 Rv304 낮음 2: 선생님 확인 표시가 남음");
  // 검수 Rv304 중간 1: 소수 쪽만 고른 값과 같으면 통과가 아님 — 가장 많은 쪽의 값(top)으로 판정(시험지 정보 최우선)
  const c = judgeMeta(m3, cur("가랑중"), roster(["가랑중"]), ["수학"]);
  eq([c.fields.school.state, c.fields.school.sheet, c.mismatch], ["mismatch", "가람중", true]);
  const per = (ps: string[]) => mergeMeta(ps.map((v, i) => ({ page_key: `f1p${i + 1}`, meta: { period: { value: v } } })));
  const p31 = judgeMeta(per(["기말", "기말", "중간", "기말"]), cur("가람중"), roster(["가람중"]), ["수학"]);
  eq([p31.fields.period.state, p31.fields.period.sheet, p31.mismatch, p31.blocked], ["mismatch", "기말", true, false], "기말 셋·중간 하나, 고른 값 중간 → 멈춤");
  const p13 = judgeMeta(per(["중간", "중간", "기말", "중간"]), cur("가람중"), roster(["가람중"]), ["수학"]);
  eq([p13.fields.period.state, p13.mismatch, p13.unknown.includes("period")], ["conflict", false, true], "다수 값이 고른 값과 같으면 멈추지 않음(쪽마다 다름은 검수에서)");
  // 같은 수로 갈리면 하나가 고른 값과 같아도 어느 값인지 정할 수 없음 → 멈추고 고쳐 다시 비교(split)
  const p11 = judgeMeta(per(["중간", "기말"]), cur("가람중"), roster(["가람중"]), ["수학"]);
  eq([p11.fields.period.state, p11.fields.period.reason, p11.blocked], ["mismatch", "split", true]);
  // 검수 Rv304 낮음 1: 가장 많은 값이 '판단할 수 없음'(과목 목록에 없음)이면 막지 않고 쪽마다 다름
  const sj = judgeMeta(mergeMeta(["기하", "기하", "국어"].map((v, i) => ({ page_key: `f1p${i + 1}`, meta: { subject: { value: v } } }))), cur("가람중"), roster(["가람중"]), ["수학", "국어"]);
  eq([sj.fields.subject.state, sj.blocked], ["conflict", false]);
  // 같은 수로 갈리고 둘 다 다르면 어느 값인지 정할 수 없음 → 바꾸기 막음(split)
  const d = judgeMeta(pg(["가람중학교", "가랑중학교"]), cur("나래중"), roster(["나래중", "가람중"]), ["수학"]);
  eq([d.fields.school.state, d.fields.school.reason, d.fields.school.sheet, d.mismatch, d.blocked], ["mismatch", "split", null, true, true]);
  // 숫자 칸도 같은 규칙(학년 2·3 으로 갈림, 고른 학년 1)
  const g = judgeMeta(mergeMeta([{ page_key: "f1p1", meta: { grade: { value: 2 } } }, { page_key: "f1p2", meta: { grade: { value: 3 } } }, { page_key: "f1p3", meta: { grade: { value: 3 } } }]),
    { ...cur("가람중"), grade: 1 }, roster(["가람중"]), ["수학"]);
  eq([g.fields.grade.state, g.fields.grade.sheet, g.blocked], ["mismatch", 3, false]);
}});

Deno.test({ name: "준비: 계정·과목(수학·국어)·학교·선택 목록·AI 키·지시문", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const cs = await sql`select id::int as id from org.centers where workspace_id = 'weiz' and kind = 'current' and active order by sort, id limit 2`;
  C.A = cs[0].id; C.B = cs[1].id;
  await sql`update core.workspace_areas set ready = true where area = 'analysis'`;
  const m = (role: string, cids: number[] | null = null) => [{ workspace_id: "weiz", area: "analysis", role, center_ids: cids }];
  for (const [u, ms] of [["vw", m("viewer")], ["ed", m("editor")], ["ed2", m("editor")], ["ad", m("admin")], ["cad", m("admin", [C.A])]] as [string, J[]][]) {
    await login(`y${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `y${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`y${u}@test.kr`);
  }
  for (const n of ["수학", "국어"]) await sql`insert into exam_analysis.subjects (workspace_id, center_id, name, layout, sort) values ('weiz', ${C.A}, ${n}, 'basic', 1)`;
  for (const n of ["가람중", "나래중", "라온중", "마루중", "바다중", "사랑중", "아라중", "자람중"]) {
    const [s] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${C.A}, ${n}, '중', 1) returning id::int as id`;
    SC[n] = s.id;
  }
  const codes: [string, string[]][] = [["form", ["객관식", "서답형"]], ["difficulty", ["하", "중", "상", "특상"]], ["unit", ["[중2] 일차함수 (22개정)", "[중2] 확률 (22개정)"]]];
  for (const [k, names] of codes) for (const [i, n] of names.entries()) await sql`insert into exam_analysis.codes (workspace_id, kind, subject, level, name, sort) values ('weiz', ${k}, '수학', '중', ${n}, ${i})`;
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  for (const [k, c] of [["common", "공통 지시문"], ["orient", "<<ORIENT>>"], ["read", "<<READ>>"], ["analyze_basic", "<<ANALYZE>>"], ["analyze_english", "<<ANALYZE>>"], ["summary", "<<SUMMARY>>"]]) {
    ok200(await W("owner", "anaAiPromptSave", { key: k, content: c, base: 0 }));
  }
}});

Deno.test({ name: "AI 대상 과목(결정 11): 기본값(이 작업공간 수학·과학) · 국어는 409 subject_off(까닭) · 설정 · 기본값으로 · 센터 제한 관리 403 · 동시 저장", ...opts, fn: async () => {
  const r0 = ok200(await W("vw", "anaAiReady"));
  eq([r0.subjects, r0.set, r0.base, r0.basic, r0.hwpx], [["수학", "과학"], false, ["수학", "과학"], null, null]);
  const c = ok200(await W("ed", "anaAiCheck", key("가람중", { subject: "국어" })));
  eq(c.block.code, "subject_off");
  ok(c.block.msg.includes("'국어'"), c.block.msg);
  code(await W("ed", "anaAiStart", { ...key("가람중", { subject: "국어" }), files: [{ kind: "jpg", size: 10 }], pages: [{ file: 1 }], client_key: ck() }), 409, "subject_off");
  code(await W("cad", "anaAiSubjectsSave", { subjects: ["국어"] }), 403, "forbidden");
  code(await W("ed", "anaAiSubjectsSave", { subjects: ["국어"] }), 403, "forbidden");
  const s1 = ok200(await W("ad", "anaAiSubjectsSave", { subjects: ["수학", "국어"] }));
  eq([s1.subjects, s1.set], [["수학", "국어"], true]);
  eq(ok200(await W("ed", "anaAiCheck", key("가람중", { subject: "국어" }))).block, null);
  await race(["anaAiSubjectsSave"], { calls: same(2, (_s, i) => W("ad", "anaAiSubjectsSave", { subjects: i ? ["수학"] : ["수학", "과학"] })), ok: 2,
    check: async () => { eq((await sql`select count(*)::int as n from exam_analysis.ai_settings where workspace_id = 'weiz'`)[0].n, 1, "설정 줄 하나"); } });
  // 과목 하나만 켜고 끄기: 두 분이 다른 과목을 같이 눌러도 둘 다 남음 · 마지막 하나는 못 끔
  ok200(await W("ad", "anaAiSubjectsSave", { subjects: ["수학"] }));
  await race(["anaAiSubjectsSave"], { calls: same(2, (_s, i) => W("ad", "anaAiSubjectsSave", { subject: i ? "국어" : "영어", on: true, all: ["수학", "과학", "국어", "영어"] })), ok: 2,
    check: async () => { eq([...ok200(await W("ad", "anaAiReady")).subjects].sort(), ["국어", "수학", "영어"]); } });
  for (const x of ["국어", "영어"]) ok200(await W("ad", "anaAiSubjectsSave", { subject: x, on: false }));
  eq((await W("ad", "anaAiSubjectsSave", { subject: "수학", on: false })).status, 400, "하나도 안 남게는 못 끔");
  eq((await W("ad", "anaAiSubjectsSave", { subject: "수학" })).status, 400);
  const s2 = ok200(await W("ad", "anaAiSubjectsSave", { reset: true }));
  eq([s2.subjects, s2.set], [["수학", "과학"], false]);
}});

Deno.test({ name: "단원 설명(프롬프트 63줄): 저장·보기·지우기 · ③ 입력에 {name, description}(없으면 빈 글) · 목록에 없는 단원 404 · 동시 저장", ...opts, fn: async () => {
  code(await W("cad", "anaUnitNoteSave", { subject: "수학", level: "중", name: "[중2] 일차함수 (22개정)", note: "x" }), 403, "forbidden");
  code(await W("ad", "anaUnitNoteSave", { subject: "수학", level: "중", name: "없는 단원", note: "x" }), 404, "not_found");
  ok200(await W("ad", "anaUnitNoteSave", { subject: "수학", level: "중", name: "[중2] 일차함수 (22개정)", note: "가상 설명: 기울기·절편" }));
  eq(ok200(await W("vw", "anaUnitNotes", { subject: "수학", level: "중" })).notes, { "[중2] 일차함수 (22개정)": "가상 설명: 기울기·절편" });
  await race(["anaUnitNoteSave"], { calls: same(2, (_s, i) => W("ad", "anaUnitNoteSave", { subject: "수학", level: "중", name: "[중2] 확률 (22개정)", note: `가상 ${i}` })), ok: 2,
    check: async () => { eq((await sql`select count(*)::int as n from exam_analysis.unit_notes where name = '[중2] 확률 (22개정)'`)[0].n, 1); } });
  // 고치기 전에 본 글(from)이 지금 글과 다르면 쓰지 않고 지금 글을 준다(틀279)
  const put = (who: string, note: string, from?: string) => W(who, "anaUnitNoteSave", { subject: "수학", level: "중", name: "[중2] 확률 (22개정)", note, ...(from === undefined ? {} : { from }) });
  const now = async () => (await sql`select note from exam_analysis.unit_notes where name = '[중2] 확률 (22개정)'`)[0]?.note;
  ok200(await put("ad", "앞 글"));
  const late = ok200(await put("ad", "늦은 글", ""));
  eq([late.conflict, late.note, await now()], [true, "앞 글", "앞 글"], "그사이 바뀐 글은 덮지 않음");
  eq([ok200(await put("ad", "", "옛 글")).conflict, await now()], [true, "앞 글"], "그사이 바뀐 글은 지우지도 않음");
  eq([ok200(await put("ad", "앞 글", "옛 글")).conflict, await now()], [undefined, "앞 글"], "이미 같은 글이면 저장된 것");
  eq([ok200(await put("ad", "둘째 글", "앞 글")).conflict, await now()], [undefined, "둘째 글"], "본 글 그대로면 저장");
  eq([ok200(await put("ad", "", "둘째 글")).conflict, await now()], [undefined, undefined], "본 글 그대로면 지움");
  for (const [from, what] of [["", "없던 글"], ["처음", "있던 글"]]) { // 두 분이 같은 글을 보고 같이 저장: 하나만 들어가고 다른 분은 알림을 받는다
    ok200(await put("ad", from));
    const two = (await Promise.all([put("ad", `${what} 가`, from), put("ad", `${what} 나`, from)])).map((r) => ok200(r));
    eq(two.filter((r) => r.conflict).length, 1, what);
    eq([two[0].note, two[1].note], [await now(), await now()], `${what}: 둘 다 남은 글을 받음`);
  }
  ok200(await W("ad", "anaUnitNoteSave", { subject: "수학", level: "중", name: "[중2] 확률 (22개정)", note: "" }));
  eq(Object.keys(ok200(await W("vw", "anaUnitNotes", { subject: "수학", level: "중" })).notes), ["[중2] 일차함수 (22개정)"], "빈 설명 = 지움");
  AI.inputs.length = 0;
  const id = await start("ed", key("가람중"), [{ meta: META(), qs: qs(2) }]);
  const g = await wait(id, ["review"]);
  eq(AI.inputs[0].units, [{ name: "[중2] 일차함수 (22개정)", description: "가상 설명: 기울기·절편" }, { name: "[중2] 확률 (22개정)", description: "" }]);
  ok(String(AI.inputs[0].exam?.curriculum ?? "").includes("개정"), JSON.stringify(AI.inputs[0].exam));
  eq([g.checks.scope_units, g.checks.cover_scope_text], [["[중2] 일차함수 (22개정)"], "가상 범위 글"], "③ 이 본 범위 단원 저장");
  eq(g.run.draft.cats, ["융합", "융합"], "범주는 초안 줄마다");
  // 범주 → 확정 때 paper_questions.category · anaSave 로 같은 내용을 다시 저장해도 범주 유지
  const acks = g.checks.todo.map((t: J) => t.key);
  const okc = ok200(await W("ed", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver, acks }));
  ok(okc.paper_id > 0, JSON.stringify(okc));
  eq((await sql`select category from exam_analysis.paper_questions where paper_id = ${okc.paper_id} order by seq`).map((x) => x.category), ["융합", "융합"]);
}});

Deno.test({ name: "출력 한도(결정 5): ③ 잘리면 문항을 나눠 다시 부르고 합침 · ② 잘림은 읽기 실패와 다른 글 · ③ 응답 점검(허용 값 아님)", ...opts, fn: async () => {
  AI.calls.length = 0; AI.cutOver = 3;
  const id = await start("ed", key("나래중"), [{ meta: META({ school: { text: "나래중학교" } }), qs: qs(8) }]);
  const g = await wait(id, ["review"]);
  AI.cutOver = 0;
  eq(g.run.draft.questions.map((q: J) => q.no), ["1", "2", "3", "4", "5", "6", "7", "8"], "나눠 부른 결과를 차례대로 합침");
  eq(AI.calls.filter((c) => c.kind === "ANALYZE").map((c) => c.n), [8, 4, 2, 2, 4, 2, 2], "8 → 4·4 → 2·2·2·2");
  eq(g.checks.issues, { missing: [], dup: [], extra: [] });
  await cancel(id);
  // ② 한 쪽이 잘림 → 그 쪽만 실패, 글은 '출력 한도' (읽기 실패와 다름)
  const id2 = await start("ed", key("라온중"), [{ meta: META({ school: { text: "라온중학교" } }) }, { cut: true }]);
  const g2 = await wait(id2, ["reading", "meta", "analyzing", "review"]);
  const bad = g2.pages.find((p: J) => p.page_key === "f1p2");
  ok(bad.status === "failed" && bad.error.includes("출력 한도"), JSON.stringify(bad));
  ok(String(g2.run.error || g2.job?.error || "").includes("출력 한도"), JSON.stringify([g2.run.error, g2.job]));
  await cancel(id2);
  // ③ 허용 값이 아닌 난이도 → 비우고 an_checks 로 알림 · 확인 거리 'an'
  AI.badDiff = true;
  const id3 = await start("ed", key("마루중"), [{ meta: META({ school: { text: "마루중학교" } }), qs: qs(2) }]);
  const g3 = await wait(id3, ["review"]);
  AI.badDiff = false;
  eq(g3.run.draft.questions.map((q: J) => q.difficulty), ["아주어려움", "아주어려움"], "값은 남겨 검수 표가 빨간 칸(목록 밖)으로 보임 — 확정은 목록에서 고른 뒤");
  ok(g3.checks.an_checks.length === 2 && g3.checks.an_checks[0].reason.includes("아주어려움"), JSON.stringify(g3.checks.an_checks));
  ok(g3.checks.todo.some((t: J) => kind(t.key) === "an"), JSON.stringify(g3.checks.todo));
  await cancel(id3);
}});

Deno.test({ name: "Rv286 ①⑤: 분석 중에 원문을 고치면 낡음(stale) · 분석 다시 하는 중 확정 409", ...opts, fn: async () => {
  let open = () => {};
  AI.calls.length = 0;
  AI.gate = new Promise<void>((r) => { open = r; }); AI.gateKind = "ANALYZE";
  const id = await start("ed", key("바다중"), [{ meta: META({ school: { text: "바다중학교" } }), qs: qs(2) }]);
  // ③ 이 AI 를 기다리는 동안 원문을 고침(분석 상태)
  let g: J = {};
  for (let i = 0; i < 200; i++) { g = ok200(await W("ed", "anaAiGet", { run_id: id, with_text: true })); if (AI.calls.some((c) => c.kind === "ANALYZE") && g.run.status === "analyzing") break; await sleep(25); }
  const p = g.pages[0];
  ok200(await W("ed", "anaAiPageEdit", { run_id: id, page_key: p.page_key, base: p.ea ?? "", transcript: { ...p.transcript, note: "분석 중에 고침" } }));
  open(); AI.gate = null; AI.gateKind = "";
  const g2 = await wait(id, ["review"]);
  ok(g2.checks.stale, "분석 중에 고친 원문 → 낡음");
  ok(g2.checks.todo.some((t: J) => kind(t.key) === "stale"), JSON.stringify(g2.checks.todo));
  // 비고 칸이 있던 화면이 보낸 초안: 비고는 세부 내용 아래 '[메모]' 줄로 붙음(12-29). 0054 전에 저장된 초안(비고가 따로 있음)은 분석 다시 뒤에도 사람이 쓴 비고를 잃지 않음
  const mine = g2.run.draft.questions.map((q: J, i: number) => (i === 0 ? { ...q, note: "가상 사람 비고" } : q));
  const dv = ok200(await W("ed", "anaAiDraft", { run_id: id, draft_ver: g2.run.draft_ver, questions: mine, ids: g2.run.draft.ids, cats: g2.run.draft.cats, comment: "", author: "" })).draft_ver;
  g2.run.draft_ver = dv;
  const dq = ok200(await W("ed", "anaAiGet", { run_id: id })).run.draft.questions[0];
  eq([dq.content, dq.note], [`${mine[0].content}\n[메모] 가상 사람 비고`, ""], "초안의 비고는 세부 내용으로");
  await sql`update exam_analysis.ai_runs set draft = jsonb_set(draft, '{questions,0}', ${sql.json(mine[0])}) where id = ${id}`; // 옛 초안 모양
  // ⑤ 분석 다시 하는 동안 확정 막음(④ 총평은 확정 뒤라 검수 중 [총평 다시]는 409)
  code(await W("ed", "anaAiRedo", { run_id: id, what: "summary" }), 409, "bad_state");
  AI.gate = new Promise<void>((r) => { open = r; }); AI.gateKind = "ANALYZE";
  ok200(await W("ed", "anaAiRedo", { run_id: id, what: "analyze" }));
  const cf = await W("ed", "anaAiConfirm", { run_id: id, draft_ver: g2.run.draft_ver, acks: g2.checks.todo.map((t: J) => t.key) });
  code(cf, 409, "bad_state"); // 분석 다시 = 상태 analyzing(검수가 아님)
  open(); AI.gate = null; AI.gateKind = "";
  const g3 = await wait(id, ["review"]);
  ok(g3.run.draft.questions[0].content.endsWith("\n[메모] 가상 사람 비고") && g3.run.draft.questions[0].note === "", `분석 다시: 옛 초안에 사람이 쓴 비고는 세부 내용 뒤에: ${JSON.stringify(g3.run.draft.questions[0])}`);
  await cancel(id);
}});

Deno.test({ name: "AI 확정: 다른 줄에 같은 메모 · 일부만 같은 메모가 있어도 없어질 메모는 묻고 저장하지 않음(엑셀 · 가져오기 · 통째 저장은 question_note_test)", ...opts, fn: async () => {
  const kk = key("바다중", { semester: 2 }), M = "\n[메모] ";
  const old = [{ no: "1", content: `옛 하나${M}오류` }, { no: "2", content: `옛 둘${M}다시 보기` }];
  ok200(await W("ed", "anaSave", { ...kk, base: 0, author: "", comment: "", memo: "", questions: old }));
  const id = await start("ed", kk, [{ meta: META({ school: { text: "바다중학교" }, semester: { text: "2학기", value: 2 }, period: { text: "2학기 중간고사", value: "중간" } }), qs: qs(3) }], { dup_ok: true });
  const g = await wait(id, ["review"]), d = g.run.draft;
  const memo = ["오류 아님", "", "다시 보기"], mine = d.questions.map((q: J, i: number) => (memo[i] ? { ...q, content: `새 문항 ${i + 1}${M}${memo[i]}` } : q));
  ok200(await W("ed", "anaAiDraft", { run_id: id, draft_ver: g.run.draft_ver, questions: mine, ids: d.ids, cats: d.cats, comment: "", author: "" }));
  const g2 = ok200(await W("ed", "anaAiGet", { run_id: id }));
  const cf = await W("ed", "anaAiConfirm", { run_id: id, draft_ver: g2.run.draft_ver, acks: g2.checks.todo.map((t: J) => t.key) });
  code(cf, 409, "memo_lost"); ok(String(cf.json.error).includes("2줄(1번, 2번)"), cf.json.error);
  eq(ok200(await W("ed", "anaSheet", kk)).questions.map((q: J) => q.content), old.map((q) => q.content), "묻는 동안 그대로");
  await cancel(id);
}});

Deno.test({ name: "Rv286 ②③④: 점검 91건이어도 loose 가 확인 거리에 · 화면 목록은 줄임 · 같은 쪽 동시 저장 conflict · 열쇠에 개수·지문 · 고친 이력", ...opts, fn: async () => {
  // 1쪽 50 · 2쪽 55(쪽마다 보통 점검은 50개까지 — 그 뒤 AI 확인 요청은 남김) · 3쪽 번호 없는 문항(잇지 못한 원문, 전체 102번째)
  const bad = (n: number, from: number) => qs(n, from).map((q) => ({ ...q, blocks: [{ type: "choices", labels: ["①", "②"], items: ["가", "나", "다"] }] }));
  const id = await start("ed", key("사랑중"), [{ meta: META({ school: { text: "사랑중학교" } }), qs: bad(50, 1) }, { qs: bad(55, 51), review: [{ number: "60", location: "선지", reason: "흐림" }] },
    { qs: [{ number: "", blocks: [{ type: "text", text: "번호 없는 가상 문항" }] }] }]);
  const g = await wait(id, ["review"]);
  ok(g.checks.read_total >= 91 && g.checks.read.length <= 60, `${g.checks.read_total} ${g.checks.read.length}`);
  ok(g.checks.todo.some((t: J) => kind(t.key) === "review"), "쪽 안 50개 뒤의 AI 확인 요청도 확인 거리에");
  ok(g.checks.read.some((x: J) => x.loose), "화면 목록에도 loose 가 남음(종류마다 나눠 줄임)");
  const lo = g.checks.todo.find((t: J) => kind(t.key) === "loose");
  ok(lo, JSON.stringify(g.checks.todo));
  ok(/^loose:1:[0-9a-z]+$/.test(lo.key), lo.key);
  // ③ 두 사람이 같은 base 로 차례로 저장 → 뒤 사람은 conflict + 지금 원문
  const p2 = g.pages.find((p: J) => p.page_key === "f1p3");
  const t1 = { ...p2.transcript, questions: [{ number: "106", blocks: [{ type: "text", text: "번호 없는 가상 문항" }] }] };
  const a = ok200(await W("ed", "anaAiPageEdit", { run_id: id, page_key: "f1p3", base: p2.ea ?? "", transcript: t1 }));
  ok(!a.conflict && a.ea, JSON.stringify(a));
  const b = ok200(await W("ed2", "anaAiPageEdit", { run_id: id, page_key: "f1p3", base: p2.ea ?? "", transcript: { ...p2.transcript, note: "뒤 사람" } }));
  eq([b.conflict, b.ea, b.transcript_edit?.questions?.[0]?.number, b.edited_by], [true, a.ea, "106", "yed@test.kr"]);
  // ④ 고친 뒤 loose 가 없어지고, 확인 거리 열쇠가 바뀜(전에 확인한 열쇠로는 확정 안 됨)
  const g2 = ok200(await W("ed", "anaAiGet", { run_id: id }));
  ok(!g2.checks.todo.some((t: J) => kind(t.key) === "loose"), JSON.stringify(g2.checks.todo));
  const st = g2.checks.todo.find((t: J) => kind(t.key) === "stale");
  ok(st, "고친 원문 → 낡음");
  const n1 = ok200(await W("ed", "anaAiConfirm", { run_id: id, draft_ver: g2.run.draft_ver, acks: g.checks.todo.map((t: J) => t.key) }));
  eq(n1.need_ack, true, "전에 받은 열쇠는 지금 확인 거리와 다름");
  // 고친 이력(열람): 최근 것부터
  const h = ok200(await W("vw", "anaAiPageEdits", { run_id: id, page_key: "f1p3" }));
  eq([h.edits.length, h.edits[0].by, h.edits[0].reset, h.edits[0].transcript.questions[0].number], [1, "yed@test.kr", false, "106"]);
  await cancel(id);
}});

Deno.test({ name: "시험지와 견주어 볼 곳(밑줄·선지): 확정 전 확인 거리로 막고, 원문을 고치면 그 문항만 빠짐", ...opts, fn: async () => {
  const words = { type: "choices", labels: ["①", "②", "③"], items: ["사과", "배", "감"] };
  const q = (number: string, t: string, c: J = words) => ({ number, points: "4", blocks: [{ type: "text", text: t }, c] });
  const page1 = [q("1", "가상 과일로 옳지 않은 것은?"), q("2", "값이 될 수 없는 것은?"), q("3", "값은?", { ...words, items: ["16", "-8", "13"] })];
  const id = await start("ed", key("사랑중"), [{ meta: META({ school: { text: "사랑중학교" } }), qs: page1 }]);
  const g = await wait(id, ["review"]), looks = (x: J) => x.checks.todo.filter((t: J) => kind(t.key) === "look").map((t: J) => t.text.split(" — ")[0]);
  eq(looks(g), ["밑줄: 1번, 2번", "선지: 3번"], JSON.stringify(g.checks.todo));
  const others = g.checks.todo.map((t: J) => t.key).filter((k: string) => kind(k) !== "look");
  const n = ok200(await W("ed", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver, acks: others }));
  eq([n.need_ack, n.todo.map((t: J) => kind(t.key))], [true, ["look", "look"]], "확인하지 않으면 확정 안 됨");
  const p = g.pages[0], questions = structuredClone(p.transcript.questions);
  questions[0].blocks[0].text = "가상 과일로 옳지 <u>않은</u> 것은?";
  questions[2].blocks[1].items[0] = "-16";
  ok200(await W("ed", "anaAiPageEdit", { run_id: id, page_key: p.page_key, base: p.ea ?? "", transcript: { ...p.transcript, questions } }));
  eq(looks(ok200(await W("ed", "anaAiGet", { run_id: id }))), ["밑줄: 2번"]);
  await cancel(id);
}});

Deno.test({ name: "한글 변환 전용(결정 1): ①② 뒤 검수(원문) · ③ 부르지 않음 · 확정 막음 · anaAiHwpx 원문 · 중복 경고 없이 시작 · 이어 하기로 ③④ → 보통 검수", ...opts, fn: async () => {
  AI.calls.length = 0;
  // 저장된 시험이 있어도 한글 변환 전용은 중복 경고 없이 시작(저장된 시험을 바꾸지 않음)
  const k = key("가람중"); // 위 단원 설명 시험에서 확정해 저장된 시험이 있음
  code(await W("ed", "anaAiStart", { ...k, files: [{ kind: "jpg", size: 10 }], pages: [{ file: 1 }], client_key: ck() }), 409, "duplicate");
  const id = await start("ed", k, [{ meta: META(), qs: qs(2), no: 1 }, { qs: qs(1, 3), no: 3 }], { mode: "hwpx" });
  const g = await wait(id, ["review"]);
  eq([g.run.mode, g.run.status, g.pages.map((p: J) => p.page_key)], ["hwpx", "review", ["f1p1", "f1p3"]], "PDF 쪽 번호 그대로(빠진 2쪽)");
  eq(AI.calls.filter((c) => ["ANALYZE", "SUMMARY"].includes(c.kind)).length, 0, "③④ 부르지 않음");
  code(await W("ed", "anaAiConfirm", { run_id: id, draft_ver: g.run.draft_ver, acks: [] }), 409, "bad_state");
  code(await W("ed", "anaAiRedo", { run_id: id, what: "summary" }), 409, "bad_state");
  const hx = ok200(await W("vw", "anaAiHwpx", { run_id: id }));
  eq(hx.numbers.map((x: J) => x.no), ["1", "2", "3"]);
  eq(hx.docs.length, 3);
  // 이어 하기: 저장된 시험이 있으면 중복 경고(dup_ok)
  code(await W("ed", "anaAiRedo", { run_id: id, what: "analyze" }), 409, "duplicate");
  ok200(await W("ed", "anaAiRedo", { run_id: id, what: "analyze", dup_ok: true }));
  const g2 = await wait(id, ["review"]);
  eq([g2.run.mode, g2.run.draft.questions.length, g2.run.draft.comment], ["full", 3, ""], "④ 총평은 확정 뒤");
  // 빈 줄([+ 1문항] 직후)이 있어도 줄마다 딸린 id·범주를 잃지 않음(questionsIn 과 같은 빈 줄 기준 — 검수 Rv286 2차 8)
  const d = g2.run.draft, blank = { no: "", form: "", source: "", qtype: "", unit: "", difficulty: "", variant: "", content: " \u0007 ", note: "" };
  const sv = ok200(await W("ed", "anaAiDraft", { run_id: id, draft_ver: g2.run.draft_ver, ...d, questions: [d.questions[0], blank, ...d.questions.slice(1)],
    ids: [d.ids[0], "", ...d.ids.slice(1)], cats: ["신경향", "융합", ...d.cats.slice(1)] }));
  const g3 = ok200(await W("ed", "anaAiGet", { run_id: id }));
  eq([sv.n, g3.run.draft.ids, g3.run.draft.cats], [3, d.ids, ["신경향", ...d.cats.slice(1)]]);
  await cancel(id);
  // 한글 변환 전용은 AI 대상 과목 제한이 없음(국어) — 분석 이어 하기는 제한(검수 Rv286 2차 7)
  const kk = key("나래중", { subject: "국어" });
  code(await W("ed", "anaAiStart", { ...kk, files: [{ kind: "jpg", size: 10 }], pages: [{ file: 1 }], client_key: ck() }), 409, "subject_off");
  eq(ok200(await W("ed", "anaAiCheck", { ...kk, mode: "hwpx" })).block, null);
  const id3 = await start("ed", kk, [{ meta: META({ school: { text: "나래중학교" }, subject: { text: "국어", value: "국어" } }), qs: qs(1) }], { mode: "hwpx" });
  const g4 = await wait(id3, ["review"]);
  eq([g4.run.mode, g4.run.status], ["hwpx", "review"]);
  code(await W("ed", "anaAiRedo", { run_id: id3, what: "analyze", dup_ok: true }), 409, "subject_off");
  await cancel(id3);
}});

Deno.test({ name: "같은 학교 확인(결정 10) · 1차 지필 → 중간(결정 7) · 올리기 멈춤(결정 12, 서버 시각)", ...opts, fn: async () => {
  // 시험지에는 명부에 없는 이름(지역 이름을 떼어도 다름) → 학교만 다름 → 선생님이 [같은 학교가 맞음]
  const id = await start("ed", key("아라중"), [{ meta: META({ school: { text: "아라누리 중학교" }, period: { text: "1차 지필평가" } }), qs: qs(1) }]);
  const g = await wait(id, ["meta"]);
  eq([g.run.meta_check.fields.school.state, g.run.meta_check.fields.school.reason, g.run.meta_check.fields.period.state], ["mismatch", "not_in_roster", "match"]);
  ok(String(g.run.meta_check.fields.period.note ?? "").includes("중간"), JSON.stringify(g.run.meta_check.fields.period));
  code(await W("vw", "anaAiMeta", { run_id: id, choice: "school_ok" }), 403, "forbidden");
  const m = ok200(await W("ed", "anaAiMeta", { run_id: id, choice: "school_ok" }));
  eq(m.mismatch, false);
  const g2 = await wait(id, ["review"]);
  eq([g2.run.meta_check.fields.school.ok_by_teacher, g2.run.school_id], [true, SC["아라중"]]);
  await cancel(id);
  // 검수 Rv286 2차 꼭 2: 시험지 학교가 명부의 다른 학교(자람중)와 이름이 같으면 같은 학교 확인을 받지 않음
  const id2 = await start("ed", key("아라중"), [{ meta: META({ school: { text: "자람중학교" } }), qs: qs(1) }]);
  const g3 = await wait(id2, ["meta"]);
  eq([g3.run.meta_check.fields.school.state, g3.run.meta_check.fields.school.reason ?? null, g3.run.meta_check.fields.school.sheet], ["mismatch", null, "자람중"]);
  code(await W("ed", "anaAiMeta", { run_id: id2, choice: "school_ok" }), 409, "bad_state");
  eq((await W("ed", "anaAiGet", { run_id: id2 })).json.run.status, "meta", "그대로 멈춤");
  await cancel(id2);
  // 올리기 멈춤: 올리는 중으로 10분 넘게(서버 시각)
  const r = ok200(await W("ed", "anaAiStart", { ...key("자람중"), files: [{ kind: "jpg", size: 10 }], pages: [{ file: 1 }], client_key: ck() }));
  eq(ok200(await W("ed", "anaAiGet", { run_id: r.run_id })).up_stalled, false);
  await sql`update exam_analysis.ai_runs set updated_at = now() - interval '11 minutes' where id = ${r.run_id}`;
  const s = ok200(await W("ed", "anaAiGet", { run_id: r.run_id }));
  eq([s.up_stalled, typeof s.now], [true, "string"]);
  await cancel(r.run_id);
}});

Deno.test({ name: "검수 Rv304: 다수 값이 고른 값과 다르면 멈춤(중간 1) · 쪽마다 다른 칸을 비워 다시 비교 막음(중간 2)", ...opts, fn: async () => {
  // 중간 1: 쪽 셋은 기말, 한 쪽만 중간으로 잘못 읽음, 선생님은 중간을 고름 → ③ 전에 멈추고 [시험지 정보로 바꾸기] → 기말
  // 다른 시험(2025학년도)으로 — 앞 시험들의 분석·저장 시험과 겹치지 않게
  const BM = (o: J = {}) => META({ school: { text: "바다 중학교" }, year: { text: "2025학년도", value: 2025 }, ...o });
  const end = BM({ period: { text: "1학기 기말고사", value: "기말" } });
  const id = await start("ed", key("바다중", { school_year: 2025 }), [end, BM(), end, end].map((m, i) => ({ meta: m, qs: qs(1, i + 1) })));
  const g = await wait(id, ["meta", "review"]);
  eq([g.run.status, g.run.meta_check.fields.period.state, g.run.meta_check.fields.period.sheet], ["meta", "mismatch", "기말"]);
  ok200(await W("ed", "anaAiMeta", { run_id: id, choice: "sheet" }));
  eq((await wait(id, ["review"])).run.period, "기말");
  await cancel(id);
  // 중간 2: 학년이 쪽마다 2·3 으로(글 없이 값만) 읽혔고 고른 학년은 1 → split 으로 멈춤. 학년을 비워 다시 비교하면 '확인 못 함'으로 넘어가지 않고 409
  const id2 = await start("ed", key("바다중", { school_year: 2025, grade: 1 }), [2, 3].map((n, i) => ({ meta: BM({ grade: { value: n } }), qs: qs(1, i + 1) })));
  const g2 = await wait(id2, ["meta", "review"]);
  eq([g2.run.status, g2.run.meta_check.fields.grade.reason, g2.run.meta_check.blocked], ["meta", "split", true]);
  code(await W("ed", "anaAiMeta", { run_id: id2, choice: "sheet" }), 409, "meta_split");
  const edit = async (pk: string, grade: unknown) => {
    const ea = ((await W("ed", "anaAiGet", { run_id: id2, with_text: true })).json.pages as J[]).find((p) => p.page_key === pk)?.ea ?? "";
    return W("ed", "anaAiPageEdit", { run_id: id2, page_key: pk, base: ea, transcript: { page_id: pk, kind: "시험문항", questions: [], detected_meta: BM({ grade }) } });
  };
  for (const pk of ["f1p1", "f1p2"]) ok200(await edit(pk, null));
  code(await W("ed", "anaAiMeta", { run_id: id2, choice: "recheck" }), 409, "meta_blank");
  eq((await W("ed", "anaAiGet", { run_id: id2 })).json.run.status, "meta", "그대로 멈춤");
  // 인쇄된 값(3학년)을 적으면 고른 값(1)과 달라 [시험지 정보로 바꾸기]
  for (const pk of ["f1p1", "f1p2"]) ok200(await edit(pk, { text: "3학년", value: 3 }));
  const r2 = ok200(await W("ed", "anaAiMeta", { run_id: id2, choice: "recheck" }));
  eq([r2.mismatch, r2.meta_check.fields.grade.state, r2.meta_check.fields.grade.sheet], [true, "mismatch", 3]);
  await cancel(id2);
}});

Deno.test({ name: "③ 그림이 있는 문항은 그 쪽 그림과 함께 보냄(원장님 지시문 '함께 제공된 그림 활용') · 내용의 $…$ 수식은 읽는 글로", ...opts, fn: async () => {
  AI.figs.length = 0; AI.tex = true;
  const fq = [{ number: "1", points: "4", blocks: [{ type: "text", text: "그림과 같이 가상 삼각형" }, { type: "figure", box: [100, 100, 400, 500] }] }];
  const id = await start("ed", key("마루중"), [{ meta: META({ school: { text: "마루중학교" } }), qs: fq }, { qs: qs(1, 2) }]);
  const g = await wait(id, ["review"]);
  AI.tex = false;
  eq(AI.figs.map((x) => x.n), [1], "그림이 있는 쪽 하나만(그림 없는 쪽은 보내지 않음)");
  ok(AI.figs[0].text.includes("[그림 쪽 f1p1]"), AI.figs[0].text);
  // 문항 입력 표·리포트·홈페이지 자료에 $ 가 그대로 남지 않음(한글 파일 수식 변환은 원문에서 따로)
  eq(g.run.draft.questions[0].content, "x²-4x+3=0 의 두 근 1/2");
  await cancel(id);
}});

Deno.test("수식 글(latexText): $…$ 만 읽는 글로 · 돈 표시 같은 홑 $ 는 그대로", async () => {
  const { latexText } = await import("../../supabase/functions/api/lib/exam_ai_text.ts");
  eq(latexText("$x^{2}-4x+3=0$"), "x²-4x+3=0");
  eq(latexText("$\\sqrt{4x^2-4x+1}$"), "√(4x²-4x+1)");
  eq(latexText("$\\angle ABC=90^{\\circ}$"), "∠ABC=90°");
  eq(latexText("$-\\frac{3}{20}$"), "-3/20");
  eq(latexText("가격은 $5 입니다"), "가격은 $5 입니다");
});

Deno.test({ name: "정리", ...opts, fn: async () => {
  await sql.end();
  await store.close();
}});

// 실제 AI 시험 결함 1(문항 번호 끝 마침표) — DB 없이 ③ 분석 응답·q_map 잇기만(원문·한글 파일 쪽은 hwpx_tidy_test.ts)
Deno.test("결함1 ③ 분석: number '7.' → 문항 칸 no '7'", async () => {
  const { analyzeOf } = await import("../../supabase/functions/api/lib/exam_ai.ts");
  const r = analyzeOf({ subject_check: "match", questions: [{ id: "p1#1", number: "7.", content: "가상 내용" }, { id: "p1#2", number: "서술형 1.", content: "가상" }] }, "basic", { ids: ["p1#1", "p1#2"] });
  eq(r.questions.map((x) => x.no), ["7", "서술형 1"]);
});

Deno.test("결함1 q_map: 저장 번호 '7' 과 원문 번호 '7.' 이 이어진다(예전 저장 번호 '8.' 도)", async () => {
  const { buildQmap } = await import("../../supabase/functions/api/lib/exam_ai_fig.ts");
  const q = (number: string, text: string) => ({ number, continued: false, points: "", blocks: [{ type: "text", text }] });
  const pages = [{ page_key: "p1", t: { kind: "시험문항", questions: [q("7.", "일곱째"), q("8.", "여덟째")] } }];
  // 가짜 tx: 저장 문항 질의면 rows, 쪽 원문 질의면 pages(DB 에 닿지 않음)
  const fake = (rows: unknown[]) => ((s: TemplateStringsArray) => Promise.resolve(s.join("?").includes("paper_questions") ? rows : pages)) as unknown as Parameters<typeof buildQmap>[0];
  const a = await buildQmap(fake([{ id: 1, seq: 1, no: "7", content: "일곱째" }, { id: 2, seq: 2, no: "8.", content: "여덟째" }]), 1, 1);
  eq(a.qs.map((x) => x.src), ["p1#1", "p1#2"]);
});

// 원장님 12-29: AI 가 쓰는 글은 '~입니다 · ~합니다'로 — 지시문 뒤에 덧붙이는 글과, 그래도 다르게 온 글을 알리는 셈
Deno.test("말투: '~입니다 · ~합니다'로 끝나지 않는 문장 찾기(제목 줄 · 부호 · 괄호 설명)", async () => {
  const { plainEnds } = await import("../../supabase/functions/api/lib/exam_ai_text.ts");
  for (const t of ["", "기울기를 구하는 문항입니다.", "계산이 깁니다. 풀이가 두 갈래입니다", "가상 문항입니다(그림 포함).", "가상 글입니다.\n둘째 줄도 합니다!", "x² + 1", "1.5배 넓이를 구합니다."]) eq(plainEnds(t), [], t);
  for (const [t, n] of [["기울기 구하기", 1], ["기울기를 구하는 문항이다.", 1], ["계산이 복잡함", 1], ["가상 글입니다. 어렵다. 대비가 필요함.", 2], ["첫 줄입니다.\n둘째 줄임", 1]] as [string, number][]) eq(plainEnds(t).length, n, t);
  eq([plainEnds("출제 경향\n고르게 나왔습니다.", true), plainEnds("출제 경향\n고르게 나왔다.\n대비 필요함", true).length], [[], 2], "총평의 제목 줄은 세지 않음");
});

// 총괄 결정 12-22(항목 150): AI 가 문항 입력 표를 채우는 규칙 — AI note 는 표에 넣지 않음(12-29 비고 칸을 없앰, 검수 화면의 메모로만) · 유형(수학·과학) = AI category 가 유형 선택 목록에 있을 때만
Deno.test("③ 분석 → 표 칸: note 는 표에 넣지 않음 · category 는 유형 목록에 있을 때만 유형에(없으면 비움, 범주는 늘 cats) · 영어는 AI qtype 그대로", async () => {
  const { analyzeOf } = await import("../../supabase/functions/api/lib/exam_ai.ts");
  const qs = [{ id: "a#1", number: "1", content: "가상 하나", category: "융합", note: "가상 그림 확인 필요" }, { id: "a#2", number: "2", content: "가상 둘", category: "신경향", note: "" }];
  const r = analyzeOf({ subject_check: "match", questions: qs }, "basic", { ids: ["a#1", "a#2"], lists: { qtype: ["융합", "가상 계산"] } });
  eq(r.questions.map((x) => [x.qtype, x.note]), [["융합", ""], ["", ""]]);
  eq(r.cats, ["융합", "신경향"], "범주 칸은 목록과 상관없이");
  const none = analyzeOf({ subject_check: "match", questions: qs }, "basic", { ids: ["a#1", "a#2"] });
  eq(none.questions.map((x) => x.qtype), ["", ""], "유형 목록이 없으면 비움");
  const en = analyzeOf({ subject_check: "match", questions: [{ ...qs[0], qtype: "가상 빈칸" }] }, "english", { ids: ["a#1"], lists: { qtype: ["융합"] } });
  eq([en.questions[0].qtype, en.questions[0].note], ["가상 빈칸", ""]);
});

// 12-22: 기본 형태(객관식 · 주관식 · 서술형)와 선택 목록이 겹치면 점검 글의 고를 수 있는 값에 한 번만
Deno.test("③ 분석 점검 글: 고를 수 있는 값 목록에 겹친 값 없음(기본 형태 + 선택 목록)", async () => {
  const { analyzeOf } = await import("../../supabase/functions/api/lib/exam_ai.ts");
  const r = analyzeOf({ subject_check: "match", questions: [{ id: "a#1", number: "1", content: "가상", question_format: "서답형", difficulty: "최상" }] }, "basic",
    { ids: ["a#1"], lists: { form: ["객관식", "서술형", "가상 단답"], difficulty: ["상", "중", "하"] } });
  const list = (k: string) => r.checks.find((c) => c.reason.startsWith(`${k} 값`))!.reason.match(/\((.*)\)$/)![1].split("·");
  eq(list("question_format"), ["객관식", "주관식", "서술형", "가상 단답"]);
  eq(list("difficulty"), ["하", "중", "상", "특상"]);
});
