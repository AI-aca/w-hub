// AI 모델 차례(대조서 C-10·R-27): 공용 AI 부르기(lib/admission_ai.ts)가 첫 모델이 한도·과부하·모델 없음·시간 초과·연결 실패로 실패하면 다음 모델을 부르는지.
//   입시·진단(채점·코멘트·문항 보조)·내신 시험지 AI 가 모두 이 부품(geminiText·geminiJson·geminiPdf)을 쓴다.
//   ① 차례 목록 읽기(modelList) ② 첫 모델 실패 → 둘째 성공(답 받은 모델 이름) ③ 모두 실패 ④ 넘기면 안 되는 실패(400·401·403·안전 필터) ⑤ 기한 안에서 끝남
//   ⑥ 모델이 하나면 예전과 똑같음(같은 모델로 한 번 더) · 연결 끊김은 1초 · 3초 쉬고 모두 3번까지(기한 안에서만) ⑦ 설정(core.settings gemini_models)에서 읽기 — 시험 DB.
//   ⑧ 내신분석 존칭·오타 점검(areas/analysis/spell.ts → geminiRaw): 같은 차례·같은 기한(40초)·실패 안내 글은 예전 그대로.
//   ⑨ 검수 Rv281: 안전 필터·지시문 차단은 모든 길에서 멈춤 · 첫 모델은 목록이 없을 때와 같은 기한(짧은 기한에서 25초 걸리는 답도 받음) ·
//      서버 기록은 모델 이름·상태만 · 진단 코멘트는 종합·영역 모델 이름을 따로 · 목록 설정이 틀리면 그 까닭(시험 DB).
// 실제 AI 는 부르지 않는다(전역 fetch 를 가짜로 — 모델 이름별로 정한 답). 자료는 모두 지어낸 것.
import "../local/guard_first.ts"; // 맨 앞: 시험 DB 지킴이(⑦이 시험 DB 를 씀)
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
import { aiKey, type AiKey, FO_AI, geminiJson, geminiPdf, geminiRaw, geminiText, MAX_MODELS, modelList } from "../../supabase/functions/api/lib/admission_ai.ts";
import spellActions from "../../supabase/functions/api/areas/analysis/spell.ts";
import { aiComments } from "../../supabase/functions/api/lib/diag_ai.ts";
import { Fail } from "../../supabase/functions/api/lib/util.ts";
import { AI_BUSY, AI_KEY_BAD, AI_LIMIT, AI_MODEL_BAD, AI_SLOW, aiErrKo, aiWhy } from "../../supabase/functions/api/lib/ai_err.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const opts = { sanitizeOps: false, sanitizeResources: false };

// ---- 가짜 AI: 모델 이름마다 답 차례(앞에서 하나씩 꺼냄, 비면 ok) ----
// 'wait<초>:<답>' = 그 초만큼 기다린 뒤 그 답(늦게 오는 답·늦게 오는 실패)
type Base = "ok" | "okjson" | "spell" | "broken" | "429" | "503" | "500" | "404" | "400" | "401" | "403" | "safety" | "prohibited" | "promptblock" | "empty" | "cutbody" | "neterr" | "timeout" | "hang";
type Say = Base | `wait${number}:${Base}`;
const PLAN = new Map<string, Say[]>();
const CALLS: string[] = [];
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = u instanceof Request ? u.url : String(u);
  const m = url.match(/\/models\/([^:]+):generateContent$/);
  if (!m) return real(u, init);
  const model = m[1];
  CALLS.push(model);
  let say: string = PLAN.get(model)?.shift() ?? "ok";
  const w = say.match(/^wait(\d+):(.+)$/);
  if (w) {
    await new Promise<void>((res, rej) => {
      const t = setTimeout(res, Number(w[1]) * 1000);
      init?.signal?.addEventListener("abort", () => { clearTimeout(t); rej(init.signal!.reason); });
    });
    say = w[2];
  }
  const json = (status: number, d: unknown) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
  if (say === "neterr") throw new TypeError("가상 연결 끊김");
  if (say === "cutbody") return new Response(new ReadableStream({ start: (c) => { c.enqueue(new TextEncoder().encode('{"candidates":')); c.error(new TypeError("가상 답 도중 끊김")); } }), { status: 200 });
  if (say === "timeout") throw new DOMException("가상 시간 초과", "TimeoutError");
  if (say === "hang") {
    // 신호가 끊을 때까지 기다림(시간 초과)
    return await new Promise<Response>((_, rej) => init?.signal?.addEventListener("abort", () => rej(init.signal!.reason)));
  }
  if (/^\d+$/.test(say)) return json(Number(say), { error: { message: `가상 오류 ${say}` } });
  if (say === "safety") return json(200, { candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] });
  if (say === "prohibited") return json(200, { candidates: [{ finishReason: "PROHIBITED_CONTENT", content: { parts: [] } }] });
  if (say === "promptblock") return json(200, { promptFeedback: { blockReason: "SAFETY" } });
  if (say === "empty") return json(200, { candidates: [{ content: { parts: [] } }] });
  const text = say === "broken" ? "{깨진" : say === "okjson" ? JSON.stringify({ who: model })
    : say === "spell" ? JSON.stringify({ fixes: [{ id: "c", wrong: "가상 글 입니다", right: "가상 글입니다", reason: `띄어쓰기(${model})` }] }) : `가상 답(${model})`;
  return json(200, { candidates: [{ content: { parts: [{ text }] } }] });
}) as typeof fetch;

const K3: AiKey = { key: "test-fake", model: "fake-a", models: ["fake-a", "fake-b", "fake-c"] };
const plan = (p: Record<string, Say[]>) => { PLAN.clear(); CALLS.length = 0; for (const [k, v] of Object.entries(p)) PLAN.set(k, [...v]); };
const errOf = async (f: () => Promise<unknown>) => { try { await f(); return null; } catch (e) { ok(e instanceof Fail, String(e)); return { msg: (e as Fail).message, code: (e as Fail).code, status: (e as Fail).status }; } };
const text = (k: AiKey, until?: number) => geminiText(k, [{ text: "가상 지시문" }], false, until);

Deno.test({ name: "① 차례 목록: 첫 모델 + gemini_models(JSON 배열·쉼표·줄바꿈), 겹침 빼기, 모양 틀림·너무 많음은 멈춤", ...opts, fn: () => {
  eq(modelList("fake-a", ""), ["fake-a"]);
  eq(modelList("fake-a", "fake-b, fake-c\nfake-a"), ["fake-a", "fake-b", "fake-c"]);
  eq(modelList("fake-a", JSON.stringify(["fake-b", "fake-b", " fake-c "])), ["fake-a", "fake-b", "fake-c"]);
  for (const bad of ["fake b", "[1", "{\"a\":1}", "fake/../x"]) {
    let msg = "";
    try { modelList("fake-a", bad); } catch (e) { msg = (e as Fail).message; }
    eq(msg, "AI 모델 차례 목록 설정이 올바르지 않습니다.", bad);
  }
  let many = "";
  try { modelList("m0", Array.from({ length: MAX_MODELS }, (_, i) => `m${i + 1}`).join(",")); } catch (e) { many = (e as Fail).message; }
  ok(many.includes(`${MAX_MODELS}개까지`), many);
}});

Deno.test({ name: "② 첫 모델이 한도·과부하·모델 없음·빈 응답·연결 실패·시간 초과로 실패 → 다음 모델의 답과 그 모델 이름", ...opts, fn: async () => {
  for (const first of ["429", "503", "500", "404", "empty", "neterr"] as Say[]) {
    plan({ "fake-a": [first] });
    eq(await text(K3, Date.now() + 120_000), { text: "가상 답(fake-b)", model: "fake-b" }, `글: 첫 모델 ${first}`);
    eq(CALLS, ["fake-a", "fake-b"], `글: 첫 모델 ${first} 뒤 둘째 한 번`);
  }
  plan({ "fake-a": ["503"], "fake-b": ["429"], "fake-c": ["okjson"] });
  eq((await geminiJson({ ...K3 }, "가상 JSON 지시문", Date.now() + 120_000)).model, "fake-c", "둘째도 한도 → 셋째");
  eq(CALLS, ["fake-a", "fake-b", "fake-c"]);
  // 진단·외고 채점 설정(FO_AI): 읽지 못한 JSON 도 다음 모델로
  plan({ "fake-a": ["broken"], "fake-b": ["okjson"] });
  eq(await geminiJson(K3, "가상 채점 지시문", Date.now() + 120_000, FO_AI), { data: { who: "fake-b" }, model: "fake-b" }, "FO_AI 깨진 JSON → 둘째");
  plan({ "fake-a": ["429"] });
  eq(await geminiPdf(K3, new Uint8Array([1, 2, 3]), "가상 PDF 지시문", Date.now() + 120_000), { text: "가상 답(fake-b)", model: "fake-b" }, "PDF 도 같은 차례");
  // 시간 초과(post 가 ai_timeout 으로 던짐)도 남은 시간이 있으면 다음 모델
  plan({ "fake-a": ["timeout"] });
  eq(await text(K3, Date.now() + 120_000), { text: "가상 답(fake-b)", model: "fake-b" }, "첫 모델 시간 초과 → 둘째");
  eq(CALLS, ["fake-a", "fake-b"]);
}});

Deno.test({ name: "③ 모두 실패 → 마지막 까닭 + 몇 개를 불렀는지, 시간 초과로 끝나면 ai_timeout", ...opts, fn: async () => {
  plan({ "fake-a": ["503"], "fake-b": ["429"], "fake-c": ["500"] });
  eq(await errOf(() => text(K3, Date.now() + 120_000)), { msg: "AI 오류: 가상 오류 500 (모델 3개를 차례로 불렀지만 모두 실패했습니다.)", code: "ai_failed", status: 502 });
  eq(CALLS, ["fake-a", "fake-b", "fake-c"], "모델마다 한 번씩");
  plan({ "fake-a": ["503"], "fake-b": ["neterr"], "fake-c": ["empty"] });
  eq((await errOf(() => geminiJson(K3, "가상", Date.now() + 120_000, FO_AI)))?.code, "ai_failed");
  // 작업공간 B JSON 읽기: 마지막이 읽기 실패면 예전처럼 [다시 시작]을 알림
  plan({ "fake-a": ["503"], "fake-b": ["broken"], "fake-c": ["broken"] });
  eq((await errOf(() => geminiJson(K3, "가상", Date.now() + 120_000, FO_AI)))?.msg,
    "AI 결과를 읽지 못했습니다. 잠시 뒤 [다시 시작]을 눌러 주세요. (모델 3개를 차례로 불렀지만 모두 실패했습니다.)");
}});

Deno.test({ name: "④ 넘기면 안 되는 실패(잘못된 요청 400·키 오류 401·403·안전 필터 PDF·읽지 못한 JSON 일반)는 다음 모델을 부르지 않음", ...opts, fn: async () => {
  for (const s of ["400", "401", "403"] as Say[]) {
    plan({ "fake-a": [s] });
    eq(await errOf(() => text(K3, Date.now() + 120_000)), { msg: s === "400" ? "AI 오류: 가상 오류 400" : AI_KEY_BAD, code: "ai_failed", status: 502 }, s);
    eq(CALLS, ["fake-a"], `${s} 는 첫 모델에서 멈춤`);
    plan({ "fake-a": [s] });
    await rejects(geminiJson(K3, "가상", Date.now() + 120_000, FO_AI));
    eq(CALLS, ["fake-a"], `${s} 는 FO_AI 도 멈춤`);
  }
  plan({ "fake-b": ["400"], "fake-a": ["503"] });
  eq((await errOf(() => text(K3, Date.now() + 120_000)))?.msg, "AI 오류: 가상 오류 400", "둘째의 400 에서 멈추고 셋째를 부르지 않음");
  eq(CALLS, ["fake-a", "fake-b"]);
  plan({ "fake-a": ["safety"] });
  eq((await errOf(() => geminiPdf(K3, new Uint8Array([1]), "가상", Date.now() + 120_000)))?.msg, "PDF 글자 바꾸기 실패 — 안전 필터 차단");
  eq(CALLS, ["fake-a"]);
  // 안전 필터·금지 내용·지시문 차단은 글·JSON(일반·FO_AI)·PDF 모든 길에서 첫 모델에서 멈춤(검수 Rv281 꼭 1)
  const SAFETY = "AI 안전 필터에 걸려 결과를 받지 못했습니다. 잠시 뒤 다시 해 보고, 계속되면 원장님께 알려 주세요.";
  for (const b of ["safety", "prohibited", "promptblock"] as Say[]) {
    plan({ "fake-a": [b] });
    eq(await errOf(() => text(K3, Date.now() + 120_000)), { msg: SAFETY, code: "ai_failed", status: 502 }, `글 ${b}`);
    eq(CALLS, ["fake-a"], `글 ${b} 멈춤`);
    plan({ "fake-a": [b] });
    eq((await errOf(() => geminiJson(K3, "가상", Date.now() + 120_000)))?.msg, SAFETY, `JSON ${b}`);
    eq(CALLS, ["fake-a"], `JSON ${b} 멈춤`);
    plan({ "fake-a": [b] });
    eq((await errOf(() => geminiJson(K3, "가상", Date.now() + 120_000, FO_AI)))?.msg, SAFETY, `FO_AI ${b}`);
    eq(CALLS, ["fake-a"], `FO_AI ${b} 멈춤`);
    plan({ "fake-a": [b] });
    ok(await errOf(() => geminiPdf(K3, new Uint8Array([1]), "가상", Date.now() + 120_000)), `PDF ${b}`);
    eq(CALLS, ["fake-a"], `PDF ${b} 멈춤`);
  }
  // 둘째 모델에서 차단돼도 셋째로 가지 않음
  plan({ "fake-a": ["503"], "fake-b": ["promptblock"] });
  eq((await errOf(() => text(K3, Date.now() + 120_000)))?.msg, SAFETY);
  eq(CALLS, ["fake-a", "fake-b"]);
  plan({ "fake-a": ["broken"] });
  eq((await errOf(() => geminiJson(K3, "가상", Date.now() + 120_000)))?.msg, "AI 결과를 읽지 못했습니다. 잠시 뒤 다시 해 주세요.", "일반 JSON 읽기 실패는 예전처럼 멈춤");
  eq(CALLS, ["fake-a"]);
}});

Deno.test({ name: "⑤ 기한: 첫 모델은 기한을 다 쓰고, 일찍 실패해 남은 시간이 부르는 쪽 기한에 맞춘 최소 시간(30초, 짧은 기한은 4분의 1) 이상일 때만 다음 모델", ...opts, fn: async () => {
  // 기한 20초: 최소 5초 → 바로 실패하면 둘째를 부름
  plan({ "fake-a": ["503"] });
  eq((await text(K3, Date.now() + 20_000)).model, "fake-b", "짧은 기한도 일찍 실패하면 다음 모델");
  // 기한 40초(최소 10초): 33초 뒤 실패하면 남은 7초 → 다음 모델을 부르지 않고, 목록 가운데 몇 개를 불렀는지 알림
  plan({ "fake-a": ["wait33:503"] });
  eq((await errOf(() => text(K3, Date.now() + 40_000)))?.msg,
    `${AI_BUSY} (모델 3개 가운데 1개를 불렀지만 모두 실패했고, 남은 시간이 모자라 나머지는 부르지 않았습니다.)`);
  eq(CALLS, ["fake-a"]);
  // 첫 모델이 답하지 않으면 기한 끝까지 기다린 뒤 시간 초과(목록이 없을 때와 같은 시간)
  plan({ "fake-a": ["hang"], "fake-b": ["hang"], "fake-c": ["hang"] });
  const t0 = Date.now();
  const e = await errOf(() => text(K3, Date.now() + 12_000));
  const took = Date.now() - t0;
  eq(e?.code, "ai_timeout", "시간 초과");
  ok(took >= 11_000 && took < 13_000, `첫 모델이 기한 12초를 다 씀(지금 ${took}ms)`);
  eq(CALLS, ["fake-a"], "남은 시간이 없어 다음 모델 없음");
}});

Deno.test({ name: "⑥ 모델이 하나면 예전과 똑같음: 같은 모델로 5xx·429·빈 응답만 한 번 더, 400 은 바로 실패 · 연결 끊김은 쉬고 3번까지", ...opts, fn: async () => {
  const K1: AiKey = { key: "test-fake", model: "fake-a" };
  plan({ "fake-a": ["503"] });
  eq(await text(K1), { text: "가상 답(fake-a)", model: "fake-a" });
  eq(CALLS, ["fake-a", "fake-a"]);
  // 연결 끊김(요청이 끊김 · 답 글을 받다가 끊김): 쉬었다가 다시 → 성공. 글 · PDF · 몸통 그대로 부르기(내신 시험지 · 존칭 점검) 모두
  const pdf = () => geminiPdf(K1, new Uint8Array([1]), "가상"), raw = () => geminiRaw(K1, {}, Date.now() + 40_000);
  const LOST = { msg: "AI 서버에 연결하지 못했습니다.", code: "ai_failed", status: 502 }, a = (n: number) => Array(n).fill("fake-a");
  plan({ "fake-a": ["neterr"] });
  const t1 = Date.now();
  eq(await text(K1), { text: "가상 답(fake-a)", model: "fake-a" }, "한 번 끊김 → 다시 불러 성공");
  eq(CALLS, a(2));
  ok(Date.now() - t1 >= 900, "바로가 아니라 쉬었다가");
  plan({ "fake-a": ["neterr", "cutbody"] });
  eq((await pdf()).text, "가상 답(fake-a)", "PDF: 두 번 끊김(둘째는 답 도중) → 셋째 성공");
  eq(CALLS, a(3));
  plan({ "fake-a": ["cutbody"] });
  eq((await raw()).status, 200, "몸통 그대로 부르기도 다시");
  eq(CALLS, a(2));
  plan({ "fake-a": ["neterr", "neterr", "neterr"] });
  eq(await errOf(pdf), LOST, "세 번 다 끊기면 지금처럼 까닭을 알림");
  eq(CALLS, a(3), "모두 3번까지");
  // 기한 12초(남아야 하는 시간 5초): 7초 뒤 끊기면 쉬고 나서 5초가 안 남으므로 다시 부르지 않음
  plan({ "fake-a": ["wait7:neterr"] });
  eq(await errOf(() => text(K1, Date.now() + 12_000)), LOST);
  eq(CALLS, a(1), "남은 시간이 모자라면 그만둠");
  // 시간 초과는 다시 부르지 않음
  plan({ "fake-a": ["timeout"] });
  eq((await errOf(() => text(K1)))?.code, "ai_timeout");
  eq(CALLS, a(1));
  plan({ "fake-a": ["400"] });
  eq((await errOf(() => text(K1)))?.msg, "AI 오류: 가상 오류 400");
  plan({ "fake-a": ["503", "503"] });
  eq((await errOf(() => text(K1)))?.msg, AI_BUSY, "모델이 하나면 모델 수를 붙이지 않음");
  plan({ "fake-a": ["safety"] });
  eq((await text(K1)).model, "fake-a", "모델 하나면 안전 필터 빈 응답도 예전처럼 같은 모델로 한 번 더");
  eq(CALLS, ["fake-a", "fake-a"]);
  const K1b: AiKey = { key: "test-fake", model: "fake-a", models: ["fake-a"] };
  plan({ "fake-a": ["503"] });
  eq((await text(K1b)).model, "fake-a", "목록이 하나뿐이어도 예전 길");
  eq(CALLS, ["fake-a", "fake-a"]);
}});

Deno.test({ name: "⑦ 설정에서 읽기: gemini_models 가 없으면 지금처럼 하나, 있으면 첫 모델 다음 차례로", ...opts, fn: async () => {
  const sql = postgres(Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres", { prepare: false, max: 1, onnotice: () => {} });
  try {
    await sql`delete from core.settings where key in ('gemini_key', 'gemini_model', 'gemini_models')`;
    eq(await aiKey(sql as never), null, "키 없음");
    await sql`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"fake-a"'::jsonb)`;
    eq(await aiKey(sql as never), { key: "test-fake", model: "fake-a" }, "목록 없음 = 예전 모양");
    await sql`insert into core.settings (key, value) values ('gemini_models', ${sql.json(["fake-b", "fake-c"] as never)})`;
    eq(await aiKey(sql as never), { key: "test-fake", model: "fake-a", models: ["fake-a", "fake-b", "fake-c"] }, "JSON 배열");
    await sql`update core.settings set value = '"fake-c, fake-b"'::jsonb where key = 'gemini_models'`;
    eq((await aiKey(sql as never))?.models, ["fake-a", "fake-c", "fake-b"], "쉼표 글");
    await sql`update core.settings set value = '"나쁜 이름"'::jsonb where key = 'gemini_models'`;
    await rejects(aiKey(sql as never), /차례 목록 설정이 올바르지 않습니다/);
  } finally {
    await sql`delete from core.settings where key in ('gemini_key', 'gemini_model', 'gemini_models')`;
    await sql.end();
  }
}});

Deno.test({ name: "⑦-2 기능별 모델: 줄이 없으면 gemini_model 그대로 · 있으면 그 차례 · 까닭을 가리지 않고 다음 · 온도 빼기 · 답한 모델이 기록에 남음(글은 안 남음)", ...opts, fn: async () => {
  const sql = postgres(Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres", { prepare: false, max: 1, onnotice: () => {} });
  const calls = async () => (await sql`select detail as d from core.audit_log where action = 'AI 호출' order by id`).map((r) => r.d as Record<string, unknown>);
  const own = (v: unknown) => sql`insert into core.settings (key, value) values ('gemini_models_essay_help', ${sql.json(v as never)}) on conflict (key) do update set value = excluded.value`;
  try {
    await sql`delete from core.settings where key like 'gemini_%'`;
    await sql`delete from core.audit_log where action = 'AI 호출'`;
    await own({ models: ["fake-b"] });
    eq(await aiKey(sql as never, "essay_help"), null, "키가 없으면 기능 줄이 있어도 없음");
    await sql`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"fake-a"'::jsonb)`;
    eq(await aiKey(sql as never), { key: "test-fake", model: "fake-a" }, "기능 이름 없이 부르면 예전 그대로");
    eq(await aiKey(sql as never, "iq"), { key: "test-fake", model: "fake-a", feat: "iq" }, "줄이 없는 기능 = gemini_model 하나");
    eq(await aiKey(sql as never, "diag_grade"), { key: "test-fake", model: "fake-a", feat: "diag_grade" }, "진단도 온도 빼기는 기본 꺼짐");
    await own({ models: [], no_temp: true });
    eq(await aiKey(sql as never, "essay_help"), { key: "test-fake", model: "fake-a", feat: "essay_help", noTemp: true }, "차례를 비우면 gemini_model");
    await own({ models: ["나쁜 이름"] });
    await rejects(aiKey(sql as never, "essay_help"), /모델 이름 설정이 올바르지 않습니다/);
    await own({ models: ["fake-b", "fake-c"] });
    const k = (await aiKey(sql as never, "essay_help"))!;
    eq([k.model, k.models, k.anyFail], ["fake-b", ["fake-b", "fake-c"], true]);
    // 옛 사이트처럼 400 · 안전 필터도 다음 모델로(기능 줄이 있을 때만 — 줄이 없는 길은 ④ 그대로)
    for (const s of ["400", "403", "safety", "429"] as Say[]) {
      plan({ "fake-b": [s] });
      eq((await text(k, Date.now() + 120_000)).model, "fake-c", s);
      plan({ "fake-b": [s] });
      eq((await geminiPdf(k, new Uint8Array([1]), "가상", Date.now() + 120_000)).model, "fake-c", `PDF ${s}`);
    }
    const all = await calls();
    eq(all.length, 8, "부른 만큼 한 줄씩");
    eq([all[0].feat, all[0].model, all[0].ok, all[0].moved, all[0].calls, all[0].tries], ["essay_help", "fake-c", true, true, 2, ["fake-b 400", "fake-c 200"]]);
    eq([all[4].tries, all[5].tries], [["fake-b 안전 필터", "fake-c 200"], ["fake-b 안전 필터", "fake-c 200"]]);
    eq([all[6].limit, all[6].busy], [1, 0]);
    ok(!JSON.stringify(all).includes("가상 지시문") && !JSON.stringify(all).includes("test-fake"), "지시문 · 키는 기록에 없음");
    plan({ "fake-b": ["503"], "fake-c": ["503"] });
    ok(await errOf(() => text(k, Date.now() + 120_000)));
    const last = (await calls()).at(-1)!;
    eq([last.ok, last.model, last.busy, last.moved], [false, "", 2, false], "모두 실패도 남음");
  } finally {
    await sql`delete from core.settings where key like 'gemini_%'`;
    await sql`delete from core.audit_log where action = 'AI 호출'`;
    await sql.end();
  }
}});

Deno.test({ name: "⑦-3 온도 빼기는 요청에서 그 칸만 뺀다(다른 설정은 그대로)", ...opts, fn: async () => {
  const before = globalThis.fetch, sent: Record<string, unknown>[] = [];
  globalThis.fetch = ((_: unknown, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body)).generationConfig); return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }))); }) as typeof fetch;
  try {
    const k: AiKey = { key: "test-fake", model: "fake-a" };
    await geminiJson(k, "가상", undefined, FO_AI);
    await geminiJson({ ...k, noTemp: true }, "가상", undefined, FO_AI);
  } finally { globalThis.fetch = before; }
  eq(sent, [{ temperature: 0, responseMimeType: "application/json", maxOutputTokens: 65536 }, { responseMimeType: "application/json", maxOutputTokens: 65536 }]);
}});

Deno.test({ name: "⑧ 존칭·오타 점검(spell.ts)도 같은 차례: 첫 모델 한도 → 둘째의 결과 · 400 은 멈춤 · 모두 실패·시간 초과 안내 글은 예전 그대로 · 모델 하나면 한 번만", ...opts, fn: async () => {
  const spell = spellActions.find((a) => a.name === "anaSpell")!;
  const items = [{ id: "c", text: "가상 글 입니다" }];
  const go = (key: AiKey) => spell.after!({ key, items }, {} as never) as Promise<{ fixes: { reason: string }[] }>;
  const errGo = async (key: AiKey) => { try { await go(key); return null; } catch (e) { return { msg: (e as Fail).message, code: (e as Fail).code, status: (e as Fail).status }; } };
  plan({ "fake-a": ["429"], "fake-b": ["spell"] });
  eq((await go(K3)).fixes.map((x) => x.reason), ["띄어쓰기(fake-b)"], "첫 모델 한도 → 둘째 모델의 점검 결과");
  eq(CALLS, ["fake-a", "fake-b"]);
  plan({ "fake-a": ["400"] });
  eq(await errGo(K3), { msg: "오타 점검을 하지 못했습니다. 잠시 뒤 다시 해 주세요.", code: "ai_failed", status: 502 }, "400 은 넘기지 않고 예전 안내");
  eq(CALLS, ["fake-a"]);
  plan({ "fake-a": ["503"], "fake-b": ["neterr"], "fake-c": ["500"] });
  eq((await errGo(K3))?.msg, "오타 점검을 하지 못했습니다. 잠시 뒤 다시 해 주세요.", "모두 실패 → 예전 안내(AI 응답 글을 넣지 않음)");
  eq(CALLS, ["fake-a", "fake-b", "fake-c"]);
  plan({ "fake-a": ["hang"], "fake-b": ["hang"], "fake-c": ["hang"] });
  const t0 = Date.now();
  eq(await errGo(K3), { msg: "오타 점검이 너무 오래 걸려 중단했습니다.", code: "ai_timeout", status: 504 }, "시간 초과 안내 그대로");
  ok(Date.now() - t0 < 41_000, "점검 기한 40초 안");
  eq(CALLS, ["fake-a"], "첫 모델이 40초를 다 씀");
  // 검수 Rv281 꼭 2: 25초 걸려 오는 답도 목록이 있을 때 그대로 받음(목록이 없을 때와 같음)
  plan({ "fake-a": ["wait25:spell"] });
  eq((await go(K3)).fixes.map((x) => x.reason), ["띄어쓰기(fake-a)"], "목록이 있어도 첫 모델의 25초 답을 받음");
  eq(CALLS, ["fake-a"]);
  // 모델 하나: 예전처럼 한 번만(500 이면 다시 하지 않고 안내)
  const K1: AiKey = { key: "test-fake", model: "fake-a" };
  plan({ "fake-a": ["500"] });
  eq((await errGo(K1))?.msg, "오타 점검을 하지 못했습니다. 잠시 뒤 다시 해 주세요.");
  eq(CALLS, ["fake-a"], "모델 하나면 다시 부르지 않음");
  plan({ "fake-a": ["spell"] });
  eq((await go(K1)).fixes.length, 1);
  // geminiRaw 직접: 받은 모델 이름
  plan({ "fake-a": ["404"], "fake-b": ["spell"] });
  eq((await geminiRaw(K3, { contents: [] }, Date.now() + 40_000)).model, "fake-b");
}});

Deno.test({ name: "⑨ 서버 기록은 모델 이름·상태만 · 진단 코멘트는 종합·영역 모델 이름을 따로 · 목록 설정이 틀리면 'AI 키 없음'이 아니라 그 까닭", ...opts, fn: async () => {
  const warn = console.warn, logged: string[] = [];
  console.warn = (...a: unknown[]) => { logged.push(a.map(String).join(" ")); };
  try {
    plan({ "fake-a": ["503"], "fake-b": ["timeout"], "fake-c": ["empty"] });
    await errOf(() => text(K3, Date.now() + 120_000));
    plan({ "fake-a": ["429"] });
    await text(K3, Date.now() + 120_000);
  } finally { console.warn = warn; }
  eq(logged, ["AI 모델 모두 실패: fake-a(503) · fake-b(시간 초과) · fake-c(빈 응답)", "AI 모델 바꿔 부름: fake-a(429) → fake-b"]);
  ok(!logged.join("").includes("가상 오류"), "AI 오류 글은 남기지 않음");

  const sql = postgres(Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres", { prepare: false, max: 1, onnotice: () => {} });
  try {
    await sql`delete from core.settings where key in ('gemini_key', 'gemini_model', 'gemini_models')`;
    await sql`delete from ai.prompts where workspace_id = 'yonsei' and area = 'diag'`;
    await sql`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"fake-a"'::jsonb), ('gemini_models', '"나쁜 이름"'::jsonb)`;
    eq(await aiComments("yonsei", {}, Date.now() + 60_000), { error: "AI 모델 차례 목록 설정이 올바르지 않습니다." }, "설정이 틀린 까닭");
    await sql`update core.settings set value = '"fake-b"'::jsonb where key = 'gemini_models'`;
    for (const [k, t] of [["overall", "가상 종합 지시문"], ["section", "가상 영역 지시문"]]) {
      await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('yonsei', 'diag', ${k}, 1, ${t})`;
    }
    plan({ "fake-a": ["503", "okjson"], "fake-b": ["okjson"] }); // 영역을 먼저 부른다(원본 차례): 영역 첫 모델 과부하 → 둘째, 그다음 종합은 첫 모델
    const r = await aiComments("yonsei", {}, Date.now() + 60_000) as { model: string; section_model: string };
    eq([r.model, r.section_model], ["fake-a", "fake-b"], "종합은 첫 모델, 영역은 첫 모델 과부하 → 둘째(영역이 먼저)");
  } finally {
    await sql`delete from ai.prompts where workspace_id = 'yonsei' and area = 'diag'`;
    await sql`delete from core.settings where key in ('gemini_key', 'gemini_model', 'gemini_models')`;
    await sql.end();
  }
}});

Deno.test({ name: "⑩ 실패 글: 키 · 모델 이름 · 한도 · 시간 · 붐빔은 쉬운 말과 고칠 곳, 그 밖은 원래 글(실제 구글 응답 12-25)", ...opts, fn: () => {
  eq(aiErrKo(400, "API key not valid. Please pass a valid API key."), AI_KEY_BAD);
  eq([401, 403].map((s) => aiErrKo(s)), [AI_KEY_BAD, AI_KEY_BAD]);
  eq(aiErrKo(404, "models/x is not found for API version v1beta"), AI_MODEL_BAD);
  eq(aiErrKo(429), AI_LIMIT);
  eq([408, 504].map((s) => aiErrKo(s)), [AI_SLOW, AI_SLOW]);
  eq(aiErrKo(503), AI_BUSY);
  eq([aiErrKo(400, "Invalid argument"), aiErrKo(500, "boom")], ["", ""]);
  eq([aiWhy(["AI 오류: x", `${AI_LIMIT} (모델 2개)`]), aiWhy(["AI 오류: x", ""]), aiWhy([])], [AI_LIMIT, "", ""], "쪽마다 적힌 실패에서 까닭 고르기");
}});
