// 6-9 서버 시험: 입시 › 자소서 선생님 화면. 권한(열람·입력·관리·다른 센터·다른 작업공간·영역 꺼짐), 두 학년도 안 섞임,
// 저장(바뀐 것만·빈 칸 저장 안 함·덮어쓰기 경고·피드백 ver), 잠금(선생님 잠금이면 학생 저장 거부 — 6-11 이 쓸 lib 규칙)·최종 제출 반려,
// 끝낸·보관 학생은 바꾸는 동작 모두 거부(한 곳 규칙), AI 끊김(7분 넘게 소식 없으면 실패·늦은 결과 버림),
// 첨삭(달기·고치기·삭제), AI 도움받기(키·지시문 없으면 멈춤·너무 짧으면 막음·같은 요청 두 번 = 작업 하나·같은 글 다시 = 확인 필요·실패 기록에 글 없음·학생 이름 안 보냄).
// 자료는 모두 지어낸 가상 자료, AI 는 가짜 응답(실제로 부르지 않음). 로컬 Postgres(db_reset 후, 앞 시험 파일이 남긴 줄이 있어도 이 파일 것만 봄).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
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
const L = await import("../../supabase/functions/api/lib/admission_essaysave.ts");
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
const SCH = "가상자소과고", Q1 = "가상 동기", Q2 = "가상 탐구";
const TXT = "가상 학생이 쓴 지어낸 자기소개서 문장입니다. 탐구를 좋아합니다. 가상 문장을 조금 더 씁니다.";

// 가짜 AI: 요청 글을 기억하고, hold 가 있으면 풀릴 때까지 기다린다(두 요청이 같이 오는 경우), fail 이면 오류
const AI = { calls: [] as string[], hold: null as Promise<void> | null, fail: false };
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
  const body = JSON.parse(String(init?.body));
  AI.calls.push((body.contents[0].parts as J[]).map((p) => p.text ?? "").join(""));
  if (AI.hold) await AI.hold;
  if (AI.fail) return new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 });
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "### 가상 AI 결과\n- 가상 조언" }] } }] }));
}) as typeof fetch;
const list = async (tk = T.ed, b: J = {}) => Object.fromEntries((ok200(await W(tk, "admEssayList", b)).rows as J[]).filter((r) => r.name.startsWith("가상자")).map((r) => [`${r.name}:${r.school_year}`, r]));
const get = async (k = K.A, tk = T.ed) => ok200(await W(tk, "admEssayGet", { track_id: k }));
/** AI 작업이 끝날 때까지 진행 보기 */
async function waitJob(id: string, k = K.A): Promise<J> {
  for (let i = 0; i < 100; i++) {
    const j = ok200(await W(T.vw, "admEssayAiJob", { track_id: k, job_id: id })).job;
    if (!["queued", "running"].includes(j.status)) return j;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error("AI 작업이 끝나지 않음");
}

const WRITE = ["admEssaySave", "admEssayLock", "admAnnotSave", "admAnnotDelete", "admEssayAi"];
const ADMIN = ["admEssayUnlock", "admEssayAiReset"];

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정(열람·입력·관리·소라만 입력)·가상 학생(소라 두 학년도·다래)·학교 문항·지원학교", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const m = (role: string, cids: number[] | null = null) => ({ workspace_id: "weiz", area: "admission", role, center_ids: cids });
  for (const [u, ms] of [["vw", [m("viewer")]], ["ed", [m("editor")]], ["ad", [m("admin")]], ["sed", [m("editor", [C["weiz:송도"]])]]] as [string, J[]][]) {
    await login(`p${u}@test.kr`, `자소${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `p${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`p${u}@test.kr`, `자소${u}`);
  }
  for (const [k, n, c] of [["A", "가상자가", "송도"], ["B", "가상자나", "청라"]]) {
    S[k] = ok200(await W(T.owner, "studentSave", { name: n, center_id: C["weiz:" + c], school_name: "가상중학교" })).id;
    ok200(await W(T.owner, "studentTrackSave", { student_id: S[k], school_year: 2028 }));
  }
  ok200(await W(T.owner, "studentTrackSave", { student_id: S.A, school_year: 2029 }));
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and key in ('essay_help', 'essay_check')`;
  ok200(await W(T.ad, "admEssaySchoolSave", { school_name: SCH, school_year: "", include_spaces: true, questions: [
    { label: Q1, content: "가상 지원 동기 문항", limit_chars: 60, details: [] },
    { label: Q2, content: "가상 탐구 문항", limit_chars: "", details: [{ title: "가상 소문항 1", limit_chars: 30 }, { title: "가상 소문항 2", limit_chars: 30 }] }] }));
  const r = await list(T.ad);
  for (const [k, n] of [["A", "가상자가:2028"], ["A9", "가상자가:2029"], ["B", "가상자나:2028"]]) K[k] = r[n].track_id;
  for (const k of ["A", "A9", "B"]) ok200(await W(T.ad, "admProfileSave", { track_id: K[k], target_school: SCH, ver: 0 }));
  const g = await get();
  eq([g.target, g.conf.questions.map((q: J) => q.label), g.base, g.profile.essay_status, g.ai_ready], [SCH, [Q1, Q2], 0, "작성전", false]);
}});

Deno.test({ name: "권한: 열람은 보기만 · 반려·AI 초기화는 관리 · 다른 센터·다른 작업공간·없는 줄은 404 · 영역 꺼짐 막음", ...opts, fn: async () => {
  ok200(await W(T.vw, "admEssayList"));
  ok200(await W(T.vw, "admEssayGet", { track_id: K.A }));
  for (const a of [...WRITE, ...ADMIN]) eq((await W(T.vw, a, { track_id: K.A })).status, 403, `열람 ${a}`);
  for (const a of ADMIN) eq((await W(T.ed, a, { track_id: K.A })).status, 403, `입력 ${a}`);
  const sedRows = await list(T.sed);
  eq([!!sedRows["가상자가:2028"], !!sedRows["가상자나:2028"]], [true, false], "소라만 맡으면 다래 학생은 목록에 없음");
  for (const a of ["admEssayGet", ...WRITE]) eq((await W(T.sed, a, { track_id: K.B, label: Q1, kind: "help", color: "red", quote: "가상", text: TXT })).status, 404, `다른 센터 ${a}`);
  // 작업공간 B(7-A-2 부터 입시 열림): 작업공간 A 등록 줄은 없음(404) · 목록은 B 것만
  for (const a of ["admEssayGet", "admEssaySave"]) eq((await W(T.owner, a, { track_id: K.A }, "yonsei")).status, 404, `작업공간 B ${a}`);
  eq((ok200(await W(T.owner, "admEssayList", {}, "yonsei")).rows as J[]).some((r) => r.track_id === K.A), false, "작업공간 B 목록에 A 학생 없음");
  eq((await W(T.ed, "admEssayGet", { track_id: 999999999 })).status, 404, "없는 등록 줄");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  try {
    for (const a of ["admEssayList", "admEssayGet", "admEssayAiJob", ...WRITE, ...ADMIN]) eq((await W(T.ad, a, { track_id: K.A })).json.code, "area_closed", `영역 꺼짐 ${a}`);
  } finally { await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`; }
}});

Deno.test({ name: "저장: 바뀐 문항만 새 줄 · 빈 칸은 저장 안 함 · 상태 작성중 · 목록 글자수·선생님 수정 · 덮어쓰기 경고(force 로만) · 피드백 ver", ...opts, fn: async () => {
  let g = await get();
  let r = ok200(await W(T.ed, "admEssaySave", { track_id: K.A, base: g.base, items: [{ school: SCH, label: Q1, content: TXT }, { school: SCH, label: Q2, content: "  [상세분할]  " }] }));
  eq([r.ok, r.saved, r.status], [true, 1, "작성중"], "빈 칸 문항은 빠짐");
  const base1 = r.last;
  r = ok200(await W(T.ed, "admEssaySave", { track_id: K.A, base: base1, items: [{ school: SCH, label: Q1, content: TXT }] }));
  eq(r.saved, 0, "같은 글은 저장 안 함");
  const row = (await list())["가상자가:2028"];
  eq([row.essay_status, row.progress, row.teacher_edits, row.locked], ["작성중", { written: TXT.length, limit: 120, percent: Math.round(TXT.length / 120 * 100), width: Math.round(TXT.length / 120 * 100) }, 1, false]);
  // 관리가 먼저 저장 → 입력이 옛 base 로 저장하면 경고(저장 안 됨)
  ok200(await W(T.ad, "admEssaySave", { track_id: K.A, base: base1, items: [{ school: SCH, label: Q2, content: "가상 소문항 글 하나[상세분할]가상 소문항 글 둘" }] }));
  r = ok200(await W(T.ed, "admEssaySave", { track_id: K.A, base: base1, items: [{ school: SCH, label: Q1, content: TXT + " 고침" }] }));
  eq([r.ok, r.conflict.what, r.conflict.writer, r.conflict.by_name], [false, "essay", "선생님", "자소ad"]);
  eq((await get()).rows.filter((x: J) => x.question_label === Q1).length, 1, "경고 때는 저장 안 됨");
  r = ok200(await W(T.ed, "admEssaySave", { track_id: K.A, base: base1, force: true, items: [{ school: SCH, label: Q1, content: TXT + " 고침" }] }));
  eq([r.ok, r.saved], [true, 1], "확인하면 저장");
  // 피드백: ver 로 덮어쓰기 막음, 비우기는 됨
  r = ok200(await W(T.ed, "admEssaySave", { track_id: K.A, base: r.last, feedback: [{ school: SCH, label: Q1, feedback: "가상 피드백", ver: 0 }] }));
  eq([r.ok, r.feedback], [true, 1]);
  r = ok200(await W(T.ad, "admEssaySave", { track_id: K.A, base: r.last, feedback: [{ school: SCH, label: Q1, feedback: "가상 다른 피드백", ver: 0 }] }));
  eq([r.ok, r.conflict?.what], [false, "feedback"]);
  g = await get();
  const fb = g.feedback.find((f: J) => f.question_label === Q1);
  r = ok200(await W(T.ad, "admEssaySave", { track_id: K.A, base: g.base, feedback: [{ school: SCH, label: Q1, feedback: "", ver: fb.ver }] }));
  eq([r.ok, r.feedback], [true, 1], "피드백은 비울 수 있음");
  eq((await W(T.ed, "admEssaySave", { track_id: K.A, base: g.base, items: [{ school: "가상남의학교", label: Q1, content: TXT }] })).status, 409, "이 학생 문항이 아님");
  eq((await sql`select count(*)::int as n from admission.essays where track_id = ${K.A}`)[0].n, 3, "자소서 줄은 고치지 않고 쌓임");
}});

Deno.test({ name: "두 학년도 안 섞임: 2029 등록 줄은 따로 · 2028 글·피드백·첨삭이 보이지 않음", ...opts, fn: async () => {
  let g9 = await get(K.A9);
  eq([g9.rows, g9.feedback, g9.annotations, g9.base, g9.profile.essay_status], [[], [], [], 0, "작성전"]);
  ok200(await W(T.ed, "admEssaySave", { track_id: K.A9, base: 0, items: [{ school: SCH, label: Q1, content: "가상 2029 글" }] }));
  g9 = await get(K.A9);
  const g8 = await get(K.A);
  eq([g9.rows.length, g9.rows[0].content, g8.rows.some((x: J) => x.content === "가상 2029 글")], [1, "가상 2029 글", false]);
  const l = await list();
  eq([l["가상자가:2029"].progress.written, l["가상자가:2028"].progress.written !== l["가상자가:2029"].progress.written], ["가상 2029 글".length, true]);
}});

Deno.test({ name: "응답을 못 받은 내 앞 저장(항목 128 L8): 옛 base 로 같은 글을 다시 보내거나, 같은 글 + 그 뒤 쓴 다른 문항을 보내도 '먼저 저장' 물음이 아님 · 다른 값이면 여전히 경고", ...opts, fn: async () => {
  const base2 = (await get(K.A9)).base;
  const one = [{ school: SCH, label: Q1, content: "가상 2029 잃은 저장" }];
  ok200(await W(T.ed, "admEssaySave", { track_id: K.A9, base: base2, items: one })); // 응답이 화면에 오지 않았다고 침
  let r = ok200(await W(T.ed, "admEssaySave", { track_id: K.A9, base: base2, items: one }));
  eq([r.ok, r.saved], [true, 0], "같은 글 다시 보냄 → 성공, 새 줄 없음");
  r = ok200(await W(T.ed, "admEssaySave", { track_id: K.A9, base: base2, items: [...one, { school: SCH, label: Q2, content: "가상 그 뒤 쓴 소문항[상세분할]가상 둘" }] }));
  eq([r.ok, r.saved], [true, 1], "앞 저장과 같은 글 + 새로 쓴 문항 → 충돌 아님");
  r = ok200(await W(T.ed, "admEssaySave", { track_id: K.A9, base: base2, items: [{ school: SCH, label: Q1, content: "가상 2029 다른 값" }] }));
  eq(r.ok, false, "base 뒤 글과 다른 값이면 여전히 경고");
}});

Deno.test({ name: "잠금: 선생님 잠금이면 학생 저장·최종 제출 거부(lib 한 곳) · 선생님은 저장 됨 · 풀면 학생 저장 · 최종 제출 뒤 학생 거부 · 반려는 관리", ...opts, fn: async () => {
  const stu = (fn: (tx: J, c: J) => Promise<unknown>) => db(async (tx) => fn(tx, await L.essayCtx(tx, K.A, true)));
  const stuSave = (content: string) => stu((tx, c) => L.saveEssay(tx as never, c as never, { who: "학생", by: "", items: [{ school: SCH, label: Q1, content }], base: 999999999, force: false }));
  const over = await W(T.ed, "admEssayLock", { track_id: K.A, lock: true, note: "가상 잠금 메모".padEnd(400, "가") }); // 전에는 300자로 잘라 잠갔다(틀91)
  eq([over.status, over.json.error], [400, "학생에게 보일 메모는 300자까지입니다(지금 400자). 줄여서 다시 저장해 주세요."], "넘친 메모는 자르지 않고 거절");
  eq((await get()).profile.essay_teacher_lock, false, "거절되면 잠기지 않음");
  let r = ok200(await W(T.ed, "admEssayLock", { track_id: K.A, lock: true, note: "가상 잠금 메모".padEnd(300, "가") }));
  eq([r.changed, r.locked], [true, true]);
  eq((await W(T.ed, "admEssayLock", { track_id: K.A, lock: true, note: "" })).json.changed, false, "이미 잠김");
  // 이미 잠긴 학생에게 보낸 메모가 들어갔는지 알려 줌: 다른 메모면 안 들어감 · 메모가 없거나 같은 메모(답을 못 받고 다시 보냄)면 잃은 것이 없음
  for (const [note, lost] of [["나중 사람의 가상 메모", true], ["", false], ["가상 잠금 메모".padEnd(300, "가"), false]] as const) eq(ok200(await W(T.ed, "admEssayLock", { track_id: K.A, lock: true, note })).note_lost, lost, note.slice(0, 10) || "메모 없음");
  eq((await get()).profile.essay_lock_note, "가상 잠금 메모".padEnd(300, "가"), "먼저 단 메모 그대로");
  let g = await get();
  eq([g.profile.essay_teacher_lock, g.profile.essay_lock_note.length], [true, 300], "메모 300자는 그대로");
  eq((await list())["가상자가:2028"].locked, true, "목록 잠금 배지");
  const blocked = async (p: Promise<unknown>, code: string) => { try { await p; ok(false, "막혀야 함"); } catch (e) { eq([(e as J).status, (e as J).code], [423, code]); } };
  await blocked(stuSave("가상 학생 글"), "PS_TEACHER_LOCKED");
  await blocked(stu((tx, c) => L.submitFinal(tx as never, c as never, "")), "PS_TEACHER_LOCKED");
  eq(ok200(await W(T.ed, "admEssaySave", { track_id: K.A, base: g.base, items: [{ school: SCH, label: Q1, content: TXT + " 잠긴 뒤 선생님" }] })).saved, 1, "선생님은 저장 됨");
  ok200(await W(T.ed, "admEssayLock", { track_id: K.A, lock: false }));
  eq(((await stuSave("가상 학생 글")) as J).saved, 1, "풀면 학생 저장");
  await stu((tx, c) => L.submitFinal(tx as never, c as never, ""));
  g = await get();
  eq([g.profile.essay_status, g.rows.at(-1).writer], ["최종제출", "학생"]);
  await blocked(stuSave("가상 학생 글 둘"), "ESSAY_FINAL");
  eq((await W(T.ed, "admEssayUnlock", { track_id: K.A })).status, 403);
  eq(ok200(await W(T.ad, "admEssayUnlock", { track_id: K.A })).status, "작성중");
  eq((await W(T.ad, "admEssayUnlock", { track_id: K.A })).status, 409, "이미 반려됨");
}});

Deno.test({ name: "첨삭: 달기·색 고치기·삭제 · 다른 학생 줄 번호로는 못 고침 · 학생 글은 그대로 · 두 선생님이 같은 첨삭을 고치면 나중 사람은 409(덮지 않음)", ...opts, fn: async () => {
  /** 그 첨삭을 열 때 받는 번호(마지막 고친 때) */
  const at = async (id: number) => ((await get()).annotations as J[]).find((x) => x.id === id)!.base_at as string;
  const before = (await get()).rows.length;
  const a = ok200(await W(T.ed, "admAnnotSave", { track_id: K.A, school: SCH, label: Q1, quote: "탐구를", occurrence: 0, color: "green", memo: "가상 메모" }));
  eq((await W(T.ed, "admAnnotSave", { track_id: K.A, school: SCH, label: Q1, quote: "탐구를", color: "pink" })).status, 400);
  // 다시 보내기 열쇠(항목 128): 같은 열쇠로 다시 보내면 형광펜을 또 달지 않고 처음 것을 알려 줌
  const nk = { track_id: K.A, school: SCH, label: Q1, quote: "탐구를", occurrence: 0, color: "red", memo: "", client_key: crypto.randomUUID() };
  const k1 = ok200(await W(T.ed, "admAnnotSave", nk)), k2 = ok200(await W(T.ed, "admAnnotSave", nk));
  eq([k2.id, k2.again, (await get()).annotations.length], [k1.id, true, 2]);
  ok200(await W(T.ed, "admAnnotDelete", { track_id: K.A, id: k1.id, base_at: await at(k1.id) }));
  // 처음 것이 그사이 지워졌으면 같은 열쇠로 다시 보내도 '저장됨'만 뜨지 않고 새로 단다(#168 확인 검수 N4)
  const k3 = ok200(await W(T.ed, "admAnnotSave", nk)), k4 = ok200(await W(T.ed, "admAnnotSave", nk));
  eq([k3.id !== k1.id, k3.again ?? false, k4.id, k4.again, (await get()).annotations.length], [true, false, k3.id, true, 2], "지운 뒤 다시 = 새 줄 하나");
  ok200(await W(T.ed, "admAnnotDelete", { track_id: K.A, id: k3.id, base_at: await at(k3.id) }));
  // 두 선생님이 같은 첨삭을 같은 번호로 열어 고침: 앞 사람은 저장, 나중 사람은 409(앞 사람 글을 덮지 않음) · 지우기도 같음 · 번호 없이 보내면 400
  const opened = await at(a.id);
  const first = ok200(await W(T.ed, "admAnnotSave", { track_id: K.A, id: a.id, base_at: opened, color: "blue", memo: "가상 고친 메모" }));
  ok(first.base_at > opened, "고치면 번호가 늘어남");
  const late = await W(T.ad, "admAnnotSave", { track_id: K.A, id: a.id, base_at: opened, color: "red", memo: "가상 늦은 메모" });
  eq([late.status, late.json.error, late.json.code], [409, "다른 분이 이 첨삭을 먼저 고쳤습니다. 다시 불러온 뒤 고치세요.", "conflict"]);
  const lateDel = await W(T.ad, "admAnnotDelete", { track_id: K.A, id: a.id, base_at: opened });
  eq([lateDel.status, lateDel.json.error], [409, "다른 분이 이 첨삭을 먼저 고쳤습니다. 다시 불러온 뒤 삭제하세요."]);
  eq((await W(T.ed, "admAnnotSave", { track_id: K.A, id: a.id, color: "red" })).status, 400, "번호 없음(옛 화면)");
  eq((await W(T.ad, "admAnnotSave", { track_id: K.B, id: a.id, base_at: first.base_at, color: "red" })).status, 404, "다른 학생 줄");
  let g = await get();
  eq([g.annotations.map((x: J) => [x.quote, x.color, x.memo, x.created_by_role]), g.rows.length], [[["탐구를", "blue", "가상 고친 메모", "선생님"]], before]);
  ok200(await W(T.ed, "admAnnotDelete", { track_id: K.A, id: a.id, base_at: first.base_at }));
  eq((await W(T.ed, "admAnnotDelete", { track_id: K.A, id: a.id, base_at: first.base_at })).status, 404, "이미 삭제");
  g = await get();
  eq(g.annotations, []);
}});

Deno.test({ name: "AI: 키·지시문 없으면 쉬운 말로 멈춤 · 너무 짧으면 막음 · 같은 요청 두 번·같이 와도 작업 하나 · 같은 글은 확인 뒤 · 학생 이름 안 보냄 · 실패에 글 없음 · 초기화는 관리", ...opts, fn: async () => {
  const base = { track_id: K.A, school: SCH, label: Q1, kind: "help", text: TXT };
  let r = await W(T.ed, "admEssayAi", { ...base, req: "r0" });
  eq([r.status, r.json.code], [409, "ai_off"]);
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  r = await W(T.ed, "admEssayAi", { ...base, req: "r0" });
  eq([r.status, r.json.code], [409, "prompt_missing"]);
  ok(/입시 › 설정 › AI 지시문/.test(r.json.error));
  for (const k of ["essay_help", "essay_check"]) await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 1, ${"가상 지시문 " + k})`;
  eq((await W(T.ed, "admEssayAi", { ...base, text: "가상 짧은 글", req: "r1" })).json.code, "too_short", "제한 60자의 60% 미만");
  eq(AI.calls.length, 0, "막힌 요청은 AI 를 부르지 않음");
  // 같은 요청 번호 두 번(응답이 끊겨 다시 보냄) + 다른 번호가 같이 옴 → 작업 하나, AI 한 번
  let open!: () => void;
  AI.hold = new Promise((res) => { open = res; });
  const ids = (await race(["admEssayAi"], { ok: 3, calls: [[T.ed, "r2"], [T.ed, "r2"], [T.ad, "r3"]].map(([t, req]) => () => W(t, "admEssayAi", { ...base, req })) })).last.map((x) => x.json.job_id);
  eq(new Set(ids).size, 1, "작업 하나");
  open(); AI.hold = null;
  const j = await waitJob(ids[0]);
  eq([j.status, j.body, j.kind, j.label, AI.calls.length], ["done", "### 가상 AI 결과\n- 가상 조언", "help", Q1, 1]);
  ok(AI.calls[0].includes("가상 지시문 essay_help") && AI.calls[0].includes(TXT) && AI.calls[0].includes("가상 지원 동기 문항"));
  ok(!AI.calls[0].includes("가상자가"), "학생 이름은 보내지 않음");
  eq(ok200(await W(T.ed, "admEssayAi", { ...base, req: "r2" })).job_id, ids[0], "끝난 뒤 같은 요청 번호 = 같은 작업");
  r = await W(T.ed, "admEssayAi", { ...base, req: "r4" });
  eq([r.status, r.json.code, AI.calls.length], [409, "same_text", 1], "같은 글은 확인 없이 다시 안 부름");
  const j2 = await waitJob(ok200(await W(T.ed, "admEssayAi", { ...base, req: "r5", redo: true })).job_id);
  eq([j2.status, AI.calls.length], ["done", 2]);
  // 체크리스트: 세부 항목 제목을 요구조건으로
  const q2 = "가상 소문항 글 하나는 이만큼 씁니다[상세분할]가상 소문항 글 둘도 이만큼 씁니다";
  const j3 = await waitJob(ok200(await W(T.ed, "admEssayAi", { ...base, label: Q2, kind: "checklist", text: q2, req: "r6" })).job_id);
  eq(j3.status, "done");
  ok(AI.calls[2].includes("1. 가상 소문항 1") && AI.calls[2].includes("[가상 소문항 2]:\n가상 소문항 글 둘도 이만큼 씁니다"));
  const g = await get();
  eq(g.ai.map((x: J) => [x.kind, x.question_label]).sort(), [["checklist", Q2], ["help", Q1]], "문항마다 최근 결과 하나");
  // 실패: 작업은 실패, 결과 줄 없음, 기록에 글 없음
  AI.fail = true;
  const jf = await waitJob(ok200(await W(T.ed, "admEssayAi", { ...base, text: TXT + " 다른 글", req: "r7" })).job_id);
  AI.fail = false;
  eq([jf.status, jf.body ?? null], ["failed", null]);
  ok(!String(jf.error).includes(TXT));
  // 초기화(관리)
  eq((await W(T.ed, "admEssayAiReset", { ...base })).status, 403);
  const last = (await get()).ai.find((x: J) => x.kind === "help").id;
  eq((await W(T.ad, "admEssayAiReset", { ...base, last_id: last - 1 })).status, 409, "못 본 새 결과가 있으면 지우지 않음");
  eq((await get()).ai.length, 2, "그대로");
  eq(ok200(await W(T.ad, "admEssayAiReset", { ...base, last_id: last })).deleted, 2);
  eq(ok200(await W(T.ad, "admEssayAiReset", { ...base, last_id: last })).deleted, 0, "이미 없으면 그대로 성공");
  eq((await get()).ai.map((x: J) => x.kind), ["checklist"]);
  // 열람은 다른 학생 줄의 작업을 볼 수 없음
  eq((await W(T.vw, "admEssayAiJob", { track_id: K.B, job_id: ids[0] })).status, 404);
}});

Deno.test({ name: "AI 끊김: 7분 넘게 소식 없는 작업은 진행 보기에서 실패로 · 늦게 온 결과는 버림 · 다시 누르면 새 작업", ...opts, fn: async () => {
  const base = { track_id: K.A, school: SCH, label: Q1, kind: "help", text: TXT + " 끊김 시험", redo: true };
  const before = Number((await sql`select count(*)::int as n from admission.ai_results where track_id = ${K.A}`)[0].n);
  let open!: () => void;
  AI.hold = new Promise((res) => { open = res; });
  const id1 = ok200(await W(T.ed, "admEssayAi", { ...base, req: "s1" })).job_id;
  // 서버가 멈춘 것처럼: 마지막 소식을 8분 전으로
  await sql`update core.jobs set heartbeat_at = now() - interval '8 minutes', started_at = now() - interval '8 minutes', created_at = now() - interval '8 minutes' where id = ${id1}`;
  const j1 = ok200(await W(T.vw, "admEssayAiJob", { track_id: K.A, job_id: id1 })).job;
  eq([j1.status, j1.message], ["failed", "AI 응답이 끊겼습니다. 다시 눌러 주세요."], "진행 중으로 남지 않음");
  const id2 = ok200(await W(T.ed, "admEssayAi", { ...base, req: "s2" })).job_id;
  ok(id2 !== id1, "다시 누르면 새 작업");
  open(); AI.hold = null;
  eq((await waitJob(id2)).status, "done");
  await new Promise((r) => setTimeout(r, 100)); // 첫 작업의 늦은 응답이 처리될 시간
  const j1b = ok200(await W(T.vw, "admEssayAiJob", { track_id: K.A, job_id: id1 })).job;
  eq([j1b.status, j1b.body ?? null], ["failed", null], "늦게 온 결과는 끊긴 작업에 붙지 않음");
  eq(Number((await sql`select count(*)::int as n from admission.ai_results where track_id = ${K.A}`)[0].n), before + 1, "결과는 새 작업 것 하나만");
  // 시작할 때도: 같은 문항에 끊긴 작업이 남아 있으면 실패로 바꾸고 새로 시작
  AI.hold = new Promise((res) => { open = res; });
  const id3 = ok200(await W(T.ed, "admEssayAi", { ...base, text: TXT + " 끊김 둘", req: "s3" })).job_id;
  await sql`update core.jobs set heartbeat_at = now() - interval '8 minutes', started_at = now() - interval '8 minutes', created_at = now() - interval '8 minutes' where id = ${id3}`;
  const id4 = ok200(await W(T.ed, "admEssayAi", { ...base, text: TXT + " 끊김 셋", req: "s4" })).job_id;
  ok(id4 !== id3);
  eq((await sql`select status from core.jobs where id = ${id3}`)[0].status, "failed");
  open(); AI.hold = null;
  eq((await waitJob(id4)).status, "done");
}});

Deno.test({ name: "끝낸·보관 학생: 저장·잠금·반려·첨삭·AI·AI 초기화를 서버가 모두 거부(한 곳 규칙) · 보기는 됨 · 학생 쪽 문구는 따로", ...opts, fn: async () => {
  await sql`update people.student_tracks set status = 'done' where id = ${K.A9}`;
  try {
    const b = { track_id: K.A9, school: SCH, label: Q1, kind: "help", text: TXT, req: "d1", items: [{ school: SCH, label: Q1, content: TXT }], lock: true, color: "red", quote: "가상", id: 1 };
    for (const a of [...WRITE, ...ADMIN]) {
      const r = await W(T.ad, a, b);
      eq([r.status, r.json.code], [409, "track_done"], `끝낸 학생 ${a}`);
      ok(/입시를 끝냈거나/.test(r.json.error) && !/숨/.test(r.json.error), "끝냄 말로");
    }
    ok200(await W(T.vw, "admEssayGet", { track_id: K.A9 }));
    for (const f of [(tx: J, c: J) => L.saveEssay(tx as never, c as never, { who: "학생", by: "", items: [], base: 0, force: false }), (tx: J, c: J) => L.submitFinal(tx as never, c as never, "")]) {
      let err: J = {};
      try { await db(async (tx) => f(tx, await L.essayCtx(tx, K.A9))); } catch (e) { err = e as J; }
      eq([err.code, /선생님께/.test(err.message), /입시 정보/.test(err.message)], ["track_done", true, false], "학생 쪽은 학생 말로");
    }
  } finally { await sql`update people.student_tracks set status = 'active' where id = ${K.A9}`; }
  await sql`update people.students set status = 'archived' where id = ${S.A}`;
  try {
    eq((await W(T.ad, "admEssayLock", { track_id: K.A, lock: true })).json.code, "track_done", "보관한 학생");
  } finally { await sql`update people.students set status = 'active' where id = ${S.A}`; }
}});

// 항목 116: 영재학교만 지원한 학생도 자소서(문항·쓰기·AI·첨삭·학생 링크·최종 제출·엑셀 백업). 영재학교·과학고 둘 다면 학교마다 따로(서로 덮어쓰지 않음).
//   영재학교 지원학교는 입시 정보(profiles.gifted_school)에만 두고 과학고 지원학교 표(targets)에 넣지 않는다 — 과학고 숫자에 섞이지 않음.
const GIFT = "가상영재학교", GQ = "가상 영재 문항";
Deno.test({ name: "영재학교 지원 학생 자소서(항목 116): 영재만 → 그 학교 문항으로 쓰기·AI 문항 찾기 · 둘 다 → 학교마다 따로 · 상태·목록 · 학생 링크 저장·제출(고른 학교) · 과학고 표에 안 섞임 · 백업", ...opts, fn: async () => {
  ok200(await W(T.ad, "admEssaySchoolSave", { school_name: GIFT, school_year: "", include_spaces: true, questions: [{ label: GQ, content: "가상 영재학교 문항", limit_chars: 50, details: [] }] }));
  S.G = ok200(await W(T.owner, "studentSave", { name: "가상자영", center_id: C[Object.keys(C).find((k) => k.startsWith("weiz:"))!], school_name: "가상중학교" })).id;
  ok200(await W(T.owner, "studentTrackSave", { student_id: S.G, school_year: 2028 }));
  K.G = (await list(T.ad))["가상자영:2028"].track_id;
  // 지원학교가 없으면 전과 같이 학교 없음
  let g = await get(K.G);
  eq([g.target, g.schools, g.conf], ["", [], null], "지원학교 없음");
  // 영재학교만 지원
  ok200(await W(T.ad, "admProfileSave", { track_id: K.G, gifted_school: GIFT, ver: 0 }));
  g = await get(K.G);
  eq([g.target, g.schools.map((x: J) => [x.kind, x.name, x.conf?.questions.map((q: J) => q.label)])], [GIFT, [["gifted", GIFT, [GQ]]]], "영재학교 문항으로 열림('지원학교 미정'으로 막히지 않음)");
  let r = ok200(await W(T.ed, "admEssaySave", { track_id: K.G, base: g.base, items: [{ school: GIFT, label: GQ, content: "가상 영재학교 자소서 글입니다." }] }));
  eq([r.saved, r.status], [1, "작성중"], "영재학교 글 저장 · 상태 작성중");
  const row = (await list(T.ad))["가상자영:2028"];
  eq([row.essay_school, row.has_conf, row.progress?.written], [GIFT, true, "가상 영재학교 자소서 글입니다.".length], "목록 글자수 = 영재학교 문항 기준");
  eq([row.essay_status, row.schools.map((x: J) => [x.kind, x.status])], ["작성중", [["gifted", "작성중"]]], "영재만: 상태는 영재학교 칸(0026)");
  eq((await sql`select essay_status, gifted_essay_status from admission.profiles where track_id = ${K.G}`)[0], { essay_status: "작성전", gifted_essay_status: "작성중" } as never);
  // AI 문항 찾기: 영재학교 문항 제한(50자)의 60% 안 되는 글 → 너무 짧음(문항을 찾았기 때문에 제한 안내가 붙음)
  const ai = await W(T.ed, "admEssayAi", { track_id: K.G, kind: "help", school: GIFT, label: GQ, text: "가상 짧은 글", req: "gifted-short" });
  eq([ai.status, ai.json.code], [409, "too_short"]);
  ok(String(ai.json.error).includes("60%"), "영재학교 문항 제한으로 검사");
  // 첨삭도 영재학교 문항에
  ok200(await W(T.ed, "admAnnotSave", { track_id: K.G, school: GIFT, label: GQ, quote: "영재학교", occurrence: 0, color: "blue", memo: "가상 영재 첨삭" }));
  // 둘 다 지원: 과학고 지원학교를 더함 → 첫 학교는 과학고, 두 학교 문항이 모두 열림 · 영재학교 글은 그대로
  ok200(await W(T.ad, "admProfileSave", { track_id: K.G, gifted_school: GIFT, target_school: SCH, ver: (await sql`select ver from admission.profiles where track_id = ${K.G}`)[0].ver }));
  g = await get(K.G);
  eq([g.target, g.schools.map((x: J) => [x.kind, x.name])], [SCH, [["sci", SCH], ["gifted", GIFT]]], "과학고 → 영재학교 차례");
  eq(g.latest[`${GIFT}|${GQ}`] > 0, true, "영재학교 글이 남아 있음");
  r = ok200(await W(T.ed, "admEssaySave", { track_id: K.G, base: g.base, items: [{ school: SCH, label: Q1, content: "가상 과학고 자소서 글입니다." }] }));
  eq(r.saved, 1);
  g = await get(K.G);
  const latest = (k: string) => g.rows.find((x: J) => x.id === g.latest[k])?.content;
  eq([latest(`${SCH}|${Q1}`), latest(`${GIFT}|${GQ}`)], ["가상 과학고 자소서 글입니다.", "가상 영재학교 자소서 글입니다."], "학교마다 따로(덮어쓰지 않음)");
  // 과학고 지원학교 표에는 과학고 하나만 — 영재학교가 과학고 숫자에 섞이지 않음
  eq((await sql`select school_name from admission.targets where track_id = ${K.G}`).map((x) => x.school_name), [SCH]);
  // 목록(검수 낮음 2): 학교마다 상태·글자수 현황 — 과학고를 더한 뒤에도 영재학교 글이 숫자에서 사라지지 않음
  const row2 = (await list(T.ad))["가상자영:2028"];
  eq(row2.schools.map((x: J) => [x.kind, x.name, x.status, x.progress?.written ?? null]),
    [["sci", SCH, "작성중", "가상 과학고 자소서 글입니다.".length], ["gifted", GIFT, "작성중", "가상 영재학교 자소서 글입니다.".length]], "학교마다 한 줄");
  eq([row2.essay_school, row2.essay_status], [SCH, "작성중"], "옛 칸 = 첫 학교 · 학생 한 명 상태");
  const al = (ok200(await W(T.ad, "admList")).rows as J[]).find((x) => x.track_id === K.G);
  eq([al?.target_school, al?.gifted_school], [SCH, GIFT]);
  // 학생 링크: 두 학교 문항이 모두 보이고, 고른 학교(영재학교)로 최종 제출 → 그 학교 문항만 검사. 과학고는 아직 빈 문항이 있어 그 학교로는 제출 안 됨
  const link = ok200(await W(T.ad, "admLink", { track_id: K.G })).token as string;
  const P = (action: string, b: J = {}) => call({ action, link, ...b });
  const sg = ok200(await P("stuEssayGet"));
  eq(sg.schools.map((x: J) => [x.kind, x.name]), [["sci", SCH], ["gifted", GIFT]]);
  eq(sg.annotations.map((a: J) => [a.school_name, a.memo]), [[GIFT, "가상 영재 첨삭"]], "학생 링크에 영재학교 첨삭");
  const home = ok200(await P("stuHome"));
  eq(home.schools.map((x: J) => [x.kind, x.name, x.status, x.progress?.written]), [["sci", SCH, "작성중", "가상 과학고 자소서 글입니다.".length], ["gifted", GIFT, "작성중", "가상 영재학교 자소서 글입니다.".length]],
    "첫 화면: 학교마다 상태·글자수 현황(검수 낮음 2)");
  const bad = await P("stuEssaySubmit", { school: SCH, base: sg.base, items: [] });
  eq([bad.status, bad.json.code], [409, "UNWRITTEN"], "과학고 문항이 비어 제출 안 됨");
  ok200(await P("stuEssaySave", { base: sg.base, items: [{ school: GIFT, label: GQ, content: "가상 학생이 고친 영재학교 글입니다." }] }));
  const sg2 = ok200(await P("stuEssayGet"));
  eq(ok200(await P("stuEssaySubmit", { school: GIFT, base: sg2.base, items: [] })).status, "최종제출", "영재학교 문항만 검사해 제출");
  // 최종 제출은 학교마다 따로(검수 중간 1, 0026): 영재학교 제출 → 과학고는 계속 저장됨 · 영재학교 글은 거부
  const pst = async () => ({ ...(await sql`select essay_status as sci, gifted_essay_status as gift from admission.profiles where track_id = ${K.G}`)[0] });
  eq(await pst(), { sci: "작성중", gift: "최종제출" }, "영재학교만 최종제출");
  let sg3 = ok200(await P("stuEssayGet"));
  eq(sg3.schools.map((x: J) => [x.name, x.status]), [[SCH, "작성중"], [GIFT, "최종제출"]], "학생 링크에 학교마다 상태");
  eq(ok200(await P("stuEssaySave", { base: sg3.base, items: [{ school: SCH, label: Q2, content: "가상 영재 제출 뒤 쓴 과학고 탐구 글입니다." }] })).saved, 1, "영재학교 제출 뒤 과학고 저장 됨");
  sg3 = ok200(await P("stuEssayGet"));
  const gfin = await P("stuEssaySave", { base: sg3.base, items: [{ school: GIFT, label: GQ, content: "가상 제출 뒤 고친 영재 글" }] });
  eq([gfin.status, gfin.json.code], [423, "ESSAY_FINAL"], "제출한 영재학교 글은 거부");
  const mixed = await P("stuEssaySave", { base: sg3.base, items: [{ school: SCH, label: Q1, content: "가상 섞어 보낸 과학고 글" }, { school: GIFT, label: GQ, content: "가상 섞어 보낸 영재 글" }] });
  eq([mixed.status, mixed.json.code], [423, "ESSAY_FINAL"], "제출한 학교 글이 섞이면 통째로 거부(아무것도 저장 안 함)");
  eq((await sql`select count(*)::int as n from admission.essays where track_id = ${K.G} and content like '가상 섞어 보낸%'`)[0].n, 0);
  // 과학고도 제출 → 둘 다 최종제출 · 목록 숫자 칸은 학생 한 명(둘 다여야 최종제출)
  eq(ok200(await P("stuEssaySubmit", { school: SCH, base: sg3.base, items: [] })).status, "최종제출");
  eq(await pst(), { sci: "최종제출", gift: "최종제출" }, "과학고 제출 → 둘 다 최종제출");
  eq((await list(T.ad))["가상자영:2028"].essay_status, "최종제출");
  // 선생님 잠금(학생 전체 하나)과 겹침: 풀린 학교라도 잠금이면 거부. 한 학교만 반려 → 그 학교만 풀림
  eq((await W(T.ed, "admEssayUnlock", { track_id: K.G, school: GIFT })).status, 403, "반려는 관리만");
  ok200(await W(T.ad, "admEssayUnlock", { track_id: K.G, school: GIFT }));
  eq(await pst(), { sci: "최종제출", gift: "작성중" }, "영재학교만 반려 → 그 학교만 풀림");
  eq((await list(T.ad))["가상자영:2028"].essay_status, "작성중", "한 학교만 최종제출이면 학생 한 명은 작성중");
  const again = await W(T.ad, "admEssayUnlock", { track_id: K.G, school: GIFT });
  eq([again.status, again.json.code], [409, "conflict"], "이미 풀린 학교를 다시 반려하면 알림");
  sg3 = ok200(await P("stuEssayGet"));
  ok200(await P("stuEssaySave", { base: sg3.base, items: [{ school: GIFT, label: GQ, content: "가상 반려 뒤 고친 영재 글입니다." }] }));
  sg3 = ok200(await P("stuEssayGet"));
  eq((await P("stuEssaySave", { base: sg3.base, items: [{ school: SCH, label: Q1, content: "가상 반려 안 된 과학고 글" }] })).json.code, "ESSAY_FINAL", "과학고는 그대로 잠김");
  ok200(await W(T.ed, "admEssayLock", { track_id: K.G, lock: true, note: "가상 잠금" }));
  eq((await P("stuEssaySave", { base: sg3.base, items: [{ school: GIFT, label: GQ, content: "가상 잠금 중 영재 글" }] })).json.code, "PS_TEACHER_LOCKED", "선생님 잠금이 먼저(풀린 학교도 거부)");
  eq((await P("stuEssaySubmit", { school: GIFT, base: sg3.base, items: [] })).json.code, "PS_TEACHER_LOCKED");
  ok200(await W(T.ed, "admEssayLock", { track_id: K.G, lock: false }));
  // 끝낸 학생과 겹침: 반려·선생님 저장 모두 거부(한 곳 규칙)
  await sql`update people.student_tracks set status = 'done' where id = ${K.G}`;
  try {
    eq((await W(T.ad, "admEssayUnlock", { track_id: K.G, school: SCH })).json.code, "track_done", "끝낸 학생은 반려 안 됨");
  } finally { await sql`update people.student_tracks set status = 'active' where id = ${K.G}`; }
  // 영재학교 지원학교를 바꾸면(검수 낮음 1) 그 학교 상태만 새 학교 글 기준으로 다시 계산 — 과학고 상태는 그대로 · 옛 글은 남음
  const GIFT2 = "가상영재학교둘";
  const pver = async () => (await sql`select ver from admission.profiles where track_id = ${K.G}`)[0].ver;
  ok200(await P("stuEssaySubmit", { school: GIFT, base: sg3.base, items: [] }));
  eq(await pst(), { sci: "최종제출", gift: "최종제출" });
  const ch = ok200(await W(T.ad, "admProfileSave", { track_id: K.G, gifted_school: GIFT2, target_school: SCH, ver: await pver() }));
  eq(ch.gifted_essay_status, "작성전", "새 영재학교 글이 없으면 작성전(최종제출 풀림)");
  eq(await pst(), { sci: "최종제출", gift: "작성전" }, "과학고 상태는 그대로");
  ok((await sql`select count(*)::int as n from admission.essays where track_id = ${K.G} and school_name = ${GIFT}`)[0].n > 0, "옛 영재학교 글은 남음");
  ok200(await W(T.ad, "admProfileSave", { track_id: K.G, gifted_school: GIFT, target_school: SCH, ver: await pver() }));
  eq(await pst(), { sci: "최종제출", gift: "작성중" }, "되돌리면 그 학교 글 기준 작성중");
  // 엑셀 백업: 영재학교 글·첨삭이 학교 이름 그대로
  const b = ok200(await W(T.ad, "admBackup"));
  const sheet = (n: string) => (b.sheets as J[]).find((x) => x.name === n)!.rows as unknown[][];
  ok(sheet("자소서").some((x) => x[0] === "가상자영" && x[2] === GIFT), "백업 자소서에 영재학교 글");
  ok(sheet("첨삭").some((x) => x[0] === "가상자영" && x[2] === GIFT), "백업 첨삭에 영재학교 첨삭");
  ok(sheet("학생").some((x) => x[0] === "가상자영" && x[9] === GIFT && x[10] === SCH), "백업 학생 줄: 영재학교·과학고 지원학교 칸");
  // 지금 지원학교가 아닌 학교 이름(검수 Tz4 낮음 1 — 화면을 열어 둔 사이 지원학교가 바뀜): 첫 학교로 바꿔 치지 않고 409 · 아무것도 바뀌지 않음
  const GONE = "지원학교가 바뀌었습니다. 다시 불러온 뒤 해 주세요.";
  const gone = (x: { status: number; json: J }, what: string) => eq([x.status, x.json.code, x.json.error], [409, "conflict", GONE], what);
  eq(await pst(), { sci: "최종제출", gift: "작성중" });
  gone(await W(T.ad, "admEssayUnlock", { track_id: K.G, school: "가상엉뚱고" }), "모르는 학교 반려 → 과학고를 풀지 않음");
  gone(await W(T.ad, "admEssayUnlock", { track_id: K.G, school: GIFT2 }), "옛 영재학교 이름으로 반려");
  sg3 = ok200(await P("stuEssayGet"));
  gone(await P("stuEssaySubmit", { school: "가상엉뚱고", base: sg3.base, items: [] }), "모르는 학교 제출 → 과학고를 제출하지 않음");
  gone(await P("stuEssaySubmit", { school: GIFT2, base: sg3.base, items: [] }), "옛 영재학교 이름으로 제출");
  eq(await pst(), { sci: "최종제출", gift: "작성중" }, "두 학교 상태 그대로");
  // 학교 이름을 받아 쓰는 다른 동작: AI 시작·첨삭 달기도 모르는 학교면 멈춤(AI 는 첫 학교 설정으로 돌지 않음) · 저장은 원래 409
  const nAnnot = async () => (await sql`select count(*)::int as n from admission.annotations where track_id = ${K.G}`)[0].n;
  const n0 = await nAnnot();
  gone(await W(T.ed, "admEssayAi", { track_id: K.G, kind: "help", school: "가상엉뚱고", label: GQ, text: "가상 글", req: "gone-ai" }), "모르는 학교 AI");
  gone(await W(T.ed, "admAnnotSave", { track_id: K.G, school: "가상엉뚱고", label: GQ, quote: "영재학교", occurrence: 0, color: "red", memo: "가상" }), "모르는 학교 첨삭");
  eq(await nAnnot(), n0, "첨삭 늘지 않음");
  eq((await sql`select count(*)::int as n from core.jobs where target->>'track_id' = ${String(K.G)} and target->>'school' = '가상엉뚱고'`)[0].n, 0, "AI 작업 없음");
  const sv = await W(T.ed, "admEssaySave", { track_id: K.G, base: (await get(K.G)).base, items: [{ school: "가상엉뚱고", label: GQ, content: "가상 엉뚱 글" }] });
  eq([sv.status, sv.json.code], [409, "conflict"], "저장은 원래 막힘");
  // 옛 학교라도 이 등록 줄에 글이 있으면((구) 문항) 첨삭은 그대로 됨 · 빈 학교 이름은 예전처럼 첫 학교
  await sql`update admission.profiles set gifted_school = ${GIFT2} where track_id = ${K.G}`;
  try {
    ok200(await W(T.ed, "admAnnotSave", { track_id: K.G, school: GIFT, label: GQ, quote: "영재", occurrence: 0, color: "green", memo: "가상 옛 학교 첨삭" }));
  } finally { await sql`update admission.profiles set gifted_school = ${GIFT} where track_id = ${K.G}`; }
  eq(ok200(await W(T.ad, "admEssayUnlock", { track_id: K.G })).status, "작성중", "빈 이름 = 첫 학교(과학고) 반려");
  eq(await pst(), { sci: "작성중", gift: "작성중" });
  await sql`delete from admission.essay_schools where workspace_id = 'weiz' and school_name = ${GIFT}`;
  await sql`delete from admission.targets where track_id = ${K.G}`;
}});

Deno.test({ name: "기록(감사)에 자소서 글·피드백·메모·AI 결과가 없음 · 정리", ...opts, fn: async () => {
  const logs = await sql`select action, detail::text as d from core.audit_log where action like '자소서%'`;
  ok(logs.length >= 8);
  ok(!logs.some((x) => /가상 학생이 쓴|가상 피드백|가상 메모|가상 잠금 메모|가상 AI 결과|가상자가/.test(x.d)), "글 없음");
  // 뒤 시험 파일(지원학교 목록·지시문 목록)에 남지 않게: 이 파일의 지원학교·지시문·학교 문항을 치움(시험 DB)
  await sql`delete from admission.targets where track_id = any(${[K.A, K.A9, K.B]}::bigint[])`;
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and key in ('essay_help', 'essay_check')`;
  await sql`delete from admission.essay_schools where workspace_id = 'weiz' and school_name = ${SCH}`;
  globalThis.fetch = real;
  await sql`update core.workspace_areas set ready = false where area = 'admission'`;
  await sql.end();
  await jwks.shutdown(); // 같은 JWKS 포트를 다음 시험 파일이 다시 연다: 앞 서버를 닫아 남은 연결과 부딪히지 않게(검수 PR #96 낮음-1)
}});
