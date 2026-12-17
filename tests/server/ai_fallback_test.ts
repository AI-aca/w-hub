// AI 모델 차례(대조서 C-10·R-27): 공용 AI 부르기(lib/admission_ai.ts)가 첫 모델이 한도·과부하·모델 없음·시간 초과·연결 실패로 실패하면 다음 모델을 부르는지.
//   입시·진단(채점·코멘트·문항 보조)·내신 시험지 AI 가 모두 이 부품(geminiText·geminiJson·geminiPdf)을 쓴다.
//   ① 차례 목록 읽기(modelList) ② 첫 모델 실패 → 둘째 성공(답 받은 모델 이름) ③ 모두 실패 ④ 넘기면 안 되는 실패(400·401·403·안전 필터) ⑤ 기한 안에서 끝남
//   ⑥ 모델이 하나면 예전과 똑같음(같은 모델로 한 번 더) ⑦ 설정(core.settings gemini_models)에서 읽기 — 시험 DB.
//   ⑧ 내신분석 존칭·오타 점검(areas/analysis/spell.ts → geminiRaw): 같은 차례·같은 기한(40초)·실패 안내 글은 예전 그대로.
// 실제 AI 는 부르지 않는다(전역 fetch 를 가짜로 — 모델 이름별로 정한 답). 자료는 모두 지어낸 것.
import "../local/guard_first.ts"; // 맨 앞: 시험 DB 지킴이(⑦이 시험 DB 를 씀)
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
import { aiKey, type AiKey, FO_AI, geminiJson, geminiPdf, geminiRaw, geminiText, MAX_MODELS, modelList } from "../../supabase/functions/api/lib/admission_ai.ts";
import spellActions from "../../supabase/functions/api/areas/analysis/spell.ts";
import { Fail } from "../../supabase/functions/api/lib/util.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const opts = { sanitizeOps: false, sanitizeResources: false };

// ---- 가짜 AI: 모델 이름마다 답 차례(앞에서 하나씩 꺼냄, 비면 ok) ----
type Say = "ok" | "okjson" | "spell" | "broken" | "429" | "503" | "500" | "404" | "400" | "401" | "403" | "safety" | "empty" | "neterr" | "hang";
const PLAN = new Map<string, Say[]>();
const CALLS: string[] = [];
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = u instanceof Request ? u.url : String(u);
  const m = url.match(/\/models\/([^:]+):generateContent$/);
  if (!m) return real(u, init);
  const model = m[1];
  CALLS.push(model);
  const say = PLAN.get(model)?.shift() ?? "ok";
  const json = (status: number, d: unknown) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
  if (say === "neterr") throw new TypeError("가상 연결 끊김");
  if (say === "hang") {
    // 신호가 끊을 때까지 기다림(시간 초과)
    return await new Promise<Response>((_, rej) => init?.signal?.addEventListener("abort", () => rej(init.signal!.reason)));
  }
  if (/^\d+$/.test(say)) return json(Number(say), { error: { message: `가상 오류 ${say}` } });
  if (say === "safety") return json(200, { candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] });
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
  // 시간 초과: 첫 모델이 답하지 않으면 남은 시간의 반(뒤 몫 최대 60초)에서 끊고 다음 모델
  plan({ "fake-a": ["hang"] });
  const t0 = Date.now();
  eq(await text(K3, Date.now() + 64_000), { text: "가상 답(fake-b)", model: "fake-b" }, "첫 모델 시간 초과 → 둘째");
  const took = Date.now() - t0;
  ok(took >= 30_000 && took < 40_000, `첫 모델은 남은 64초의 반쯤에서 끊음(지금 ${took}ms)`);
}});

Deno.test({ name: "③ 모두 실패 → 마지막 까닭 + 몇 개를 불렀는지, 시간 초과로 끝나면 ai_timeout", ...opts, fn: async () => {
  plan({ "fake-a": ["503"], "fake-b": ["429"], "fake-c": ["500"] });
  eq(await errOf(() => text(K3, Date.now() + 120_000)), { msg: "AI 오류: 가상 오류 500 (모델 3개를 차례로 불렀지만 모두 실패했습니다.)", code: "ai_failed", status: 502 });
  eq(CALLS, ["fake-a", "fake-b", "fake-c"], "모델마다 한 번씩");
  plan({ "fake-a": ["503"], "fake-b": ["neterr"], "fake-c": ["empty"] });
  eq((await errOf(() => geminiJson(K3, "가상", Date.now() + 120_000, FO_AI)))?.code, "ai_failed");
}});

Deno.test({ name: "④ 넘기면 안 되는 실패(잘못된 요청 400·키 오류 401·403·안전 필터 PDF·읽지 못한 JSON 일반)는 다음 모델을 부르지 않음", ...opts, fn: async () => {
  for (const s of ["400", "401", "403"] as Say[]) {
    plan({ "fake-a": [s] });
    eq(await errOf(() => text(K3, Date.now() + 120_000)), { msg: `AI 오류: 가상 오류 ${s}`, code: "ai_failed", status: 502 }, s);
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
  plan({ "fake-a": ["broken"] });
  eq((await errOf(() => geminiJson(K3, "가상", Date.now() + 120_000)))?.msg, "AI 결과를 읽지 못했습니다. 잠시 뒤 다시 해 주세요.", "일반 JSON 읽기 실패는 예전처럼 멈춤");
  eq(CALLS, ["fake-a"]);
}});

Deno.test({ name: "⑤ 기한: 남은 시간이 30초보다 적으면 다음 모델을 부르지 않음(전체가 제출·채점 기한을 넘지 않음)", ...opts, fn: async () => {
  plan({ "fake-a": ["503"] });
  eq((await errOf(() => text(K3, Date.now() + 20_000)))?.msg, "AI 오류: 가상 오류 503 (모델 1개를 차례로 불렀지만 모두 실패했습니다.)");
  eq(CALLS, ["fake-a"]);
  plan({ "fake-a": ["hang"], "fake-b": ["hang"], "fake-c": ["hang"] });
  const t0 = Date.now();
  const e = await errOf(() => text(K3, Date.now() + 40_000));
  const took = Date.now() - t0;
  eq(e?.code, "ai_timeout", "모두 시간 초과");
  ok(took < 41_000, `기한 40초 안에 끝남(지금 ${took}ms)`);
}});

Deno.test({ name: "⑥ 모델이 하나면 예전과 똑같음: 같은 모델로 5xx·429·빈 응답만 한 번 더, 연결 실패·400 은 바로 실패", ...opts, fn: async () => {
  const K1: AiKey = { key: "test-fake", model: "fake-a" };
  plan({ "fake-a": ["503"] });
  eq(await text(K1), { text: "가상 답(fake-a)", model: "fake-a" });
  eq(CALLS, ["fake-a", "fake-a"]);
  plan({ "fake-a": ["neterr"] });
  eq((await errOf(() => text(K1)))?.msg, "AI 서버에 연결하지 못했습니다.");
  eq(CALLS, ["fake-a"]);
  plan({ "fake-a": ["400"] });
  eq((await errOf(() => text(K1)))?.msg, "AI 오류: 가상 오류 400");
  plan({ "fake-a": ["503", "503"] });
  eq((await errOf(() => text(K1)))?.msg, "AI 오류: 가상 오류 503", "예전 글 그대로(모델 수 붙이지 않음)");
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
