// 온라인 진단(작업공간 B) 계산 — 서버와 화면이 같이 쓰는 한 파일(화면은 web/src/shared/core/diag_calc.ts 가 다시 내보냄).
// 원본: 옛 온라인 진단 저장소 9b987ec script.js(blob 47fc1614…). 함수마다 원본 이름을 적었다.
// 원본 함수를 글자 그대로 떼어 온 tests/server/wdiag/calc_original.js 와 무작위 자료로 비교해 차이 0 을 본다(tests/server/diag_calc_test.ts).
// 원본과 일부러 다른 곳(대조표에 적음):
//   · 미달반 = 학급 칸(is_below). 등록 목록에 없는 학급 이름(응시 기록의 글자)만 원본 글자 규칙('미달'이 든 이름)으로 본다(Q-08).
//   · 배점 0.5 단위를 받는다(원본 parseInt — 정수 배점이면 같은 값).
//   · 백분위가 딱 .5 로 떨어질 때(40명 중 23명 = 57.5%) 손셈대로 올린다 — 원본은 컴퓨터 소수 오차로 1 낮았다(lib/round1.ts pct0).
//   · 객관형을 안 쓰면 늘 0점(대조표 C-08 '학생이 안 쓰면 오답') — 원본은 정답 칸까지 비어 있으면 빈 답끼리 같다고 만점을 주었다.
//   · 학급 추천에서 총점이 두 학급 평균의 딱 한가운데이면 늘 앞 학급(대조표 D-20) — 원본은 컴퓨터 소수 오차로 뒤 학급이 나오기도 했다.
//   · 고유명사 바꾸기 짝은 설정에서 고친다(기본값 = 원본 PN_MAP 7묶음 그대로).

import { pct0, R9 } from "./round1.ts";

export const SECTIONS = ["Grammar", "Writing", "Reading", "Listening", "Vocabulary"] as const;
export type Section = (typeof SECTIONS)[number];
export const SECTION_KO: Record<Section, string> = { Grammar: "문법", Writing: "작문", Reading: "독해", Listening: "듣기", Vocabulary: "어휘" };
export const DIFFS = ["최상", "상", "중", "하", "기초"] as const;
export type Diff = (typeof DIFFS)[number];
export const QTYPES = ["객관형", "주관형"] as const;

// ---- AI 코멘트 자료: 유형별 · 난이도별 문항 수와 맞은 수(원본 generateSectionComments 8886~8936 · generateOverallComment 8505~8530) ----
export interface TypeItem { section: string | null; sub_type: string | null; difficulty: string | null; score: number | null; max: number | null; correct: boolean | null }
/** mark: 강점 = 모두 맞음 · 취약 = 절반 이하만 맞음(원본 strongSubs · weakSubs 의 기준) · 그 밖은 빈 글 */
export interface SubTypeStat { section: string; sub_type: string; n: number; right: number; rate: number; mark: "강점" | "취약" | "" }
/** 원본 isWrong: 틀림 표시이거나 점수가 배점보다 적음(부분 점수도 맞은 것으로 세지 않음) */
const wrongItem = (i: TypeItem): boolean => i.correct === false || (i.score ?? 0) < (i.max ?? 0);
/** 점수도 맞음 표시도 없는 문항 = 아직 채점 전. 원본은 못 읽은 AI 채점을 0점으로 세어 틀림이었지만 W-HUB 는 빈 칸으로 두므로 세지 않는다(일부러 다름) */
const gradedItem = (i: TypeItem): boolean => i.score != null || i.correct != null;
/** 영역 · 세부 유형마다(문항이 처음 나온 차례, 유형이 비면 원본처럼 '기타') */
export function subTypeStats(items: TypeItem[]): SubTypeStat[] {
  const by = new Map<string, SubTypeStat>();
  for (const i of items) {
    if (!i.section || !gradedItem(i)) continue;
    const sub = (i.sub_type ?? "").trim() || "기타", k = `${i.section}|${sub}`;
    const g = by.get(k) ?? { section: i.section, sub_type: sub, n: 0, right: 0, rate: 0, mark: "" };
    g.n++; if (!wrongItem(i)) g.right++;
    by.set(k, g);
  }
  return [...by.values()].map((g) => ({ ...g, rate: Math.round((g.right / g.n) * 100), mark: g.right === g.n ? "강점" : g.right * 2 <= g.n ? "취약" : "" }));
}
/** 난이도 하나의 문항 수 · 틀린 수(원본 '난이도[상]: 5문제 중 2문제 오답') */
export function diffCount(items: TypeItem[], difficulty: string): { n: number; wrong: number } {
  const mine = items.filter((i) => i.difficulty === difficulty && gradedItem(i));
  return { n: mine.length, wrong: mine.filter(wrongItem).length };
}

// ---- 채점 1단계(원본 runAIGradeAndVerify 의 키워드 매칭) ----
/** 고유명사 바꾸기 묶음(같은 사람의 영어·한글 표기들). 기본값 = 원본 PN_MAP(차례도 같음 — 바꾸는 차례가 결과에 닿는다) */
export const DEFAULT_PROPER_NOUNS: string[][] = [
  ["tom", "톰"], ["jack", "잭"], ["patrick", "페트릭", "패트릭"], ["clinton", "클린턴"], ["mallet", "말레"], ["sophia", "소피아"], ["emma", "엠마"],
];
/** 원본 normalize: 소문자, 빈칸·문장 부호·따옴표·괄호 등을 뺀다 */
export const normText = (s: string): string => s.toLowerCase().replace(/[\s,.\-_'"!?;:()`\u2013\u2014\u2018\u2019\u201C\u201D]/g, "").trim();
/** 묶음 → [낱말, 바꿀 글자] 차례 목록(원본 Object.entries(PN_MAP) 과 같은 차례). 낱말은 normText 로 맞춘다(설정에서 대문자·빈칸이 들어와도) */
export function pnPairs(groups: string[][]): [string, string][] {
  const out: [string, string][] = [];
  groups.forEach((g, i) => { for (const w of g) { const k = normText(String(w)); if (k && !out.some(([x]) => x === k)) out.push([k, `__PN${i + 1}__`]); } });
  return out;
}
const DEFAULT_PAIRS = pnPairs(DEFAULT_PROPER_NOUNS);
const normPN = (s: string, pairs: [string, string][]): string => { let ns = normText(s); for (const [k, v] of pairs) ns = ns.split(k).join(v); return ns; };
/** 원본 expandBracket: "(지켜)보다" → ["(지켜)보다", "지켜보다", "보다"] */
export function expandBracket(raw: string): string[] {
  const variants = [raw];
  const withContent = raw.replace(/\(([^)]+)\)/g, "$1").replace(/\s+/g, " ").trim();
  const withoutContent = raw.replace(/\([^)]+\)/g, "").replace(/\s+/g, " ").trim();
  if (withContent !== raw && withContent) variants.push(withContent);
  if (withoutContent !== raw && withoutContent) variants.push(withoutContent);
  return variants;
}
export interface GradeIn { qtype: string; answer: string | null; student: string | null; max: number | null }
/** score: 점수(AI 로 넘기면 null) · correct: 맞음(정답 글자가 없어 AI 로 넘기면 null) · needAi: 2단계(AI) 대상 */
export interface GradeOut { score: number | null; correct: boolean | null; graded: boolean; needAi: boolean }
/** 문항 하나 1단계 채점. 객관형 = 쉼표로 나눈 답을 정렬해 모두 같아야 정답(부분 점수 없음).
 *  주관형 = 빈 답 0점 · 정답 후보(쉼표·괄호 펼침)가 학생 답 안에 들어 있으면 정답 · 아니면 고유명사 바꾼 뒤 한 번 더 · 그래도 아니면 AI.
 *  정답 글자가 없으면 곧바로 AI(모범답안으로 판단). 부분 문자열 비교라 짧은 정답이 긴 답 안에서 맞는 것도 원본 그대로(Q-04) */
export function gradeStep1(q: GradeIn, pairs: [string, string][] = DEFAULT_PAIRS): GradeOut {
  const maxQ = q.max || 0;
  const ans = q.student || "";
  const correct = String(q.answer || "").trim();
  if (q.qtype === "객관형") {
    const norm = (s: string) => String(s || "").split(",").map((a) => a.trim()).filter(Boolean).sort().join(",");
    const ok = norm(ans) !== "" && norm(ans) === norm(correct); // 답을 안 쓰면 늘 오답 — 정답을 아직 안 넣은 문항에서 빈 답끼리 같아 만점이 되던 것
    return { score: ok ? maxQ : 0, correct: ok, graded: true, needAi: false };
  }
  if (!ans.trim()) return { score: 0, correct: false, graded: true, needAi: false };
  if (!correct) return { score: null, correct: null, graded: false, needAi: true };
  const acc: string[] = [];
  correct.split(",").forEach((a) => { expandBracket(a.trim()).forEach((v) => { const nv = normText(v); if (nv) acc.push(nv); }); });
  const ns = normText(ans);
  let ok = acc.some((a) => a && ns.includes(a)) || acc.includes(ns);
  if (!ok) {
    const nsPN = normPN(ans, pairs);
    const accPN = correct.split(",").flatMap((a) => expandBracket(a.trim()).map((v) => normPN(v, pairs))).filter(Boolean);
    ok = accPN.some((a) => a && nsPN.includes(a)) || accPN.includes(nsPN);
  }
  return ok ? { score: maxQ, correct: true, graded: true, needAi: false } : { score: null, correct: false, graded: false, needAi: true };
}

// ---- 합계(원본 submitExam 의 만점 · runAIGradeAndVerify 의 집계) ----
export interface ScoreLine { section: string | null; difficulty: string | null; score: number | null; max: number | null }
export interface Sum { sections: Record<Section, { s: number; m: number }>; difficulties: Record<Diff, { s: number; m: number }>; total: number; max: number }
/** 영역 5·난이도 5 의 점수/만점과 총점·만점. 영역이 비면 Reading, 난이도가 비면 중(원본 기본값). 목록 밖 영역·난이도는 그 칸 합에서 빠지고 총점에는 든다 */
export function sumScores(lines: ScoreLine[]): Sum {
  const sections = Object.fromEntries(SECTIONS.map((k) => [k, { s: 0, m: 0 }])) as Sum["sections"];
  const difficulties = Object.fromEntries(DIFFS.map((k) => [k, { s: 0, m: 0 }])) as Sum["difficulties"];
  let total = 0, max = 0;
  for (const q of lines) {
    const s = q.score || 0, m = q.max || 0, sec = q.section || "Reading", diff = q.difficulty || "중";
    total += s; max += m;
    if (sec in sections) { sections[sec as Section].s += s; sections[sec as Section].m += m; }
    if (diff in difficulties) { difficulties[diff as Diff].s += s; difficulties[diff as Diff].m += m; }
  }
  return { sections, difficulties, total, max };
}

// ---- 백분위(원본 generateOverallComment · generateSectionComments) ----
/** 상위 %: 나보다 높은 점수 수 ÷ 0 보다 큰 점수 수 × 100 반올림 + 1(100 까지). 모집단이 비면 50. 숫자가 작을수록 우수 */
export function upperPct(all: (number | null)[], mine: number | null): number {
  const scores = all.map((v) => Number(v || 0)).filter((v) => !isNaN(v) && v > 0);
  const me = Number(mine || 0);
  return scores.length > 0 ? Math.min(100, pct0(scores.filter((s) => s > me).length, scores.length) + 1) : 50;
}
/** 성취 7단계 말(상위 % → 매우 우수 … 많이 부족) */
export function levelOf(pct: number): string {
  if (pct <= 10) return "매우 우수";
  if (pct <= 20) return "우수";
  if (pct <= 35) return "다소 우수";
  if (pct <= 55) return "일반 또는 평범";
  if (pct <= 70) return "다소 부족";
  if (pct <= 85) return "부족";
  return "많이 부족";
}
/** 원본 _pctLabel: '전체 최상위권' … '전체 최하위권' */
export function pctLabel(pct: number | string, prefix = "전체"): string {
  const p = parseFloat(String(pct));
  if (p <= 10) return `${prefix} 최상위권`;
  if (p <= 20) return `${prefix} 상위권`;
  if (p <= 35) return `${prefix} 중상위권`;
  if (p <= 55) return `${prefix} 중위권`;
  if (p <= 70) return `${prefix} 중하위권`;
  if (p <= 85) return `${prefix} 하위권`;
  return `${prefix} 최하위권`;
}

// ---- 학급(원본 getClassesForGrade · getSettingClassTotals · recommendClassByScore · computeClassAvg · getLowestClassAvg · recalculateStudentReportShifts) ----
/** 등록 학급 한 줄(지운 학급은 넣지 않는다). sort 가 작을수록 앞(같으면 id) */
export interface DiagClass { id?: number; grade: string; name: string; sort: number; is_below: boolean }
/** 학급 평균 설정 한 줄(영역 5 + total 직접 값, total null = 빈 칸) */
export interface ClassAvg { grade: string; class_name: string; listening: number | null; reading: number | null; writing: number | null; vocab: number | null; grammar: number | null; total: number | null }
/** 응시 기록 한 줄(그 시험지 기록 — 차례 = 원본 시트 행 차례(legacy_row), 그다음 새 응시 차례) */
export interface DiagRecord { grade: string | null; class_name: string | null; total: number | null; scores?: Partial<Record<Section, number | null>> }
export interface ClassCtx { classes: DiagClass[]; avgs: ClassAvg[]; records: DiagRecord[] }
/** 학급 평균 한 벌(값이 없는 칸은 빠짐 — 원본처럼) */
export type AvgSet = Partial<Record<"total" | Section, number>>;

/** 원본 normalizeGrade: '학년'·빈칸을 뺀다 */
export const normGrade = (g: unknown): string => (!g ? "" : String(g).replace(/학년/g, "").replace(/\s+/g, "").trim());
const byOrder = (a: DiagClass, b: DiagClass) => a.sort - b.sort || (a.id ?? 0) - (b.id ?? 0);
/** 그 학년 등록 학급(차례대로) */
export const classesForGrade = (ctx: ClassCtx, grade: string | null): DiagClass[] =>
  !grade ? [] : ctx.classes.filter((c) => normGrade(c.grade) === normGrade(grade)).sort(byOrder);
const settingOf = (ctx: ClassCtx, grade: string, cls: string): ClassAvg | undefined =>
  ctx.avgs.find((x) => normGrade(x.grade) === normGrade(grade) && String(x.class_name).trim() === String(cls).trim());
/** 미달반인가: 등록 학급이면 칸 값, 등록 목록에 없는 이름(기록의 글자)이면 원본 글자 규칙 */
export function isBelow(ctx: ClassCtx, grade: string, name: string): boolean {
  const c = classesForGrade(ctx, grade).find((x) => x.name === name);
  return c ? c.is_below : name.includes("미달");
}
const firstBelow = (ctx: ClassCtx, grade: string): string | null => classesForGrade(ctx, grade).find((c) => c.is_below)?.name ?? null;

/** 원본 getSettingClassTotals: 그 학년 등록 학급(미달 아님) 중 설정 Total > 0 인 학급(등록 차례) */
export function settingTotals(ctx: ClassCtx, grade: string | null): { cls: string; total: number }[] {
  if (!grade) return [];
  return classesForGrade(ctx, grade).filter((c) => !c.is_below).map((c) => {
    const s = settingOf(ctx, grade, c.name);
    const t = s && s.total != null ? Number(s.total) : NaN;
    return t > 0 ? { cls: c.name, total: t } : null;
  }).filter((x): x is { cls: string; total: number } => !!x);
}

/** 원본 recommendClassByScore: 총점 → 권장 학급. 새 길(설정 Total) → 없으면 옛 길(기록의 학급 평균, 설정 total 이 있으면 그 값). 70% 아래는 미달반 */
export function recommendClass(ctx: ClassCtx, totalScore: number | null, grade: string | null): string | null {
  if (totalScore == null || isNaN(totalScore)) return null;
  const g = grade ?? "";
  const cands = settingTotals(ctx, grade);
  if (cands.length) {
    let sBest: string | null = null, sBestDiff = Infinity, sMin = Infinity, sLowest: string | null = null;
    for (const { cls, total } of cands) {
      const diff = R9(Math.abs(totalScore - total));
      if (diff < sBestDiff) { sBestDiff = diff; sBest = cls; }
      if (total < sMin) { sMin = total; sLowest = cls; }
    }
    if (totalScore < sMin * 0.7) return firstBelow(ctx, g) || sLowest || sBest;
    return sBest;
  }
  const recs = ctx.records.filter((r) => {
    const rc = r.class_name || "";
    return normGrade(r.grade || "") === normGrade(g) && rc && !isBelow(ctx, g, rc);
  });
  if (!recs.length) return firstBelow(ctx, g);
  const classMap: Record<string, { sum: number; cnt: number }> = {}; // 원본처럼 보통 객체(같은 차례 규칙 — 숫자 이름 학급은 앞에)
  for (const r of recs) {
    const cls = r.class_name as string;
    if (!classMap[cls]) classMap[cls] = { sum: 0, cnt: 0 };
    classMap[cls].sum += Number(r.total || 0);
    classMap[cls].cnt++;
  }
  let bestClass: string | null = null, bestDiff = Infinity, minAvg = Infinity, lowestClass: string | null = null;
  for (const [cls, data] of Object.entries(classMap)) {
    let avg = data.sum / data.cnt;
    const s = settingOf(ctx, g, cls);
    if (s && s.total != null) avg = Number(s.total || 0);
    const diff = R9(Math.abs(totalScore - avg));
    if (diff < bestDiff) { bestDiff = diff; bestClass = cls; }
    if (avg < minAvg) { minAvg = avg; lowestClass = cls; }
  }
  if (minAvg < Infinity && totalScore < minAvg * 0.7) return firstBelow(ctx, g) || lowestClass || bestClass;
  return bestClass;
}

/** 성적표 한 줄 평의 앞 문장: 점수가 평균과 비슷한가(차가 만점의 5% 보다 작음) · 높은가 · 낮은가. 딱 5% 는 비슷이 아니다 */
export const vsAvg = (score: number, avg: number, max: number): "same" | "up" | "down" => {
  const gap = R9(score - avg);
  return Math.abs(gap) < R9(max * 0.05) ? "same" : gap > 0 ? "up" : "down";
};

export const AVG_KEY: Record<Section, "grammar" | "writing" | "reading" | "listening" | "vocab"> = { Grammar: "grammar", Writing: "writing", Reading: "reading", Listening: "listening", Vocabulary: "vocab" };
/** 원본 computeClassAvg: 학급 평균(설정 줄이 있으면 설정 값 전부, 없으면 그 학급 기록의 평균 — 총점은 0 보다 큰 것만, 영역은 0 이상) */
export function classAvg(ctx: ClassCtx, className: string | null, grade: string | null): AvgSet | null {
  if (!className || !grade) return null;
  const s = settingOf(ctx, grade, className);
  if (s) {
    const out: AvgSet = { total: Number(s.total || 0) };
    for (const k of SECTIONS) out[k] = Number(s[AVG_KEY[k]] || 0);
    return out;
  }
  const recs = ctx.records.filter((r) => normGrade(r.grade || "") === normGrade(grade) && (r.class_name || "") === className);
  if (!recs.length) return null;
  const avg: AvgSet = {};
  const totals = recs.map((r) => Number(r.total || 0)).filter((v) => !isNaN(v) && v > 0);
  if (totals.length) avg.total = totals.reduce((a, v) => a + v, 0) / totals.length;
  for (const k of SECTIONS) {
    const vals = recs.map((r) => Number(r.scores?.[k] || 0)).filter((v) => !isNaN(v) && v >= 0);
    if (vals.length) avg[k] = vals.reduce((a, v) => a + v, 0) / vals.length;
  }
  return avg;
}

/** 원본 getLowestClassAvg: 성적표 [최저학급] — 새 길이면 설정 Total 최저 등록 학급(같으면 앞), 아니면 기록의 실제 총점 평균 최저 학급(미달 빼고) */
export function lowestClassAvg(ctx: ClassCtx, grade: string | null): AvgSet | null {
  const cls = lowestClassName(ctx, grade);
  return cls ? classAvg(ctx, cls, grade) : null;
}
/** 위 최저학급 고르기에서 학급 이름만(AI 코멘트 자료가 '최저학급(이름)'을 쓴다) */
export function lowestClassName(ctx: ClassCtx, grade: string | null): string | null {
  const cands = settingTotals(ctx, grade);
  if (cands.length) return cands.reduce((a, b) => (b.total < a.total ? b : a)).cls;
  const g = grade ?? "";
  const recs = ctx.records.filter((r) => {
    const rc = r.class_name || "";
    return normGrade(r.grade || "") === normGrade(g) && rc && !isBelow(ctx, g, rc);
  });
  if (!recs.length) return null;
  const classMap: Record<string, { sum: number; cnt: number }> = {};
  for (const r of recs) {
    const cls = r.class_name || "";
    if (!classMap[cls]) classMap[cls] = { sum: 0, cnt: 0 };
    classMap[cls].sum += Number(r.total || 0) || 0;
    classMap[cls].cnt++;
  }
  let lowestCls: string | null = null, low = Infinity;
  for (const [cls, data] of Object.entries(classMap)) { const avg = data.sum / data.cnt; if (avg < low) { low = avg; lowestCls = cls; } }
  return lowestCls;
}

export type Shifts = Record<"listening" | "vocab" | "reading" | "grammar" | "writing" | "total", number>;
/** 원본 getRealClassAvgMap: 등록 학급마다 기록의 실제 평균(기록이 없으면 0) */
function realClassAvg(ctx: ClassCtx, grade: string): Map<string, Shifts> {
  const out = new Map<string, Shifts>();
  for (const c of classesForGrade(ctx, grade)) {
    const rs = ctx.records.filter((r) => normGrade(r.grade || "") === normGrade(grade) && String(r.class_name || "").trim() === c.name.trim());
    const n = rs.length, av = (f: (r: DiagRecord) => number | null | undefined) => (n ? rs.reduce((a, r) => a + (Number(f(r)) || 0), 0) / n : 0);
    out.set(c.name, { listening: av((r) => r.scores?.Listening), vocab: av((r) => r.scores?.Vocabulary), reading: av((r) => r.scores?.Reading),
      grammar: av((r) => r.scores?.Grammar), writing: av((r) => r.scores?.Writing), total: av((r) => r.total) });
  }
  return out;
}
/** 원본 loadStudentReport 의 averages · recalculateStudentReportShifts 의 originalAverages: 그 시험지 기록 전체 평균(총점이 있는 기록 수로 나눔, 빈 칸은 0) */
export function allAvg(ctx: ClassCtx): Shifts {
  const valid = ctx.records.filter((r) => r.total != null);
  const cnt = valid.length || 1;
  const avgOf = (f: (r: DiagRecord) => number | null | undefined) => valid.reduce((a, r) => a + Number(f(r) || 0), 0) / cnt;
  return { grammar: avgOf((r) => r.scores?.Grammar), writing: avgOf((r) => r.scores?.Writing), reading: avgOf((r) => r.scores?.Reading),
    listening: avgOf((r) => r.scores?.Listening), vocab: avgOf((r) => r.scores?.Vocabulary), total: avgOf((r) => r.total) };
}
/** 원본 generateOverallComment 의 권장학급 안 총점 백분위(8434~8446): 같은 학년·같은 학급 기록의 0 보다 큰 총점에 편차(shift)를 더한 뒤
 *  나보다 높은 수 ÷ 그 수 × 100 반올림 + 1(100 까지). 기록이 없으면 null(원본은 이 줄을 빼고 씀) */
export function classUpperPct(ctx: ClassCtx, grade: string, cls: string, mine: number | null, shift: number): number | null {
  const scores = ctx.records.filter((r) => normGrade(r.grade || "") === normGrade(grade) && String(r.class_name || "").trim() === String(cls).trim())
    .map((r) => Number(r.total || 0)).filter((v) => !isNaN(v) && v > 0).map((v) => v + shift);
  const me = Number(mine || 0);
  return scores.length ? Math.min(100, pct0(scores.filter((v) => v > me).length, scores.length) + 1) : null;
}
/** 원본 recalculateStudentReportShifts: 성적표 학급 평균 편차 = 설정 값 − 그 학급 실제 평균(등록 학급이 아니면 전체 평균). chosen = 화면에서 고른 학급(없으면 학생 등록학급) */
export function shifts(ctx: ClassCtx, rec: { grade: string | null; class_name: string | null }, chosen = ""): Shifts {
  const out: Shifts = { listening: 0, vocab: 0, reading: 0, grammar: 0, writing: 0, total: 0 };
  const cls = chosen || rec.class_name || "", grade = rec.grade || "";
  const all = allAvg(ctx);
  if (!cls || !grade) return out;
  const s = settingOf(ctx, grade, cls);
  if (!s) return out;
  const real = realClassAvg(ctx, grade).get(cls) ?? null;
  for (const k of ["total", "grammar", "writing", "reading", "listening", "vocab"] as const) {
    out[k] = Number(s[k] || 0) - (real ? Number(real[k]) : Number(all[k] || 0));
  }
  return out;
}
