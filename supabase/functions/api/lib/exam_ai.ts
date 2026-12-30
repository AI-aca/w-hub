// 시험지 AI 분석(항목 150) — AI 호출·지시문·응답 검사·통계. 서버에서만. 키·모델은 입시와 같은 core.settings(gemini_key·gemini_model).
//   지시문 = ai.prompts(작업공간·영역 exam_analysis·키, 가장 큰 버전). 코드에는 지시문 글을 두지 않는다(입시와 같은 원칙) — 없으면 멈추고 알린다.
//   이미지 호출은 입시 파일(admission_ai.ts)을 고치지 않고, 그 파일의 공용 호출(geminiText·geminiJson)에 그림 조각(inline_data image/jpeg)을 실어 부른다.
//   AI 응답은 단서일 뿐이다: 모양·허용 값은 여기서 검사하고, 시험 정보 대조(미스매칭)는 서버 규칙(lib/exam_ai_meta.ts)이 판정한다.
//   이 파일은 DB 를 쓰지 않는다(읽기는 부르는 쪽 짧은 트랜잭션에서). 바깥 호출을 기다리는 동안 DB 연결을 잡지 않는다.
import type { Tx } from "./db.ts";
import { Fail, fail } from "./util.ts";
import { encodeBase64 } from "./b64.ts";
import { type AiBlock, AI_OFF_MSG, aiErr, aiKey, type AiKey, blockedOf, geminiRaw, JSON_BAD, type Part } from "./admission_ai.ts";
import type { AiFeat } from "./ai_models.ts";
import { cleanNo } from "./hwpx/tidy.ts";
import { latexText } from "./exam_ai_text.ts";
import { cleanUnit, countBy, diffRank, type Entry, PAPER_LIMIT, QF, type Question } from "./paper_calc.ts";

export const PROMPT_AREA = "exam_analysis";
/** common = 공통 · orient = ① 쪽 방향 · read = ② 원문 전사(+ 시험 정보 detected_meta) · analyze_basic/english = ③ 문항 분석(수학·과학 / 영어) · summary = ④ 총평 */
export const EXAM_KEYS = ["common", "orient", "read", "analyze_basic", "analyze_english", "summary"] as const;
export type ExamKey = typeof EXAM_KEYS[number];
export const EXAM_KEY_KO: Record<ExamKey, string> = {
  common: "공통", orient: "① 쪽 방향", read: "② 원문 읽기", analyze_basic: "③ 문항 분석(수학·과학)", analyze_english: "③ 문항 분석(영어)", summary: "④ 총평",
};
/** 서버가 원장님 지시문 뒤에 덧붙이는 글(원장님 지시문 원문은 바꾸지 않는다 — 총괄 ㉲). 앱이 쓰는 칸을 받으려는 것. 설정 화면(anaAiPrompts addon)에 그대로 보인다.
 *  read = ② 쪽 그림 · readpdf = ② 스캔 PDF 한 번에(쪽 배열 · 누운 쪽 각도) */
export const EXAM_ADDON = {
  read: "[앱 덧붙임] 위 출력 JSON 에 detected_meta 키를 하나 더한다. 그 쪽에 인쇄된 시험 정보만 적는다: " +
    '{"school":{"text":""},"year":{"text":"","value":null},"grade":{"text":"","value":null},"semester":{"text":"","value":null},"period":{"text":"","value":null},"subject":{"text":"","value":null}}. ' +
    "text 는 인쇄된 글자 그대로, value 는 학년도·학년·학기는 숫자, period 는 '중간'·'기말' 중 하나, subject 는 과목 이름이다. 인쇄되지 않은 칸은 null 로 둔다. 시험 정보가 없는 쪽은 detected_meta 를 null 로 둔다." +
    // 실제 시험지 세 부로 앞뒤를 견줘 고른 글(밑줄 · 표처럼 놓인 선지 · 상자 글 · 번호와 배점 되풀이 · 답안 안내)
    "\n\n" +
    "[앱 덧붙임 2] 옮길 때 다음을 지킨다.\n" +
    "• 인쇄된 밑줄: 발문에서 글자 바로 아래에 인쇄된 곧은 선이 있는 낱말만 <u>...</u>로 감싼다. 한국 시험지는 부정 낱말 하나에만 밑줄을 긋는 일이 많다. 선이 시작하고 끝나는 글자까지만 감싼다. 바로 앞뒤 낱말 아래에 선이 없으면 넣지 않는다(예: 옳지 <u>않은</u> 것은?, 될 수 <u>없는</u> 것은?, 나머지 넷과 <u>다른</u> 것은?). 선이 인쇄되어 있지 않은 낱말은 감싸지 않는다(특히 \"옳은\"·\"옳게\"는 대개 선이 없다). 학생이 손으로 그은 줄은 옮기지 않는다.\n" +
    "• 선택지: ①②③④⑤ 가 붙은 답 고르기는 표처럼 칸을 맞춰 인쇄되어 있어도 choices 블록 하나에 담는다. 칸 머리가 있으면 choices 바로 앞 text 블록에 적는다. ㉠·㉡·(가)·(나) 같은 기호의 차례는 왼쪽부터 보이는 그대로 적는다.\n" +
    "• 네모 테두리로 둘러싸인 글은 <보기> 제목이 없어도 text 가 아니라 box 블록에 담고 title 은 빈 문자열로 둔다.\n" +
    "• 문항 번호는 number 에만, 배점은 points 에만 적고 본문(blocks)에는 되풀이하지 않는다.\n" +
    "• 답안지 작성 방법처럼 문제 풀이에 쓰지 않는 안내는 shared 에 넣지 않는다.",
  readpdf: "[앱 덧붙임] 입력은 시험지 PDF 파일 하나다. 쪽마다 위 출력 형식의 JSON 객체를 만들고, 쪽 차례대로 담은 JSON 배열 하나만 출력한다. 각 쪽의 page_id 는 [입력]의 page_id_rule 을 따른다. " +
    "누운 쪽도 바로 세워 읽고, 그 쪽 객체에 rotate_cw(그 쪽을 바로 세우려면 시계 방향으로 돌릴 각도 0·90·180·270)를 적는다.",
  // ④ 영어: 단원 칸이 없는 과목(지은 영어 시험지로 해 보니 '단원 구분이 특정되지 않은' 이 총평에 들어갔다)
  summary_english: "[앱 덧붙임] 영어는 단원을 적지 않는 과목이다. 단원 대신 유형(qtype)별 문항 수와 비중으로 어디에 출제가 집중됐는지 쓴다. 단원이 없다거나 구분되지 않았다는 말은 쓰지 않는다. 입력에 없는 통계는 언급하지 않는다.",
  // ③④ 가 쓰는 글의 말투(원장님 12-29: 존칭 금지는 없애고 "~입니다 · ~합니다"로). 저장된 지시문에 다른 말투를 정한 줄이 남아 있어도 맨 뒤의 이 글을 따르게 적는다
  tone_analyze: "[앱 덧붙임 · 말투] 문항마다 쓰는 content · difficulty_reason · note 는 모두 '~입니다' · '~합니다'로 끝나는 문장으로 쓴다(예: 일차함수의 그래프에서 기울기와 y절편을 구하는 문항입니다. / 두 조건을 함께 써야 하므로 계산이 깁니다.). " +
    "'~다' · '~함' · '~임' · '~하기' · 낱말로 끝내지 않는다. 쓸 것이 없는 칸은 빈 글로 둔다. unit · difficulty 처럼 목록에서 고르는 값과 시험지에서 옮긴 글은 바꾸지 않는다. " +
    "위 지시문에 말투를 달리 정한 줄(존칭 금지 · 반말 · 개조식 · 명사형으로 끝내기)이 있으면 그 줄 대신 이 줄을 따른다.",
  tone_summary: "[앱 덧붙임 · 말투] 총평의 모든 문장을 '~입니다' · '~합니다'로 끝낸다(예: 기본 개념을 묻는 문항이 절반입니다. / 서술형 풀이 과정을 꾸준히 연습해야 합니다.). '~다' · '~함' · '~임'으로 끝내지 않는다. " +
    "위 지시문에 말투를 달리 정한 줄(존칭 금지 · 반말 · 개조식 · 명사형으로 끝내기)이 있으면 그 줄 대신 이 줄을 따른다.",
} as const;
export const analyzeKey = (layout: string): ExamKey => (layout === "english" ? "analyze_english" : "analyze_basic");
/** 이 과목 형식(layout)의 분석 한 번에 필요한 지시문. 한글 변환 전용(mode hwpx — 프롬프트 15줄 1·2·5단계)은 ③④ 지시문이 없어도 된다 */
export const needKeys = (layout: string, mode = "full"): ExamKey[] => (mode === "hwpx" ? ["common", "orient", "read"] : ["common", "orient", "read", analyzeKey(layout), "summary"]);
export const isExamKey = (v: unknown): v is ExamKey => (EXAM_KEYS as readonly string[]).includes(String(v));

/** 지금 쓰는 지시문(키마다 가장 큰 버전)과 그 버전. 빈 글은 없는 것으로 본다 */
export async function examPrompts(tx: Tx, ws: string, keys: readonly ExamKey[]): Promise<{ text: Partial<Record<ExamKey, string>>; vers: Record<string, number> }> {
  const rows = await tx`select distinct on (key) key, version, content from ai.prompts
                        where workspace_id = ${ws} and area = ${PROMPT_AREA} and key = any(${keys as unknown as string[]}) order by key, version desc`;
  const text: Partial<Record<ExamKey, string>> = {}, vers: Record<string, number> = {};
  for (const r of rows) if (String(r.content ?? "").trim()) { text[r.key as ExamKey] = String(r.content); vers[r.key as string] = r.version as number; }
  return { text, vers };
}

/** 분석을 시작할 수 없는 까닭(없으면 null): AI 키 없음 · 지시문 없음(keys = 빠진 지시문 열쇠) */
export async function examBlock(tx: Tx, ws: string, layout: string, mode = "full"): Promise<(AiBlock & { exam_keys?: ExamKey[] }) | null> {
  if (!(await aiKey(tx))) return { code: "ai_off", msg: AI_OFF_MSG };
  const need = needKeys(layout, mode), p = await examPrompts(tx, ws, need), miss = need.filter((k) => !p.text[k]);
  return miss.length
    ? { code: "prompt_missing", msg: `시험지 AI 분석 지시문이 아직 없습니다(${miss.map((k) => EXAM_KEY_KO[k]).join(", ")}). 원장님이 [내신 설정]에서 넣은 뒤 다시 해 주세요.`, exam_keys: miss }
    : null;
}

/** 단계마다 지시문·키를 읽는다(없으면 멈춤) */
export async function stepPrompts(tx: Tx, ws: string, feat: AiFeat, keys: ExamKey[]): Promise<{ key: AiKey; text: Record<string, string>; vers: Record<string, number> }> {
  const key = await aiKey(tx, feat);
  if (!key) fail(AI_OFF_MSG, 409, "ai_off");
  const p = await examPrompts(tx, ws, keys), miss = keys.filter((k) => !p.text[k]);
  if (miss.length) fail(`시험지 AI 분석 지시문이 아직 없습니다(${miss.map((k) => EXAM_KEY_KO[k]).join(", ")}).`, 409, "prompt_missing");
  return { key: key!, text: p.text as Record<string, string>, vers: p.vers };
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const s = (v: unknown, max: number): string => (v == null ? "" : String(v).replace(/\s+/g, " ").trim().slice(0, max));

/** 최대 출력(토큰): 모델이 허용하는 값으로 분명히 준다(원장님 프롬프트 94줄 · 총괄 결정 5). 지금 쓰는 Gemini 2.5 계열 모델의 출력 한도 65,536 —
 *  입시 PDF 글자 바꾸기(admission_ai.ts geminiPdf)·작업공간 B 채점(FO_AI)과 같은 값. 이보다 큰 값을 받지 않는 모델이면 AI 오류(400)로 멈춘다 */
export const EXAM_OUT_MAX = 65536;
/** 잘린 응답(끝난 까닭이 출력 한도 MAX_TOKENS) — 읽기 실패(JSON 을 못 읽음)와 구별한다(코드 ai_cut). ③ 은 문항을 나눠 다시 부르고, ② 는 그 쪽만 실패로 남긴다 */
export const CUT_CODE = "ai_cut";
export const CUT_MSG = "AI 결과가 출력 한도에서 잘렸습니다(읽기 실패와 다름).";
const SAFETY_OFF = ["HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT"]
  .map((category) => ({ category, threshold: "BLOCK_NONE" }));
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** 시험지 AI 한 번 부르기: 온도 0 · 최대 출력 EXAM_OUT_MAX · (JSON 이면 JSON 응답). 끝난 까닭을 본다 — 출력 한도면 ai_cut(다시 부르지 않음).
 *  5xx·429·빈 응답은 남은 시간이 30초 넘을 때 한 번 더(입시 geminiText 와 같음). 모델 차례(gemini_models)는 geminiRaw 가 HTTP 실패에서 넘긴다 */
async function examCall(k: AiKey, parts: Part[], asJson: boolean, until: number, safetyOff = false): Promise<{ text: string; model: string }> {
  const gen = { temperature: 0, maxOutputTokens: EXAM_OUT_MAX, ...(asJson ? { responseMimeType: "application/json" } : {}) };
  const body = { contents: [{ role: "user", parts }], generationConfig: gen, ...(safetyOff ? { safetySettings: SAFETY_OFF } : {}) };
  let last = "";
  for (let i = 0; i < 2; i++) {
    if (i > 0 && until - Date.now() < 30_000) break;
    const { status, d, model } = await geminiRaw(k, body, until);
    if (status < 200 || status >= 300) {
      last = aiErr(d, status);
      if (status >= 500 || status === 429) continue;
      fail(last, 502, "ai_failed");
    }
    const c = obj(arr(d.candidates)[0]), text = arr(obj(c.content).parts).map((p) => String(obj(p).text ?? "")).join("");
    if (String(c.finishReason ?? "") === "MAX_TOKENS") fail(CUT_MSG, 502, CUT_CODE);
    if (text) return { text, model };
    if (blockedOf(d)) fail("AI 안전 필터에 걸려 결과를 받지 못했습니다. 잠시 뒤 다시 해 보고, 계속되면 원장님께 알려 주세요.", 502, "ai_failed");
    last = "AI가 빈 응답을 보냈습니다.";
  }
  return fail(last || "AI 호출에 실패했습니다.", 502, "ai_failed");
}
const parsed = (r: { text: string; model: string }, bad = JSON_BAD) => { try { return { data: JSON.parse(r.text) as unknown, model: r.model }; } catch { return fail(bad, 502, "ai_failed"); } };

/** 그림 한 장 + 글 → JSON */
export async function imageJson(k: AiKey, img: Uint8Array, prompt: string, until: number): Promise<{ data: unknown; model: string }> {
  return parsed(await examCall(k, [{ inline_data: { mime_type: "image/jpeg", data: encodeBase64(img) } }, { text: prompt }], true, until));
}
/** PDF 한 개를 AI 한 번으로 읽으므로 쪽이 많으면 시간·출력 한도에 걸릴 수 있다 — 같은 파일 [다시 하기]로는 풀리지 않으니 나누어 올리라고 알린다(검수 Rv268 중간 2건).
 *  화면은 이제 PDF 도 쪽 그림으로 올린다(총괄 결정 2) — 이 길은 그 전에 시작한 분석(쪽 그림 없는 스캔 PDF)만 쓴다 */
export const PDF_SPLIT_HINT = "쪽이 많은 PDF 는 한 번에 읽지 못할 수 있습니다. PDF 를 나누어(예: 10쪽씩) 올리거나 쪽 그림(JPG·PNG)으로 올려 주세요.";
export const PDF_SLOW = `AI 가 PDF 를 읽는 데 시간이 너무 오래 걸려 멈췄습니다. ${PDF_SPLIT_HINT}`;
export const PDF_CUT = `AI 의 PDF 결과가 중간에 끊겨(출력 한도) 읽지 못했습니다. ${PDF_SPLIT_HINT}`;
/** 스캔 PDF 한 개(application/pdf 그대로) + 글 → JSON. 안전 필터 끔(생기부 PDF 읽기와 같게). 시간 초과·결과 끊김은 원인과 나누어 올리기를 알린다 */
export async function pdfJson(k: AiKey, pdf: Uint8Array, prompt: string, until: number): Promise<{ data: unknown; model: string }> {
  let r: { text: string; model: string };
  try {
    r = await examCall(k, [{ inline_data: { mime_type: "application/pdf", data: encodeBase64(pdf) } }, { text: prompt }], true, until, true);
  } catch (e) {
    if (e instanceof Fail && e.code === "ai_timeout") fail(PDF_SLOW, 504, "ai_timeout");
    if (e instanceof Fail && e.code === CUT_CODE) fail(PDF_CUT, 502, CUT_CODE);
    throw e;
  }
  return parsed(r, PDF_CUT); // 끝난 까닭 없이 JSON 이 끊긴 것도 같은 안내(옛 동작)
}
/** 글(+ 그림 조각) → JSON(③ — 그림이 있는 문항은 그 쪽 그림을 함께, lib/exam_ai_job.ts figParts) */
export const textJson = async (k: AiKey, prompt: string, until: number, extra: Part[] = []) => parsed(await examCall(k, [{ text: prompt }, ...extra], true, until));
/** 글 → 글(④ 총평) */
export const textOnly = (k: AiKey, prompt: string, until: number) => examCall(k, [{ text: prompt }], false, until);

/** ① 쪽 방향 응답: { rotate_cw: 0|90|180|270|null, review_reason } — null 은 '사람 확인 필요'(돌리지 않음) */
export function orientOf(d: unknown, page = ""): { rotate_cw: number | null; note: string } {
  const o = obj(d), r = o.rotate_cw;
  if (!d || typeof d !== "object" || Array.isArray(d)) fail("AI가 쪽 방향 결과를 객체로 답하지 않았습니다.", 502, "ai_failed");
  // 자료형·허용값(원장님 프롬프트 94줄): 숫자 0·90·180·270 또는 null. 쪽 ID 를 적었으면 보낸 쪽과 같아야 한다(다른 쪽 결과를 받지 않게)
  if (r !== null && !(typeof r === "number" && [0, 90, 180, 270].includes(r))) fail("AI가 쪽 방향을 알 수 없는 값으로 답했습니다.", 502, "ai_failed");
  if (page && typeof o.page_id === "string" && o.page_id && o.page_id !== page) fail(`AI가 다른 쪽(${s(o.page_id, 20)})의 결과로 답했습니다.`, 502, "ai_failed");
  return { rotate_cw: r === null || r === undefined ? null : r as number, note: s(o.review_reason, 300) };
}

/** 원문 한 쪽의 크기 한도(JSON 글자 수) */
export const TRANSCRIPT_MAX = 200_000;
/** ② 원문 응답: 객체여야 하고 크기 한도 안. page_kind 는 kind 칸(표지·시험문항·정답해설·혼합·빈쪽·기타 — 글자 그대로 20자) */
export function readOf(d: unknown, page = ""): { transcript: Record<string, unknown>; page_kind: string } {
  if (!d || typeof d !== "object" || Array.isArray(d)) fail("AI가 원문을 읽은 결과의 모양이 올바르지 않습니다.", 502, "ai_failed");
  const o = d as Record<string, unknown>;
  if (JSON.stringify(o).length > TRANSCRIPT_MAX) fail("AI가 읽은 원문이 너무 깁니다.", 502, "ai_failed");
  // 다른 쪽 결과를 받지 않는다(쪽 그림 한 장 호출 — page 를 줄 때만). 나머지 자료형·허용값은 검수 화면 점검(exam_ai_qs.ts readChecks)
  if (page && typeof o.page_id === "string" && o.page_id && o.page_id !== page) fail(`AI가 다른 쪽(${s(o.page_id, 20)})의 원문으로 답했습니다.`, 502, "ai_failed");
  return { transcript: o, page_kind: s(o.kind, 20) };
}

/** ② 스캔 PDF 원문 응답: 쪽 배열([{page_id, kind, …}, …] 또는 {pages: [...]}). 쪽마다 readOf 와 같은 검사.
 *  받은 차례 그대로. 실제 쪽 번호·차례는 exam_ai_pdf.ts pdfNumbers 가 정한다. 쪽 수는 max 이하 */
export function readPdfOf(d: unknown, max: number): { transcript: Record<string, unknown>; page_kind: string }[] {
  // 쪽 배열 · {pages: [...]} · 쪽 객체 하나(원장님 지시문 그대로의 한 쪽 모양 — 독립 점검 Rvk98 꼭 고칠 것 7)
  const o = obj(d), list = Array.isArray(d) ? d : Array.isArray(o.pages) ? o.pages : (o.page_id !== undefined || Array.isArray(o.questions)) ? [o] : undefined;
  if (!Array.isArray(list) || !list.length) fail("AI가 PDF 에서 읽은 쪽이 없습니다.", 502, "ai_failed");
  if ((list as unknown[]).length > max) fail(`AI가 읽은 쪽이 ${max}쪽을 넘습니다.`, 502, "ai_failed");
  return (list as unknown[]).map((x) => readOf(x));
}

/** AI 문항 하나의 검수용 정보(문항 칸에 넣지 않는 것 — 검수 화면에 옆으로 보임) */
export interface AiQInfo { id: string; difficulty_reason: string; category: string; note: string; uncertain: string[] }
/** 원장님 프롬프트 ③ 의 허용 값(66~68줄). 형태·난이도는 이 값이거나 선택 목록 안의 값이면 받는다(확정은 선택 목록 안의 값만 — codeIssues) */
export const AN_FORMS = ["객관식", "주관식", "서술형"], AN_DIFFS = ["하", "중", "상", "특상"], CATEGORIES = ["일반/교과", "신경향", "융합"], SUBJECT_CHECKS = ["match", "mismatch", "unknown"];
/** ③ 응답 점검 한 줄(고치지 않고 검수 화면·확정 전 확인에 보인다) */
export interface AnCheck { id: string; number: string; reason: string }
/** ③ 에 보낸 것: 문항 id 들 · 선택 목록(단원은 이 시험 학년·개정 목록) */
export interface AnInput { ids: string[]; lists?: Partial<Record<"form" | "unit" | "difficulty" | "qtype", string[]>> }
/** ③ 문항 분석 응답 → 검수 초안 문항(칸 이름은 paper_questions 와 같게) + AI 정보 + 응답 점검(원장님 프롬프트 94줄 — 키·자료형·허용값).
 *  basic(수학·과학): number→no · question_format→form · content · unit · difficulty. english(영어): + source · qtype · variant(같은 이름 칸).
 *  category 는 초안 cats(확정 때 paper_questions.category, 0037)에. basic 은 그 값이 이 과목 '유형' 선택 목록(lists.qtype)에 있을 때만 유형 칸에도(총괄 결정 12-22 —
 *  목록에 없으면 유형은 비우고 범주 칸에만). note 는 비고 칸에도(총괄 결정 12-22 — 선생님이 고칠 수 있게. 다시 분석할 때 사람이 쓴 비고는 덮지 않음: exam_ai_job.ts keepNotes).
 *  difficulty_reason 은 AI 정보에만. 모양이 틀려도 멈추지 않고 checks 에 남긴다
 *  (문항 목록이 없거나 너무 많으면 멈춤). scope_units = 실제 출제 단원(검수 화면에 보임) */
export function analyzeOf(d: unknown, layout: string, inp: AnInput = { ids: [] }) {
  const o = obj(d), list = o.questions;
  if (!Array.isArray(list) || !list.length) fail("AI 분석 결과에 문항이 없습니다.", 502, "ai_failed");
  if ((list as unknown[]).length > PAPER_LIMIT.questions) fail(`AI 분석 결과 문항이 ${PAPER_LIMIT.questions}개를 넘습니다.`, 502, "ai_failed");
  const questions: Question[] = [], info: AiQInfo[] = [], cats: string[] = [], checks: AnCheck[] = [];
  const sc = s(o.subject_check, 20);
  if (!SUBJECT_CHECKS.includes(sc)) checks.push({ id: "", number: "", reason: `subject_check 값 '${sc || "없음"}' 은 match·mismatch·unknown 이 아님` });
  if (o.scope_units !== undefined && !(Array.isArray(o.scope_units) && o.scope_units.every((x) => typeof x === "string"))) checks.push({ id: "", number: "", reason: "scope_units 가 글자 목록이 아님" });
  const scopeUnits = arr(o.scope_units).filter((x) => typeof x === "string").map((x) => s(x, 100)).filter(Boolean).slice(0, 50);
  const ids = new Set(inp.ids), forms = [...new Set([...AN_FORMS, ...(inp.lists?.form ?? [])])], diffs = [...new Set([...AN_DIFFS, ...(inp.lists?.difficulty ?? [])])]; // 기본 값과 선택 목록이 겹치면 한 번만(점검 글의 고를 수 있는 값에 두 번 나오지 않게)
  for (const [i, raw] of (list as unknown[]).entries()) {
    const x = obj(raw), no = cleanNo(s(x.number ?? x.no, 20)), id = s(x.id, 40) || `q${i + 1}`;
    const bad = (reason: string) => checks.push({ id, number: no || `${i + 1}번째 결과`, reason });
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) bad("문항 결과가 객체가 아님");
    if (typeof x.id !== "string" || !x.id) bad("id 가 없음");
    else if (ids.size && !ids.has(x.id)) bad(`id '${x.id}' 은 보낸 문항에 없음`);
    if (typeof x.number !== "string") bad("number 가 글자가 아님");
    if (typeof x.content !== "string" || !x.content.trim()) bad("content 가 비었거나 글자가 아님");
    for (const [k, ok] of [["question_format", forms], ["difficulty", diffs], ["category", CATEGORIES]] as const) {
      const v = x[k];
      if (v === null || v === undefined || v === "") continue;
      if (typeof v !== "string") bad(`${k} 가 글자가 아님`);
      else if (!ok.includes(v.trim())) bad(`${k} 값 '${v}' 은 정해진 값이 아님(${ok.slice(0, 8).join("·")})`);
    }
    if (x.unit !== null && x.unit !== undefined && x.unit !== "" && (typeof x.unit !== "string" || (inp.lists?.unit && !inp.lists.unit.includes(x.unit)))) bad(`unit '${s(x.unit, 60)}' 은 보낸 단원 목록에 없음`);
    if (x.uncertain !== undefined && typeof x.uncertain !== "boolean" && !Array.isArray(x.uncertain)) bad("uncertain 이 참·거짓이 아님");
    for (const k of ["difficulty_reason", "note"] as const) if (x[k] !== undefined && x[k] !== null && typeof x[k] !== "string") bad(`${k} 가 글자가 아님`);
    const q = Object.fromEntries(QF.map((f) => [f, ""])) as Question;
    q.no = no;
    q.form = s(x.question_format ?? x.form, 60);
    q.content = latexText(s(x.content, PAPER_LIMIT.content)); // 수식 기호($…$)는 읽을 수 있는 글로(lib/exam_ai_text.ts — 표·리포트·홈페이지에 글자 그대로 보이지 않게)
    q.unit = s(x.unit, 100);
    q.difficulty = s(x.difficulty, 60);
    const cat = s(x.category, 40);
    if (layout === "english") { q.source = s(x.source, 60); q.qtype = s(x.qtype, 60); q.variant = s(x.variant, 60); }
    else if (cat && inp.lists?.qtype?.includes(cat)) q.qtype = cat;
    q.note = latexText(s(x.note, PAPER_LIMIT.content));
    questions.push(q);
    const unc = Array.isArray(x.uncertain) ? (x.uncertain as unknown[]).map((u) => s(u, 30)).filter(Boolean).slice(0, 10) : x.uncertain === true ? ["*"] : [];
    info.push({ id, difficulty_reason: latexText(s(x.difficulty_reason, 500)), category: cat, note: latexText(s(x.note, 500)), uncertain: unc });
    cats.push(CATEGORIES.includes(cat) ? cat : "");
  }
  return { questions, info, cats, checks: checks.slice(0, 100), subject_check: sc, scope_units: scopeUnits, cover_scope_text: s(o.cover_scope_text, 500) };
}
export type Analyzed = ReturnType<typeof analyzeOf>;

/** 확정 전 목록 검사: 형태·단원·난이도(영어는 출처·유형·변형도)가 선택 목록 안이거나 빈칸이어야 한다(홈페이지·리포트 분포가 수동 입력과 같은 값 집합).
 *  목록 = 칸 이름 → 허용 이름들(단원은 이 시험 학년·개정 목록). 돌려줌 = 걸린 칸들(줄 번호는 1부터) */
export function codeIssues(qs: Question[], lists: Partial<Record<keyof Question, string[]>>): { row: number; field: string; value: string }[] {
  const out: { row: number; field: string; value: string }[] = [];
  qs.forEach((q, i) => {
    for (const [f, names] of Object.entries(lists) as [keyof Question, string[]][]) {
      const v = q[f];
      if (v && !names.includes(v)) out.push({ row: i + 1, field: f, value: v });
    }
  });
  return out;
}

/** 이 과목 형식에서 목록으로 고르는 칸 */
export const listFields = (layout: string): (keyof Question)[] => (layout === "english" ? ["form", "source", "qtype", "variant", "difficulty"] : ["form", "unit", "difficulty"]);

/** ④ 영어 총평 통계: 단원 대신 유형 · 출처. 하나도 적지 않은 칸(중학교의 변형 유무 · 고등의 난이도 등)은 넣지 않는다 */
export function englishStats(qs: Question[], diffOrder: string[]) {
  const { unit: _u, difficulty, ...base } = examStats(qs, diffOrder), used = (f: "difficulty" | "qtype" | "source" | "variant") => qs.some((q) => q[f]);
  const of = (f: "qtype" | "source" | "variant") => (used(f) ? { [f]: dist(countBy(qs, f), qs.length) } : {});
  return { ...base, ...(used("difficulty") ? { difficulty } : {}), ...of("qtype"), ...of("source"), ...of("variant") };
}
const dist = (es: Entry[], n: number) => es.map(([name, c]) => ({ name, count: c, ratio: n ? Math.round(c * 1000 / n) / 10 : 0 }));
/** ④ 총평에 넣는 앱 계산 통계(AI 가 세지 않게): 문항 수 · 형태·난이도·단원 분포(빈칸은 '(미입력)', 단원은 [중2]·개정 표시를 뗌) */
export function examStats(qs: Question[], diffOrder: string[]) {
  const n = qs.length;
  const diff = countBy(qs, "difficulty").sort((a, b) => diffRank(a[0], diffOrder) - diffRank(b[0], diffOrder));
  const units = countBy(qs.map((q) => ({ ...q, unit: q.unit ? cleanUnit(q.unit) : "" })), "unit");
  return { total: n, form: dist(countBy(qs, "form"), n), difficulty: dist(diff, n), unit: dist(units, n) };
}
