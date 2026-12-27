// 온라인 진단 › 문항 관리: 문항 보조 AI 4종(대조서 B-29 — 원본 옛 온라인 진단 handleAIAnalyzeV2 L4493 · handleAIAnswerSuggest L4547(객관형·주관형) · handleAIPassageRefine L4532).
//   q_analyze 문항 분석(난이도·세부영역·키워드) · q_choices 보기 만들기(정답 1 + 오답) · q_model 모범답안 제안 · q_refine 지문 다듬기.
//   결과는 저장하지 않고 화면에 돌려준다 — 선생님이 보고 [넣기]를 눌러야 문항 칸에 들어가고, [저장]을 눌러야 저장된다(원본은 바로 칸을 덮었다 — 일부러 다름).
//   지시문은 코드에 두지 않는다(lib/diag_ai.ts 규칙): 온라인 진단 설정 › AI 지시문의 '문항 보조' 네 지시문. 없거나 키가 없으면 409 와 까닭.
//   AI 를 기다리는 동안 DB 연결을 잡지 않는다(run 에서 읽고 → after 에서 AI). 저장이 없는 동작(race_map '읽기').
import { defineAction } from "../../lib/registry.ts";
import { fail, str } from "../../lib/util.ts";
import { aiKey, aiReady, FO_AI, geminiJson } from "../../lib/admission_ai.ts";
import { afterAi, DIAG_PROMPT_KO, diagPrompts, type DiagPromptKey } from "../../lib/diag_ai.ts";
import { DIFFS, SECTION_KO, SECTIONS } from "../../lib/diag_calc.ts";
import { richPlain } from "../../lib/rich_text.ts";
import { BANK, paperOf } from "../../lib/bank_data.ts";

const KINDS = ["q_analyze", "q_choices", "q_model", "q_refine"] as const;
type Kind = typeof KINDS[number];
/** 원본처럼 글이 있어야 부른다 — 무엇이 비었는지 알림 */
const NEED_TEXT: Record<Kind, string> = {
  q_analyze: "분석할 질문이나 지문을 먼저 넣으세요.", q_choices: "보기를 만들 질문이나 지문을 먼저 넣으세요.",
  q_model: "모범답안을 제안받을 질문이나 지문을 먼저 넣으세요.", q_refine: "다듬을 지문을 먼저 넣으세요.",
};
const SHAPE: Record<Kind, string> = {
  q_analyze: "{\"difficulty\": \"난이도\", \"sub_type\": \"세부영역\", \"keywords\": \"키워드\"}", q_choices: "{\"answer\": \"정답 보기\", \"wrong\": [\"오답 보기\", …]}",
  q_model: "{\"answer\": \"모범답안\"}", q_refine: "{\"text\": \"다듬은 지문\"}",
};
const cut = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** AI 답 → 화면에 보일 제안(읽을 것이 하나도 없으면 null) */
export function suggestOf(kind: Kind, d: unknown, subTypes: string[]): Record<string, unknown> | null {
  const o = (d && typeof d === "object" && !Array.isArray(d) ? d : {}) as Record<string, unknown>;
  if (kind === "q_analyze") {
    const difficulty = (DIFFS as readonly string[]).includes(cut(o.difficulty, 10)) ? cut(o.difficulty, 10) : "";
    const st = cut(o.sub_type ?? o.subType, 60), keywords = cut(o.keywords, 300);
    const r = { difficulty, sub_type: st, sub_type_known: !st || !subTypes.length || subTypes.includes(st), keywords };
    return difficulty || st || keywords ? r : null;
  }
  if (kind === "q_choices") {
    const answer = cut(o.answer, 2000);
    const wrong = (Array.isArray(o.wrong) ? o.wrong : [o.d1, o.d2, o.d3, o.d4]).map((x) => cut(x, 2000)).filter((x) => x && x !== answer).slice(0, 9);
    return answer && wrong.length ? { answer, wrong } : null;
  }
  if (kind === "q_model") { const answer = cut(o.answer, 10000); return answer ? { answer } : null; }
  const text = cut(o.text, 100000);
  return text ? { text } : null;
}

export default [
  /** { kind, paper_id, values: { section, sub_type, qtype, difficulty, title_html, passage_html, bundle_html?, choices } } → { suggest } */
  defineAction({
    name: "bankQuestionAi", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, body }) => {
      const kind = String(body.kind ?? "") as Kind;
      if (!KINDS.includes(kind)) fail("AI 도움 종류를 고르세요.");
      await paperOf(tx, ws, body.paper_id);
      const v = (body.values && typeof body.values === "object" ? body.values : {}) as Record<string, unknown>;
      const section = (SECTIONS as readonly string[]).includes(String(v.section)) ? String(v.section) : "";
      const data = {
        section, section_ko: section ? SECTION_KO[section as keyof typeof SECTION_KO] : "", qtype: str(v.qtype, 10), difficulty: str(v.difficulty, 10), sub_type: str(v.sub_type, 60),
        question: richPlain(v.title_html).slice(0, 20000), passage: richPlain(v.passage_html).slice(0, 100000), bundle_passage: richPlain(v.bundle_html).slice(0, 100000),
        choices: (Array.isArray(v.choices) ? v.choices : []).slice(0, 10).map((c) => richPlain(c).slice(0, 2000)).filter(Boolean),
        sub_types: [] as string[], difficulties: [...DIFFS],
      };
      if (kind === "q_refine" ? !data.passage && !data.bundle_passage : !data.question && !data.passage && !data.bundle_passage) fail(NEED_TEXT[kind]);
      const [cfg] = await tx`select sub_types from bank.settings where workspace_id = ${ws}`;
      data.sub_types = section ? ((cfg?.sub_types ?? {}) as Record<string, string[]>)[section] ?? [] : [];
      if (!await aiReady(tx)) fail("AI 키가 아직 없습니다. 원장님이 서버 설정에 직접 넣은 뒤 다시 해 주세요.", 409, "ai_off");
      const prompt = (await diagPrompts(tx, ws))[kind as DiagPromptKey];
      if (!prompt) fail(`AI 지시문(${DIAG_PROMPT_KO[kind]})이 아직 없습니다. 성적·온라인 진단 관리 권한이 ‘온라인 진단 설정 › AI 지시문’에서 넣으면 쓸 수 있습니다.`, 409, "prompt_missing");
      return { kind, prompt, data }; // 키 값은 여기에 싣지 않는다(after 에서 따로 읽음)
    },
    after: async (prep) => {
      const p = prep as { kind: Kind; prompt: string; data: { sub_types: string[] } };
      const key = (await afterAi((tx) => aiKey(tx, "diag_item"))) ?? fail("AI 키가 아직 없습니다. 원장님이 서버 설정에 직접 넣은 뒤 다시 해 주세요.", 409, "ai_off");
      const r = await geminiJson(key, `${p.prompt}\n\n[자료]\n${JSON.stringify(p.data)}`, Date.now() + 90_000, FO_AI);
      const suggest = suggestOf(p.kind, r.data, p.data.sub_types);
      if (!suggest) fail(`AI 답에서 제안을 읽지 못했습니다. ‘온라인 진단 설정 › AI 지시문’의 ${DIAG_PROMPT_KO[p.kind]} 답 모양이 ${SHAPE[p.kind]} 인지 확인해 주세요.`, 409, "ai_empty");
      return { ok: true, kind: p.kind, suggest, model: r.model };
    },
  }),
];
