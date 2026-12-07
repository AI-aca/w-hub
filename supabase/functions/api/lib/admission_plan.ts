// 영재학교·과학고 입시 — 남은 학기 실행 계획·조언 항목·합격 사례 뽑기. 순수 계산(DB·AI 없음).
// 생기부분석 서버 함수 api(배포본 v33)의 buildPlan·mergePlan·adviceItemList·selectExamples·cleanCase 를 W-HUB 타입으로 옮긴 것.
// 원본은 tests/server/wadmission/ 에 떼어 두었고 tests/server/admission_calc_test.ts 가 비교한다(차이 0, 사례 뽑기는 같은 난수로).
// 대조표: 52_6단계_입시와이즈만_원본대조표.md 5-3·4-3.
import { type Stage, type StageScore, STAGES } from "./admission_score.ts";

const ALL_TERMS = ["1-1", "1-2", "2-1", "2-2", "3-1"], SETEUK_TERMS = ["1-1", "1-2", "2-1", "2-2"];
const RANGE: Record<number, [number, number]> = { 3: [12, 15], 2: [8, 10], 1: [3, 4] };
const PER_UNIT: Record<number, number> = { 4: 2, 5: 2, 6: 4, 7: 2, 8: 2, 9: 2, 13: 3, 14: 1, 19: 2, 20: 2, 21: 2, 22: 2, 23: 2, 25: 1, 28: 2 };
const PER_TERM = [10, 11, 15, 16, 17], PER_YEAR = [12, 18, 26, 29];

/** 진단 항목 → 합격 사례 분류(23개 항목, 1·2·3·24·26·27·30번은 사례 없음) */
export const ITEM_CATS: Record<number, string> = {
  4: "clubs", 5: "all_awards", 6: "sci_awards", 7: "math_research", 8: "sci_research", 9: "books_mathsci", 10: "seteuk_math", 11: "seteuk_sci",
  12: "behavior_gifted", 13: "career", 14: "interest_activity", 15: "rec_math", 16: "rec_sci", 17: "rec_info", 18: "study_proactive", 19: "group_project",
  20: "debate", 21: "help_share", 22: "leadership", 23: "rule_comply", 25: "books_general", 28: "officer_roles", 29: "peer_good",
};
/** 분류 이름(서버 원본 CAT_LABEL — 옛 분류 이름 포함) */
export const CAT_LABEL: Record<string, string> = {
  seteuk_math: "수학 세특", seteuk_sci: "과학 세특", rec_math: "수학 교사 추천", rec_sci: "과학 교사 추천", rec_info: "정보·기타 교사 추천",
  group_project: "협업·공동체", debate: "의사소통·토론", leadership: "리더십 역량", officer_roles: "학생회·임원", sci_research: "과학 탐구 주제",
  math_research: "수학 탐구 주제", seteuk_deep: "세특 탐구 깊이", behavior_gifted: "행동특성 종합의견", interest_activity: "진로·체험 활동",
  group_debate: "협업·토론", leadership_roles: "리더십·임원", teacher_top_rec: "교사 추천 표현", help_share: "나눔·배려", rule_comply: "규칙 준수·성실",
  peer_good: "교우관계 우수", study_proactive: "주도적 탐구태도", clubs: "동아리 이름", sci_awards: "수상·대회 이름", books_mathsci: "수학·과학 도서",
  books_general: "인문·일반 도서", career: "진로 희망", all_awards: "수상 이름(전체)",
};
export const NAME_CATS = new Set(["clubs", "sci_awards", "books_mathsci", "books_general", "career", "all_awards"]);

export type PlanTask = { id: number; itemNos: number[]; term: string; count: number; defense?: boolean };
export type Plan = { terms: string[]; range: [number, number]; tasks: PlanTask[]; short: boolean };

/** 단계 뒤에 남은 학기(3-1 포함) */
export const remainingTerms = (stage: Stage): string[] => ALL_TERMS.filter((t) => !STAGES[stage].terms.includes(t));

/** 실행 계획(원본 buildPlan): 1번은 늘 '내신(성취도) 방어'(1·2·3번, 매 학기), 그 뒤 남은 점수 큰 순 항목별 할 일(최대 hi−1개, 27번 제외).
 *  세특·추천 = 남은 세특 학기 중 앞에서 ceil(남은 점수/4)개 · 행특·태도·봉사·교우 = 남은 2학년 학기 하나 · 개수형 = 남은 학기 전부 */
export function buildPlan(scores: Pick<StageScore, "items">, stage: Stage): Plan {
  const rem = remainingTerms(stage), k = rem.length, [lo, hi] = RANGE[Math.min(3, Math.max(1, k))];
  let list: { no: number; terms: string[] }[] = [];
  const items = (scores.items || []).filter((i) => i.kind === "add" && i.no !== 27 && i.remaining > 0)
    .sort((a, b) => b.remaining - a.remaining || a.no - b.no);
  for (const it of items) {
    const no = it.no;
    let terms: string[] = [];
    if (PER_TERM.includes(no)) {
      const ts = rem.filter((t) => SETEUK_TERMS.includes(t));
      terms = ts.slice(0, Math.min(ts.length, Math.ceil(it.remaining / 4)));
    } else if (PER_YEAR.includes(no)) {
      const ts = rem.filter((t) => t.startsWith("2-"));
      if (ts.length) terms = [ts[0]];
    } else if (PER_UNIT[no]) terms = rem.slice();
    if (terms.length) list.push({ no, terms });
  }
  list = list.slice(0, hi - 1);
  const tasks: PlanTask[] = [{ id: 1, itemNos: [1, 2, 3], term: "매 학기", count: 0, defense: true }];
  list.forEach((c, i) => tasks.push({ id: i + 2, itemNos: [c.no], term: c.terms.join(" · "), count: 0 }));
  return { terms: rem, range: [lo, hi], tasks, short: tasks.length < 3 };
}

/** 계획 + AI 문장(what·how) 합치기(원본 mergePlan). 번호·학기·항목은 코드가 정한 값 그대로 */
export function mergePlan(plan: Plan, ai: unknown, titles: Record<number, string>) {
  const m = new Map((Array.isArray(ai) ? ai : []).map((x) => [Number(x && x.id), x as Record<string, unknown>]));
  return plan.tasks.map((t) => {
    const a = m.get(t.id) || {};
    const title = t.defense ? "내신(성취도) 방어" : titles[t.itemNos[0]] || "항목 " + t.itemNos[0];
    const what = t.defense ? String(a.what || "").trim() || "남은 학기 전 과목 A 유지하기" : `${title} 확보하기`;
    return { id: t.id, term: t.term, itemNos: t.itemNos, count: t.count, what, how: String(a.how || "").trim(), why: "연결 항목 " + t.itemNos.join("·") + "번" };
  });
}

/** 조언 항목(원본 adviceItemList): 남은 점수가 있는 가산형 항목, 남은 점수 큰 순(같으면 번호 순) 최대 6개, 27번 제외 */
export function adviceItemList<T extends { kind: string; no: number; remaining: number }>(scores: { items?: T[] }): T[] {
  return (scores.items || []).filter((i) => i.kind === "add" && i.no !== 27 && i.remaining > 0)
    .sort((a, b) => b.remaining - a.remaining || a.no - b.no).slice(0, 6);
}

// ---- 합격 사례 뽑기 ----
const norm = (s: unknown) => String(s || "").toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
const tokens = (s: unknown) => new Set(String(s || "").toLowerCase().split(/[^0-9a-z가-힣]+/).filter((w) => w.length >= 2));
function strings(o: unknown, out: string[] = []): string[] {
  if (typeof o === "string") out.push(o);
  else if (Array.isArray(o)) o.forEach((x) => strings(x, out));
  else if (o && typeof o === "object") Object.values(o).forEach((x) => strings(x, out));
  return out;
}
type Own = { names: Set<string>; sents: Set<string>[] };
function collectOwn(extracted: unknown): Own {
  const all = strings(extracted || {}).map((x) => x.trim()).filter(Boolean);
  return { names: new Set(all.map(norm).filter(Boolean)), sents: all.filter((x) => x.length >= 12).map(tokens).filter((t) => t.size >= 3) };
}
/** 그 학생 자신의 기록과 겹치는 사례인지: 이름형은 글자 같음, 문장형은 낱말 70% 이상 겹침 */
function overlapsOwn(content: string, kind: "name" | "text", own: Own): boolean {
  if (kind === "name") return own.names.has(norm(content));
  const t = tokens(content);
  if (t.size < 3) return own.names.has(norm(content));
  for (const s of own.sents) {
    let hit = 0;
    for (const w of t) if (s.has(w)) hit++;
    if (hit / t.size >= 0.7) return true;
  }
  return false;
}
const shuffle = <T>(a: T[], rnd: () => number = Math.random): T[] => {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
};
const DATE_PAREN = /\s*[(（][^()（）]*(?:\d{4}\s*[.\-\/년]|\d{1,2}\s*월|\d{1,2}\s*일|\d+\s*시간)[^()（）]*[)）]/g;
const DATE_LEFT = /\d{4}\s*[.\-\/]\s*\d{1,2}|(?:19|20)\d\d\s*(?:년|학년도)|\d{1,2}\s*월\s*\d{1,2}\s*일/;
const SCHOOL_RE = /[가-힣]{2,}(?:초등학교|중학교|고등학교|대학교)/;
/** 사례 문장 정리(원본 cleanCase): 날짜·시간 괄호를 지우고, 날짜나 학교 이름이 남으면 뺀다(null) */
export function cleanCase(s: unknown): string | null {
  const t = String(s || "").replace(DATE_PAREN, "").replace(/\s{2,}/g, " ").trim();
  return !t || DATE_LEFT.test(t) || SCHOOL_RE.test(t) ? null : t;
}
/** 조언 항목별 합격 사례(원본 selectExamples): 이름형 5~7개·문장형 3~5개, 섞은 뒤 나눠 줌. 모자라면 shortage. rnd 를 주면 같은 결과 */
export function selectExamples(nos: number[], pool: Record<string, unknown[]>, extracted: unknown, rnd: () => number = Math.random) {
  const own = collectOwn(extracted), byCat: Record<string, number[]> = {};
  nos.forEach((no) => { const c = ITEM_CATS[no]; if (c) (byCat[c] = byCat[c] || []).push(no); });
  const out: Record<number, string[]> = {}, shortage: { category: string; label: string; have: number; need: number }[] = [];
  for (const [cat, list] of Object.entries(byCat)) {
    const kind = NAME_CATS.has(cat) ? "name" : "text", lo = kind === "name" ? 5 : 3, hi = kind === "name" ? 7 : 5;
    const cands = shuffle([...new Set((pool[cat] || []).map(cleanCase).filter((x): x is string => Boolean(x)))].filter((c) => !overlapsOwn(c, kind, own)), rnd);
    const P = cands.length, L = list.length;
    if (P < lo * L) shortage.push({ category: cat, label: CAT_LABEL[cat] || cat, have: P, need: lo * L });
    const base = Math.min(hi, Math.floor(P / L)), extra = base >= hi ? 0 : P - base * L;
    let at = 0;
    list.forEach((no, i) => {
      const n = Math.min(hi, base + (i < extra ? 1 : 0));
      out[no] = cands.slice(at, at + n);
      at += n;
    });
  }
  return { byItem: out, shortage };
}
