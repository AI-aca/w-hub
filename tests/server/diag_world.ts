// 8-B 서버 시험 공용 준비(diag_exam_test · diag_grade_test): 가짜 구글·가짜 파일 저장소 · 가짜 AI(구글 AI 주소만 가로챔) · 계정 · 가상 시험지.
//   시험지: 1번 객관형(정답 2, 2점, 듣기 묶음) · 2번 주관형(정답 "apple, (red) car", 3점) · 3번 주관형(정답 없음 → AI, 4점) · 4번 객관형(정답 1,3, 1점, Grammar).
//   듣기 묶음 = 1번, 최대 2번. 시간 30분. 이름·학교·문항은 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { type Res, watch } from "./race.ts";
import { testPort } from "../local/ports.mjs";

// deno-lint-ignore no-explicit-any
export type J = Record<string, any>;
export const WS = "yonsei";
export const opts = { sanitizeOps: false, sanitizeResources: false };

/** 가짜 AI: mode ok = 채점 {score, feedback} · 코멘트 {comment} / {comments}, err = 500. wait = 답하기 전 기다림(ms, 한꺼번에 부르는지 보려고) ·
 *  images = 받은 그림(inline_data) 종류 목록 · comment = 종합 코멘트 글(빈 글이면 답에 comment 없음) · sections = 영역별 코멘트(기본 5영역 모두)
 */
export const SECTIONS5: Record<string, string> = { Grammar: "가상 문법 코멘트", Writing: "가상 작문 코멘트", Reading: "가상 독해 코멘트", Listening: "가상 듣기 코멘트", Vocabulary: "가상 어휘 코멘트" };
export const AI = { mode: "ok" as "ok" | "err" | "bad", score: 3, comment: "가상 종합 코멘트", sections: { ...SECTIONS5 }, calls: [] as string[], wait: 0, images: [] as string[],
  /** 있으면 모든 AI 답을 이 값으로(문항 보조 AI 시험 — diag_papers_test) */ reply: null as unknown };
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
  const parts = JSON.parse(String(init?.body)).contents[0].parts as J[];
  const text = parts.map((p) => p.text ?? "").join("");
  for (const p of parts) if (p.inline_data) AI.images.push(p.inline_data.mime_type);
  AI.calls.push(text);
  if (AI.wait) await new Promise((r) => setTimeout(r, AI.wait));
  if (AI.mode === "err") return new Response(JSON.stringify({ error: { message: "가상 오류" } }), { status: 500 });
  const out = AI.mode === "bad" ? "읽을 수 없는 글"
    : AI.reply != null ? JSON.stringify(AI.reply)
    : text.includes("<<GRADE>>") ? JSON.stringify({ score: AI.score, feedback: "가상 채점 풀이" })
    : text.includes("<<OVERALL>>") ? JSON.stringify(AI.comment ? { comment: AI.comment } : { 답: "모양이 다름" })
    : JSON.stringify({ comments: AI.sections });
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: out }] } }] }));
}) as typeof fetch;

export async function world(jwksDef: number, storeDef: number) {
  const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
  const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", jwksDef), STORE_PORT = testPort("WHUB_TEST_STORE_PORT", storeDef);
  Deno.env.set("SUPABASE_DB_URL", DB_URL);
  Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
  Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
  Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
  Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
  Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
  serveJwks(JWKS_PORT);
  const store = serveStorage(STORE_PORT);
  Deno.env.set("SUPABASE_URL", store.url);
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", FAKE_KEY);
  const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
  const sql = postgres(DB_URL, { prepare: false, max: 2, onnotice: () => {} });
  /** ip = 접속 주소(같은 곳 오입력 세기) */
  const call = async (body: J, ip = "10.0.0.1"): Promise<Res> => {
    const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) }));
    return { status: res.status, json: await res.json() };
  };
  const T: Record<string, string> = {};
  const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email.split("@")[0] }) })).json.token as string;
  const W = (who: string, action: string, b: J = {}) => call({ action, token: T[who], ws: WS, ...b });
  let n = 0;
  const key = () => `k${Date.now()}x${n++}abc`;
  /** 계정: de 진단 편집 · dv 진단 보기 · be 문제은행만 편집 · wz 작업공간 A */
  async function accounts(prefix: string) {
    T.owner = await login("owner@test.kr");
    const m = (ws: string, area: string, role: string) => ({ workspace_id: ws, area, role, center_ids: null });
    for (const [u, ms] of [["de", [m(WS, "scores_diag", "editor")]], ["dv", [m(WS, "scores_diag", "viewer")]], ["be", [m(WS, "bank", "editor")]],
      ["wz", [m("weiz", "students", "admin")]]] as [string, J[]][]) {
      const em = `${prefix}-${u}@test.kr`;
      await login(em);
      ok200(await call({ action: "userSave", token: T.owner, email: em, name: `가상${u}`, status: "approved", memberships: ms }), u);
      T[u] = await login(em);
    }
    await sql`update core.workspace_areas set ready = true where workspace_id = ${WS} and area in ('bank', 'scores_diag')`;
  }
  /** 가상 시험지(문항 4 · 듣기 묶음 1) → { pid, q: 문항 번호 4개, bundle } */
  async function paper(name: string, minutes = 30) {
    const pid = ok200(await W("owner", "bankPaperSave", { client_key: key(), values: { name, classification: "A", target_grade: "중2", time_limit_min: minutes } }), "시험지").id as number;
    const q: number[] = [];
    const QV = [
      { section: "Listening", qtype: "객관형", difficulty: "중", score: 2, title_html: "가상 듣기 질문", choices: ["가", "나", "다"], answer: "2" },
      { section: "Reading", qtype: "주관형", difficulty: "상", score: 3, title_html: "가상 독해 질문", answer: "apple, (red) car", model_answer: "가상 모범답안" },
      { section: "Writing", qtype: "주관형", difficulty: "최상", score: 4, title_html: "가상 작문 질문", answer: "", model_answer: "가상 작문 모범" },
      { section: "Grammar", qtype: "객관형", difficulty: "하", score: 1, title_html: "가상 문법 질문", choices: ["가", "나", "다", "라"], answer: "1,3" },
    ];
    for (const v of QV) {
      const r = ok200(await W("owner", "bankQuestionSave", { paper_id: pid, client_key: key(), values: v }), "문항");
      q.push(r.questions.find((x: J) => !q.includes(x.id)).id);
    }
    const snd = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 1]); // 가상 소리(ID3 머리만)
    const u = ok200(await W("owner", "bankMediaUploadUrl", { paper_id: pid, kind: "audio", mime: "audio/mpeg", size: snd.length }), "올릴 주소");
    const put = await fetch(u.url, { method: "PUT", body: snd });
    await put.body?.cancel();
    const m = ok200(await W("owner", "bankMediaAdd", { paper_id: pid, kind: "audio", path: u.path, file_name: "가상 듣기.mp3" }), "파일 등록");
    const b = ok200(await W("owner", "bankBundleSave", { paper_id: pid, client_key: key(), values: { title: "가상 듣기 묶음", question_ids: [q[0]], audio_max_play: 2, audio_media_id: m.id } }), "묶음");
    return { pid, q, bundle: b.bundles[0].id as number };
  }
  /** 입장 코드 발급 → { id, code } */
  const issue = async (pid: number, name = "가상학생", grade = "중2", cls = "") => {
    const r = ok200(await W("de", "diagSessionIssue", { client_key: key(), paper_id: pid, taker_name: name, grade, class_name: cls }), "발급");
    return { id: r.id as number, code: r.code as string };
  };
  /** 발급 → 시작 → 세션 토큰 */
  const begin = async (pid: number, name = "가상학생", grade = "중2", ip = "10.9.9.9") => {
    const c = await issue(pid, name, grade);
    const s = await call({ action: "diagStart", code: c.code, name }, ip);
    eq([s.status, s.json.ok], [200, true], JSON.stringify(s.json));
    const [row] = await sql`select attempt_id::int as a from assess.diag_sessions where id = ${c.id}`;
    return { ...c, session: s.json.session as string, attempt: row.a as number };
  };
  return { sql, call, T, W, key, login, accounts, paper, issue, begin, handle, store };
}

export const ok200 = (r: Res, m = ""): J => { eq(r.status, 200, `${m} ${JSON.stringify(r.json).slice(0, 400)}`); return r.json; };
export const no = (r: Res, status: number, m = ""): J => { eq(r.status, status, `${m} ${JSON.stringify(r.json).slice(0, 400)}`); return r.json; };
