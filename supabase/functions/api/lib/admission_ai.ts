// 영재학교·과학고 입시 — AI 호출(서버에서만). 키·모델 = core.settings 의 gemini_key·gemini_model(5-D 와 같이 씀, P-4). 화면에는 키를 돌려주지 않는다.
// 지시문 = ai.prompts(작업공간·영역 admission·키, 가장 큰 버전). 코드에는 지시문 글을 두지 않는다(총괄 결정 12-07):
//   없으면 원본처럼 멈추고 알린다. 지시문은 6-5(설정 편집)·6-7(옛 자료 옮기기)로 들어온다.
// 요청 설정은 원본 생기부분석 서버 함수(v33)와 같게: 온도 0 · JSON 응답(근거 뽑기·조언) · 5xx·429·빈 응답은 한 번 더(geminiRaw),
//   PDF → 글자는 최대 출력 65,536 · 안전 필터 끔 · 안전 필터 차단이면 실패(geminiParse).
// 작업공간 B AI 자동 채점(7-D)만 원본 외고처럼 최대 출력·안전 필터 끔·JSON 잘라 읽기를 더한다(FO_AI, 선택 인자 — 작업공간 A 요청은 그대로).
// 모델 차례(대조서 C-10·R-27 — 원본 온라인 진단 CALL_GEMINI 는 모델 다섯을 차례로, 생기부 PDF 변환은 flash 둘을 차례로 불렀다):
//   첫 모델 = gemini_model, 그다음 = gemini_models(차례 목록, 없으면 지금처럼 하나). 목록은 코드에 두지 않고 원장님이 설정에 넣는다.
//   다음 모델로 넘기는 실패 = 한도(429)·과부하(5xx)·모델 없음(404)·시간 초과·연결 실패·빈 응답. 잘못된 요청(400)·키 오류(401·403)·안전 필터·지시문 차단은 넘기지 않는다
//   (원본은 무엇이든 넘겼다 — 일부러 다름: 다시 해도 소용없는 실패로 기한을 쓰지 않게). 답을 받은 모델 이름을 돌려주고(부르는 쪽이 저장), 넘겼으면 서버 기록에 남긴다.
//   모델이 하나면 예전과 똑같이 같은 모델로 한 번 더(geminiRaw). 여럿이면 모델마다 한 번씩, 모두 같은 기한(until) 안에서.
//   첫 모델은 목록이 없을 때와 같은 기한을 그대로 갖는다(뒤 몫을 떼지 않음 — 목록을 넣어 되던 호출이 끊기지 않게). 일찍 실패해 시간이 남았을 때만 다음 모델.
//   서버 기록에는 모델 이름과 상태(HTTP 번호·시간 초과·연결 실패·빈 응답·읽기 실패)만 남긴다(AI 오류 글은 남기지 않음).
// 시간: 작업은 한 번 실행에 한 단계만 돈다(admission_job.ts). 한 단계의 AI 기다림은 모두 STEP_BUDGET_MS 안에서 끝낸다
//   (한 번 기다림 = 남은 시간과 TIMEOUT_MS 중 짧은 것, 다시 하기는 남은 시간이 있을 때만).
// 바깥 호출을 기다리는 동안 DB 연결을 잡지 않는다(읽기는 부르는 쪽 짧은 트랜잭션에서, 끝난 뒤 'AI 호출' 기록 한 줄만 tracked 가 따로 쓴다).
// 기능별 모델(총괄 결정 12-27): aiKey(tx, 기능)이면 그 기능의 차례(lib/ai_models.ts)를 먼저 보고, 없으면 위 gemini_model 그대로.
//   기능 차례로 돌 때만 옛 사이트처럼 까닭을 가리지 않고 다음 모델로 넘긴다(anyFail). 온도 빼기(noTemp)는 post 한 곳에서.
import { db, type Tx } from "./db.ts";
import { fail, Fail } from "./util.ts";
import { encodeBase64 } from "./b64.ts";
import { AI_SLOW, aiErrKo } from "./ai_err.ts";
import { AI_CALL, type AiFeat, rowOf, settingKey } from "./ai_models.ts";
import { log } from "./audit.ts";
import { errLog } from "./errlog.ts";

export const PROMPT_AREA = "admission";
/** ex_keep = 합격 사례 추출의 두 번째 거르기(6-6). 원본은 서버 코드에 박혀 있었다 — W-HUB 는 설정에서 넣는 지시문(없으면 거르지 않음, 52번 4-7) */
export const PROMPT_KEYS = ["pdf", "common", "area1", "area2", "area3", "gate", "advice", "ex_keep", "essay_help", "essay_check", "iq_ps", "iq_record", "fo_report", "guard", "sci_report"] as const;
export type PromptKey = typeof PROMPT_KEYS[number];
/** 작업공간 B(외고·국제고)에만 있는 지시문(7-D: AI 자동 채점의 총평 — 원본은 코드에 박혀 있던 글) */
export const FOREIGN_ONLY_KEYS: readonly PromptKey[] = ["fo_report"];
/** 작업공간 A(영재학교·과학고)에만 있는 지시문: 성적 위조·환각 금지 규칙(영역 1·2·3 앞에 붙임) · 영역별 총평 — 옛 과학고 원본은 코드에 박혀 있던 글. 없어도 진단은 돈다 */
export const SCI_ONLY_KEYS: readonly PromptKey[] = ["guard", "sci_report"];
export const PROMPT_KO: Record<PromptKey, string> = {
  pdf: "PDF 글자 바꾸기", common: "공통", area1: "영역 1", area2: "영역 2", area3: "영역 3", gate: "내신 관문", advice: "조언", ex_keep: "합격 사례 거르기",
  essay_help: "자소서 AI 도움받기", essay_check: "자소서 체크리스트", iq_ps: "예상질문(자소서 기반)", iq_record: "예상질문(생기부 기반)", fo_report: "총평",
  guard: "성적 위조·환각 금지", sci_report: "영역별 총평",
};
/** model = 첫 모델 · models = 부를 차례(첫 모델 포함, 둘 이상일 때만) */
export interface AiKey {
  key: string; model: string; models?: string[];
  /** 어느 기능의 호출인지(있으면 'AI 호출' 기록을 남김) · 온도를 요청에서 뺌 · 실패 까닭을 가리지 않고 다음 모델 */
  feat?: AiFeat; noTemp?: boolean; anyFail?: boolean;
  /** 이번 호출에서 부른 모델과 상태(tracked 가 채움) */
  tries?: { m: string; s: string }[];
}

const MODEL_NAME = /^[A-Za-z0-9_.-]{1,80}$/;
/** 차례 목록 최대 길이(첫 모델 포함) */
export const MAX_MODELS = 5;
/** 차례 목록: 첫 모델 다음에 gemini_models(JSON 배열 글 또는 쉼표·줄바꿈으로 나눈 글)를 겹치지 않게. 이름 모양이 틀리면 멈춤 */
export function modelList(primary: string, extra: string): string[] {
  let more: unknown[] = [];
  const t = extra.trim();
  if (t.startsWith("[")) {
    try { more = JSON.parse(t); } catch { fail("AI 모델 차례 목록 설정이 올바르지 않습니다."); }
    if (!Array.isArray(more)) fail("AI 모델 차례 목록 설정이 올바르지 않습니다.");
  } else if (t) more = t.split(/[,\n]+/);
  const out = [primary];
  for (const m of more.map((x) => String(x ?? "").trim()).filter(Boolean)) {
    if (!MODEL_NAME.test(m)) fail("AI 모델 차례 목록 설정이 올바르지 않습니다.");
    if (!out.includes(m)) out.push(m);
  }
  if (out.length > MAX_MODELS) fail(`AI 모델 차례 목록은 첫 모델을 넣어 ${MAX_MODELS}개까지입니다.`);
  return out;
}
const modelsOf = (k: AiKey): string[] => (k.models && k.models.length > 1 ? k.models : [k.model]);

/** 키·모델(없으면 null). 모델 이름 모양이 틀리면 멈춤. feat = 기능(그 기능의 차례 설정이 있으면 그것으로) */
export async function aiKey(tx: Tx, feat?: AiFeat): Promise<AiKey | null> {
  const own = feat ? settingKey(feat) : "";
  const rows = await tx`select key, value #>> '{}' as v from core.settings where key in ('gemini_key', 'gemini_model', 'gemini_models', ${own})`;
  const val = (n: string) => String(rows.find((r) => r.key === n)?.v ?? "").trim();
  const key = val("gemini_key"), model = val("gemini_model");
  if (!key || !model) return null;
  if (!MODEL_NAME.test(model)) fail("AI 모델 이름 설정이 올바르지 않습니다.");
  if (!feat) {
    const models = modelList(model, val("gemini_models"));
    return models.length > 1 ? { key, model, models } : { key, model };
  }
  let raw: unknown = null;
  try { raw = JSON.parse(val(own) || "null"); } catch { /* 모양이 다르면 없는 것으로 */ }
  const row = rowOf(raw), noTemp = row.no_temp;
  if (row.models.length && !MODEL_NAME.test(row.models[0])) fail("AI 모델 이름 설정이 올바르지 않습니다.");
  const list = row.models.length ? modelList(row.models[0], JSON.stringify(row.models.slice(1))) : modelList(model, val("gemini_models"));
  return { key, model: list[0], feat, ...(list.length > 1 ? { models: list } : {}), ...(noTemp ? { noTemp } : {}), ...(row.models.length ? { anyFail: true } : {}) };
}

/** AI 를 쓸 수 있는지(키·모델 둘 다 있음) — 화면에 단추를 켤지 알리는 용도. 키 값은 돌려주지 않는다.
 *  5-D(analysis spell·settings)에도 같은 확인이 있다. 그 파일들은 이 조각에서 고치지 않는다(같이 쓰는 파일 아님, 나중에 한 곳으로). */
export async function aiReady(tx: Tx): Promise<boolean> {
  const [k] = await tx`select count(*) = 2 as on from core.settings where key in ('gemini_key', 'gemini_model') and coalesce(value #>> '{}', '') <> ''`;
  return k?.on === true;
}

/** 지금 쓰는 지시문(키마다 가장 큰 버전). 없는 키는 빠진다 */
export async function promptsOf(tx: Tx, ws: string, keys: readonly PromptKey[]): Promise<Partial<Record<PromptKey, string>>> {
  const rows = await tx`select distinct on (key) key, content from ai.prompts
                        where workspace_id = ${ws} and area = ${PROMPT_AREA} and key = any(${keys as unknown as string[]}) order by key, version desc`;
  const out: Partial<Record<PromptKey, string>> = {};
  for (const r of rows) if (String(r.content ?? "").trim()) out[r.key as PromptKey] = String(r.content);
  return out;
}

/** 없는 지시문 이름(화면 안내용) */
export const missingPrompts = (p: Partial<Record<PromptKey, string>>, keys: readonly PromptKey[]): string[] => keys.filter((k) => !p[k]).map((k) => PROMPT_KO[k]);

/** AI 작업을 지금 시작할 수 없는 까닭(없으면 null) — jobReady·exReady·자소서 AI 가 멈출 때 쓰는 판정을 그대로 화면 응답에도 싣는다(화면이 다시 세지 않게).
 *  code = ai_off(AI 키 없음) · prompt_missing(지시문 없음, keys = 빠진 지시문 열쇠 — 화면이 그 지시문이 사는 설정으로 링크) */
export interface AiBlock { code: "ai_off" | "prompt_missing"; msg: string; keys?: PromptKey[] }
export const AI_OFF_MSG = "AI 키가 아직 없습니다. 원장님이 서버 설정에 직접 넣은 뒤 다시 해 주세요.";
export async function aiBlock(tx: Tx, ws: string, need: readonly PromptKey[], where: string): Promise<AiBlock | null> {
  if (!(await aiKey(tx))) return { code: "ai_off", msg: AI_OFF_MSG };
  const p = await promptsOf(tx, ws, need), keys = need.filter((k) => !p[k]);
  return keys.length ? { code: "prompt_missing", msg: `AI 지시문이 아직 없습니다(${missingPrompts(p, keys).join(", ")}). ${where}`, keys } : null;
}
/** 화면 응답에 실을 때: 모델 이름 설정이 틀려 멈춘 경우(aiKey 의 fail)도 화면을 깨지 않고 그 까닭으로 잠근다 */
export const softBlock = (p: Promise<AiBlock | null>): Promise<AiBlock | null> => p.catch((e) => (e instanceof Fail ? { code: "ai_off" as const, msg: e.message } : Promise.reject(e)));

const URL_OF = (model: string) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
const TIMEOUT_MS = 240_000;
/** 한 단계(서버 함수 한 번 실행)의 AI 기다림 한도. 서버 함수 실행 한도(유료 400초로 알려짐, 미확인) 안에서 저장할 여유를 남긴다 */
export const STEP_BUDGET_MS = 330_000;
/** 지금부터 한 단계의 끝 시각 */
export const stepDeadline = () => Date.now() + STEP_BUDGET_MS;
const left = (until?: number) => (until === undefined ? TIMEOUT_MS : Math.min(TIMEOUT_MS, until - Date.now()));
export type Part = { text: string } | { inline_data: { mime_type: string; data: string } };
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? v as Record<string, unknown> : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** 요청에서 온도만 뺀 것(모델 기본값으로 돎) */
function withoutTemp(body: unknown): unknown {
  const { temperature: _, ...gen } = obj(obj(body).generationConfig);
  return { ...obj(body), generationConfig: gen };
}
/** 방금 부른 것의 상태 고쳐 적기(HTTP 는 200 인데 쓸 답이 없던 때) */
const remark = (k: AiKey, s: string) => { const t = k.tries?.at(-1); if (t) t.s = s; };

/** 기능 이름이 붙은 호출 한 번을 기록한다: 답한 모델 · 부른 모델 수 · 한도(429)·붐빔(5xx) 횟수 · 다음 모델로 넘어갔는지 · 걸린 시간. 글 · 키 · 학생 정보는 남기지 않는다.
 *  기록이 실패해도 AI 결과는 그대로 돌려준다(서버 기록에만) */
async function tracked<T extends { model: string; status?: number }>(k0: AiKey, run: (k: AiKey) => Promise<T>): Promise<T> {
  if (!k0.feat || k0.tries) return await run(k0);
  const k: AiKey = { ...k0, tries: [] }, start = Date.now();
  const save = async (model: string) => {
    const t = k.tries!, n = (f: (s: string) => boolean) => t.filter((x) => f(x.s)).length;
    const detail = {
      feat: k.feat, model, ok: !!model, ms: Date.now() - start, calls: t.length, limit: n((s) => s === "429"), busy: n((s) => /^5\d\d$/.test(s)),
      moved: !!model && model !== k.model, tries: t.map((x) => `${x.m} ${x.s}`),
    };
    await db((tx) => log(tx, "", AI_CALL, detail)).catch((e) => errLog("aiCallLog", e));
  };
  let r: T;
  try { r = await run(k); } catch (e) { await save(""); throw e; }
  await save(r.status === undefined || (r.status >= 200 && r.status < 300) ? r.model : "");
  return r;
}

/** 연결이 끊긴 때(답을 받지 못함) 다시 부르기 전에 쉬는 시간 — 모두 3번까지. 잠깐 끊긴 것은 몇 초 안에 돌아오므로 짧게 두 번만 쉰다(더 쉬면 한 단계 시간만 줄어듦).
 *  AI 를 부르는 일에는 저장이 없고 저장은 답을 받은 뒤 부르는 쪽이 한 번 하므로, 다시 불러도 같은 일이 두 번 저장되지 않는다 */
const LOST_WAIT_MS = [1_000, 3_000];
/** 한 번 부르기. 연결이 끊기면(답 글을 받다가 끊긴 것도) 처음 정한 기한 안에서 다시 부른다 — 기한은 늘지 않고, 쉰 뒤 남은 시간이 nextMin 보다 짧으면 그만둔다.
 *  모델이 여럿이면 다시 부르지 않는다(overModels 가 다음 모델로 넘기는 것이 다시 하기). 시간 초과는 어느 쪽이든 다시 부르지 않는다 */
async function post(k: AiKey, body0: unknown, until?: number, model = k.model): Promise<{ status: number; d: Record<string, unknown> }> {
  const body = k.noTemp ? withoutTemp(body0) : body0;
  const mark = (s: string) => k.tries?.push({ m: model, s });
  const total = left(until), end = Date.now() + total, waits = modelsOf(k).length > 1 ? [] : LOST_WAIT_MS;
  for (let i = 0; ; i++) {
    const ms = end - Date.now();
    if (ms < 5_000) fail("AI 응답을 기다릴 시간이 모자라 멈췄습니다.", 504, "ai_timeout");
    try {
      const res = await fetch(URL_OF(model), {
        method: "POST", signal: AbortSignal.timeout(ms),
        headers: { "content-type": "application/json", "x-goog-api-key": k.key }, body: JSON.stringify(body),
      });
      const text = await res.text();
      let d: unknown = {};
      try { d = JSON.parse(text); } catch { /* JSON 이 아닌 답(오류 쪽 등)은 빈 답으로 본다 */ }
      mark(String(res.status));
      return { status: res.status, d: obj(d) };
    } catch (e) {
      const slow = ["TimeoutError", "AbortError"].includes((e as Error).name);
      mark(slow ? "시간 초과" : "연결 실패");
      if (slow) fail(AI_SLOW, 504, "ai_timeout");
      if (i >= waits.length || end - Date.now() - waits[i] < nextMin(total)) fail("AI 서버에 연결하지 못했습니다.", 502, "ai_failed");
      console.warn(`AI 연결 끊김: 다시 부름 ${i + 1}/${waits.length}`); // 서버 기록(횟수만 — 키·글은 남기지 않음)
      await new Promise((r) => setTimeout(r, waits[i]));
    }
  }
}
/** 실패 글: 키 · 모델 · 한도 · 시간 · 붐빔은 쉬운 말(lib/ai_err.ts), 그 밖은 구글 글 앞 120자 */
const errText = (d: Record<string, unknown>, status: number) => String(obj(d.error).message ?? status).slice(0, 120);
export const aiErr = (d: Record<string, unknown>, status: number): string => aiErrKo(status, String(obj(d.error).message ?? "")) || `AI 오류: ${errText(d, status)}`;
const textOf = (c: unknown) => arr(obj(obj(c).content).parts).map((p) => String(obj(p).text ?? "")).join("");
const SAFETY_OFF = ["HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT"]
  .map((category) => ({ category, threshold: "BLOCK_NONE" }));

/** 호출 설정 더하기(없으면 작업공간 A 와 같은 요청 그대로) */
export interface AiOpt { maxOut?: number; safetyOff?: boolean; cutJson?: boolean; retryAll?: boolean }
/** 자소서 도움 · 체크리스트 · 예상질문 = 원본 callGeminiAPI(온도 0.2 · 출력 한도 없음 · 안전 필터 끔) */
export const HELP_AI: AiOpt = { safetyOff: true };
/** 합격 사례 거르기 = 원본 생기부분석 geminiParse(최대 출력 65,536 · 안전 필터 끔) */
export const PARSE_AI: AiOpt = { maxOut: 65536, safetyOff: true };
/** 작업공간 A 근거 뽑기·총평도 같은 설정이다(원본 옛 과학고 backend_logic.js 481~592줄: 최대 출력 65,536 · 안전 필터 끔 · 안 된 영역만 한 번 더).
 *  작업공간 B AI 자동 채점(7-D) = 원본 외고 evaluateStudentRecord 두 호출(근거 뽑기·총평)과 같게: 최대 출력 65,536 · 안전 필터 끔 ·
 *  응답에서 JSON 부분만 읽기 · 실패하면 무엇이든 한 번 더(원본 494~561·579~626줄 — 같은 모델로 최대 2번) */
export const FO_AI: AiOpt = { maxOut: 65536, safetyOff: true, cutJson: true, retryAll: true };

/** 한 번 부르기. 실패면 글과 '5xx·429·빈 응답이라 다시 해 볼 만한지'를 돌려준다(연결 끊김은 post 가 몇 번 다시 해 본 뒤, 시간 초과는 바로 멈춤) */
async function textOnce(k: AiKey, parts: Part[], asJson: boolean, until: number | undefined, temperature: number, opt?: AiOpt, model = k.model):
  Promise<{ text: string } | { err: string; soft: boolean; status: number; blocked?: boolean }> {
  const gen = asJson ? { temperature, responseMimeType: "application/json" } : { temperature };
  const body = opt
    ? { contents: [{ role: "user", parts }], generationConfig: opt.maxOut ? { ...gen, maxOutputTokens: opt.maxOut } : gen, ...(opt.safetyOff ? { safetySettings: SAFETY_OFF } : {}) }
    : { contents: [{ role: "user", parts }], generationConfig: gen };
  const { status, d } = await post(k, body, until, model);
  if (status < 200 || status >= 300) return { err: aiErr(d, status), soft: status >= 500 || status === 429, status };
  const c = arr(d.candidates)[0], text = textOf(c);
  if (text) return { text };
  remark(k, blockedOf(d) ? "안전 필터" : "빈 응답");
  // 안전 필터에 걸린 빈 응답은 까닭을 알린다(설정을 더한 호출만 — 작업공간 A 글은 그대로).
  // blocked = 안전 필터·지시문 차단: 모델이 여럿이면 다음 모델로 넘기지 않고 멈춘다(모델이 하나일 때의 예전 동작 '같은 모델로 한 번 더'는 그대로)
  return { err: opt && obj(c).finishReason === "SAFETY" ? SAFETY_MSG : "AI가 빈 응답을 보냈습니다.", soft: true, status, ...(blockedOf(d) ? { blocked: true } : {}) };
}

/** 안전 필터·지시문 차단인지: 답의 finishReason 이 차단 갈래이거나 지시문 자체가 막힘(promptFeedback.blockReason) */
const BLOCK_REASONS = ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY"];
export function blockedOf(d: Record<string, unknown>): boolean {
  if (String(obj(d.promptFeedback).blockReason ?? "")) return true;
  return BLOCK_REASONS.includes(String(obj(arr(d.candidates)[0]).finishReason ?? ""));
}
const SAFETY_MSG = "AI 안전 필터에 걸려 결과를 받지 못했습니다. 잠시 뒤 다시 해 보고, 계속되면 원장님께 알려 주세요.";

/** 원본 geminiRaw: 온도 0(JSON 이면 JSON 응답), 5xx·429·빈 응답은 한 번 더 */
export const geminiText = (k: AiKey, parts: Part[], asJson: boolean, until?: number, temperature = 0, opt?: AiOpt): Promise<{ text: string; model: string }> =>
  tracked(k, (t) => textRun(t, parts, asJson, until, temperature, opt));
async function textRun(k: AiKey, parts: Part[], asJson: boolean, until: number | undefined, temperature: number, opt?: AiOpt): Promise<{ text: string; model: string }> {
  if (modelsOf(k).length > 1) {
    return await overModels<string>(k, until, async (model, end) => {
      const r = await textOnce(k, parts, asJson, end, temperature, opt, model);
      return "text" in r ? { ok: r.text } : failOf(r);
    }).then(({ v, model }) => ({ text: v, model }));
  }
  let last = "";
  for (let i = 0; i < 2; i++) {
    if (i > 0 && left(until) < 30_000) break; // 다시 하기는 남은 시간이 있을 때만
    const r = await textOnce(k, parts, asJson, until, temperature, opt);
    if ("text" in r) return { text: r.text, model: k.model };
    last = r.err;
    if (!r.soft) fail(last, 502, "ai_failed");
  }
  return fail(last || "AI 호출에 실패했습니다.", 502, "ai_failed");
}

/** 원본 외고 JSON 잘라 읽기: 처음 '{' 부터 중괄호 짝이 맞는 곳까지(짝이 안 맞으면 그대로) */
export function cutJson(text: string): string {
  const s = text.indexOf("{");
  if (s < 0) return text;
  let n = 0;
  for (let i = s; i < text.length; i++) {
    if (text[i] === "{") n++;
    else if (text[i] === "}") n--;
    if (n === 0) return text.substring(s, i + 1);
  }
  return text;
}

/** JSON 읽기. cut 이면 먼저 통째로 읽어 보고(객체가 나오면 그대로), 안 되면 원본처럼 JSON 부분만 잘라 다시 읽는다
 *  (검수 N-1: 글자 값 안의 '}' 에서 잘려 맞는 JSON 을 못 읽던 것 — 통째로 읽히는 응답은 자르지 않는다) */
export function readJson(text: string, cut?: boolean): unknown {
  if (!cut) return JSON.parse(text);
  try {
    const v = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch { /* 아래에서 잘라 읽음 */ }
  return JSON.parse(cutJson(text));
}

/** AI 결과 글을 읽지 못했을 때 화면에 남는 글(PR #132 검수 L-B — 개발 낱말 없이, 몇 번 해 봤는지와 무엇을 하면 되는지).
 *  작업공간 A(설정 없음)는 이 읽기를 다시 하지 않으므로(한 번) 횟수를 쓰지 않는다. 작업공간 B 는 두 번 해 본 뒤에만 '두 번' 글 */
export const JSON_BAD = "AI 결과를 읽지 못했습니다. 잠시 뒤 다시 해 주세요.";
export const JSON_BAD_TWICE = "AI 결과를 두 번 읽지 못했습니다. 잠시 뒤 [다시 시작]을 눌러 주세요.";
/** 모델 차례로 불러 마지막이 읽기 실패일 때(앞 모델의 실패는 다른 까닭일 수 있어 횟수를 쓰지 않음) */
export const JSON_BAD_AGAIN = "AI 결과를 읽지 못했습니다. 잠시 뒤 [다시 시작]을 눌러 주세요.";
/** 원본 gemini: JSON 으로 읽기. opt 가 있으면 그 설정으로 부르고, cutJson 이면 응답에서 JSON 부분만 잘라 읽는다.
 *  retryAll(작업공간 B)이면 원본 외고처럼 실패는 무엇이든(HTTP 오류 모두·빈 응답·JSON 읽기 실패) 한 번 더 — 모두 합쳐 최대 2번. 연결 끊김은 post 가 3번까지 부른 뒤 던지므로 여기서 다시 하지 않는다 */
/** extra = 지시문 뒤에 붙일 그림 등(inline_data). 없으면 글만 */
export const geminiJson = (k: AiKey, prompt: string, until?: number, opt?: AiOpt, extra: Part[] = []): Promise<{ data: unknown; model: string }> =>
  tracked(k, (t) => jsonRun(t, prompt, until, opt, extra));
async function jsonRun(k: AiKey, prompt: string, until: number | undefined, opt: AiOpt | undefined, extra: Part[]): Promise<{ data: unknown; model: string }> {
  if (opt?.retryAll && modelsOf(k).length > 1) {
    // 모델이 여럿이면 모델마다 한 번씩: 읽지 못한 JSON 도 다음 모델로(원본 외고의 '무엇이든 한 번 더'를 모델 차례로) — 잘못된 요청·키 오류·안전 필터 차단은 멈춤
    return await overModels<unknown>(k, until, async (model, end) => {
      const r = await textOnce(k, [{ text: prompt }, ...extra], true, end, 0, opt, model);
      if (!("text" in r)) return failOf(r);
      try { return { ok: readJson(r.text, opt.cutJson) }; } catch { remark(k, "읽기 실패"); return { err: JSON_BAD, next: true, tag: "읽기 실패" }; }
    }).then(({ v, model }) => ({ data: v, model }));
  }
  if (!opt?.retryAll) {
    const { text, model } = await geminiText(k, [{ text: prompt }, ...extra], true, until, 0, opt);
    try { return { data: readJson(text, opt?.cutJson), model }; } catch { remark(k, "읽기 실패"); return fail(JSON_BAD, 502, "ai_failed"); }
  }
  let last = "", tried = 0;
  for (let i = 0; i < 2; i++) {
    if (i > 0 && left(until) < 30_000) break; // 다시 하기는 남은 시간이 있을 때만(작업공간 A 와 같음)
    tried++;
    const r = await textOnce(k, [{ text: prompt }, ...extra], true, until, 0, opt); // 연결 끊김(post 가 이미 다시 해 봄)·시간 초과는 던져진 그대로 멈춤
    if (!("text" in r)) { last = r.err; continue; }
    try { return { data: readJson(r.text, opt.cutJson), model: k.model }; } catch { remark(k, "읽기 실패"); last = tried === 2 ? JSON_BAD_TWICE : JSON_BAD; }
  }
  return fail(last || "AI 호출에 실패했습니다.", 502, "ai_failed");
}

/** 원본 geminiParse: PDF → 글자(최대 출력 65,536 · 안전 필터 끔 · 안전 필터 차단이면 실패) */
export const geminiPdf = (k: AiKey, pdf: Uint8Array, prompt: string, until?: number): Promise<{ text: string; model: string }> => tracked(k, (t) => pdfRun(t, pdf, prompt, until));
async function pdfRun(k: AiKey, pdf: Uint8Array, prompt: string, until?: number): Promise<{ text: string; model: string }> {
  const body = {
    contents: [{ role: "user", parts: [{ inline_data: { mime_type: "application/pdf", data: encodeBase64(pdf) } }, { text: prompt }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 65536 }, safetySettings: SAFETY_OFF,
  };
  const once = async (model: string, end?: number): Promise<Once<string>> => {
    const { status, d } = await post(k, body, end, model);
    if (status < 200 || status >= 300) return { err: `PDF 글자 바꾸기 실패 — ${aiErrKo(status, String(obj(d.error).message ?? "")) || errText(d, status)}`, next: nextOk({ soft: status >= 500 || status === 429, status }), tag: String(status) };
    const c = arr(d.candidates)[0];
    if (obj(c).finishReason === "SAFETY") remark(k, "안전 필터");
    else if (!textOf(c)) remark(k, blockedOf(d) ? "안전 필터" : "빈 응답");
    if (obj(c).finishReason === "SAFETY") return { err: "PDF 글자 바꾸기 실패 — 안전 필터 차단", next: false, tag: "안전 필터" };
    const text = textOf(c);
    if (text) return { ok: text };
    // 그 밖의 차단(지시문 차단·금지 내용 등)도 다음 모델로 넘기지 않는다(글은 예전과 같은 '빈 응답' — 모델이 하나면 예전과 똑같이 실패 한 번)
    if (blockedOf(d)) return { err: "PDF 글자 바꾸기 실패 — 빈 응답", next: false, tag: "안전 필터" };
    return { err: "PDF 글자 바꾸기 실패 — 빈 응답", next: true, tag: "빈 응답" };
  };
  if (modelsOf(k).length > 1) return await overModels(k, until, once).then(({ v, model }) => ({ text: v, model }));
  const r = await once(k.model, until);
  if ("ok" in r) return { text: r.ok, model: k.model };
  return fail(r.err, 502, "ai_failed");
}

/** 요청 몸통을 그대로 보내고 받은 응답을 돌려준다(읽기·실패 안내는 부르는 쪽 — 내신분석 존칭·오타 점검 areas/analysis/spell.ts).
 *  모델이 하나면 한 번만(예전 그대로: HTTP 실패도 그대로 돌려줌, 시간 초과·연결 실패는 post 가 던짐 — 연결 끊김은 post 가 먼저 다시 해 봄).
 *  여럿이면 넘길 만한 실패(429·5xx·404·408·시간 초과·연결 실패)는 다음 모델, 모두 실패하거나 넘기지 않을 실패면 Fail(ai_failed · 마지막이 시간 초과면 ai_timeout) */
export const geminiRaw = (k: AiKey, body: unknown, until?: number): Promise<{ status: number; d: Record<string, unknown>; model: string }> => tracked(k, (t) => rawRun(t, body, until));
async function rawRun(k: AiKey, body: unknown, until?: number): Promise<{ status: number; d: Record<string, unknown>; model: string }> {
  if (modelsOf(k).length < 2) return { ...(await post(k, body, until)), model: k.model };
  return await overModels<{ status: number; d: Record<string, unknown> }>(k, until, async (model, end) => {
    const r = await post(k, body, end, model);
    if (r.status >= 200 && r.status < 300) return { ok: r };
    return { err: aiErr(r.d, r.status), next: nextOk({ soft: r.status >= 500 || r.status === 429, status: r.status }), tag: String(r.status) };
  }).then(({ v, model }) => ({ ...v, model }));
}

/** 한 모델 한 번의 결과: 답 · 실패(next = 다음 모델로 넘길 만함, tag = 서버 기록에 남길 상태 — HTTP 번호·빈 응답·안전 필터·읽기 실패. 글은 남기지 않음) */
type Once<T> = { ok: T } | { err: string; next: boolean; tag: string };
/** 다음 모델로 넘길 만한 HTTP 실패: 한도·과부하(soft — 5xx·429·빈 응답)·모델 없음(404)·요청 시간 초과(408). 400·401·403 등은 넘기지 않는다 */
const nextOk = (r: { soft: boolean; status: number }) => r.soft || r.status === 404 || r.status === 408;
/** textOnce 실패 → 한 번의 결과. 안전 필터·지시문 차단은 넘기지 않고 까닭을 알린다 */
const failOf = (r: { err: string; soft: boolean; status: number; blocked?: boolean }): Once<never> =>
  r.blocked ? { err: SAFETY_MSG, next: false, tag: "안전 필터" }
  : { err: r.err, next: nextOk(r), tag: r.status >= 200 && r.status < 300 ? "빈 응답" : String(r.status) };
/** 다음 모델을 부르려면 남아 있어야 하는 시간(같은 모델 다시 하기와 같은 30초). 부르는 쪽 기한이 짧으면 그 4분의 1(5초 아래로는 안 내림) */
const NEXT_MIN_MS = 30_000;
const nextMin = (total: number) => Math.min(NEXT_MIN_MS, Math.max(5_000, Math.floor(total / 4)));
/** 모델 차례대로 부르기. 모두 until(없으면 지금부터 TIMEOUT_MS) 안에서 끝낸다. 시간 초과·연결 실패(post 가 던짐)도 다음 모델로 넘긴다.
 *  어느 모델이든 기한은 부르는 쪽 기한 그대로(첫 모델은 목록이 없을 때와 같은 시간을 갖는다). 실패한 뒤 남은 시간이 nextMin 이상일 때만 다음 모델 */
async function overModels<T>(k: AiKey, until: number | undefined, once: (model: string, end: number) => Promise<Once<T>>): Promise<{ v: T; model: string }> {
  const list = modelsOf(k), start = Date.now(), end = until ?? start + TIMEOUT_MS, min = nextMin(end - start), failed: string[] = [];
  let last = "", timedOut = false;
  for (let i = 0; i < list.length; i++) {
    if (i > 0 && end - Date.now() < min) break;
    let r: Once<T>;
    timedOut = false;
    try { r = await once(list[i], end); } catch (e) {
      if (!(e instanceof Fail) || (e.code !== "ai_timeout" && e.code !== "ai_failed")) throw e;
      timedOut = e.code === "ai_timeout";
      r = { err: e.message, next: true, tag: timedOut ? "시간 초과" : "연결 실패" };
    }
    if ("ok" in r) {
      if (failed.length) console.warn(`AI 모델 바꿔 부름: ${failed.join(" · ")} → ${list[i]}`); // 서버 기록(모델 이름·상태만 — 키·글은 남기지 않음)
      return { v: r.ok, model: list[i] };
    }
    last = r.err;
    failed.push(`${list[i]}(${r.tag})`);
    if (!r.next && !k.anyFail) {
      if (failed.length > 1) console.warn(`AI 모델 바꿔 부른 뒤 멈춤: ${failed.join(" · ")}`);
      fail(last, 502, "ai_failed");
    }
  }
  console.warn(`AI 모델 모두 실패: ${failed.join(" · ")}`);
  const n = failed.length, all = list.length;
  // 작업공간 B JSON 읽기(FO_AI)의 마지막 실패가 읽기 실패면 예전 '두 번' 글처럼 [다시 시작]을 알린다(JSON_BAD_TWICE 와 같은 안내)
  const head = last === JSON_BAD ? JSON_BAD_AGAIN : last || "AI 호출에 실패했습니다.";
  const note = n < all
    ? `(모델 ${all}개 가운데 ${n}개를 불렀지만 모두 실패했고, 남은 시간이 모자라 나머지는 부르지 않았습니다.)`
    : `(모델 ${n}개를 차례로 불렀지만 모두 실패했습니다.)`;
  return fail(`${head} ${note}`, timedOut ? 504 : 502, timedOut ? "ai_timeout" : "ai_failed");
}
