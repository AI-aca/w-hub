// 온라인 진단 AI(8-B): 2단계 주관형 채점(원본 gradeWithAI) · 성적표 코멘트(원본 generateOverallComment·generateSectionComments).
//   키·모델 = core.settings(gemini_key·gemini_model, 입시와 같이 씀 — lib/admission_ai.ts 의 aiKey·geminiJson 을 그대로 씀).
//   지시문 = ai.prompts(작업공간 · 영역 'diag' · 키 4개, 가장 큰 버전). 코드에는 지시문 글을 두지 않는다(입시와 같은 규칙) — 없으면 AI 를 부르지 않고
//   채점 문항은 ai_failed 로 표시한다(채점 관리에서 다시 하기 · 손으로 점수).
//   바깥 호출을 기다리는 동안 DB 연결을 잡지 않는다: 읽기 거래 → AI → 쓰기 거래(그사이 사람이 점수를 매긴 문항은 덮지 않음).
//   원본과 일부러 다름: 응답을 못 읽으면 원본은 0점, W-HUB 는 ai_failed(점수 빈 칸)로 남겨 사람이 보게 한다.
import { db, type Tx } from "./db.ts";
import { AI_OFF_MSG, aiKey, type AiKey, aiReady, FO_AI, geminiJson, type Part } from "./admission_ai.ts";
import { encodeBase64 } from "./b64.ts";
import { MEDIA_BUCKET } from "./bank_media.ts";
import { errLog } from "./errlog.ts";
import { Fail } from "./util.ts";
import { download } from "./storage.ts";
import { SECTION_KO, SECTIONS } from "./diag_calc.ts";
import { resum } from "./diag_grade.ts";
import { lockAttempts } from "./diag_locks.ts";
import { BUNDLE, QUESTION } from "./diag_paper.ts";

export const DIAG_PROMPT_AREA = "diag";
/** 진단 AI 지시문 키: common 공통 지침(채점·코멘트 호출 앞) · grade 주관형 채점 · overall 학습 TIP · section 영역별 코멘트 ·
 *  문항 보조 4종(문항 관리 창, areas/bank/ai.ts — 공통 지침은 붙이지 않음): q_analyze 문항 분석 · q_choices 보기 만들기 · q_model 모범답안 제안 · q_refine 지문 다듬기 */
export const DIAG_PROMPT_KEYS = ["common", "grade", "overall", "section", "q_analyze", "q_choices", "q_model", "q_refine"] as const;
export type DiagPromptKey = typeof DIAG_PROMPT_KEYS[number];
export const DIAG_PROMPT_KO: Record<DiagPromptKey, string> = {
  common: "공통 지침", grade: "주관형 채점", overall: "학습 TIP", section: "영역별 코멘트",
  q_analyze: "문항 보조: 문항 분석", q_choices: "문항 보조: 보기 만들기", q_model: "문항 보조: 모범답안 제안", q_refine: "문항 보조: 지문 다듬기",
};

export async function diagPrompts(tx: Tx, ws: string): Promise<Partial<Record<DiagPromptKey, string>>> {
  const rows = await tx`select distinct on (key) key, content from ai.prompts
    where workspace_id = ${ws} and area = ${DIAG_PROMPT_AREA} and key = any(${DIAG_PROMPT_KEYS as unknown as string[]}) order by key, version desc`;
  const out: Partial<Record<DiagPromptKey, string>> = {};
  for (const r of rows) if (String(r.content ?? "").trim()) out[r.key as DiagPromptKey] = String(r.content);
  return out;
}

/** AI 를 지금 쓸 수 없는 까닭(없으면 null). 화면이 누르기 전에 단추를 잠그고 이 글을 보인다(입시 lib/admission_ai.ts aiBlock 과 같은 모양).
 *  need 가운데 지시문이 없는 것이 keys — 모델 이름 설정이 틀려 aiKey 가 멈추면 그 까닭 */
export interface DiagBlock { code: "ai_off" | "prompt_missing"; msg: string; keys?: DiagPromptKey[] }
export async function diagBlock(tx: Tx, ws: string, need: readonly DiagPromptKey[]): Promise<DiagBlock | null> {
  try { if (!await aiKey(tx)) return { code: "ai_off", msg: AI_OFF_MSG }; } catch (e) { if (e instanceof Fail) return { code: "ai_off", msg: e.message }; throw e; }
  const p = await diagPrompts(tx, ws), keys = need.filter((k) => !p[k]);
  return keys.length ? { code: "prompt_missing", msg: missMsg(keys), keys } : null;
}
const missMsg = (keys: readonly DiagPromptKey[]) => `AI 지시문이 아직 없습니다(${keys.map((k) => DIAG_PROMPT_KO[k]).join(", ")}). 성적·온라인 진단 관리 권한이 ‘온라인 진단 설정 › AI 지시문’에서 넣습니다.`;
/** 성적표 코멘트에 꼭 있어야 하는 지시문(하나만 다시 만들 때도 둘 다 봄) */
export const COMMENT_KEYS = ["overall", "section"] as const;
/** 문항 창 AI 도움 네 가지 */
export const Q_KEYS = ["q_analyze", "q_choices", "q_model", "q_refine"] as const;

/** AI 채점을 못 하는 까닭(채점 관리 화면에 보임). 할 수 있으면 빈 글. 키 값은 보내지 않는다 */
export async function diagAiOff(tx: Tx, ws: string): Promise<string> {
  if (!await aiReady(tx)) return "AI 키가 아직 없어 주관형 문항을 AI 가 매기지 못합니다. 원장님이 서버 설정에 직접 넣은 뒤 [AI 채점 다시 하기]를 누르세요. 그동안은 점수를 손으로 넣을 수 있습니다.";
  if (!(await diagPrompts(tx, ws)).grade) return `AI 지시문(${DIAG_PROMPT_KO.grade})이 아직 없어 주관형 문항을 AI 가 매기지 못합니다. 성적·온라인 진단 관리 권한이 ‘온라인 진단 설정 › AI 지시문’에서 넣은 뒤 [AI 채점 다시 하기]를 누르세요. 그동안은 점수를 손으로 넣을 수 있습니다.`;
  return "";
}

const plain = (h: unknown) => String(h ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ").trim();
const ask = (k: AiKey, p: Partial<Record<DiagPromptKey, string>>, key: DiagPromptKey, data: unknown, until: number, extra: Part[] = []) =>
  geminiJson(k, `${p.common ? p.common + "\n\n" : ""}${p[key]}\n\n[자료]\n${JSON.stringify(data)}`, until, FO_AI, extra);

/** 한 번에 부르는 AI 채점 수 상한(이 서버 함수 안 전체 — 여러 학생이 함께 제출해도 이 수를 넘지 않음) */
export const AI_PARALLEL = 4;
/** AI 에 보내는 그림 한 장 상한(넘거나 받지 못하면 그 문항은 AI 실패 — 그림 없이 판정하지 않음) */
const IMG_MAX = 8 * 1024 * 1024;
let running = 0;
const waiting: (() => void)[] = [];
let peak = 0;
/** 지금까지 한꺼번에 부른 가장 큰 수(시험용 — 상한을 지키는지) */
export const aiPeak = (reset = false) => { const p = peak; if (reset) peak = 0; return p; };
async function slot<T>(f: () => Promise<T>): Promise<T> {
  while (running >= AI_PARALLEL) await new Promise<void>((r) => waiting.push(r));
  running++;
  peak = Math.max(peak, running);
  try { return await f(); } finally { running--; waiting.shift()?.(); }
}

type Graded = { score: number; correct: boolean; feedback: string } | null;
/** 2단계 AI 채점: 점수가 빈 주관형 문항(답이 있는 것)만. 원본 gradeWithAI 처럼 문항들을 한꺼번에(상한 AI_PARALLEL) 부르고 문항·묶음 그림도 보낸다.
 *  돌려주는 값 = 채점한 수·실패 수 */
export async function aiGradeAttempt(ws: string, attemptId: number, until: number): Promise<{ graded: number; failed: number }> {
  const prep = await db(async (tx) => {
    const rows = await tx`select s.item_id::int as item_id, s.answer, i.max::float8 as max, coalesce(q.section, i.area) as section, q.title_html, q.passage_html, q.model_answer, q.answer as key,
        b.title as b_title, b.body_html as b_body, qm.storage_path as q_img, qm.mime as q_mime, bm.storage_path as b_img, bm.mime as b_mime
      from assess.item_scores s join assess.items i on i.id = s.item_id ${QUESTION(tx)} ${BUNDLE(tx)}
      left join bank.media qm on qm.id = q.image_media_id left join bank.media bm on bm.id = b.image_media_id
      where s.attempt_id = ${attemptId} and s.score is null and q.qtype = '주관형' and coalesce(btrim(s.answer), '') <> '' order by i.sort`;
    return { rows, key: await aiKey(tx, "diag_grade").catch(() => null), p: await diagPrompts(tx, ws) };
  });
  const imgs = new Map<string, Promise<Part>>();
  const img = (path: string, mime: string): Promise<Part> => {
    if (!imgs.has(path)) imgs.set(path, download(MEDIA_BUCKET.id, path, IMG_MAX).then((b) => ({ inline_data: { mime_type: mime, data: encodeBase64(b) } })));
    return imgs.get(path)!;
  };
  const one = async (r: Record<string, unknown>): Promise<Graded> => {
    if (!prep.key || !prep.p.grade) return null;
    try {
      const extra: Part[] = [];
      for (const [path, mime] of [[r.b_img, r.b_mime], [r.q_img, r.q_mime]]) if (path) extra.push(await img(String(path), String(mime)));
      const { data } = await slot(() => ask(prep.key!, prep.p, "grade", {
        section: r.section, bundle: r.b_title || r.b_body ? { title: plain(r.b_title), body: plain(r.b_body) } : null,
        question: plain(r.title_html), passage: plain(r.passage_html), model_answer: plain(r.model_answer),
        ...(r.section === "Listening" ? { answers: r.key } : {}), student: r.answer, max_score: r.max,
      }, until, extra));
      const d = (data ?? {}) as { score?: unknown; feedback?: unknown };
      const n = Number(d.score);
      if (!Number.isFinite(n)) return null;
      const score = Math.min(r.max as number, Math.max(0, Math.round(n)));
      return { score, correct: score >= (r.max as number), feedback: String(d.feedback ?? "").slice(0, 5000) };
    } catch { return null; }
  };
  const got = await Promise.all(prep.rows.map((r) => one(r)));
  const results = new Map<number, Graded>(prep.rows.map((r, i) => [r.item_id as number, got[i]]));
  if (!results.size) return { graded: 0, failed: 0 };
  let graded = 0, failed = 0;
  await db(async (tx) => {
    await lockAttempts(tx, [attemptId]); // 응시 줄 → 점수 칸 차례(선생님 채점 저장과 같게 — 거꾸로면 교착, lib/diag_locks.ts 9 → 10)
    for (const [item, g] of results) {
      if (g) {
        const u = await tx`update assess.item_scores set score = ${g.score}, correct = ${g.correct}, feedback = ${g.feedback}, ai_graded = true, ai_failed = false,
          ver = ver + 1, updated_at = now(), updated_by = 'ai' where attempt_id = ${attemptId} and item_id = ${item} and score is null returning item_id`;
        graded += u.length;
      } else {
        const u = await tx`update assess.item_scores set ai_failed = true, updated_at = now() where attempt_id = ${attemptId} and item_id = ${item} and score is null returning item_id`;
        failed += u.length;
      }
    }
    await resum(tx, attemptId);
  });
  return { graded, failed };
}

/** 제출 뒤 AI 채점을 뒤에서 잇는다(제출 응답은 바로). 뒤 작업이 끊기면 문항은 점수 빈 칸 그대로라 채점 관리에 '채점 중 · 빈 점수'로 보이고
 *  [AI 채점 다시 하기](diagGradeAi)가 같은 문항을 다시 매긴다. Supabase 서버 함수에서는 EdgeRuntime.waitUntil 로 응답 뒤에도 끝까지 돈다 */
export const AI_LATER_MS = 120_000;
const later = new Set<Promise<unknown>>();
export function aiGradeLater(ws: string, attemptId: number): void {
  const p: Promise<unknown> = aiGradeAttempt(ws, attemptId, Date.now() + AI_LATER_MS).catch((e) => errLog("diagAiLater", e)).finally(() => later.delete(p));
  later.add(p);
  (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(p);
}
/** 시험용: 뒤에서 도는 AI 채점이 모두 끝날 때까지 기다림 */
export async function aiIdle(): Promise<void> {
  while (later.size) await Promise.all([...later]);
}

/** AI 를 부른 뒤(after 훅) 결과 화면 자료를 읽는 짧은 거래 */
export const afterAi = <T>(f: (tx: Tx) => Promise<T>): Promise<T> => db(f);

/** 성적표 코멘트(종합 1 + 영역 5) 만들기. data = 성적표 자료(점수·백분위·영역·오답). 지시문·키가 없으면 그 까닭.
 *  원본 차례(regenerateAllComments 10121): 영역별을 먼저 만들고, 종합은 그 영역 코멘트를 자료에 넣어 만든다(generateOverallComment 의 sectionComments).
 *  only = 하나만 다시 만들기(원본 regenerateSectionComment 9941 — 그 영역만 자료에 넣음 · regenerateOverallComment 10091 — 지금 영역 코멘트 saved 를 넣음)
 *  종합·영역은 따로 부르므로 모델 차례에 따라 답한 모델이 다를 수 있다 — model = 종합, section_model = 영역(부르지 않았으면 "") */
export async function aiComments(ws: string, data: unknown, until: number, only?: string, saved: Partial<Record<string, string>> = {}):
  Promise<{ overall: string; sections: Partial<Record<string, string>>; model: string; section_model: string } | { error: string }> {
  // 모델 이름·차례 목록 설정이 틀려 aiKey 가 멈추면 'AI 키 없음'이 아니라 그 까닭을 알린다(입시 softBlock 과 같음)
  const prep = await db(async (tx) => ({ key: await aiKey(tx, "diag_comment").catch((e) => (e instanceof Fail ? { bad: e.message } : Promise.reject(e))), p: await diagPrompts(tx, ws) }));
  if (prep.key && "bad" in prep.key) return { error: prep.key.bad };
  if (!prep.key) return { error: AI_OFF_MSG };
  const miss = COMMENT_KEYS.filter((k) => !prep.p[k]);
  if (miss.length) return { error: missMsg(miss) };
  const sections: Partial<Record<string, string>> = {};
  let sectionModel = "";
  if (only !== "overall") {
    const d = data as { sections?: { key: string }[] };
    const one = only ? { ...d, sections: (d.sections ?? []).filter((x) => x.key === only) } : d;
    const s = await ask(prep.key, prep.p, "section", { ...(one as object), sections_ko: SECTION_KO }, until);
    const sv = ((s.data ?? {}) as { comments?: Record<string, unknown> }).comments ?? {};
    const on = (d.sections ?? []).map((x) => x.key); // 자료에 없는 영역(문항 없음)을 AI 가 지어내도 받지 않음
    for (const k of SECTIONS) if (on.includes(k) && (!only || k === only) && typeof sv[k] === "string" && (sv[k] as string).trim()) sections[k] = (sv[k] as string).slice(0, 10000);
    sectionModel = s.model;
    if (only) return { overall: "", sections, model: sectionModel, section_model: sectionModel };
  }
  // 종합 자료의 영역 코멘트: 모두 만들기는 이번에 새로 만든 것만(원본 regenerateAllComments 10142 — 못 만든 영역은 빼고), 종합만 다시는 지금 저장된 글(원본 10091)
  const o = await ask(prep.key, prep.p, "overall", { ...(data as object), section_comments: only === "overall" ? saved : sections }, until);
  const ov = (o.data ?? {}) as { comment?: unknown };
  return { overall: String(ov.comment ?? "").slice(0, 10000), sections, model: o.model, section_model: sectionModel };
}
