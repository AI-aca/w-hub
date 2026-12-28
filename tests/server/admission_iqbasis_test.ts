// 항목 116 (나) 서버 시험: 생기부 기반 예상질문의 기준(영재학교용 = 2학년 2학기까지 생기부 C · 과학고용 = 3학년 1학기까지 생기부 ALL, 0025 basis).
//   ① 0025 처음 값: 영재학교만 지원한 등록 줄의 생기부 기반 묶음·답·첨삭 = 영재학교용, 그 밖 = 과학고용(''), 자소서 기반은 늘 '' · 두 번 돌려도 같음
//   ② 옛 과학고에서 옮긴 예상질문(기준 '')이 선생님 화면·목록·학생 링크에 과학고용으로 그대로 보임(답 포함)
//   ③ 그 기준의 생기부가 없으면 무엇이 없는지 말하고 멈춤(다른 학기 생기부로 대신 만들지 않음, AI 를 부르지 않음)
//   ④ 둘 다 지원: 영재학교용을 만들어도 과학고용 묶음·답을 덮지 않음 · 학생 답·첨삭·초기화가 묶음을 따름 · 묶음이 둘인데 기준이 없으면 409
//   ⑤ 영재학교만 지원한 학생: 기준을 보내지 않아도 영재학교용(2학년 2학기까지 생기부)으로 만들어짐 · 엑셀 백업 종류 칸에 기준
//   ⑥ 둘 다 지원(PR #151): 자소서 기반도 같은 기준으로 학교마다 — 영재학교 자소서만 최종 제출이면 영재학교용만 만들어지고(영재학교 글만 읽음), 과학고용은 까닭과 함께 멈춤 · 한 학교 학생은 전과 같음
// 자료는 모두 지어낸 가상 자료, AI 는 가짜 응답(실제로 부르지 않음). 로컬 Postgres(db_reset 후, 앞 시험 파일이 남긴 줄이 있어도 이 파일 것만 봄).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { testPort } from "../local/ports.mjs";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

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
serveJwks(JWKS_PORT);
const api = await import("../../supabase/functions/api/handler.ts");
const I = await import("../../supabase/functions/api/lib/admission_interview.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
const MIG = await Deno.readTextFile(new URL("../../supabase/migrations/0025_admission_work.sql", import.meta.url));
/** 0026 = 0025 다음(자소서 기반 영재학교용을 받게 기준 검사를 넓힘, PR #151) — 0025 를 다시 돌리면 이어서 돌린다(실제 순서와 같게) */
const MIG26 = await Deno.readTextFile(new URL("../../supabase/migrations/0026_admission_gifted_essay_status.sql", import.meta.url));

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await api.handle(new Request("http://x/api", {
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
const P = (action: string, link: string, b: J = {}) => call({ action, link, ...b });
const T: Record<string, string> = {}, S: Record<string, string> = {}, K: Record<string, number> = {}, L: Record<string, string> = {};

const q = (n: number, sub: string) => ({ qNum: n, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: sub, mainQuestion: `가상 질문 ${sub}`, intention: "가상 의도", tailQuestions: [] });
/** 옛 과학고에서 옮긴(기준 '') 질문 · 새로 만들 영재학교용 질문 */
const OLD = [q(1, "옛 과학고 하나"), q(2, "옛 과학고 둘")], NEW = [q(1, "영재 하나"), q(2, "영재 둘"), q(3, "영재 셋")];
const title = (x: J) => I.questionTitle(x as never);
const REC_C = "가상 2학년 2학기까지 생기부 글 가상중 가상기준영재 가상기준둘다", REC_ALL = "가상 3학년 1학기까지 생기부 글 가상중 가상기준영재 가상기준둘다";
const AI = { calls: [] as string[], reply: "" };
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
  const body = JSON.parse(String(init?.body));
  AI.calls.push((body.contents[0].parts as J[]).map((p) => p.text ?? "").join(""));
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: AI.reply }] } }] }));
}) as typeof fetch;
async function waitJob(id: string, k: number): Promise<J> {
  for (let i = 0; i < 100; i++) {
    const j = ok200(await W(T.ad, "admIqAiJob", { track_id: k, job_id: id })).job;
    if (!["queued", "running"].includes(j.status)) return j;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error("작업이 끝나지 않음");
}
const get = async (k: number) => ok200(await W(T.ad, "admIqGet", { track_id: k }));
const listRow = async (k: number) => (ok200(await W(T.ad, "admIqList")).rows as J[]).find((r) => r.track_id === k)!;

Deno.test({ name: "준비: 영역 켜기(시험 DB 만)·계정(관리)·AI 키·지시문(가짜)·가상 학생 셋(영재만·둘 다·과학고만)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const centers = ((await call({ action: "me", token: T.owner })).json.centers as J[]).filter((c) => c.workspace_id === "weiz");
  await login("bad@test.kr", "기준ad");
  ok200(await call({ action: "userSave", token: T.owner, email: "bad@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role: "admin", center_ids: null }] }));
  T.ad = await login("bad@test.kr", "기준ad");
  await sql`update core.workspace_areas set ready = true where area = 'admission'`;
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and key = 'iq_record'`;
  await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', 'iq_record', 1, '가상 지시문 iq_record')`;
  for (const k of ["영재", "둘다", "과고"]) {
    S[k] = ok200(await W(T.owner, "studentSave", { name: `가상기준${k}`, center_id: centers[0].id, school_name: "가상중학교" })).id;
    ok200(await W(T.owner, "studentTrackSave", { student_id: S[k], school_year: 2028 }));
    K[k] = (await sql`select id::int as id from people.student_tracks where student_id = ${S[k]} and track = 'sci'`)[0].id;
  }
  // 영재만 = 영재학교 지원학교만 · 둘 다 = 영재학교 + 과학고 · 과고 = 과학고만
  await sql`insert into admission.profiles (track_id, gifted_school) values (${K["영재"]}, '가상영재고'), (${K["둘다"]}, '가상영재고'), (${K["과고"]}, '')`;
  await sql`insert into admission.targets (track_id, school_name) values (${K["둘다"]}, '가상과고'), (${K["과고"]}, '가상과고')`;
  // 영재만: C·ALL 둘 다 있음(영재학교용은 C 만 읽어야 함) · 둘 다: C 만(과학고용 ALL 없음)
  await sql`insert into admission.record_files (student_id, stage, parsed_text, parsed_at, file_name) values
    (${S["영재"]}, 'C', ${REC_C}, now(), 'gasang-c.pdf'), (${S["영재"]}, 'ALL', ${REC_ALL}, now() + interval '1 second', 'gasang-all.pdf'),
    (${S["둘다"]}, 'C', ${REC_C}, now(), 'gasang-c.pdf')`;
  for (const k of ["영재", "둘다"]) L[k] = ok200(await W(T.ad, "admLink", { track_id: K[k] })).token as string;
}});

Deno.test({ name: "① 0025 처음 값: 영재학교만 지원 = 영재학교용(묶음·답·첨삭) · 그 밖 생기부 기반 = 과학고용 · 자소서 기반 '' · 두 번 돌려도 같음", ...opts, fn: async () => {
  // 0025 앞 모양(basis 칸 없음)으로 되돌린 뒤 옛 과학고에서 옮긴 것처럼 넣고 0025 를 다시 돌린다(시험 DB 만)
  //   한 트랜잭션으로 한다: 중간에 실패해도(예: 새 DB 가 아닌 DB 에서 0025 가 멈춤) basis 칸을 지운 채 끝나지 않고 처음 모양으로 돌아간다.
  await sql.begin(async (tx) => {
    for (const t of ["interview_annotations", "interview_answers", "interviews"]) await tx.unsafe(`alter table admission.${t} drop column basis`);
    for (const k of ["영재", "둘다", "과고"]) {
      await tx`insert into admission.interviews (track_id, kind, questions_json, base_version, created_by) values (${K[k]}, 'record', ${tx.json(OLD as never)}, '생기부 분석 기준', 'migration sci')`;
      await tx`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${K[k]}, 'record', ${title(OLD[0])}, ${"가상 옛 답 " + k})`;
    }
    await tx`insert into admission.interviews (track_id, kind, questions_json, created_by) values (${K["영재"]}, 'ps', ${tx.json(OLD as never)}, 'migration sci')`;
    await tx`insert into admission.interview_annotations (workspace_id, track_id, kind, question_title, quote, color) values ('weiz', ${K["영재"]}, 'record', ${title(OLD[0])}, '가상', 'red')`;
    const look = async () => [
      (await tx`select track_id::int as t, kind, basis from admission.interviews where track_id = any(${Object.values(K)}::int[]) order by 1, 2`).map((r) => `${r.t === K["영재"] ? "영재" : r.t === K["둘다"] ? "둘다" : "과고"}:${r.kind}:${r.basis}`),
      (await tx`select basis from admission.interview_answers where track_id = any(${Object.values(K)}::int[]) order by track_id`).map((r) => r.basis),
      (await tx`select basis from admission.interview_annotations where track_id = ${K["영재"]}`).map((r) => r.basis),
    ];
    await tx.unsafe(MIG); await tx.unsafe(MIG26);
    const first = await look();
    eq(first, [["영재:ps:", "영재:record:gifted", "둘다:record:", "과고:record:"], ["gifted", "", ""], ["gifted"]]);
    await tx.unsafe(MIG); await tx.unsafe(MIG26);
    eq(await look(), first, "두 번 돌려도 같음");
  });
  // 영재만 학생의 옮긴 묶음은 지운다(⑤ 에서 새로 만듦). 둘 다·과고 학생의 과학고용 묶음은 '옛 과학고에서 옮긴 질문'으로 남긴다
  await sql`delete from admission.interview_annotations where track_id = ${K["영재"]}`;
  await sql`delete from admission.interview_answers where track_id = ${K["영재"]}`;
  await sql`delete from admission.interviews where track_id = ${K["영재"]}`;
}});

Deno.test({ name: "② 옛 과학고에서 옮긴 예상질문(과학고용)이 선생님 화면·목록·학생 링크에 그대로 보임", ...opts, fn: async () => {
  const g = await get(K["둘다"]);
  eq(g.sets.map((s: J) => [s.kind, s.basis, s.questions.map((x: J) => x.title)]), [["record", "", OLD.map(title)]]);
  eq(g.answers.map((a: J) => [a.kind, a.basis, a.title, a.answer]), [["record", "", title(OLD[0]), "가상 옛 답 둘다"]]);
  eq(g.bases.list.map((b: J) => [b.basis, b.ko, b.stage, b.applied, !!b.why]), [["gifted", "영재학교용", "C", true, false], ["", "과학고용", "ALL", true, true]],
    "둘 다 지원: 영재학교용은 C 생기부가 있어 만들 수 있음 · 과학고용은 ALL 생기부가 없어 까닭이 있음");
  eq(g.bases.default, "", "묶음이 하나면 그 묶음 기준");
  const row = await listRow(K["둘다"]);
  eq([Object.keys(row.sets), row.sets.record.count, row.answered.record], [["record"], 2, 1]);
  const h = ok200(await P("stuHome", L["둘다"]));
  eq(h.interviews, { record: 2 });
  const sg = ok200(await P("stuIqGet", L["둘다"]));
  eq(sg.sets.map((s: J) => [s.kind, s.basis, s.ko, s.questions.length]), [["record", "", "과학고용", 2]]);
  eq(sg.answers.map((a: J) => a.answer), ["가상 옛 답 둘다"]);
  // 과학고만 지원한 학생: 기본 기준 = 과학고용
  eq((await get(K["과고"])).bases.default, "");
}});

Deno.test({ name: "③ 그 기준의 생기부가 없으면 무엇이 없는지 말하고 멈춤(다른 학기 생기부로 대신 만들지 않음, AI 안 부름)", ...opts, fn: async () => {
  AI.calls = [];
  const r = await W(T.ad, "admIqAi", { track_id: K["둘다"], kind: "record", basis: "", req: crypto.randomUUID(), redo: true });
  eq([r.status, r.json.code], [409, "not_ready"]);
  eq(r.json.error, "글자로 바꾼 '3학년 1학기까지' 생기부가 없습니다. [생기부 진단] 탭에서 '3학년 1학기까지'로 올려 주세요.");
  eq(AI.calls.length, 0);
  eq((await get(K["둘다"])).sets.length, 1, "옛 묶음 그대로");
  // 알 수 없는 기준 · 한 학교만 지원한 학생의 자소서 기반 영재학교용은 거절(두 학교 학생의 자소서 기반은 ⑥)
  eq((await W(T.ad, "admIqAi", { track_id: K["둘다"], kind: "record", basis: "foreign", req: crypto.randomUUID() })).status, 400);
  eq((await W(T.ad, "admIqAi", { track_id: K["과고"], kind: "ps", basis: "gifted", req: crypto.randomUUID() })).status, 400);
}});

Deno.test({ name: "④ 둘 다 지원: 영재학교용을 만들어도 과학고용을 덮지 않음 · 답·첨삭·초기화가 묶음을 따름 · 묶음이 둘인데 기준이 없으면 409", ...opts, fn: async () => {
  AI.calls = []; AI.reply = "```json\n" + JSON.stringify(NEW) + "\n```";
  const s = ok200(await W(T.ad, "admIqAi", { track_id: K["둘다"], kind: "record", basis: "gifted", req: crypto.randomUUID() }));
  const j = await waitJob(s.job_id, K["둘다"]);
  eq([j.status, j.basis, j.count], ["done", "gifted", 3]);
  ok(AI.calls[0].includes(REC_C), "영재학교용 = 2학년 2학기까지 생기부를 읽음");
  const g = await get(K["둘다"]);
  eq(g.sets.map((x: J) => [x.basis, x.questions.length]), [["gifted", 3], ["", 2]], "두 묶음(영재학교용 먼저) — 과학고용은 그대로");
  eq((await sql`select base_version from admission.interviews where track_id = ${K["둘다"]} and basis = 'gifted'`)[0].base_version, "생기부 분석 기준(영재학교용 · 2학년 2학기까지)");
  eq(Object.keys((await listRow(K["둘다"])).sets).sort(), ["record", "record_gifted"]);
  eq(ok200(await P("stuHome", L["둘다"])).interviews, { record: 2, record_gifted: 3 });
  // 학생 답: 기준이 없으면(묶음 둘) 409 · 영재학교용에 저장해도 과학고용 답은 그대로 · 같은 제목이라도 묶음마다 따로
  const nb = await P("stuIqSave", L["둘다"], { kind: "record", items: [{ title: title(NEW[0]), answer: "가상" }] });
  eq([nb.status, nb.json.code], [409, "basis_needed"]);
  ok200(await P("stuIqSave", L["둘다"], { kind: "record", basis: "gifted", items: [{ title: title(NEW[0]), answer: "가상 영재 답" }] }));
  const wrong = await P("stuIqSave", L["둘다"], { kind: "record", basis: "", items: [{ title: title(NEW[0]), answer: "가상" }] });
  eq([wrong.status, wrong.json.code], [409, "questions_changed"], "과학고용 묶음에 없는 제목은 거부(질문이 바뀜과 같은 까닭)");
  const sg = ok200(await P("stuIqGet", L["둘다"]));
  eq(sg.answers.map((a: J) => [a.basis, a.answer]).sort(), [["", "가상 옛 답 둘다"], ["gifted", "가상 영재 답"]]);
  ok(sg.answers_updated_at.record_gifted && sg.answers_updated_at.record && sg.answers_updated_at.record_gifted !== sg.answers_updated_at.record, "저장 시각도 묶음마다 " + JSON.stringify(sg.answers_updated_at));
  // 첨삭: 영재학교용 답에 단다(기준 칸) · 과학고용 같은 제목에는 보이지 않음
  ok200(await W(T.ad, "admIqAnnotSave", { track_id: K["둘다"], kind: "record", basis: "gifted", question_title: title(NEW[0]), quote: "영재", occurrence: 0, color: "blue", memo: "가상" }));
  eq((await get(K["둘다"])).annotations.map((a: J) => [a.basis, a.question_title]), [["gifted", title(NEW[0])]]);
  eq((await W(T.ad, "admIqAnnotSave", { track_id: K["둘다"], kind: "record", question_title: title(NEW[0]), quote: "영재", color: "blue" })).json.code, "basis_needed");
  // 엑셀 백업: 종류 칸에 기준
  const b = ok200(await W(T.ad, "admBackup"));
  const iv = ((b.sheets as J[]).find((x) => x.name === "예상질문")!.rows as unknown[][]).filter((r) => r[0] === "가상기준둘다");
  eq(iv.map((r) => r[2]), ["생기부(영재학교용)", "생기부(과학고용)"]);
  // 초기화: 기준이 없으면 409 · 영재학교용만 지우면 과학고용 묶음·답은 남음
  eq((await W(T.ad, "admIqReset", { track_id: K["둘다"], kind: "record" })).json.code, "basis_needed");
  eq((await W(T.ad, "admIqReset", { track_id: K["둘다"], kind: "record", basis: "gifted" })).json.code, "has_answers", "답이 있는 묶음은 관리 막힘(원장만)");
  eq(ok200(await W(T.owner, "admIqReset", { track_id: K["둘다"], kind: "record", basis: "gifted" })).deleted, { questions: 3, answers: 1 });
  const after = await get(K["둘다"]);
  eq([after.sets.map((x: J) => x.basis), after.answers.map((a: J) => a.answer)], [[""], ["가상 옛 답 둘다"]]);
  ok((await sql`select 1 from core.audit_log where action = '예상질문 초기화(생기부(영재학교용))'`).length >= 1, "기록 이름에 기준");
}});

Deno.test({ name: "⑤ 영재학교만 지원: 기준을 보내지 않아도 영재학교용(2학년 2학기까지 생기부 — 더 최근 3학년 1학기 생기부가 있어도)", ...opts, fn: async () => {
  const g0 = await get(K["영재"]);
  eq([g0.bases.default, g0.ready.record], ["gifted", ""], "영재학교만 지원 = 기본 영재학교용, 만들 수 있음");
  AI.calls = []; AI.reply = "```json\n" + JSON.stringify(NEW) + "\n```";
  const s = ok200(await W(T.ad, "admIqAi", { track_id: K["영재"], kind: "record", req: crypto.randomUUID() }));
  eq((await waitJob(s.job_id, K["영재"])).basis, "gifted");
  ok(AI.calls[0].includes(REC_C) && !AI.calls[0].includes(REC_ALL), "2학년 2학기까지 생기부만 읽음");
  eq((await get(K["영재"])).sets.map((x: J) => [x.kind, x.basis, x.questions.length]), [["record", "gifted", 3]]);
  eq(ok200(await P("stuHome", L["영재"])).interviews, { record_gifted: 3 });
  // 묶음이 하나면 학생 답은 기준 없이도 그 묶음으로(옛 화면 호환)
  ok200(await P("stuIqSave", L["영재"], { kind: "record", items: [{ title: title(NEW[1]), answer: "가상 영재만 답" }] }));
  eq((await sql`select basis from admission.interview_answers where track_id = ${K["영재"]}`).map((r) => r.basis), ["gifted"]);
  // 과학고용은 3학년 1학기까지 생기부가 있어 따로 만들 수 있다(지원은 안 했음)
  const g = await get(K["영재"]);
  eq(g.bases.list.map((b: J) => [b.basis, b.applied, b.why]), [["gifted", true, ""], ["", false, ""]]);
}});

// PR #151(항목 116): 자소서 기반 예상질문의 '최종 제출이어야 만듦'이 늘 첫 학교를 보던 것 — 두 학교 학생은 생기부 기반과 같은 기준(영재학교용·과학고용)으로 학교마다
Deno.test({ name: "⑥ 둘 다 지원: 영재학교 자소서만 최종 제출 → 영재학교용 자소서 기반만 만들어짐(영재학교 글만) · 과학고용은 까닭과 함께 멈춤 · 한 학교 학생은 전과 같음", ...opts, fn: async () => {
  const GT = "가상 영재학교 자소서 글", ST = "가상 과학고 자소서 글", OLDT = "가상 꼬리표 없는 옛 글";
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and key = 'iq_ps'`;
  await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', 'iq_ps', 1, '가상 지시문 iq_ps')`;
  const t = K["둘다"];
  await sql`update admission.profiles set essay_status = '작성중', gifted_essay_status = '최종제출' where track_id = ${t}`;
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer) values
    (${t}, '가상영재고', '1', ${GT}, '학생'), (${t}, '가상과고', '1', ${ST}, '학생'), (${t}, '', '2', ${OLDT}, '학생')`;
  // 기준 고르기 하나에 자소서 기반도 — 학교 이름·자소서 상태·못 만드는 까닭
  const g = await get(t);
  eq(g.bases.ps_split, true);
  eq(g.bases.list.map((b: J) => [b.basis, b.school, b.ps_status, !!b.ps_why]), [["gifted", "가상영재고", "최종제출", false], ["", "가상과고", "작성중", true]]);
  ok(/^가상과고 자소서가 최종 제출 전입니다\(지금 .+\)\. \[자소서\] 탭에서 최종 제출해 주세요\.$/.test(g.bases.list[1].ps_why), g.bases.list[1].ps_why);
  // 과학고용: 과학고 자소서가 제출 전 → 409 까닭, AI 안 부름
  AI.calls = [];
  const no = await W(T.ad, "admIqAi", { track_id: t, kind: "ps", basis: "", req: crypto.randomUUID() });
  eq([no.status, no.json.code], [409, "not_ready"]);
  eq(no.json.error, g.bases.list[1].ps_why, "화면 까닭과 같은 글");
  eq(AI.calls.length, 0);
  // 영재학교용: 영재학교 자소서만 읽어 만든다(과학고 글·꼬리표 없는 옛 글 = 첫 학교 글은 넣지 않음)
  AI.reply = "```json\n" + JSON.stringify(NEW) + "\n```";
  const s = ok200(await W(T.ad, "admIqAi", { track_id: t, kind: "ps", basis: "gifted", req: crypto.randomUUID() }));
  const j = await waitJob(s.job_id, t);
  eq([j.status, j.kind, j.basis, j.count], ["done", "ps", "gifted", 3], JSON.stringify(j));
  ok(AI.calls[0].includes(GT) && !AI.calls[0].includes(ST) && !AI.calls[0].includes(OLDT) && AI.calls[0].includes("[지원 학교]: 가상영재고"), AI.calls[0]);
  eq((await sql`select base_version from admission.interviews where track_id = ${t} and kind = 'ps' and basis = 'gifted'`)[0].base_version, "자소서 최신버전(영재학교용)");
  ok((await sql`select 1 from core.audit_log where action = '예상질문 만들기(자소서(영재학교용))'`).length >= 1, "기록 이름에 기준");
  eq(Object.keys((await listRow(t)).sets).sort(), ["ps_gifted", "record"]);
  eq(ok200(await P("stuHome", L["둘다"])).interviews, { ps_gifted: 3, record: 2 });
  const sg = ok200(await P("stuIqGet", L["둘다"]));
  eq(sg.sets.filter((x: J) => x.kind === "ps").map((x: J) => [x.basis, x.ko]), [["gifted", "영재학교용"]]);
  ok200(await P("stuIqSave", L["둘다"], { kind: "ps", basis: "gifted", items: [{ title: title(NEW[0]), answer: "가상 영재 자소서 답" }] }));
  // 과학고 자소서도 최종 제출하면 과학고용을 따로 만든다(과학고 글 + 꼬리표 없는 옛 글) — 영재학교용 묶음·답은 그대로
  await sql`update admission.profiles set essay_status = '최종제출' where track_id = ${t}`;
  AI.calls = []; AI.reply = "```json\n" + JSON.stringify(OLD) + "\n```";
  const s2 = ok200(await W(T.ad, "admIqAi", { track_id: t, kind: "ps", basis: "", req: crypto.randomUUID() }));
  eq((await waitJob(s2.job_id, t)).basis, "");
  ok(AI.calls[0].includes(ST) && AI.calls[0].includes(OLDT) && !AI.calls[0].includes(GT), AI.calls[0]);
  const g2 = await get(t);
  eq(g2.sets.filter((x: J) => x.kind === "ps").map((x: J) => [x.basis, x.questions.length]), [["gifted", 3], ["", 2]]);
  eq(g2.answers.filter((a: J) => a.kind === "ps").map((a: J) => [a.basis, a.answer]), [["gifted", "가상 영재 자소서 답"]]);
  // 묶음이 둘이면 기준 없는 초기화는 409(엉뚱한 학교 묶음을 지우지 않음)
  eq((await W(T.ad, "admIqReset", { track_id: t, kind: "ps" })).json.code, "basis_needed");
  // 한 학교만 지원한 학생은 전과 같음: 자소서 기반 나눔 없음 · 같은 글
  const one = await get(K["과고"]);
  eq([one.bases.ps_split, "ps_why" in one.bases.list[0], one.ready.ps], [false, false, "자소서가 최종 제출 전입니다. [자소서] 탭에서 최종 제출해 주세요."]);
  for (const x of ["interview_answers", "interviews"]) await sql.unsafe(`delete from admission.${x} where track_id = ${t} and kind = 'ps'`);
  await sql`delete from admission.essays where track_id = ${t}`;
}});
