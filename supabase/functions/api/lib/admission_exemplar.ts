// 합격 사례(6-6) — 추출 결과 정리(순수 함수). 원본 생기부분석 서버 함수 v33(sha256 f2f13262…, 11-28 배포본 사본을 읽기만 함)의
//   exemplarExtract(근거 뽑기 결과 → 분류별 문장·이름) · 두 번째 AI 거르기 적용 · addExemplars(중복·길이 거르기)와 같은 규칙. 52번 4-3·4-7.
// 지시문 글은 여기에 두지 않는다(근거 뽑기 = 진단과 같은 지시문 common·area1~3, 거르기 = ai.prompts 의 ex_keep — 없으면 거르지 않음).
import { cleanCase } from "./admission_plan.ts";
import { EX_MAX, EX_MIN, exNorm, kindOf } from "./admission_exwords.ts";

/** 합격 사례 원본 PDF 저장소(비공개, 18MB·PDF). 파일 위치는 서버가 '시각_난수.pdf' 로 만든다(합격자 이름이 위치에 들어가지 않게) */
export const EXEMPLAR_BUCKET = { id: "exemplars", maxBytes: 18 * 1024 * 1024, mime: ["application/pdf"] };
/** 원본을 완전히 삭제한 파일(저장한 사례가 있어 줄만 남음 — areas/admission/purge.ts)의 저장소 위치 칸 */
export const purgedPath = (id: number): string => `purged/${id}`;
export const isPurged = (path: unknown): boolean => String(path ?? "").startsWith("purged/");
/** 추출에 쓰는 글자 최소 길이(원본 '파싱된 내용이 너무 짧습니다.' 200자) */
export const EX_DOC_MIN = 200;

export interface ExItem { category: string; kind: "text" | "name"; content: string }
type O = Record<string, unknown>;

/** 값 안의 글자 모두(원본 strs) */
function strs(v: unknown): string[] {
  if (v == null) return [];
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(strs);
  if (typeof v === "object") return Object.values(v as O).flatMap(strs);
  return [];
}
/** 이름이 names 중 하나인 칸의 글자만(속까지 찾음, 원본 pickArr) */
function pickArr(o: unknown, names: string[]): string[] {
  if (!o || typeof o !== "object") return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(o as O)) {
    if (names.includes(k)) out.push(...strs(v));
    else if (v && typeof v === "object" && !Array.isArray(v)) out.push(...pickArr(v, names));
  }
  return out;
}

/** 근거 뽑기 결과 칸 → 사례 분류(원본 MAP 순서 그대로) */
const MAP: [string, (ex: O) => string[]][] = [
  ["sci_research", (e) => strs(e.sciResearchExtracted)],
  ["math_research", (e) => strs(e.mathResearchExtracted)],
  ["seteuk_math", (e) => pickArr(e.mathSeteukExtracted, ["deepArr"])],
  ["seteuk_sci", (e) => pickArr(e.sciSeteukExtracted, ["deepArr"])],
  ["behavior_gifted", (e) => pickArr(e.mathSciBehaviorExtracted, ["giftedArr", "excellentArr"])],
  ["interest_activity", (e) => strs(e.interestMentionsExtracted)],
  ["group_project", (e) => strs(e.groupProjectsExtracted)],
  ["debate", (e) => strs(e.logicDebatesExtracted)],
  ["leadership", (e) => strs(e.leadershipExtracted)],
  ["officer_roles", (e) => strs(e.leadershipRolesExtracted)],
  ["rec_math", (e) => pickArr(e.mathRecommendExtracted, ["topRecArr"])],
  ["rec_sci", (e) => pickArr(e.sciRecommendExtracted, ["topRecArr"])],
  ["rec_info", (e) => pickArr(e.infoRecommendExtracted, ["topRecArr"])],
  ["clubs", (e) => strs(e.mathSciClubsExtracted)],
  ["sci_awards", (e) => strs(e.mathSciAwardsExtracted)],
  ["books_mathsci", (e) => strs(e.mathSciBooksExtracted)],
  ["books_general", (e) => strs(e.generalBooksExtracted)],
  ["career", (e) => strs(e.careerGoalsExtracted)],
  ["help_share", (e) => strs(e.helpSharingExtracted)],
  ["rule_comply", (e) => strs(e.ruleComplianceExtracted)],
  ["peer_good", (e) => pickArr(e.peerRelationsExtracted, ["altruisticArr"])],
  ["study_proactive", (e) => pickArr(e.studyAttitudeExtracted, ["proactiveArr"])],
  ["all_awards", (e) => strs(e.totalAwardsExtracted)],
];

/** 근거 뽑기 결과 → 사례 후보(원본 exemplarExtract 앞부분): 빈칸 정리, 2~800자, 한 파일 안 (분류|글) 겹침 빼기,
 *  문장형은 생기부 글(빈칸 뺌)에 그대로 있어야 함(AI 가 지어낸 문장 빼기), 날짜 괄호 지우고 날짜·학교 이름이 남으면 뺌(cleanCase). dropped = 뺀 수 */
export function exItemsOf(extracted: unknown, doc: string): { items: ExItem[]; dropped: number } {
  const ex = (extracted && typeof extracted === "object" ? extracted : {}) as O;
  const docN = String(doc ?? "").replace(/\s+/g, ""), seen = new Set<string>(), items: ExItem[] = [];
  let dropped = 0;
  for (const [category, get] of MAP) {
    const kind = kindOf(category) as "text" | "name";
    for (const raw of get(ex)) {
      const content = exNorm(raw);
      if (content.length < EX_MIN || content.length > EX_MAX) continue;
      const key = category + "|" + content;
      if (seen.has(key)) continue;
      seen.add(key);
      if (kind === "text" && !docN.includes(content.replace(/\s+/g, ""))) { dropped++; continue; }
      const cc = cleanCase(content);
      if (!cc) { dropped++; continue; }
      items.push({ kind, category, content: cc });
    }
  }
  return { items, dropped };
}

/** 두 번째 거르기에 보낼 문장(문장형 중 행동특성 종합의견 빼고): 번호(후보 목록 순번)와 글 */
export const keepTargets = (items: ExItem[]): { i: number; content: string }[] =>
  items.map((it, i) => ({ i, it })).filter((x) => x.it.kind === "text" && x.it.category !== "behavior_gifted").map((x) => ({ i: x.i, content: x.it.content }));
/** 지시문 뒤에 붙일 번호 목록(원본과 같은 모양: '번호. 글' 한 줄씩) */
export const keepList = (t: { i: number; content: string }[]): string => t.map((x) => `${x.i}. ${x.content}`).join("\n");
/** AI 답 {"keep":[번호…]} 적용(원본 규칙): 답이 목록이고 (하나 이상 남기거나 보낸 문장이 5개 이하)일 때만 거른다. 이름형·행동특성은 그대로 */
export function applyKeep(items: ExItem[], answer: unknown, sent: number): { items: ExItem[]; plainDropped: number } {
  const keep = (answer && typeof answer === "object" ? (answer as O).keep : null);
  if (!Array.isArray(keep) || !(keep.length > 0 || sent <= 5)) return { items, plainDropped: 0 };
  const ks = new Set(keep.map((n) => Number(n)));
  const out = items.filter((it, i) => it.kind !== "text" || it.category === "behavior_gifted" || ks.has(i));
  return { items: out, plainDropped: items.length - out.length };
}

/** 저장할 줄 고르기(원본 addExemplars): 받는 분류만, 2~800자, 이미 저장된 것·이번에 겹친 것(분류|빈칸 정리한 글) 빼기. 최대 500줄 */
export function exRowsToAdd(items: { category: string; content: string }[], have: Set<string>): { rows: ExItem[]; skipped: number } {
  const seen = new Set(have), rows: ExItem[] = [];
  let skipped = 0;
  for (const it of items.slice(0, 500)) {
    const content = exNorm(it.content), kind = kindOf(it.category);
    if (!kind || content.length < EX_MIN || content.length > EX_MAX) { skipped++; continue; }
    const key = it.category + "|" + content;
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    rows.push({ category: it.category, kind, content });
  }
  return { rows, skipped };
}
