// 영재학교·과학고 입시 — 진단지 3종(학부모용·교사용·관리자용)에 보낼 값 고르기. 순수 계산(DB 없음).
// 원본: 생기부분석 화면(School-Record 7f88baf index.html) viewResult 1408~1531 · exList 430 · xClean 1392 · gateSum. 대조표 52번 4-2.
// 보기 규칙은 이 파일 한 곳(52번 4-2 '보기 규칙 한눈에', 카드 P-1·D-12): 화면에서 숨기지 않고 **서버가 보기마다 필요한 값만** 보낸다.
//   학부모용 = 30항목 쪽 없음(항목 값을 보내지 않음) · AI 문장에서 '(+N점)'과 '(연결 항목 N번)' 모양을 지움 · 할 일의 '왜' 없음
//   교사용   = 30항목은 달성 %만(점수·배점 숫자는 보내지 않음) · AI 문장에서 '(+N점)' 모양만 지움
//   관리자용 = 모든 점수·배점·사례 부족 분류
//   막대·점수 링의 숫자(영역 점수·남은 학기 최대 등)는 세 보기 모두 원본처럼 보인다(원본 pub 은 AI 문장에만 걸림).
// 거르기 정규식(pub·exList·xClean)은 원본 화면 코드를 글자 그대로 옮겼다(tests/server/admission_report_test.ts 가 원본 함수와 비교).
import { ITEM_CATS } from "./admission_plan.ts";

export type Mode = "parent" | "teacher" | "admin";
export const MODES: Mode[] = ["parent", "teacher", "admin"];
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? v as Obj : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown): string => String(v ?? "");

/** AI 문장 거르기(원본 pub): 관리자 = 그대로, 교사 = '(+N점)'·'(최대 +N점)' 지움, 학부모 = 거기에 '(연결 항목 N·M번)'·'항목 N' 도 지움 */
export function pub(t: unknown, mode: Mode): string {
  const adm = mode === "admin", par = mode === "parent";
  const x = adm ? String(t ?? "") : String(t ?? "").replace(/\s*[(（\[]?\s*(?:최대\s*)?[+＋]\s*\d+(?:\.\d+)?\s*점\s*[)）\]]?/g, "").trim();
  return par ? x.replace(/\s*[(（\[]?\s*(?:연결\s*)?항목\s*\d+(?:\s*[·,~、및과와]\s*\d+)*\s*번?\s*[)）\]]?/g, "").trim() : x;
}

/** 조언에 붙는 합격 사례 칩 거르기(원본 exList): 표지 괄호·날짜 괄호를 지우고, 날짜나 '○○초등학교/중학교/고등학교/대학교' 가 든 사례는 뺀다 */
export function exList(a: unknown): string[] {
  return arr(a).map((t) => String(t ?? "").replace(/\s*[(（]\s*합격자\s*기록\s*사례\s*[)）]/g, "").replace(/\s*[(（]\s*학교에\s*개설된\s*것\s*중에서\s*[)）]/g, "")
    .replace(/\s*[(（][^()（）]*(?:\d{4}\s*[.\-\/년]|\d{1,2}\s*월|\d{1,2}\s*일|\d+\s*시간)[^()（）]*[)）]/g, "").replace(/\s{2,}/g, " ").trim())
    .filter((t) => t && !/\d{4}\s*[.\-\/]\s*\d{1,2}|(?:19|20)\d\d\s*(?:년|학년도)|\d{1,2}\s*월\s*\d{1,2}\s*일/.test(t) && !/[가-힣]{2,}(?:초등학교|중학교|고등학교|대학교)/.test(t));
}

/** 합격자 근거 창의 사례 한 줄 거르기(원본 xClean): 날짜가 든 괄호·날짜를 지운다 */
export function xClean(t: unknown): string {
  return String(t || "").replace(/\s*[(（\[][^)）\]]*\d{4}\s*[.\-\/년]\s*\d{1,2}[^)）\]]*[)）\]]/g, "").replace(/\d{4}\s*[.\-\/]\s*\d{1,2}\s*[.\-\/]\s*\d{1,2}\.?/g, "")
    .replace(/\s{2,}/g, " ").replace(/\s+([,.])/g, "$1").trim();
}

/** 내신 관문 요약 한 줄(원본 gateSum): 과목 이름에 수학·과학 계열 말이 있는지로 센다 */
export function gateSum(belowA: unknown): string {
  const MS = /수학|과학|물리|화학|생명|지구/;
  let ms = 0, ob = 0, oc = 0;
  arr(belowA).forEach((t) => { const p = String(t).trim().split(/\s+/), gr = p[p.length - 1], sub = p.slice(1, -1).join(" "); if (MS.test(sub)) ms++; else if (gr === "B") ob++; else oc++; });
  return [ms && `수학·과학 B 이하 ${ms}개`, ob && `수학·과학 외 B ${ob}개`, oc && `수학·과학 외 C 이하 ${oc}개`].filter(Boolean).join(" / ");
}

/** 달성 %(원본 pc1): 소수 한 자리 글자 */
const pc1 = (c: number, m: number) => (Math.max(0, c) / m * 100).toFixed(1) + "%";

/** 30항목 칸: 관리자용 = current·max, 교사용 = pct(달성 %, 소수 한 자리. 만점이 0 인 감점형은 null → 화면 '감점 발생'/'감점 없음') */
export interface ReportItem { no: number; title: string; status: string; xp: boolean; current?: number; max?: number; pct?: number | null }
export type Act = string | { what: string; why?: string; how: string };

/** 진단 한 건(scores_json·advice_json) → 보기(mode)에 맞는 진단지 값 */
export function reportOf(scores0: unknown, advice0: unknown, mode: Mode) {
  const s = obj(scores0), adv = advice0 && typeof advice0 === "object" ? obj(advice0) : null, g0 = s.gate ? obj(s.gate) : null;
  const adm = mode === "admin", par = mode === "parent", T = (t: unknown) => pub(t, mode);
  const items = arr(s.items).map(obj);
  const itm = (no: number) => items.find((y) => num(y.no) === no);
  const remOf = (i: number) => items.filter((x) => num(x.area) === i + 1).reduce((t, x) => t + num(x.remaining), 0);
  const scores = {
    currentTotal: num(s.currentTotal), bestCaseTotal: num(s.bestCaseTotal), targetScore: num(s.targetScore), gapToTarget: num(s.gapToTarget),
    bestCaseBand: str(s.bestCaseBand), areaCurrent: [0, 1, 2].map((i) => num(arr(s.areaCurrent)[i])), areaMax: [0, 1, 2].map((i) => num(arr(s.areaMax)[i])),
    areaRemaining: [0, 1, 2].map(remOf),
  };
  const gate = g0 ? {
    status: str(g0.status), message: str(g0.message), counted: num(g0.counted), belowA: arr(g0.belowA).map(str),
    remainingTerms: arr(g0.remainingTerms).map(str), sum: gateSum(g0.belowA),
  } : null;
  // 30항목: 학부모용은 쪽이 없어 보내지 않는다. 교사용은 달성 %만(30번 감점형은 상태만), 관리자용은 점수·배점
  const cells: ReportItem[] | null = par ? null : items.map((i) => {
    const no = num(i.no), mx = no === 30 ? 0 : num(i.max), base = { no, title: str(i.title), status: str(i.status), xp: !!ITEM_CATS[no] };
    if (adm) return { ...base, current: num(i.current), max: mx };
    return { ...base, pct: mx > 0 ? Number((Math.max(0, num(i.current)) / mx * 100).toFixed(1)) : null };
  });
  const advice = adv ? {
    summary: T(adv.summary),
    items: arr(adv.itemAdvice).map(obj).filter((x) => num(x.no) !== 27).slice(0, 6).map((x) => {
      const it = itm(num(x.no));
      const right = it ? (adm ? `현재 ${num(it.current)}/${num(it.max)}점 · 최대 +${num(it.remaining)}점` : num(it.max) > 0 ? `달성 ${pc1(num(it.current), num(it.max))}` : "") : "";
      return { no: par ? null : num(x.no), title: str(x.title), right, advice: T(x.advice), examples: exList(x.examples) };
    }),
    shortage: adm ? arr(adv.exampleShortage).map(obj).map((x) => `${str(x.label)} ${num(x.have)}/${num(x.need)}건`) : [],
  } : null;
  // 실행 계획: 새 형식(학기 구분 없는 우선순위 목록) = 첫 줄에 what 이 있고 actions 가 없음
  const terms = adv ? arr(adv.roadmap).map(obj) : [];
  const newRm = terms.length > 0 && terms[0].actions === undefined && terms[0].what !== undefined;
  const act = (t: unknown): Act => {
    if (typeof t === "string") return T(t);
    const o = obj(t), why = !par && o.why && T(o.why).trim() ? T(o.why) : "";
    return { what: T(o.what), how: o.how ? T(o.how) : "", ...(why ? { why } : {}) };
  };
  const roadmap = newRm
    ? { kind: "new" as const, tasks: terms.map((t) => ({ what: T(t.what), term: str(t.term), how: t.how ? T(t.how) : "", why: !par && t.why ? str(t.why) : "" })), finalChecks: arr(adv!.finalChecks).map(T) }
    : terms.length
    ? { kind: "old" as const, terms: terms.map((r) => ({ term: str(r.term), focus: r.focus ? T(r.focus) : "", actions: arr(r.actions).map(act), checks: arr(r.checks).map(T) })) }
    : { kind: "none" as const };
  return { mode, scores, gate, items: cells, advice, roadmap, penalty: { 24: !!itm(24), 30: !!itm(30) } };
}
export type Report = ReturnType<typeof reportOf>;
