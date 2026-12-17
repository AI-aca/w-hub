// 시험지 AI 분석(항목 150) — AI 호출·지시문·응답 검사·통계. 서버에서만. 키·모델은 입시와 같은 core.settings(gemini_key·gemini_model).
//   지시문 = ai.prompts(작업공간·영역 exam_analysis·키, 가장 큰 버전). 코드에는 지시문 글을 두지 않는다(입시와 같은 원칙) — 없으면 멈추고 알린다.
//   이미지 호출은 입시 파일(admission_ai.ts)을 고치지 않고, 그 파일의 공용 호출(geminiText·geminiJson)에 그림 조각(inline_data image/jpeg)을 실어 부른다.
//   AI 응답은 단서일 뿐이다: 모양·허용 값은 여기서 검사하고, 시험 정보 대조(미스매칭)는 서버 규칙(lib/exam_ai_meta.ts)이 판정한다.
//   이 파일은 DB 를 쓰지 않는다(읽기는 부르는 쪽 짧은 트랜잭션에서). 바깥 호출을 기다리는 동안 DB 연결을 잡지 않는다.
import type { Tx } from "./db.ts";
import { Fail, fail } from "./util.ts";
import { encodeBase64 } from "./b64.ts";
import { type AiBlock, AI_OFF_MSG, aiKey, type AiKey, type AiOpt, geminiJson, geminiText, JSON_BAD } from "./admission_ai.ts";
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
    "text 는 인쇄된 글자 그대로, value 는 학년도·학년·학기는 숫자, period 는 '중간'·'기말' 중 하나, subject 는 과목 이름이다. 인쇄되지 않은 칸은 null 로 둔다. 시험 정보가 없는 쪽은 detected_meta 를 null 로 둔다.",
  readpdf: "[앱 덧붙임] 입력은 시험지 PDF 파일 하나다. 쪽마다 위 출력 형식의 JSON 객체를 만들고, 쪽 차례대로 담은 JSON 배열 하나만 출력한다. 각 쪽의 page_id 는 [입력]의 page_id_rule 을 따른다. " +
    "누운 쪽도 바로 세워 읽고, 그 쪽 객체에 rotate_cw(그 쪽을 바로 세우려면 시계 방향으로 돌릴 각도 0·90·180·270)를 적는다.",
} as const;
export const analyzeKey = (layout: string): ExamKey => (layout === "english" ? "analyze_english" : "analyze_basic");
/** 이 과목 형식(layout)의 분석 한 번에 필요한 지시문 */
export const needKeys = (layout: string): ExamKey[] => ["common", "orient", "read", analyzeKey(layout), "summary"];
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
export async function examBlock(tx: Tx, ws: string, layout: string): Promise<(AiBlock & { exam_keys?: ExamKey[] }) | null> {
  if (!(await aiKey(tx))) return { code: "ai_off", msg: AI_OFF_MSG };
  const need = needKeys(layout), p = await examPrompts(tx, ws, need), miss = need.filter((k) => !p.text[k]);
  return miss.length
    ? { code: "prompt_missing", msg: `시험지 분석 AI 지시문이 아직 없습니다(${miss.map((k) => EXAM_KEY_KO[k]).join(", ")}). 원장님이 [내신 설정]에서 넣은 뒤 다시 해 주세요.`, exam_keys: miss }
    : null;
}

/** 단계마다 지시문·키를 읽는다(없으면 멈춤) */
export async function stepPrompts(tx: Tx, ws: string, keys: ExamKey[]): Promise<{ key: AiKey; text: Record<string, string>; vers: Record<string, number> }> {
  const key = await aiKey(tx);
  if (!key) fail(AI_OFF_MSG, 409, "ai_off");
  const p = await examPrompts(tx, ws, keys), miss = keys.filter((k) => !p.text[k]);
  if (miss.length) fail(`시험지 분석 AI 지시문이 아직 없습니다(${miss.map((k) => EXAM_KEY_KO[k]).join(", ")}).`, 409, "prompt_missing");
  return { key: key!, text: p.text as Record<string, string>, vers: p.vers };
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const s = (v: unknown, max: number): string => (v == null ? "" : String(v).replace(/\s+/g, " ").trim().slice(0, max));

/** 그림 한 장 + 글 → JSON(온도 0, JSON 응답, 5xx·429·빈 응답은 한 번 더 — 입시 geminiText 와 같음) */
export async function imageJson(k: AiKey, img: Uint8Array, prompt: string, until: number): Promise<{ data: unknown; model: string }> {
  const { text, model } = await geminiText(k, [{ inline_data: { mime_type: "image/jpeg", data: encodeBase64(img) } }, { text: prompt }], true, until);
  try { return { data: JSON.parse(text), model }; } catch { return fail(JSON_BAD, 502, "ai_failed"); }
}
/** 스캔 PDF 바로 분석 호출 설정: 여러 쪽 원문을 한 번에 받으므로 최대 출력을 넓히고, 생기부 PDF 읽기(admission_ai.ts pdfToText)처럼 안전 필터를 끈다
 *  (역사·사회 지문 등이 막혀 빈 응답이 되지 않게 — 막히면 까닭 글이 나온다) */
export const PDF_AI: AiOpt = { maxOut: 65536, safetyOff: true };
/** PDF 한 개를 AI 한 번으로 읽으므로 쪽이 많으면 시간·출력 한도에 걸릴 수 있다 — 같은 파일 [다시 하기]로는 풀리지 않으니 나누어 올리라고 알린다(검수 Rv268 중간 2건) */
export const PDF_SPLIT_HINT = "쪽이 많은 PDF 는 한 번에 읽지 못할 수 있습니다. PDF 를 나누어(예: 10쪽씩) 올리거나 쪽 그림(JPG·PNG)으로 올려 주세요.";
export const PDF_SLOW = `AI 가 PDF 를 읽는 데 시간이 너무 오래 걸려 멈췄습니다. ${PDF_SPLIT_HINT}`;
export const PDF_CUT = `AI 의 PDF 결과가 중간에 끊겨(출력 한도) 읽지 못했습니다. ${PDF_SPLIT_HINT}`;
/** 스캔 PDF 한 개(application/pdf 그대로) + 글 → JSON. 시간 초과·결과 끊김은 원인과 나누어 올리기를 알린다 */
export async function pdfJson(k: AiKey, pdf: Uint8Array, prompt: string, until: number): Promise<{ data: unknown; model: string }> {
  let r: { text: string; model: string };
  try {
    r = await geminiText(k, [{ inline_data: { mime_type: "application/pdf", data: encodeBase64(pdf) } }, { text: prompt }], true, until, 0, PDF_AI);
  } catch (e) {
    if (e instanceof Fail && e.code === "ai_timeout") fail(PDF_SLOW, 504, "ai_timeout");
    throw e;
  }
  try { return { data: JSON.parse(r.text), model: r.model }; } catch { return fail(PDF_CUT, 502, "ai_failed"); }
}
/** 글 → JSON */
export const textJson = (k: AiKey, prompt: string, until: number) => geminiJson(k, prompt, until);
/** 글 → 글(총평) */
export const textOnly = (k: AiKey, prompt: string, until: number) => geminiText(k, [{ text: prompt }], false, until);

/** ① 쪽 방향 응답: { rotate_cw: 0|90|180|270|null, review_reason } — null 은 '사람 확인 필요'(돌리지 않음) */
export function orientOf(d: unknown): { rotate_cw: number | null; note: string } {
  const o = obj(d), r = o.rotate_cw;
  if (r !== null && ![0, 90, 180, 270].includes(Number(r))) fail("AI가 쪽 방향을 알 수 없는 값으로 답했습니다.", 502, "ai_failed");
  return { rotate_cw: r === null || r === undefined ? null : Number(r), note: s(o.review_reason, 300) };
}

/** 원문 한 쪽의 크기 한도(JSON 글자 수) */
export const TRANSCRIPT_MAX = 200_000;
/** ② 원문 응답: 객체여야 하고 크기 한도 안. page_kind 는 kind 칸(표지·시험문항·정답해설·혼합·빈쪽·기타 — 글자 그대로 20자) */
export function readOf(d: unknown): { transcript: Record<string, unknown>; page_kind: string } {
  if (!d || typeof d !== "object" || Array.isArray(d)) fail("AI가 원문을 읽은 결과의 모양이 올바르지 않습니다.", 502, "ai_failed");
  const o = d as Record<string, unknown>;
  if (JSON.stringify(o).length > TRANSCRIPT_MAX) fail("AI가 읽은 원문이 너무 깁니다.", 502, "ai_failed");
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
/** ③ 문항 분석 응답 → 검수 초안 문항(칸 이름은 paper_questions 와 같게) + AI 정보.
 *  basic(수학·과학): number→no · question_format→form · content · unit · difficulty. english(영어): + source · qtype · variant(같은 이름 칸).
 *  category(일반/신경향·융합)·difficulty_reason·note 는 받을 칸을 원장님이 정하기 전까지 AI 정보에만 둔다(설계서 6절 3·4). */
export function analyzeOf(d: unknown, layout: string): { questions: Question[]; info: AiQInfo[]; subject_check: string } {
  const o = obj(d), list = o.questions;
  if (!Array.isArray(list) || !list.length) fail("AI 분석 결과에 문항이 없습니다.", 502, "ai_failed");
  if ((list as unknown[]).length > PAPER_LIMIT.questions) fail(`AI 분석 결과 문항이 ${PAPER_LIMIT.questions}개를 넘습니다.`, 502, "ai_failed");
  const questions: Question[] = [], info: AiQInfo[] = [];
  for (const [i, raw] of (list as unknown[]).entries()) {
    const x = obj(raw);
    const q = Object.fromEntries(QF.map((f) => [f, ""])) as Question;
    q.no = s(x.number ?? x.no, 20);
    q.form = s(x.question_format ?? x.form, 60);
    q.content = s(x.content, PAPER_LIMIT.content);
    q.unit = s(x.unit, 100);
    q.difficulty = s(x.difficulty, 60);
    if (layout === "english") { q.source = s(x.source, 60); q.qtype = s(x.qtype, 60); q.variant = s(x.variant, 60); }
    questions.push(q);
    const unc = Array.isArray(x.uncertain) ? (x.uncertain as unknown[]).map((u) => s(u, 30)).filter(Boolean).slice(0, 10) : x.uncertain === true ? ["*"] : [];
    info.push({ id: s(x.id, 40) || `q${i + 1}`, difficulty_reason: s(x.difficulty_reason, 500), category: s(x.category, 40), note: s(x.note, 500), uncertain: unc });
  }
  return { questions, info, subject_check: s(o.subject_check, 20) };
}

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

const dist = (es: Entry[], n: number) => es.map(([name, c]) => ({ name, count: c, ratio: n ? Math.round(c * 1000 / n) / 10 : 0 }));
/** ④ 총평에 넣는 앱 계산 통계(AI 가 세지 않게): 문항 수 · 형태·난이도·단원 분포(빈칸은 '(미입력)', 단원은 [중2]·개정 표시를 뗌) */
export function examStats(qs: Question[], diffOrder: string[]) {
  const n = qs.length;
  const diff = countBy(qs, "difficulty").sort((a, b) => diffRank(a[0], diffOrder) - diffRank(b[0], diffOrder));
  const units = countBy(qs.map((q) => ({ ...q, unit: q.unit ? cleanUnit(q.unit) : "" })), "unit");
  return { total: n, form: dist(countBy(qs, "form"), n), difficulty: dist(diff, n), unit: dist(units, n) };
}
