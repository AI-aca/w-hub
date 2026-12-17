// 온라인 진단 AI(8-B): 2단계 주관형 채점(원본 gradeWithAI) · 성적표 코멘트(원본 generateOverallComment·generateSectionComments).
//   키·모델 = core.settings(gemini_key·gemini_model, 입시와 같이 씀 — lib/admission_ai.ts 의 aiKey·geminiJson 을 그대로 씀).
//   지시문 = ai.prompts(작업공간 · 영역 'diag' · 키 4개, 가장 큰 버전). 코드에는 지시문 글을 두지 않는다(입시와 같은 규칙) — 없으면 AI 를 부르지 않고
//   채점 문항은 ai_failed 로 표시한다(채점 관리에서 다시 하기 · 손으로 점수).
//   바깥 호출을 기다리는 동안 DB 연결을 잡지 않는다: 읽기 거래 → AI → 쓰기 거래(그사이 사람이 점수를 매긴 문항은 덮지 않음).
//   원본과 일부러 다름: 응답을 못 읽으면 원본은 0점, W-HUB 는 ai_failed(점수 빈 칸)로 남겨 사람이 보게 한다.
import { db, type Tx } from "./db.ts";
import { aiKey, type AiKey, aiReady, FO_AI, geminiJson } from "./admission_ai.ts";
import { SECTION_KO, SECTIONS } from "./diag_calc.ts";
import { resum } from "./diag_grade.ts";

export const DIAG_PROMPT_AREA = "diag";
/** 진단 AI 지시문 키 4개: common 공통 지침(모든 호출 앞) · grade 주관형 채점 · overall 종합 코멘트 · section 영역별 코멘트 */
export const DIAG_PROMPT_KEYS = ["common", "grade", "overall", "section"] as const;
export type DiagPromptKey = typeof DIAG_PROMPT_KEYS[number];
export const DIAG_PROMPT_KO: Record<DiagPromptKey, string> = { common: "공통 지침", grade: "주관형 채점", overall: "종합 코멘트", section: "영역별 코멘트" };

export async function diagPrompts(tx: Tx, ws: string): Promise<Partial<Record<DiagPromptKey, string>>> {
  const rows = await tx`select distinct on (key) key, content from ai.prompts
    where workspace_id = ${ws} and area = ${DIAG_PROMPT_AREA} and key = any(${DIAG_PROMPT_KEYS as unknown as string[]}) order by key, version desc`;
  const out: Partial<Record<DiagPromptKey, string>> = {};
  for (const r of rows) if (String(r.content ?? "").trim()) out[r.key as DiagPromptKey] = String(r.content);
  return out;
}

/** AI 채점을 못 하는 까닭(채점 관리 화면에 보임). 할 수 있으면 빈 글. 키 값은 보내지 않는다 */
export async function diagAiOff(tx: Tx, ws: string): Promise<string> {
  if (!await aiReady(tx)) return "AI 키가 아직 없어 서술형 문항을 AI 가 매기지 못합니다. 원장님이 서버 설정에 직접 넣은 뒤 [AI 채점 다시 하기]를 누르세요. 그동안은 점수를 손으로 넣을 수 있습니다.";
  if (!(await diagPrompts(tx, ws)).grade) return `AI 지시문(${DIAG_PROMPT_KO.grade})이 아직 없어 서술형 문항을 AI 가 매기지 못합니다. 성적·온라인 진단 관리 권한이 ‘온라인 진단 설정 › AI 지시문’에서 넣은 뒤 [AI 채점 다시 하기]를 누르세요. 그동안은 점수를 손으로 넣을 수 있습니다.`;
  return "";
}

const plain = (h: unknown) => String(h ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ").trim();
const ask = (k: AiKey, p: Partial<Record<DiagPromptKey, string>>, key: DiagPromptKey, data: unknown, until: number) =>
  geminiJson(k, `${p.common ? p.common + "\n\n" : ""}${p[key]}\n\n[자료]\n${JSON.stringify(data)}`, until, FO_AI);

/** 2단계 AI 채점: 점수가 빈 주관형 문항(답이 있는 것)만. 돌려주는 값 = 채점한 수·실패 수 */
export async function aiGradeAttempt(ws: string, attemptId: number, until: number): Promise<{ graded: number; failed: number }> {
  const prep = await db(async (tx) => {
    const rows = await tx`select s.item_id::int as item_id, s.answer, i.max::float8 as max, q.section, q.title_html, q.passage_html, q.model_answer, q.answer as key,
        b.title as b_title, b.body_html as b_body
      from assess.item_scores s join assess.items i on i.id = s.item_id join bank.questions q on q.id = i.bank_question_id
      left join bank.bundles b on b.id = q.bundle_id
      where s.attempt_id = ${attemptId} and s.score is null and q.qtype = '주관형' and coalesce(btrim(s.answer), '') <> '' order by i.sort`;
    return { rows, key: await aiKey(tx).catch(() => null), p: await diagPrompts(tx, ws) };
  });
  const results = new Map<number, { score: number; correct: boolean; feedback: string } | null>();
  for (const r of prep.rows) {
    if (!prep.key || !prep.p.grade) { results.set(r.item_id as number, null); continue; }
    try {
      const { data } = await ask(prep.key, prep.p, "grade", {
        section: r.section, bundle: r.b_title || r.b_body ? { title: plain(r.b_title), body: plain(r.b_body) } : null,
        question: plain(r.title_html), passage: plain(r.passage_html), model_answer: plain(r.model_answer),
        ...(r.section === "Listening" ? { answers: r.key } : {}), student: r.answer, max_score: r.max,
      }, until);
      const d = (data ?? {}) as { score?: unknown; feedback?: unknown };
      const n = Number(d.score);
      if (!Number.isFinite(n)) { results.set(r.item_id as number, null); continue; }
      const score = Math.min(r.max as number, Math.max(0, Math.round(n)));
      results.set(r.item_id as number, { score, correct: score >= (r.max as number), feedback: String(d.feedback ?? "").slice(0, 5000) });
    } catch { results.set(r.item_id as number, null); }
  }
  if (!results.size) return { graded: 0, failed: 0 };
  let graded = 0, failed = 0;
  await db(async (tx) => {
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

/** AI 를 부른 뒤(after 훅) 결과 화면 자료를 읽는 짧은 거래 */
export const afterAi = <T>(f: (tx: Tx) => Promise<T>): Promise<T> => db(f);

/** 성적표 코멘트(종합 1 + 영역 5) 만들기. data = 성적표 자료(점수·백분위·영역·오답). 지시문·키가 없으면 그 까닭 */
export async function aiComments(ws: string, data: unknown, until: number): Promise<{ overall: string; sections: Partial<Record<string, string>>; model: string } | { error: string }> {
  const prep = await db(async (tx) => ({ key: await aiKey(tx).catch(() => null), p: await diagPrompts(tx, ws) }));
  if (!prep.key) return { error: "AI 키가 아직 없습니다. 원장님이 서버 설정에 직접 넣은 뒤 다시 해 주세요." };
  const miss = (["overall", "section"] as const).filter((k) => !prep.p[k]);
  if (miss.length) return { error: `AI 지시문이 아직 없습니다(${miss.map((k) => DIAG_PROMPT_KO[k]).join(", ")}). 성적·온라인 진단 관리 권한이 ‘온라인 진단 설정 › AI 지시문’에서 넣습니다.` };
  const o = await ask(prep.key, prep.p, "overall", data, until);
  const s = await ask(prep.key, prep.p, "section", { ...(data as object), sections_ko: SECTION_KO }, until);
  const ov = (o.data ?? {}) as { comment?: unknown }, sv = ((s.data ?? {}) as { comments?: Record<string, unknown> }).comments ?? {};
  const sections: Partial<Record<string, string>> = {};
  for (const k of SECTIONS) if (typeof sv[k] === "string" && (sv[k] as string).trim()) sections[k] = (sv[k] as string).slice(0, 10000);
  return { overall: String(ov.comment ?? "").slice(0, 10000), sections, model: o.model };
}
