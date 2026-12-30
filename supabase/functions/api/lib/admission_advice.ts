// 영재학교·과학고 입시 — 조언 만들기의 앞뒤(AI 에 보낼 값 · AI 답 → 조언). 순수 계산(DB·AI 없음).
// 원본: 생기부분석 서버 함수(v33) advise 동작. 점수·항목·권장 학기·건수·사례는 코드가 정하고 AI 는 문장만 쓴다(52번 4-1 '조언 다시 만들기').
// 계산 부품은 6-2 의 admission_plan.ts(buildPlan·adviceItemList·selectExamples·mergePlan)와 admission_score.ts(gateMessage)를 그대로 쓴다.
import { adviceItemList, buildPlan, mergePlan, selectExamples } from "./admission_plan.ts";
import { type Gate, GATE_BLANK_MSG, gateBlank, gateMessage, type Stage, type StageScore } from "./admission_score.ts";

export type Scores = StageScore & { gate?: Gate };
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? v as Record<string, unknown> : {});
/** 마지막 점검이 3개보다 적으면 채우는 문장(원본과 같은 3문장) */
export const FINAL_CHECKS_FILL = [
  "위 실행 계획을 권장 학기에 맞춰 실행하고 교사와 기록 협의를 진행하십시오.",
  "남은 학기 전 과목 A를 유지하고 있는지 확인하십시오.",
  "한 달에 한 번 진행 상황을 학생·학부모와 함께 점검하십시오.",
];

/** 조언 준비: AI 에 보낼 값(payload)과, 답을 합칠 때 쓰는 계획·항목·사례. rnd 를 주면 사례 고르기가 늘 같다(시험용) */
export function advicePrep(s: Scores, stage: Stage, extracted: unknown, pool: Record<string, unknown[]>, rnd?: () => number) {
  const plan = buildPlan(s, stage), items = adviceItemList(s), sel = selectExamples(items.map((i) => i.no), pool, extracted, rnd);
  const titles: Record<number, string> = {};
  for (const i of s.items) titles[i.no] = i.title;
  const ex = obj(extracted);
  const payload = {
    stage: s.stageLabel, currentTotal: s.currentTotal, targetScore: s.targetScore, gapToTarget: s.gapToTarget, bestCaseTotal: s.bestCaseTotal,
    remainingTerms: plan.terms,
    gate: s.gate ? { ...s.gate, message: gateBlank(s.gate) ? GATE_BLANK_MSG : gateMessage(s.gate.status) } : s.gate,
    adviceItems: items.map((i) => ({ no: i.no, title: i.title, current: i.current, max: i.max, remaining: i.remaining, cases: sel.byItem[i.no] || [] })),
    plan: plan.tasks.map((t) => ({ id: t.id, recommendedTerm: t.term, itemNos: t.itemNos, items: t.itemNos.map((n) => titles[n]).join(" / "), count: t.count, defense: !!t.defense })),
    existingEvidence: { clubs: ex.mathSciClubsExtracted, awards: ex.mathSciAwardsExtracted, books: ex.mathSciBooksExtracted },
  };
  return { plan, items, sel, titles, payload };
}

/** 조언 · 총평 지시문 뒤에 늘 붙이는 줄(점수 숫자는 입시 관리 권한만 — 나가는 길에서도 lib/admission_pub.ts 가 지운다) */
export const NO_POINT_RULE = "[글쓰기 규칙] 항목 점수 · 배점 · 감점 · 남은 점수의 숫자를 글에 쓰지 마세요('15점 감점' 대신 '감점 요인'처럼 까닭만 씁니다).";

/** 지시문 + 값 → AI 에 보낼 글. 지시문에 {{PLAN}} 표지가 없으면 null(옛 형식 — 원본은 코드에 박힌 기본 지시문을 썼지만 W-HUB 는 코드에 지시문을 두지 않음) */
export function advicePrompt(tpl: string, payload: unknown): string | null {
  if (!tpl.includes("{{PLAN}}")) return null;
  return `${tpl.replace("{{PAYLOAD}}", () => JSON.stringify(payload))}\n\n${NO_POINT_RULE}`;
}

/** AI 답 → 조언(advice_json). 원본과 같은 모양: summary·itemAdvice·roadmap·finalChecks·penaltyWarnings·exampleShortage·planShort */
export function adviceOf(prep: ReturnType<typeof advicePrep>, ai0: unknown) {
  const ai = obj(ai0);
  const strs = (v: unknown, n: number) => (Array.isArray(v) ? v : []).map((x) => String(x || "").trim()).filter(Boolean).slice(0, n);
  const finalChecks = strs(ai.finalChecks, 5);
  for (const g of FINAL_CHECKS_FILL) if (finalChecks.length < 3) finalChecks.push(g);
  const list = Array.isArray(ai.itemAdvice) ? ai.itemAdvice : [];
  return {
    summary: String(ai.summary || ""),
    itemAdvice: prep.items.map((i) => {
      const a = obj(list.find((x) => Number(obj(x).no) === i.no));
      return { no: i.no, title: i.title, advice: String(a.advice || ""), examples: prep.sel.byItem[i.no] || [] };
    }),
    roadmap: mergePlan(prep.plan, ai.plan, prep.titles),
    finalChecks,
    penaltyWarnings: strs(ai.penaltyWarnings, 4),
    exampleShortage: prep.sel.shortage,
    planShort: prep.plan.short,
  };
}
