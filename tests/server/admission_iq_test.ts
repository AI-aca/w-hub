// 6-10 서버 시험: 입시 › 예상질문(선생님 화면) + 옛 과학고 채점 근거(P-3).
//   권한(열람·입력·관리·다른 센터·다른 작업공간·영역 꺼짐), 만들기(먼저 할 것·키·지시문 없으면 멈춤·같은 요청 두 번·같이 와도 작업 하나·이미 있으면 확인 뒤에만·학생 이름 안 보냄),
//   두 학년도 안 섞임, 학생 답 저장 규칙(6-11 이 쓸 lib 한 곳), 초기화(관리만·그 질문들의 답만 지움), AI 실패·끊김, 끝낸 학생은 읽기만, 기록(감사)에 질문·답 글 없음,
//   채점 근거(관리 = 점수까지, 그 밖 = 근거 문장만, 맡지 않은 센터 막음), 6-14 답 첨삭(권한·달기·고치기·지우기·ver 409·학생 링크 읽기만·동시 저장·초기화 뒤 남음).
// 자료는 모두 지어낸 가상 자료, AI 는 가짜 응답(실제로 부르지 않음). 로컬 Postgres(db_reset 후, 앞 시험 파일이 남긴 줄이 있어도 이 파일 것만 봄).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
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
const { db } = await import("../../supabase/functions/api/lib/db.ts");
const I = await import("../../supabase/functions/api/lib/admission_interview.ts");
const L = await import("../../supabase/functions/api/lib/admission_essaysave.ts");
const { gateByStage, scoreByStage } = await import("../../supabase/functions/api/lib/admission_score.ts");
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
const T: Record<string, string> = {}, C: Record<string, number> = {}, S: Record<string, string> = {}, K: Record<string, number> = {};
const SCH = "가상질문과고", Q1 = "가상 동기";
const TXT = "가상 학생이 쓴 지어낸 자기소개서 문장입니다. 탐구를 좋아합니다.";
const REC = "가상 생기부 글자(가상중 가상질가 · 가상질나): 가상 탐구 동아리 활동을 했습니다.";
const QS = [
  { qNum: 1, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목 하나", mainQuestion: "가상 면접 질문 하나를 말해 주세요.", intention: "가상 의도", tailQuestions: ["가상 꼬리 하나"] },
  { qNum: 2, mainCategory: "가상 대분류", subCategory: "", subTitle: "가상 소제목 둘", mainQuestion: "가상 면접 질문 둘", intention: "가상 의도 둘", tailQuestions: [] },
];
const T1 = "📝 Q1. [가상 대분류 - 가상 중분류] 가상 소제목 하나", T2 = "📝 Q2. [가상 대분류 - 중분류 없음] 가상 소제목 둘";

// 가짜 AI: 요청 글을 기억하고, hold 가 있으면 풀릴 때까지 기다린다. reply = 돌려줄 글
const AI = { calls: [] as J[], hold: null as Promise<void> | null, reply: "```json\n" + JSON.stringify(QS) + "\n```" };
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
  const body = JSON.parse(String(init?.body));
  AI.calls.push({ text: (body.contents[0].parts as J[]).map((p) => p.text ?? "").join(""), cfg: body.generationConfig });
  if (AI.hold) await AI.hold;
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: AI.reply }] } }] }));
}) as typeof fetch;
const get = async (k = K.A, tk = T.ad) => ok200(await W(tk, "admIqGet", { track_id: k }));
async function waitJob(id: string, k = K.A): Promise<J> {
  for (let i = 0; i < 100; i++) {
    const j = ok200(await W(T.vw, "admIqAiJob", { track_id: k, job_id: id })).job;
    if (!["queued", "running"].includes(j.status)) return j;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error("작업이 끝나지 않음");
}
const ACTIONS = ["admIqList", "admIqGet", "admIqAi", "admIqAiJob", "admIqReset", "admSciBasis"];

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정(열람·입력·관리·소라만 입력)·가상 학생(소라 두 학년도·다래)·문항·자소서·생기부 글자·옛 과학고 채점 결과", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const m = (role: string, cids: number[] | null = null) => ({ workspace_id: "weiz", area: "admission", role, center_ids: cids });
  for (const [u, ms] of [["vw", [m("viewer")]], ["ed", [m("editor")]], ["ad", [m("admin")]], ["sed", [m("editor", [C["weiz:송도"]])]]] as [string, J[]][]) {
    await login(`q${u}@test.kr`, `질문${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `q${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`q${u}@test.kr`, `질문${u}`);
  }
  for (const [k, n, c] of [["A", "가상질가", "송도"], ["B", "가상질나", "청라"]]) {
    S[k] = ok200(await W(T.owner, "studentSave", { name: n, center_id: C["weiz:" + c], school_name: "가상중학교" })).id;
    ok200(await W(T.owner, "studentTrackSave", { student_id: S[k], school_year: 2028 }));
  }
  ok200(await W(T.owner, "studentTrackSave", { student_id: S.A, school_year: 2029 }));
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and key in ('iq_ps', 'iq_record')`;
  ok200(await W(T.ad, "admEssaySchoolSave", { school_name: SCH, school_year: "", include_spaces: true, questions: [{ label: Q1, content: "가상 지원 동기 문항", limit_chars: 60, details: [] }] }));
  const rows = (ok200(await W(T.ad, "admEssayList")).rows as J[]).filter((r) => r.name.startsWith("가상질"));
  for (const [k, n] of [["A", "가상질가:2028"], ["A9", "가상질가:2029"], ["B", "가상질나:2028"]]) K[k] = rows.find((r) => `${r.name}:${r.school_year}` === n)!.track_id;
  for (const k of ["A", "A9", "B"]) ok200(await W(T.ad, "admProfileSave", { track_id: K[k], target_school: SCH, ver: 0 }));
  ok200(await W(T.ed, "admEssaySave", { track_id: K.A, base: 0, items: [{ school: SCH, label: Q1, content: TXT }] }));
  await sql`update admission.profiles set essay_status = '최종제출' where track_id = ${K.A}`;
  await sql`insert into admission.record_files (student_id, stage, parsed_text, parsed_at, file_name) values (${S.A}, 'ALL', ${REC}, now(), 'gasang.pdf')`;
  const ex = { mathGrades: ["2-1 수학 B (-15점)"], mathSeteukExtracted: { "2-1": { deepArr: ["가상 깊은 탐구"], basicArr: ["가상 기본"], negativeArr: [] } }, careerGoalsExtracted: ["가상 과학자"] };
  await sql`insert into admission.diagnoses (student_id, engine, stage, total, missing_terms, extracted_json, report_md, created_at)
    values (${S.A}, 'sci', 'ALL', 301, true, ${sql.json(ex)}, ${"# 가상 보고서\n**학업역량 (210점 만점)**: 999 점\n<!-- ADMIN_ONLY_START -->\n가상 관리자 전용\n<!-- ADMIN_ONLY_END -->\n---\n## SYSTEM_DATA\n{}"}, now() - interval '1 year')`;
}});

Deno.test({ name: "권한: 열람은 보기만 · 만들기·초기화는 관리 · 다른 센터·다른 작업공간·없는 줄은 404 · 영역 꺼짐 막음", ...opts, fn: async () => {
  ok200(await W(T.vw, "admIqList"));
  ok200(await W(T.vw, "admIqGet", { track_id: K.A }));
  for (const tk of [T.vw, T.ed]) for (const a of ["admIqAi", "admIqReset"]) eq((await W(tk, a, { track_id: K.A, kind: "ps" })).status, 403, a);
  const sedRows = (ok200(await W(T.sed, "admIqList")).rows as J[]).map((r) => r.track_id);
  eq([sedRows.includes(K.A), sedRows.includes(K.B)], [true, false], "소라만 맡으면 다래 학생은 목록에 없음");
  for (const a of ["admIqGet", "admIqAiJob"]) eq((await W(T.sed, a, { track_id: K.B, job_id: "x" })).status, 404, `다른 센터 ${a}`);
  eq((await W(T.sed, "admSciBasis", { student_id: S.B })).status, 404, "다른 센터 학생의 채점 근거");
  // 작업공간 B(7-A-2 부터 입시 열림): 작업공간 A 등록 줄은 없음(404) · 과학고 채점 근거는 B 에 없는 기능(404) · 목록은 B 것만
  for (const a of ["admIqGet", "admSciBasis"]) eq((await W(T.owner, a, { track_id: K.A, student_id: S.A }, "yonsei")).status, 404, `작업공간 B ${a}`);
  eq((ok200(await W(T.owner, "admIqList", {}, "yonsei")).rows as J[]).some((r) => r.track_id === K.A), false, "작업공간 B 목록에 A 학생 없음");
  eq((await W(T.ad, "admIqGet", { track_id: 999999999 })).status, 404, "없는 등록 줄");
  eq((await W(T.ad, "admIqAi", { track_id: K.A, kind: "x" })).status, 400, "종류");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  try {
    for (const a of ACTIONS) eq((await W(T.ad, a, { track_id: K.A, kind: "ps", student_id: S.A })).json.code, "area_closed", `영역 꺼짐 ${a}`);
  } finally { await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`; }
}});

Deno.test({ name: "만들기: 먼저 할 것(자소서 최종제출·생기부 글자) · 키·지시문 없으면 멈춤 · 같은 요청 두 번·같이 와도 작업 하나 · 이미 있으면 확인(redo) 뒤에만 · 이름 안 보냄 · JSON 으로 받음", ...opts, fn: async () => {
  let r = await W(T.ad, "admIqAi", { track_id: K.A9, kind: "ps", req: "p0" });
  eq([r.status, r.json.code], [409, "not_ready"], "자소서가 최종제출이 아님");
  ok(/자소서가 최종 제출 전입니다/.test(r.json.error), r.json.error);
  eq((await W(T.ad, "admIqAi", { track_id: K.B, kind: "record", req: "p0b" })).json.code, "not_ready", "읽어 둔 생기부 없음");
  r = await W(T.ad, "admIqAi", { track_id: K.A, kind: "ps", req: "p1" });
  eq([r.status, r.json.code], [409, "ai_off"]);
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  r = await W(T.ad, "admIqAi", { track_id: K.A, kind: "ps", req: "p1" });
  eq([r.status, r.json.code], [409, "prompt_missing"]);
  ok(/입시 › 설정 › AI 지시문/.test(r.json.error));
  eq(ok200(await W(T.vw, "admIqGet", { track_id: K.A })).missing, ["예상질문(자소서 기반)", "예상질문(생기부 기반)"], "없는 지시문 이름을 화면에 알림");
  for (const k of ["iq_ps", "iq_record"]) await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 1, ${"가상 지시문 " + k})`;
  eq(AI.calls.length, 0, "막힌 요청은 AI 를 부르지 않음");
  let open!: () => void;
  AI.hold = new Promise((res) => { open = res; });
  const ids = (await race(["admIqAi"], { ok: 3, calls: [[T.ad, "p2"], [T.ad, "p2"], [T.owner, "p3"]].map(([t, req]) => () => W(t, "admIqAi", { track_id: K.A, kind: "ps", req })) })).last.map((x) => x.json.job_id);
  eq(new Set(ids).size, 1, "작업 하나");
  open(); AI.hold = null;
  const j = await waitJob(ids[0]);
  eq([j.status, j.kind, j.count, AI.calls.length], ["done", "ps", 2, 1]);
  ok(AI.calls[0].text.includes("가상 지시문 iq_ps") && AI.calls[0].text.includes(TXT) && AI.calls[0].text.includes("가상 지원 동기 문항"));
  ok(!AI.calls[0].text.includes("가상질가"), "학생 이름은 보내지 않음");
  eq(AI.calls[0].cfg, { temperature: 0.2, responseMimeType: "application/json" });
  let g = await get();
  const ps = g.sets.find((s: J) => s.kind === "ps");
  eq([ps.questions.map((q: J) => q.title), ps.questions[0].tailQuestions, ps.by_name], [[T1, T2], ["가상 꼬리 하나"], "질문ad"]);
  eq(ok200(await W(T.ad, "admIqAi", { track_id: K.A, kind: "ps", req: "p2" })).job_id, ids[0], "끝난 뒤 같은 요청 번호 = 같은 작업");
  r = await W(T.ad, "admIqAi", { track_id: K.A, kind: "ps", req: "p4" });
  eq([r.status, r.json.code, AI.calls.length], [409, "exists", 1], "이미 있으면 확인 없이 다시 안 부름");
  ok(/되돌릴 수 없습니다/.test(r.json.error));
  // 생기부 기반: 읽어 둔 생기부를 씀
  const jr = await waitJob(ok200(await W(T.ad, "admIqAi", { track_id: K.A, kind: "record", req: "p5" })).job_id);
  eq(jr.status, "done");
  ok(AI.calls[1].text.includes("가상 지시문 iq_record") && AI.calls[1].text.includes(REC));
  // 다시 만들기(redo): 질문이 바뀜
  AI.reply = JSON.stringify([{ ...QS[0], subTitle: "가상 새 소제목" }]);
  eq((await waitJob(ok200(await W(T.ad, "admIqAi", { track_id: K.A, kind: "ps", req: "p6", redo: true })).job_id)).status, "done");
  g = await get();
  eq(g.sets.find((s: J) => s.kind === "ps").questions.map((q: J) => q.title), ["📝 Q1. [가상 대분류 - 가상 중분류] 가상 새 소제목"]);
  AI.reply = "```json\n" + JSON.stringify(QS) + "\n```";
  eq((await waitJob(ok200(await W(T.ad, "admIqAi", { track_id: K.A, kind: "ps", req: "p7", redo: true })).job_id)).status, "done");
  const lst = (ok200(await W(T.vw, "admIqList")).rows as J[]).find((x) => x.track_id === K.A)!;
  eq([lst.sets.ps.count, lst.sets.record.count, lst.running], [2, 2, null]);
}});

Deno.test({ name: "다시 만들기 권한: 학생 답이 있으면 원장만(관리 403 has_answers · AI 안 부름) · 빈칸 답은 답으로 세지 않음 · 원장은 됨(총괄 msg_fea2cdb2e323)", ...opts, fn: async () => {
  const t = (await get()).sets.find((s: J) => s.kind === "ps").questions[0].title as string;
  await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${K.A}, 'ps', ${t}, '   ')`;
  try {
    let r = await W(T.ad, "admIqAi", { track_id: K.A, kind: "ps", req: "h0" });
    eq([r.status, r.json.code], [409, "exists"], "빈칸 답만 있으면 답 없음으로 셈(redo 없이 = 확인 요구)");
    await sql`update admission.interview_answers set answer = '가상 답' where track_id = ${K.A} and kind = 'ps' and question_title = ${t}`;
    const n0 = AI.calls.length;
    for (const req of ["h1", "h2"]) {
      r = await W(T.ad, "admIqAi", { track_id: K.A, kind: "ps", req, ...(req === "h2" ? { redo: true } : {}) });
      eq([r.status, r.json.code], [403, "has_answers"], `관리: 답이 있으면 막힘(${req})`);
    }
    ok(/학생 답이 1개 있어/.test(r.json.error) && /원장만/.test(r.json.error), "까닭에 답 수와 원장만");
    eq(AI.calls.length, n0, "막히면 AI 를 부르지 않음");
    eq((await sql`select count(*)::int as n from core.jobs where target->>'req' in ('h1', 'h2')`)[0].n, 0, "막히면 작업 줄도 없음");
    eq((await W(T.ed, "admIqAi", { track_id: K.A, kind: "ps", req: "h3", redo: true })).status, 403, "입력 계정은 원래대로 막힘");
    // 원장: 답이 있어도 다시 만들기(질문은 같은 것으로 — 뒤 시험이 쓰는 질문 그대로)
    const [before] = await sql`select questions_json as q, created_at from admission.interviews where track_id = ${K.A} and kind = 'ps' and basis = ''`;
    const h0 = (await sql`select count(*)::int as n from admission.interview_history where track_id = ${K.A} and kind = 'ps'`)[0].n;
    eq((await waitJob(ok200(await W(T.owner, "admIqAi", { track_id: K.A, kind: "ps", req: "h4", redo: true })).job_id)).status, "done", "원장은 답이 있어도 다시 만들 수 있음");
    eq(AI.calls.length, n0 + 1);
    // 덮기 전 묶음이 지난 묶음 표에 한 줄(0043 — 질문 · 처음 만든 때 · 그때 답 수 · 다시 만든 사람, 총괄 msg_d224a6557dcf)
    const hs = await sql`select questions_json as q, created_at, answered, why, replaced_by from admission.interview_history where track_id = ${K.A} and kind = 'ps' order by id`;
    eq(hs.length, h0 + 1, "다시 만들 때마다 한 줄");
    const h = hs[hs.length - 1];
    eq([h.q, +h.created_at, h.answered, h.why, h.replaced_by], [before.q, +before.created_at, 1, "redo", "owner@test.kr"], "덮기 전 묶음이 그대로 남음");
  } finally {
    await sql`delete from admission.interview_answers where track_id = ${K.A} and kind = 'ps' and question_title = ${t}`;
  }
}});

Deno.test({ name: "생기부 기반 만들기 ↔ 생기부 숨기기 동시(품질 2차): 숨긴 파일 글로 만들지 않고, 만드는 동안 그 파일 숨기기는 막힘 · 되풀이 어긋남 0", ...opts, fn: async () => {
  const N = Number(Deno.env.get("ADMISSION_RACE_ROUNDS") ?? 20), bad: string[] = [];
  let hideWon = 0, makeWon = 0;
  let open = () => {};
  // 틀 기본(flip): 짝수 회는 숨기기 먼저, 홀수 회는 만들기 먼저 출발
  await race(["admRecordHide", "admIqAi"], {
    rounds: N,
    setup: async (i) => {
      const [f] = await sql`insert into admission.record_files (student_id, stage, parsed_text, parsed_at, file_name) values (${S.A}, 'B', ${REC + " 경합 " + i}, now(), 'gasang-race.pdf') returning id::int as id`;
      AI.hold = new Promise<void>((r) => { open = r; }); // 만드는 작업이 도는 중인 채로 숨기기를 보게
      return { i, fid: f.id as number };
    },
    calls: [({ fid }) => W(T.ad, "admRecordHide", { record_file_id: fid, hidden: true }), ({ i }) => W(T.ad, "admIqAi", { track_id: K.A, kind: "record", req: `race${i}`, redo: true })],
    check: async ([h, m], { i, fid }) => {
      const [ff] = await sql`select status from admission.record_files where id = ${fid}`;
      const [jb] = await sql`select (result->>'src_record_file_id')::int as src from core.jobs where id = ${m.json.job_id ?? null}::uuid`;
      if (h.status === 200 && ff.status === "archived" && m.status === 200 && jb?.src !== fid) hideWon++;
      else if (m.status === 200 && jb?.src === fid && h.json.code === "job_running" && ff.status === "active") makeWon++;
      else bad.push(`${i}: 만들기 ${m.status} 원본 ${jb?.src} 숨기기 ${h.status}/${h.json.code ?? ""} 파일 ${ff.status}`);
      open();
      AI.hold = null;
      if (m.json.job_id) await waitJob(m.json.job_id);
      await sql`update admission.record_files set status = 'archived' where id = ${fid}`; // 다음 판은 새 파일로
    },
  });
  console.log(`생기부 기반 만들기 ↔ 숨기기 ${N}판: 숨기기가 먼저 ${hideWon} · 만들기가 먼저 ${makeWon} · 어긋남 ${bad.length}`);
  eq(bad, [], "숨긴 파일 글로 만든 판 0");
}});

Deno.test({ name: "AI 실패·끊김: 질문 목록이 아니면 실패(앞 질문 그대로·기록에 글 없음) · 7분 넘게 소식 없으면 실패 · 늦은 결과는 버림", ...opts, fn: async () => {
  AI.reply = "가상 엉뚱한 답";
  const jf = await waitJob(ok200(await W(T.ad, "admIqAi", { track_id: K.A, kind: "ps", req: "f1", redo: true })).job_id);
  eq([jf.status, /출력 서식\(질문 목록\)/.test(jf.error), /JSON/.test(jf.error)], ["failed", true, false]);
  eq((await get()).sets.find((s: J) => s.kind === "ps").questions.length, 2, "앞 질문 그대로");
  AI.reply = JSON.stringify([{ ...QS[0], subTitle: "가상 늦은 결과" }]);
  let open!: () => void;
  AI.hold = new Promise((res) => { open = res; });
  const id = ok200(await W(T.ad, "admIqAi", { track_id: K.A, kind: "ps", req: "f2", redo: true })).job_id;
  await sql`update core.jobs set heartbeat_at = now() - interval '8 minutes', started_at = now() - interval '8 minutes', created_at = now() - interval '8 minutes' where id = ${id}`;
  eq((ok200(await W(T.vw, "admIqList")).rows as J[]).find((x) => x.track_id === K.A)!.running, null, "끊긴 작업은 탭을 열기 전에도 목록에 만드는 중으로 안 보임");
  eq(ok200(await W(T.vw, "admIqAiJob", { track_id: K.A, job_id: id })).job.status, "failed", "진행 중으로 남지 않음");
  open(); AI.hold = null;
  await new Promise((r) => setTimeout(r, 150));
  eq((await get()).sets.find((s: J) => s.kind === "ps").questions.map((q: J) => q.title), [T1, T2], "늦은 결과는 저장하지 않음");
  AI.reply = "```json\n" + JSON.stringify(QS) + "\n```";
  eq((await W(T.vw, "admIqAiJob", { track_id: K.B, job_id: id })).status, 404, "다른 학생 줄의 작업은 볼 수 없음");
}});

Deno.test({ name: "두 학년도 안 섞임 · 학생 답 저장 규칙(lib 한 곳 — 지금 질문만·바뀐 것만) · 답 보기", ...opts, fn: async () => {
  const g9 = await get(K.A9);
  eq([g9.sets, g9.answers], [[], []], "2029 등록 줄에는 2028 질문·답이 없음");
  const stu = (k: number, kind: "ps" | "record", items: { title: string; answer: string }[]) => db(async (tx) => I.saveAnswers(tx, await L.essayCtx(tx, k), "", kind, "", items));
  let err: J = {};
  try { await stu(K.A, "ps", [{ title: "📝 Q9. [없는 - 질문] 가상", answer: "가상 답" }]); } catch (e) { err = e as J; }
  eq(err.code, "questions_changed", "지금 질문에 없는 제목은 거부(질문이 바뀜 — 먼저 저장과 다른 까닭, 항목 117)");
  try { await stu(K.A9, "ps", [{ title: T1, answer: "가상 답" }]); } catch (e) { err = e as J; }
  eq(err.code, "no_questions", "다른 학년도 줄에는 저장 안 됨");
  eq(await stu(K.A, "ps", [{ title: T1, answer: "가상 학생 답 하나" }, { title: T2, answer: "" }]), { saved: 1 }, "바뀐 것만(빈 답 = 그대로)");
  eq(await stu(K.A, "ps", [{ title: T1, answer: "가상 학생 답 하나 " }]), { saved: 0 }, "앞뒤 공백만 다르면 바뀌지 않음");
  eq(await stu(K.A, "record", [{ title: T2, answer: "가상 생기부 답" }]), { saved: 1 });
  const g = await get(K.A, T.vw);
  eq(g.answers.map((a: J) => [a.kind, a.title, a.answer]).sort(), [["ps", T1, "가상 학생 답 하나"], ["record", T2, "가상 생기부 답"]]);
  eq((ok200(await W(T.vw, "admIqList")).rows as J[]).find((x) => x.track_id === K.A)!.answered, { ps: 1, record: 1 });
  // 다시 만든 뒤 남은 옛 답(지금 질문에 없는 제목)은 목록 답 수에 세지 않는다 — 탭과 같은 수(PR #57 검수)
  await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${K.A}, 'ps', '📝 Q8. [옛 - 질문] 가상', '가상 옛 답')`;
  eq((ok200(await W(T.vw, "admIqList")).rows as J[]).find((x) => x.track_id === K.A)!.answered, { ps: 1, record: 1 }, "옛 답은 세지 않음");
  await sql`delete from admission.interview_answers where track_id = ${K.A} and question_title = '📝 Q8. [옛 - 질문] 가상'`;
  for (const bad of [[{ title: T1 }], [{ title: 1, answer: "가상" }], "가상"]) {
    let e2: J = {};
    try { await stu(K.A, "ps", bad as never); } catch (e) { e2 = e as J; }
    eq(e2.status, 400, "칸 모양이 틀리면 거부");
  }
}});

// 6-14 답 첨삭(색·메모): 표 admission.interview_annotations(0022), 동작 admIqAnnotSave·admIqAnnotDelete(iq_annots.ts), 보기 admIqGet·stuIqGet.
//   이 앞 시험이 남긴 자료: K.A 자소서 질문 [T1, T2] · 답 ps T1 = AN1, record T2 = '가상 생기부 답'.
const AN1 = "가상 학생 답 하나";
const AB = { track_id: 0, kind: "ps", question_title: T1, quote: "답 하나", occurrence: 0, color: "green", memo: "가상 메모 하나" };
Deno.test({ name: "답 첨삭(6-14): 권한(열람 403·다른 센터·작업공간 404) · 달기 검사(답에서 못 찾음·질문 바뀜 409) · 고치기(색·메모만·ver 409) · 지우기 · 학생 링크 읽기만 · 끝낸 학생 · 기록에 글 없음", ...opts, fn: async () => {
  const base = { ...AB, track_id: K.A };
  eq((await get()).annotations, [], "처음엔 빈 목록");
  eq((await W(T.vw, "admIqAnnotSave", base)).status, 403, "열람은 달 수 없음");
  eq((await W(T.vw, "admIqAnnotDelete", { track_id: K.A, id: 1, ver: 1 })).status, 403, "열람은 지울 수 없음");
  eq((await W(T.sed, "admIqAnnotSave", { ...base, track_id: K.B })).status, 404, "맡지 않은 센터");
  eq((await W(T.owner, "admIqAnnotSave", base, "yonsei")).status, 404, "작업공간 B");
  for (const [bad, st] of [[{ quote: "없는 가상 문장" }, 409], [{ occurrence: 1 }, 409], [{ question_title: "📝 Q9. [없는 - 질문] 가상" }, 409], [{ color: "yellow" }, 400],
    [{ quote: " " }, 400], [{ occurrence: -1 }, 400], [{ kind: "x" }, 400], [{ quote: "가".repeat(2001) }, 400]] as [J, number][]) {
    eq((await W(T.ed, "admIqAnnotSave", { ...base, ...bad })).status, st, JSON.stringify(bad).slice(0, 60));
  }
  const a1 = ok200(await W(T.ed, "admIqAnnotSave", base)), a2 = ok200(await W(T.ed, "admIqAnnotSave", { ...base, quote: "가상", color: "red", memo: "" }));
  const a3 = ok200(await W(T.ad, "admIqAnnotSave", { ...base, kind: "record", question_title: T2, quote: "생기부 답", color: "blue", memo: "" }));
  eq([a1.ver, a2.ver, a3.ver], [1, 1, 1]);
  const pick = (g: J) => g.annotations.map((x: J) => [x.id, x.kind, x.question_title, x.quote, x.occurrence, x.color, x.memo, x.ver]);
  eq(pick(await get(K.A, T.vw)), [[a1.id, "ps", T1, "답 하나", 0, "green", "가상 메모 하나", 1], [a2.id, "ps", T1, "가상", 0, "red", "", 1], [a3.id, "record", T2, "생기부 답", 0, "blue", "", 1]]);
  ok(AN1.includes("답 하나"));
  // 고치기: 색·메모만(문장 자리는 그대로), ver 1 → 2. 옛 ver 는 409, 없는 번호·다른 등록 줄 번호는 404
  eq(ok200(await W(T.ed, "admIqAnnotSave", { track_id: K.A, id: a1.id, ver: 1, color: "blue", memo: "가상 고친 메모", quote: "가상 바꾸려는 문장" })).ver, 2);
  const r = await W(T.ad, "admIqAnnotSave", { track_id: K.A, id: a1.id, ver: 1, color: "red" });
  eq([r.status, r.json.code, /먼저 고쳤/.test(r.json.error)], [409, "conflict", true]);
  eq((await W(T.ed, "admIqAnnotSave", { track_id: K.A, id: 999999999, ver: 1, color: "red" })).status, 404);
  eq((await W(T.ed, "admIqAnnotSave", { track_id: K.B, id: a1.id, ver: 2, color: "red" })).status, 404, "다른 학생 줄로는 못 고침");
  eq((await W(T.ed, "admIqAnnotSave", { track_id: K.A, id: a1.id, color: "red" })).status, 400, "ver 없음");
  const [row] = await sql`select quote, occurrence, color, memo, ver, created_by, updated_by, workspace_id from admission.interview_annotations where id = ${a1.id}`;
  eq({ ...row }, { quote: "답 하나", occurrence: 0, color: "blue", memo: "가상 고친 메모", ver: 2, created_by: "qed@test.kr", updated_by: "qed@test.kr", workspace_id: "weiz" });
  // 학생 링크: 지금 질문의 첨삭만 읽기(쓴 사람·버전은 안 보냄). 첨삭을 바꾸는 동작은 링크로 부를 수 없음
  await sql`insert into admission.interview_annotations (workspace_id, track_id, kind, question_title, quote, color) values ('weiz', ${K.A}, 'ps', '📝 Q7. [지난 - 질문] 가상', '가상', 'red')`;
  eq((await get(K.A, T.vw)).annotations.length, 4, "선생님은 지난 제목 것도 받음(화면이 질문마다 거름)");
  //   링크는 학생마다 하나이고 관리 중인 가장 최근 학년도 줄을 연다 → 2029 줄을 잠시 끝냄으로 두어 2028 줄(K.A)을 보게 한다
  await sql`update people.student_tracks set status = 'done' where id = ${K.A9}`;
  const link = ok200(await W(T.ad, "admLink", { track_id: K.A })).token as string;
  const sg = ok200(await call({ action: "stuIqGet", link }));
  eq(sg.sets.map((x: J) => x.kind).sort(), ["ps", "record"], "링크가 2028 줄을 엶");
  eq(sg.annotations.map((x: J) => x.id), [a1.id, a2.id, a3.id], "지금 질문 것만");
  eq(Object.keys(sg.annotations[0]).sort(), ["basis", "color", "created_at", "id", "kind", "memo", "occurrence", "question_title", "quote"]);
  for (const a of ["admIqAnnotSave", "admIqAnnotDelete"]) {
    const x = await call({ action: a, link, ...base, id: a1.id, ver: 2 });
    ok(x.status === 401 || x.status === 403, `학생 링크로 ${a}: ${x.status}`);
  }
  eq((await sql`select count(*)::int as n, max(ver)::int as v from admission.interview_annotations where track_id = ${K.A}`)[0], { n: 4, v: 2 }, "링크로 바뀐 것 없음");
  await sql`update people.student_tracks set status = 'active' where id = ${K.A9}`;
  // 지우기: 옛 ver 409 · 맞는 ver 200 · 다시 하면 404 · 학생 답은 그대로
  eq((await W(T.ed, "admIqAnnotDelete", { track_id: K.A, id: a1.id, ver: 1 })).json.code, "conflict");
  ok200(await W(T.ed, "admIqAnnotDelete", { track_id: K.A, id: a2.id, ver: 1 }));
  eq((await W(T.ed, "admIqAnnotDelete", { track_id: K.A, id: a2.id, ver: 1 })).status, 404);
  eq((await get()).answers.find((x: J) => x.kind === "ps" && x.title === T1)?.answer, AN1, "학생 답은 바뀌지 않음");
  // 끝낸 학생: 달기·고치기·지우기 모두 409 track_done, 보기는 됨
  await sql`update people.student_tracks set status = 'done' where id = ${K.A}`;
  try {
    for (const [a, b] of [["admIqAnnotSave", base], ["admIqAnnotSave", { track_id: K.A, id: a1.id, ver: 2, color: "red" }], ["admIqAnnotDelete", { track_id: K.A, id: a1.id, ver: 2 }]] as [string, J][]) {
      eq((await W(T.ed, a, b)).json.code, "track_done", a);
    }
    eq((await get(K.A, T.vw)).annotations.length, 3);
  } finally { await sql`update people.student_tracks set status = 'active' where id = ${K.A}`; }
  const logs = await sql`select action, detail::text as d from core.audit_log where action like '예상질문 첨삭%'`;
  eq(logs.map((x) => x.action).sort(), ["예상질문 첨삭 고치기", "예상질문 첨삭 달기", "예상질문 첨삭 달기", "예상질문 첨삭 달기", "예상질문 첨삭 삭제"]);
  ok(!logs.some((x) => /가상|답 하나|생기부 답|📝/.test(x.d)), "기록에 문장·메모·질문 제목 없음");
}});

// 동시(race): 같은 ver 로 두 선생님이 고치기 → 하나만(다른 쪽 409, ver 는 2 하나) · 고치기↔지우기 → 하나만 · 같이 지우기 → 하나만(다른 쪽 404) · 같이 달기 → 둘 다.
//   회수: 잠금 없이 'ver 조건 update/delete' 한 줄이 지키므로 겹침 순서(앞·뒤 출발 뒤집기 포함) 양쪽이 나오게 5~6회.
Deno.test({ name: "답 첨삭 동시 저장(race): 고치기×고치기 · 고치기×지우기 · 지우기×지우기 · 달기×달기", ...opts, fn: async () => {
  const mk = async () => (await sql`insert into admission.interview_annotations (workspace_id, track_id, kind, question_title, quote, color)
    values ('weiz', ${K.A}, 'ps', ${T1}, '가상', 'red') returning id::int as id`)[0].id as number;
  const edit = (id: number, c: string) => W(T.ed, "admIqAnnotSave", { track_id: K.A, id, ver: 1, color: c });
  const del = (id: number) => W(T.ad, "admIqAnnotDelete", { track_id: K.A, id, ver: 1 });
  const verOf = async (id: number) => (await sql`select ver, color from admission.interview_annotations where id = ${id}`)[0];
  await race(["admIqAnnotSave"], { rounds: 6, setup: mk, calls: [(id) => edit(id, "green"), (id) => edit(id, "blue")], statuses: [200, 409],
    check: async (rs, id) => eq({ ...await verOf(id) }, { ver: 2, color: rs[0].status === 200 ? "green" : "blue" }) });
  let editWon = 0, delWon = 0;
  await race(["admIqAnnotSave", "admIqAnnotDelete"], { rounds: 6, setup: mk, ok: 1, calls: [(id) => edit(id, "green"), (id) => del(id)],
    check: async ([e, d], id) => {
      const x = await verOf(id);
      if (e.status === 200) { editWon++; eq([d.status, d.json.code, x?.ver], [409, "conflict", 2]); } else { delWon++; eq([e.status, d.status, x], [404, 200, undefined]); }
    } });
  console.log(`첨삭 고치기↔지우기 6판: 고치기 먼저 ${editWon} · 지우기 먼저 ${delWon}`);
  await race(["admIqAnnotDelete"], { rounds: 5, setup: mk, calls: same(2, (id: number) => del(id)), statuses: [200, 404], check: async (_, id) => eq(await verOf(id), undefined) });
  const n0 = (await sql`select count(*)::int as n from admission.interview_annotations where track_id = ${K.A}`)[0].n;
  await race(["admIqAnnotSave"], { rounds: 3, calls: same(2, () => W(T.ed, "admIqAnnotSave", { ...AB, track_id: K.A, quote: "가상", color: "red", memo: "" })), statuses: [200, 200] });
  eq((await sql`select count(*)::int as n from admission.interview_annotations where track_id = ${K.A}`)[0].n, n0 + 6, "같이 단 첨삭은 모두 남음");
  // 다시 보내기 열쇠(항목 128): 같은 열쇠면 또 달지 않고 처음 것(번호·판)을 알려 줌 · 같은 열쇠 둘이 같은 순간이면 한 줄 · 틀린 열쇠 400
  const kb = { ...AB, track_id: K.A, quote: "가상", color: "blue", memo: "", client_key: crypto.randomUUID() };
  const k1 = ok200(await W(T.ed, "admIqAnnotSave", kb)), k2 = ok200(await W(T.ed, "admIqAnnotSave", kb));
  eq([k2.id, k2.ver, k2.again], [k1.id, 1, true]);
  // 처음 것이 그사이 지워졌으면 같은 열쇠로 다시 보내도 404 가 아니라 새로 단다(#168 확인 검수 N5)
  ok200(await W(T.ed, "admIqAnnotDelete", { track_id: K.A, id: k1.id, ver: k1.ver }));
  const k3 = ok200(await W(T.ed, "admIqAnnotSave", kb)), k4 = ok200(await W(T.ed, "admIqAnnotSave", kb));
  eq([k3.id !== k1.id, k3.again ?? false, k4.id, k4.again], [true, false, k3.id, true], "지운 뒤 다시 = 새 줄 하나, 그 뒤 다시 보내면 그 새 줄");
  eq((await sql`select count(*)::int as n from admission.interview_annotations where id in (${k1.id}, ${k3.id})`)[0].n, 1);
  eq((await W(T.ed, "admIqAnnotSave", { ...kb, client_key: "짧음" })).status, 400);
  await race(["admIqAnnotSave"], { rounds: 3, setup: () => crypto.randomUUID(), calls: same(2, (ck: string) => W(T.ed, "admIqAnnotSave", { ...kb, client_key: ck })), statuses: [200, 200],
    check: async (rs) => { eq(rs[0].json.id, rs[1].json.id, "같은 줄"); eq(rs.filter((r) => r.json.again).length, 1); } });
}});

Deno.test({ name: "초기화: 관리만 · 학생 답이 있으면 원장만(관리 403 has_answers — 다시 만들기와 같은 규칙) · 그 종류 질문과 그 질문들에 쓴 답만 지움(다른 종류·지난 질문의 답은 남음) · 없으면 404", ...opts, fn: async () => {
  await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${K.A}, 'ps', '📝 Q7. [지난 - 질문] 가상', '가상 지난 답')`;
  eq((await W(T.ed, "admIqReset", { track_id: K.A, kind: "ps" })).status, 403);
  const an0 = (await sql`select count(*)::int as n from admission.interview_annotations where track_id = ${K.A}`)[0].n;
  const [before] = await sql`select questions_json as q, created_at from admission.interviews where track_id = ${K.A} and kind = 'ps' and basis = ''`;
  // 지금 질문에 쓴 학생 답이 1개 → 관리는 막힘(서버에서 — 지우지 않고 지난 묶음 줄도 없음), 원장만 지움(총괄 msg_6193d5f6fc2e (가))
  const h0 = (await sql`select count(*)::int as n from admission.interview_history where track_id = ${K.A} and kind = 'ps'`)[0].n;
  const rb = await W(T.ad, "admIqReset", { track_id: K.A, kind: "ps" });
  eq([rb.status, rb.json.code], [403, "has_answers"], "관리: 답이 있으면 초기화 막힘");
  ok(/학생 답이 1개 있어/.test(rb.json.error) && /원장만/.test(rb.json.error), "까닭에 답 수와 원장만");
  eq((await sql`select count(*)::int as n from admission.interviews where track_id = ${K.A} and kind = 'ps'`)[0].n, 1, "막히면 그대로");
  eq((await sql`select count(*)::int as n from admission.interview_history where track_id = ${K.A} and kind = 'ps'`)[0].n, h0, "막히면 지난 묶음 줄도 없음");
  // 확인 창이 말한 답 수(answers)보다 지금 답이 많으면 원장도 지우지 않고 새 수를 알림(전수조사 169) · 빈칸 답은 세지 않음
  await sql`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${K.A}, 'ps', ${T2}, ' ') on conflict (track_id, kind, basis, question_title) do update set answer = ' '`;
  const kept = async () => (await sql`select (select count(*) from admission.interviews where track_id = ${K.A} and kind = 'ps')::int as q, (select count(*) from admission.interview_answers where track_id = ${K.A} and kind = 'ps')::int as a`)[0];
  const k0 = await kept(), grew = await W(T.owner, "admIqReset", { track_id: K.A, kind: "ps", answers: 0 });
  eq([grew.status, grew.json.code], [409, "answers_grew"], "원장: 0개라고 물었는데 1개면 지우지 않음");
  ok(/0개에서 1개가 되었습니다/.test(grew.json.error), `새 수가 글에: ${grew.json.error}`);
  eq(await kept(), k0, "질문 · 답 그대로");
  eq((await sql`select count(*)::int as n from admission.interview_history where track_id = ${K.A} and kind = 'ps'`)[0].n, h0, "막히면 지난 묶음 줄도 없음");
  eq((await W(T.owner, "admIqReset", { track_id: K.A, kind: "ps", answers: "가상" })).status, 400);
  // 화면이 본 묶음(seen_at = 만든 때)이 아니면 지우기 · 다시 만들기 모두 409(목록 98번 — 다른 분이 방금 만든 질문을 모르고 지우거나 덮지 않게). 학생 화면 값 · 목록 값 둘 다 같은 묶음으로 봄
  const at1 = (await get()).sets.find((x: J) => x.kind === "ps").created_at, at2 = ok200(await W(T.ad, "admIqList")).rows.find((x: J) => x.track_id === K.A).sets.ps.at;
  for (const at of [at1, at2]) eq((await W(T.owner, "admIqReset", { track_id: K.A, kind: "ps", answers: 0, seen_at: at })).json.code, "answers_grew", `같은 묶음: ${at}`);
  const jobs = async () => (await sql`select count(*)::int as n from core.jobs where kind = 'iq_ps'`)[0].n, j0 = await jobs(), other = new Date(new Date(at1).getTime() - 1000).toISOString();
  for (const [a, more] of [["admIqReset", { answers: 1 }], ["admIqAi", { redo: true }]] as [string, J][]) {
    const x = await W(T.owner, a, { track_id: K.A, kind: "ps", ...more, seen_at: other });
    eq([x.status, x.json.code], [409, "conflict"], `${a}: ${x.json.error}`);
  }
  eq([await kept(), await jobs()], [k0, j0], "질문 · 답 그대로, AI 작업도 안 만듦");
  eq((await W(T.owner, "admIqReset", { track_id: K.A, kind: "ps", seen_at: "가상" })).status, 400);
  eq((await W(T.ad, "admIqReset", { track_id: K.A, kind: "ps", answers: 0 })).json.code, "has_answers", "관리는 전처럼 원장만");
  eq(ok200(await W(T.owner, "admIqReset", { track_id: K.A, kind: "ps", answers: 1 })).deleted, { questions: 2, answers: 1 }, "빈칸 답은 세지 않음");
  // 지우기 전 질문 묶음은 지난 묶음 표에 남음(0043 — 답 지우기는 그대로, 총괄 msg_d224a6557dcf)
  const [h] = await sql`select questions_json as q, created_at, answered, why, replaced_by from admission.interview_history where track_id = ${K.A} and kind = 'ps' order by id desc limit 1`;
  eq([h.q, +h.created_at, h.answered, h.why, h.replaced_by], [before.q, +before.created_at, 1, "reset", "owner@test.kr"], "초기화 전 묶음이 그대로 남음");
  eq((await sql`select count(*)::int as n from admission.interview_annotations where track_id = ${K.A}`)[0].n, an0, "첨삭은 초기화로 지우지 않음(원본과 같음)");
  const g = await get();
  eq([g.sets.map((s: J) => s.kind), g.answers.map((a: J) => a.title).sort()], [["record"], ["📝 Q7. [지난 - 질문] 가상", T2].sort()]);
  eq((await W(T.ad, "admIqReset", { track_id: K.A, kind: "ps" })).status, 404, "이미 지움");
}});

Deno.test({ name: "끝낸·보관 학생: 만들기·초기화·학생 답 저장 모두 거부 · 보기는 됨", ...opts, fn: async () => {
  await sql`update people.student_tracks set status = 'done' where id = ${K.A}`;
  try {
    for (const a of ["admIqAi", "admIqReset"]) {
      const r = await W(T.ad, a, { track_id: K.A, kind: "record", req: "d1", redo: true });
      eq([r.status, r.json.code], [409, "track_done"], a);
      ok(/입시를 끝냈거나/.test(r.json.error) && !/숨/.test(r.json.error));
    }
    ok200(await W(T.vw, "admIqGet", { track_id: K.A }));
    let err: J = {};
    try { await db(async (tx) => I.saveAnswers(tx, await L.essayCtx(tx, K.A), "", "record", "", [{ title: T2, answer: "가상" }])); } catch (e) { err = e as J; }
    eq([err.code, /선생님께/.test(err.message)], ["track_done", true]);
  } finally { await sql`update people.student_tracks set status = 'active' where id = ${K.A}`; }
}});

Deno.test({ name: "채점 근거: 점수도 근거도 빈 옮겨 온 기록은 카드도 영역 점수 줄도 없이 저장된 글만 · 근거나 점수가 하나라도 있으면 전과 같이 30개", ...opts, fn: async () => {
  const rep = "가상 옛 총평입니다.\n\n**학업역량 (210점 만점)**: 12 점";
  const add = async (engine: string, total: number | null, ex: J) => (await sql`insert into admission.diagnoses (student_id, engine, stage, total, extracted_json, scores_json, report_md)
    values (${S.A}, ${engine}, 'ALL', ${total}, ${sql.json(ex)}, '{}', ${rep}) returning id::int as id`)[0].id as number;
  const ids: number[] = [], see = async (t: string, id: number) => ok200(await W(t, "admSciBasis", { student_id: S.A, diagnosis_id: id })).basis;
  try {
    for (const engine of ["sci", "record"]) {
      const none = await add(engine, null, {}); ids.push(none);
      for (const t of [T.ad, T.vw]) { const b = await see(t, none); eq([b.none, b.total, b.cards, b.missing, b.recomputed, b.report.trim()], [true, null, [], [], false, "가상 옛 총평입니다."], engine); }
      for (const [total, ex] of [[0, {}], [null, { schoolViolence: "해당 사항 없음" }]] as [number | null, J][]) {
        const id = await add(engine, total, ex); ids.push(id);
        const b = await see(T.ad, id); eq([b.none, b.cards.length], [undefined, 30], `${engine} 점수 ${total} · 근거 ${JSON.stringify(ex)}`);
      }
    }
  } finally { await sql`delete from admission.diagnoses where id = any(${ids}::int[])`; }
}});

Deno.test({ name: "점수 근거 머리의 학생 연락처: 입력 이상(= [연락처] 표를 볼 수 있는 권한)에게만 · 맡지 않은 센터는 404 · 열람 응답에는 칸도 번호도 없음", ...opts, fn: async () => {
  const [was] = await sql`select student_phone, parent_phone from people.students where id = ${S.A}`;
  await sql`update people.students set student_phone = '010-0000-7777', parent_phone = '010-0000-8888' where id = ${S.A}`;
  try {
    for (const t of [T.vw, T.ed, T.sed, T.ad, T.owner]) {
      const sees = (await W(t, "admContacts")).status === 200, r = ok200(await W(t, "admSciBasis", { student_id: S.A })), raw = JSON.stringify(r);
      eq(["student_phone" in r, r.student_phone ?? "", raw.includes("010-0000-8888")], [sees, sees ? "010-0000-7777" : "", false], "표와 같은 판정 · 학부모 연락처는 보내지 않음");
      if (!sees) ok(!raw.includes("010-0000"), "열람 응답에 번호 없음");
    }
    eq([(await W(T.vw, "admContacts")).status, (await W(T.ed, "admContacts")).status], [403, 200], "두 쪽을 다 봄");
    eq((await W(T.sed, "admSciBasis", { student_id: S.B })).status, 404, "맡지 않은 센터");
  } finally { await sql`update people.students set student_phone = ${was.student_phone}, parent_phone = ${was.parent_phone} where id = ${S.A}`; }
}});

Deno.test({ name: "채점 근거(P-3): 옛 과학고 결과를 원본 화면처럼 · 관리 = 점수·설명·소계 · 그 밖 = 점수 · 배점을 뺀 카드(새 진단도 같음) · 보고서 다듬기 · 없으면 빈 화면", ...opts, fn: async () => {
  const a = ok200(await W(T.ad, "admSciBasis", { student_id: S.A }));
  const [rec] = await sql`insert into admission.diagnoses (student_id, engine, stage, total, extracted_json, scores_json) values (${S.A}, 'record', 'ALL', 222, '{}', '{}') returning id::int as id`;
  try {
    for (const t of [T.vw, T.ed, T.sed]) {
      const v = ok200(await W(t, "admSciBasis", { student_id: S.A, diagnosis_id: a.basis.id })), raw = JSON.stringify(v.basis.cards);
      eq([v.list.length, v.basis.id, v.basis.engine, v.basis.cards.length], [2, a.basis.id, "sci", 30], "고르기에는 새 진단도");
      ok(v.basis.cards.every((c: J) => Object.keys(c).sort().join() === "quote,title"), "점수 · 배점 · 탐색 범위 · 설명 칸이 응답에 없음");
      ok(!/소계|\(-\d+점\)/.test(raw) && raw.includes("가상 깊은 탐구"), raw.slice(0, 400));
      ok(!/SYSTEM_DATA|가상 관리자 전용|999/.test(v.basis.report) && v.basis.report.includes("가상 보고서"));
      const nw = ok200(await W(t, "admSciBasis", { student_id: S.A })).basis;
      eq([nw.id, nw.engine, nw.cards.length, nw.cards.every((c: J) => Object.keys(c).sort().join() === "quote,title")], [rec.id, "record", 30, true], "가장 최근 = 새 진단도 점수 없는 카드");
      eq((await W(t, "admSciBasis", { student_id: S.A, diagnosis_id: 999999999 })).status, 404);
    }
  } finally { await sql`delete from admission.diagnoses where id = ${rec.id}`; }
  eq([a.list.length, a.basis.total, a.basis.missing_terms, a.basis.cards.length], [1, 301, true, 30]);
  eq(a.basis.cards[0].score, 25, "점수는 근거 JSON 에 계산을 다시 돌려 만듦(B 한 번 = -15)");
  ok(a.basis.cards[9].quote.some((q: string) => /소계 \d+점/.test(q)));
  ok(!a.basis.cards.some((c: J) => !c.range || /점|배점/.test(c.range)), "탐색 범위 글에 점수·배점 없음");
  ok(!/SYSTEM_DATA|가상 관리자 전용|999/.test(a.basis.report) && /\*\*학업역량 \(210점 만점\)\*\*: \d+ 점/.test(a.basis.report));
  eq(ok200(await W(T.ad, "admSciBasis", { student_id: S.B })).basis, null, "옛 결과가 없는 학생");
  eq((await W(T.ad, "admSciBasis", { student_id: S.A, diagnosis_id: 999999999 })).status, 404);
}});

Deno.test({ name: "글 속 점수 글자: 입시 관리가 아닌 계정의 [점수 근거] · 결과표 두 가지 · 진단 보기 · 학생 화면 응답에 '숫자+점'은 예외(영역 세 줄 · 총점) 말고 0개 · 관리는 그대로(원장님 12-29)", ...opts, fn: async () => {
  const FORMS = ["출결 (성실성: +3점, 태도: -2점) / 5점", "수학 성취도: 25점 / 40점", "- **독서활동**: 3점", "소계: 3점", "40점 만점에 25점", "수학 B -15점", "지각 (−10점 × 2회)", "동아리 [+3점]",
    "25/40점", "배점 40점, 남은 점수 4점", "수학에서 15점을 잃었습니다.", "**수학 25점**", "가상 (최대 +3점) 활동", "총점 **310**점으로 충분", "수학 (**+3**점) 보완",
    '> "[2-1학기] 소계 3점 (깊은 탐구: +3점)"', '> "수학 B (-15점)", "국어 B (-10점)"'];
  const txt = "가상 머리 글\n" + FORMS.join("\n") + "\n가상 끝 글", one = FORMS.join(" · ");
  const BAD = ["총점은 310점으로 목표 320점에 10점이 모자랍니다.", "남은 점수가 4점뿐이라 어렵습니다.", "수학은 25/40 입니다.", "독서로 (+3) 오릅니다.", "수학은 **25**점입니다.", "총점 **310**점으로 충분합니다."].join(" "), AI = "가상 앞 문장. " + BAD + " 가상 뒤 문장.";
  const old = "# 가상 채점\n**학업역량 (210점 만점)**: 999 점\n**진로적합성 (75점 만점)**: 999 점\n**인성 (115점 만점)**: 999 점\n**🔥 종합 생기부 평가 점수**: 999 점 / 400점 만점\n" + txt;
  const ex = { mathGrades: ["2-1 수학 B (-15점)", "2-2 수학 C (-25점)"], mathSeteukExtracted: { "2-1": { deepArr: ["가상 깊은 탐구 (+3점)"], basicArr: ["가상 기본 25점 / 40점"], negativeArr: ["가상 아쉬움 -2점"] } }, careerGoalsExtracted: ["가상 과학자 5점"] };
  const sc = scoreByStage(ex, "B"), gate = { ...gateByStage(ex, "B"), message: "가상 관문 " + one, reasons: ["수학 B (-15점)"] };
  const adv = { summary: txt + "\n" + AI, itemAdvice: [{ no: 1, title: "수학 성취도", advice: AI + " " + one, examples: ["가상 사례 (+3점)"] }], finalChecks: [one], penaltyWarnings: [one],
    roadmap: [{ what: "가상 할 일 " + one, how: AI, why: AI, term: "2-2" }] };
  const ids: J = {};
  for (const [k, engine, st, rep, s, a] of [["sci", "sci", "ALL", old, null, null], ["rec", "record", "B", txt, { ...sc, gate }, adv]] as [string, string, string, string, unknown, unknown][]) {
    ids[k] = (await sql`insert into admission.diagnoses (student_id, engine, stage, total, extracted_json, report_md, scores_json, advice_json)
      values (${S.A}, ${engine}, ${st}, 201, ${sql.json(ex as never)}, ${rep}, ${sql.json((s ?? {}) as never)}, ${a ? sql.json(a as never) : null}) returning id::int as id`)[0].id;
  }
  const count = (v: unknown) => (JSON.stringify(v).replace(/[*_`~]/g, "").match(/\d\s*점/g) ?? []).length;
  try {
    const res = async (t: string) => ({
      basis: ok200(await W(t, "admSciBasis", { student_id: S.A, diagnosis_id: ids.sci })), basisRec: ok200(await W(t, "admSciBasis", { student_id: S.A, diagnosis_id: ids.rec })),
      parent: ok200(await W(t, "admReport", { diagnosis_id: ids.rec, mode: "parent" })), teacher: ok200(await W(t, "admReport", { diagnosis_id: ids.rec, mode: "teacher" })),
      rec: ok200(await W(t, "admDiagGet", { diagnosis_id: ids.rec })), sci: ok200(await W(t, "admDiagGet", { diagnosis_id: ids.sci })), student: ok200(await W(t, "admStudent", { student_id: S.A })),
    });
    for (const t of [T.vw, T.ed, T.sed]) {
      const r = await res(t);
      const four = (x: J): string[] => { const all = (x.report as string).split("\n"), hit = all.filter((l) => /^\*\*(학업역량|진로적합성|인성|🔥 종합 생기부 평가 점수)/.test(l)); x.report = all.filter((l) => !hit.includes(l)).join("\n"); return hit; };
      const own = four(r.basis.basis), ownRec = four(r.basisRec.basis);
      eq([own.length, ownRec.length], [4, 4], "영역 세 줄과 총점은 남음");
      ok(ownRec[3].includes("201 점 / 400점 만점"), ownRec.join(" | "));
      ok(own.every((l) => !l.includes("999")) && own[3].includes("201 점 / 400점 만점"), "저장된 글이 아니라 숫자 칸에서: " + own.join(" | "));
      for (const [k, v] of Object.entries(r)) eq(count(v), 0, `${k}: ${JSON.stringify(v).match(/.{0,60}\d\s*점.{0,30}/)?.[0]}`);
      ok(/가상 머리 글/.test(r.basis.basis.report) && /가상 끝 글/.test(r.basis.basis.report) && /독서활동/.test(r.basis.basis.report), r.basis.basis.report);
      ok(JSON.stringify(r.basis.basis.cards).includes("가상 깊은 탐구") && r.teacher.report.roadmap.tasks[0].what.startsWith("가상 할 일"), "글은 남고 점수만 빠짐");
      const g = r.teacher.report, want = "가상 앞 문장. 가상 뒤 문장.";
      eq([g.roadmap.tasks[0].why, g.roadmap.tasks[0].how, r.parent.report.roadmap.tasks[0].how], [want, want, want], "AI 글은 점수가 든 문장째 빠짐");
      ok([g.advice.summary, g.advice.items[0].advice, r.rec.diagnosis.summary].every((x: string) => x.includes(want)), "총평 · 조언도");
    }
    const a = await res(T.ad);
    for (const k of ["basis", "basisRec", "teacher", "rec"] as const) ok(count(a[k]) > 0, "관리에게는 지금처럼: " + k);
    eq(count(a.parent), 0, "학부모용은 관리가 열어도(종이로 나감)");
  } finally { await sql`delete from admission.diagnoses where id in ${sql([ids.sci, ids.rec].filter(Boolean))}`; }
}});

// 면접 답 확인 대기(iqReviewWait): 질의 모양을 바꾸기 전 것과 무작위 자료로 견준다(홈 · 목록이 같이 쓰는 함수). 자료는 거래 안에서만 만들고 되돌린다
Deno.test({ name: "답 확인 대기: 바꾸기 전 질의와 결과가 같음(무작위 가상 등록 줄 400 × 3 · 빈 답 · 옛 질문의 답 · 첨삭과 같은 때 · 두 기준 · 질문 없음)", ...opts, fn: async () => {
  const { iqReviewWait } = await import("../../supabase/functions/api/areas/admission/interview.ts");
  let seed = 20270101;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, pick = <V>(a: V[]): V => a[Math.floor(rnd() * a.length)];
  const before = async (tx: typeof sql, tids: number[]) => new Set((await tx`with q as (select i.track_id, i.kind, i.basis, left('📝 Q' || coalesce(nullif(q->>'qNum', ''), '?') || '. [' || coalesce(nullif(q->>'mainCategory', ''), '대분류 없음') || ' - '
           || coalesce(nullif(q->>'subCategory', ''), '중분류 없음') || '] ' || coalesce(nullif(q->>'subTitle', ''), '소제목 없음'), 1000) as title
          from unnest(${tids}::bigint[]) t(id) join admission.interviews i on i.track_id = t.id cross join jsonb_array_elements(i.questions_json) q),
        a as (select q.track_id, q.kind, q.basis, max(x.updated_at) as at
          from q join admission.interview_answers x on x.track_id = q.track_id and x.kind = q.kind and x.basis = q.basis and x.question_title = q.title
          where trim(x.answer) <> '' group by 1, 2, 3),
        n as (select x.track_id, x.kind, x.basis, max(x.updated_at) as at from unnest(${tids}::bigint[]) t(id) join admission.interview_annotations x on x.track_id = t.id group by 1, 2, 3)
    select distinct a.track_id::int as track_id from a left join n using (track_id, kind, basis) where n.at is null or n.at < a.at`).map((r) => r.track_id as number));
  const at = (m: number) => new Date(Date.UTC(2027, 0, 1, 0, m)).toISOString();
  for (let round = 0; round < 3; round++) {
    await sql.begin(async (x) => {
      const tx = x as unknown as typeof sql;
      const tids = (await tx`with s as (insert into people.students (workspace_id, name, center_id) select 'weiz', '가상대기' || g, (select min(id) from org.centers where workspace_id = 'weiz') from generate_series(1, 400) g returning id)
        insert into people.student_tracks (student_id, track, school_year) select id, 'sci', 2031 from s returning id::int as id`).map((r) => r.id as number);
      const iv: J[] = [], an: J[] = [], no: J[] = [];
      for (const t of tids) {
        for (const [kind, basis] of [["record", ""], ["record", "gifted"], ["ps", ""]]) {
          if (rnd() < 0.3) continue;
          const qs = Array.from({ length: pick([0, 1, 3, 10]) }, (_, i) => ({ ...(rnd() < 0.1 ? {} : { qNum: i + 1 }), ...(rnd() < 0.2 ? { mainCategory: "" } : { mainCategory: "가상대" }), subCategory: pick(["가상중", ""]), subTitle: pick(["가상소", "", "가상 긴 제목 ".repeat(150)]), mainQuestion: "가상" }));
          const titles = [...new Set([...qs.map((q) => I.questionTitle(q as never)), "📝 Q1. [옛대 - 옛중] 옛 질문"])], put = (a: J[], p: number, more: () => J) => titles.forEach((title) => rnd() < p && a.push({ track_id: t, kind, basis, question_title: title, updated_at: at(Math.floor(rnd() * 6)), ...more() }));
          if (rnd() < 0.95) iv.push({ track_id: t, kind, basis, questions_json: tx.json(qs as never) }); // 가끔 질문 묶음 없이 답만
          put(an, pick([0, 0.3, 1]), () => ({ answer: pick(["가상 답", "", "   ", "\n", " 가상 "]) }));
          put(no, pick([0, 0, 0.3]), () => ({ workspace_id: "weiz", quote: "가상", color: "red" }));
        }
      }
      await tx`insert into admission.interviews ${tx(iv as never)}`;
      await tx`insert into admission.interview_answers ${tx(an as never)}`;
      await tx`insert into admission.interview_annotations ${tx(no as never)}`;
      const want = [...await before(tx, tids)].sort((a, b) => a - b), some = tids.filter((t) => t % 3 === 0);
      ok(want.length > 40 && want.length < 360, `대기와 대기 아님이 섞임(${want.length})`);
      eq([...await iqReviewWait(x as never, tids)].sort((a, b) => a - b), want);
      eq([...await iqReviewWait(x as never, some)].sort((a, b) => a - b), want.filter((t) => t % 3 === 0), "일부 등록 줄만 물어도");
      eq((await iqReviewWait(x as never, [])).size, 0);
      throw new Error("되돌림");
    }).catch((e) => { if ((e as Error).message !== "되돌림") throw e; });
  }
}});

Deno.test({ name: "기록(감사)에 질문·답·생기부 글이 없음 · 정리", ...opts, fn: async () => {
  const logs = await sql`select action, detail::text as d from core.audit_log where action like '예상질문%'`;
  ok(logs.length >= 4);
  ok(!logs.some((x) => /가상 면접|가상 소제목|가상 학생 답|가상 생기부|가상질가/.test(x.d)), "글 없음");
  await sql`delete from admission.targets where track_id = any(${[K.A, K.A9, K.B]}::bigint[])`;
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and key in ('iq_ps', 'iq_record')`;
  await sql`delete from admission.essay_schools where workspace_id = 'weiz' and school_name = ${SCH}`;
  globalThis.fetch = real;
  await sql`update core.workspace_areas set ready = false where area = 'admission'`;
  await sql.end();
  await jwks.shutdown(); // 같은 JWKS 포트를 다음 시험 파일이 다시 연다: 앞 서버를 닫아 남은 연결과 부딪히지 않게(검수 PR #96 낮음-1)
}});
