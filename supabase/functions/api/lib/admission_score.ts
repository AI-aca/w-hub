// 영재학교·과학고 입시 — 생기부 400점 30항목 채점(단계 A·B·C·전체)·내신 관문·점수 구간. 순수 계산(DB·AI 없음).
// 엔진은 하나(D-1, 56번 2-4): 생기부분석 서버 함수 api(배포본 v33)의 scoreByStage·gateByStage·bandFor 를 W-HUB 타입으로 옮기고,
// 옛 과학고(옛 과학고 저장소 eb11e38 backend_logic.js)의 calculateRecordScore 는 단계 '전체'(ALL)로 같은 값이 나오게 했다.
// 원본 함수는 tests/server/wadmission/ 에 손대지 않고 떼어 두었고 tests/server/admission_calc_test.ts 가 무작위 자료로 비교한다(차이 0).
// 대조표: 52_6단계_입시과학고_원본대조표.md 5-2·5-3·5-4. 일부러 다른 곳은 아래 '일부러 다름' 주석과 52번 5-6.

import { withoutLater } from "./admission_termtag.ts";

export type Stage = "A" | "B" | "C" | "ALL";
export type Cutoff = { min: number; label: string };
export type Scoring = { target: number; cutoffs: Cutoff[] };
export type Item = {
  no: number; area: 1 | 2 | 3; title: string; kind: "add" | "penalty"; max: number; current: number; remaining: number;
  status: "done" | "improvable" | "locked" | "penalized" | "pending" | "safe"; unconfirmed?: string[]; note: string;
};
export type StageScore = {
  stage: Stage; stageLabel: string; items: Item[]; areaCurrent: number[]; areaMax: number[]; currentTotal: number; bestCaseTotal: number;
  targetScore: number; gapToTarget: number; reachableTarget: boolean; currentBand: string; bestCaseBand: string;
  priorities: { no: number; title: string; remaining: number; current: number; max: number }[];
  penaltiesAtRisk: { no: number; title: string; current: number; max: number; unconfirmed: string[] }[];
};
type Obj = Record<string, unknown>;

/** 점수 구간 처음 값(생기부분석 설정값 310·290·270·250, 목표 310 — 추천안 ①, 원장님 확인은 쓰기 전). 설정에서 바꾼다(normalizeScoring) */
export const CUTOFFS: Cutoff[] = [
  { min: 310, label: "지원 매우 안정적(적극 권장)" }, { min: 290, label: "지원 다소 안정적(권장)" },
  { min: 270, label: "지원 다소 불안정(소극 권장)" }, { min: 250, label: "지원 불안정(비권장)" },
  { min: -Infinity, label: "서류 탈락 유력(지원 불가)" },
];
export const DEFAULT_SCORING: Scoring = { target: 310, cutoffs: CUTOFFS };
/** 옛 과학고 채점 결과(P-3)를 그때 문구로 보일 때 쓰는 구간(원본 evaluateStudentRecord 의 305·280·255·220, 코드에 고정) */
export const SCI_CUTOFFS: Cutoff[] = [
  { min: 305, label: "지원 매우 안정적(적극 권장)" }, { min: 280, label: "지원 다소 안정적(권장)" },
  { min: 255, label: "지원 다소 불안정(소극 권장)" }, { min: 220, label: "지원 불안정(비권장)" },
  { min: -Infinity, label: "서류 탈락 유력(지원 불가)" },
];

export const STAGES: Record<Stage, { label: string; terms: string[]; years: string[] | null }> = {
  A: { label: "1학년 2학기까지 완료", terms: ["1-1", "1-2"], years: ["1"] },
  B: { label: "2학년 1학기까지 완료", terms: ["1-1", "1-2", "2-1"], years: ["1"] },
  C: { label: "2학년 2학기까지 완료", terms: ["1-1", "1-2", "2-1", "2-2"], years: ["1", "2"] },
  // W-HUB 추가: 옛 과학고처럼 생기부 전체를 한 번에(학기·학년 거르기 없음, 남은 학기 없음 → 남은 점수 0)
  ALL: { label: "전 학기", terms: ["1-1", "1-2", "2-1", "2-2", "3-1"], years: null },
};
const SETEUK_TERMS = ["1-1", "1-2", "2-1", "2-2"], ALL_YEARS = ["1", "2"];
const GRADE_TERMS_MATH_SCI = ["2-1", "2-2", "3-1"], GRADE_TERMS_DROPS = ["1-2", "2-1", "2-2", "3-1"];
const ALL_TERM_NAMES = ["1-1", "1-2", "2-1", "2-2", "3-1"];
export const AREA_MAX = [210, 75, 115];

const dedupe = (a: unknown): unknown[] => [...new Set(Array.isArray(a) ? a : [])];
const cnt = (a: unknown): number => dedupe(a).length;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const obj = (v: unknown): Obj => (v && typeof v === "object" ? v as Obj : {});

/** 학기 표기가 단계 밖이면 뺀다. 표기가 없으면 남긴다(원본 keepByTerm) */
function keepByTerm(arr: unknown, allowed: string[]): unknown[] {
  return dedupe(arr).filter((s) => {
    const mentioned = ALL_TERM_NAMES.filter((t) => String(s).includes(t));
    return mentioned.length === 0 ? true : mentioned.some((t) => allowed.includes(t));
  });
}
/** 학기·학년 열쇠 거르기. keys 가 null(전체)이면 모든 열쇠 */
function pickKeys(o: unknown, keys: string[] | null): Obj {
  const src = (o || {}) as Obj, out: Obj = {}; // 원본처럼 글자 칸이면 글자 위치(0,1,…)가 열쇠가 된다
  for (const k of Object.keys(src)) if (keys === null || keys.includes(k)) out[k] = src[k];
  return out;
}
/** 성취도 감점: 하나당 B 15 · C 20 · D/E 25 (글자 포함 여부, 원본 그대로) */
function gradePenalty(grades: unknown[]): number {
  let p = 0;
  for (const g of grades) {
    const s = String(g);
    if (s.includes("B")) p += 15; else if (s.includes("C")) p += 20; else if (s.includes("D") || s.includes("E")) p += 25;
  }
  return p;
}
/** 하락 단위: '누락' 글자는 빼고 첫 B~E 글자로 B1 C2 D3 E4 */
function dropUnits(arr: unknown[]): number {
  let total = 0;
  for (const s of dedupe(arr)) {
    if (String(s).includes("누락")) continue;
    const m = String(s).match(/[BCDE]/);
    if (m) total += ({ B: 1, C: 2, D: 3, E: 4 } as Record<string, number>)[m[0]];
  }
  return total;
}

/** 점수 → 구간 문구(원본 bandFor). 맞는 구간이 없으면 마지막 구간(일부러 다름: 원본은 오류) */
export function bandFor(score: number, cutoffs: Cutoff[] = CUTOFFS): string {
  return (cutoffs.find((c) => score >= c.min) ?? cutoffs[cutoffs.length - 1]).label;
}

/** 설정 값(core.settings) → 채점 설정. 목표 0~400, 구간은 점수 높은 순·문구 1~40자·마지막은 '나머지 전부'(최저 −1000 이하는 −∞).
 *  모양이 틀리면 처음 값(DEFAULT_SCORING). 이미 만든 진단은 바뀌지 않는다(진단마다 scores_json 에 그때 값이 남음) */
export function normalizeScoring(raw: unknown): Scoring {
  const r = obj(raw), target = Number(r.target);
  const list = Array.isArray(r.cutoffs) ? r.cutoffs.map((c) => ({ min: Number(obj(c).min), label: String(obj(c).label ?? "").trim() })) : [];
  const bad = !Number.isFinite(target) || target < 0 || target > 400 || list.length < 2 || list.length > 10
    || list.some((c, i) => !Number.isFinite(c.min) || !c.label || c.label.length > 40 || (i > 0 && c.min >= list[i - 1].min));
  if (bad) return DEFAULT_SCORING;
  const lastIsRest = list[list.length - 1].min <= -1000;
  const cutoffs = list.map((c, i) => (i === list.length - 1 && lastIsRest ? { ...c, min: -Infinity } : c));
  if (!lastIsRest) cutoffs.push({ min: -Infinity, label: CUTOFFS[CUTOFFS.length - 1].label });
  return { target, cutoffs };
}

/** 단계 채점 결과 → 옛 과학고 calculateRecordScore 모양(옛 과학고 점수 근거 화면용, P-3). 항목 1~12 = 영역1, 13~18 = 영역2, 19~30 = 영역3 */
export function toSciShape(r: StageScore): { totalScore: number; scores: Record<string, number>; area1: number; area2: number; area3: number } {
  const scores: Record<string, number> = {};
  for (const it of r.items) {
    const [a, k] = it.no <= 12 ? [1, it.no] : it.no <= 18 ? [2, it.no - 12] : [3, it.no - 18];
    scores[`area${a}_item${k}`] = it.current;
  }
  return { totalScore: r.currentTotal, scores, area1: r.areaCurrent[0], area2: r.areaCurrent[1], area3: r.areaCurrent[2] };
}

/** 뽑은 근거에서 반영 학기 밖의 것을 뺀다 — 아래 scoreByStage 가 점수를 셀 때 빼는 것과 같은 규칙(성적·하락 = 글 속 학기, 세특·추천 = 학기 열쇠, 행특·태도·교우 = 학년 열쇠).
 *  점수 근거 화면이 쓴다: 셈에 들지 않은 기록이 근거처럼 보이지 않게(입시 걷기 12-25 — '1-2까지' 40/40점 옆에 '2-1 수학 B'). 전체(ALL)는 그대로 */
export function withinStage(d0: unknown, stage: Stage): unknown {
  const st = STAGES[stage];
  if (stage === "ALL" || !st || !d0 || typeof d0 !== "object") return d0;
  const d = { ...obj(withoutLater(d0, st)) }, terms = st.terms, dr = obj(d.gradeDropsExtracted);
  for (const k of ["mathGrades", "sciGrades"]) if (Array.isArray(d[k])) d[k] = keepByTerm(d[k], terms);
  if (d.gradeDropsExtracted) d.gradeDropsExtracted = Object.fromEntries(Object.entries(dr).map(([k, v]) => [k, Array.isArray(v) ? keepByTerm(v, terms) : v]));
  for (const k of ["mathSeteukExtracted", "sciSeteukExtracted", "mathRecommendExtracted", "sciRecommendExtracted", "infoRecommendExtracted"]) if (d[k]) d[k] = pickKeys(d[k], terms);
  for (const k of ["mathSciBehaviorExtracted", "studyAttitudeExtracted", "peerRelationsExtracted"]) if (d[k]) d[k] = pickKeys(d[k], st.years);
  return d;
}

/** 단계별 30항목 채점(원본 scoreByStage). d = AI 가 뽑은 근거(extracted_json) */
export function scoreByStage(d0: unknown, stage: Stage, opts: Partial<Scoring> = {}): StageScore {
  const TARGET = opts.target ?? DEFAULT_SCORING.target, CUT = opts.cutoffs ?? CUTOFFS, st = STAGES[stage];
  if (!st) throw new Error("알 수 없는 단계: " + stage);
  const d = obj(withoutLater(d0, st)), terms = st.terms, years = st.years, all = stage === "ALL";
  const remTerms = all ? 0 : SETEUK_TERMS.filter((t) => !terms.includes(t)).length;
  const remYears = all ? 0 : ALL_YEARS.filter((y) => !(years ?? []).includes(y)).length;
  const items: Item[] = [];
  const add = (no: number, area: 1 | 2 | 3, title: string, max: number, current: number, cap = all ? 0 : Infinity, note = "") => {
    current = Math.min(current, max);
    const remaining = Math.max(0, Math.min(max - current, cap));
    items.push({ no, area, title, kind: "add", max, current, remaining, status: current >= max ? "done" : remaining > 0 ? "improvable" : "locked", note });
  };
  const penalty = (no: number, area: 1 | 2 | 3, title: string, max: number, current: number, unconfirmed: string[] = [], note = "") => {
    items.push({ no, area, title, kind: "penalty", max, current, remaining: 0, status: current < max ? "penalized" : unconfirmed.length ? "pending" : "safe", unconfirmed, note });
  };
  // 전체(ALL)는 옛 과학고처럼 모든 학기 성적을 센다(1-1·1-2 포함)
  const gUsed = all ? ALL_TERM_NAMES : GRADE_TERMS_MATH_SCI.filter((t) => terms.includes(t)), gUnc = GRADE_TERMS_MATH_SCI.filter((t) => !terms.includes(t));
  penalty(1, 1, "수학 성취도", 40, Math.max(0, 40 - gradePenalty(keepByTerm(d.mathGrades, gUsed))), gUnc);
  penalty(2, 1, "과학 성취도", 40, Math.max(0, 40 - gradePenalty(keepByTerm(d.sciGrades, gUsed))), gUnc);
  const dUsed = all ? ALL_TERM_NAMES : GRADE_TERMS_DROPS.filter((t) => terms.includes(t)), dUnc = GRADE_TERMS_DROPS.filter((t) => !terms.includes(t));
  const drops = obj(d.gradeDropsExtracted);
  const dKE = dropUnits(keepByTerm(drops.korEng, dUsed)), dSHI = dropUnits(keepByTerm(drops.socHisInfo, dUsed)), dMT = dropUnits(keepByTerm(drops.moralTech, dUsed));
  penalty(3, 1, "주요과목 등급 유지도", 25, Math.max(0, 25 - dKE * 10 - dSHI * 5 - dMT * 3), dUnc);
  const noSubject = (a: unknown) => dedupe(a).filter((x) => !String(x).includes("교과")); // 교과상 제외(원본은 문자열 includes)
  add(4, 1, "수/과학 관련 동아리", 10, cnt(d.mathSciClubsExtracted) * 2);
  add(5, 1, "학기당 수상 실적(교과상 제외)", 10, cnt(noSubject(d.totalAwardsExtracted)) * 2);
  add(6, 1, "수/과학 관련 수상", 10, cnt(noSubject(d.mathSciAwardsExtracted)) * 4);
  add(7, 1, "수학 탐구 주제 명기", 10, cnt(d.mathResearchExtracted) * 2);
  add(8, 1, "과학 탐구 주제 명기", 10, cnt(d.sciResearchExtracted) * 2);
  add(9, 1, "수/과학 독서활동", 10, cnt(d.mathSciBooksExtracted) * 2);
  const perKey = (o: unknown, keys: string[] | null, f: (v: Obj) => number) => {
    let s = 0;
    const p = pickKeys(o, keys);
    for (const k of Object.keys(p)) s += f(obj(p[k]));
    return s;
  };
  const seteuk = (o: unknown) => perKey(o, all ? null : terms, (v) => clamp(cnt(v.deepArr) * 2 + cnt(v.basicArr) - cnt(v.negativeArr), 0, 4));
  const yearly = (o: unknown, a: string, b: string, top: number) =>
    perKey(o, years, (v) => { const p = cnt(v[a]), n = cnt(v[b]); return Math.min(top, p === 0 && n === 0 ? 1 : p * 5 + n * 3); });
  const recommend = (o: unknown) => perKey(o, all ? null : terms, (v) => Math.min(4, (cnt(v.topRecArr) > 0 ? 3 : 0) + (cnt(v.goodRecArr) > 0 ? 2 : 0)));
  const termCap = all ? 0 : remTerms * 4;
  add(10, 1, "수학 세특 교과우수성", 15, seteuk(d.mathSeteukExtracted), termCap);
  add(11, 1, "과학 세특 교과우수성", 15, seteuk(d.sciSeteukExtracted), termCap);
  add(12, 1, "행특 수/과학 영재성", 15, yearly(d.mathSciBehaviorExtracted, "giftedArr", "excellentArr", 8), remYears * 8);
  add(13, 2, "진로희망 일치성", 5, cnt(d.careerGoalsExtracted) * 3);
  add(14, 2, "진로활동 수/과학 연계", 15, cnt(d.interestMentionsExtracted));
  add(15, 2, "수학 교사 추천 등급", 15, recommend(d.mathRecommendExtracted), termCap);
  add(16, 2, "과학 교사 추천 등급", 15, recommend(d.sciRecommendExtracted), termCap);
  add(17, 2, "정보/기타 교사 추천", 15, recommend(d.infoRecommendExtracted), termCap);
  add(18, 2, "탐구태도 우수성", 10, yearly(d.studyAttitudeExtracted, "proactiveArr", "sincereArr", 5), remYears * 5);
  add(19, 3, "협업/공동체 활동", 10, cnt(d.groupProjectsExtracted) * 2);
  add(20, 3, "의사소통/토론", 10, cnt(d.logicDebatesExtracted) * 2);
  add(21, 3, "나눔/배려/봉사", 10, cnt(d.helpSharingExtracted) * 2);
  add(22, 3, "리더십 역량", 10, cnt(d.leadershipExtracted) * 2);
  add(23, 3, "규칙 준수/성실성", 10, cnt(d.ruleComplianceExtracted) * 2);
  const att = obj(d.attendanceExtracted), n0 = (v: unknown) => Number(v || 0);
  const attPenalty = n0(att.unexcusedAbsences) * 10 + n0(att.unexcusedLates) * 5 + n0(att.unexcusedEarlyLeaves) * 3 + n0(att.otherAbsences) * 2;
  penalty(24, 3, "출결 상태 성실성", 20, Math.max(0, 20 - attPenalty), ["3학년 출결"]);
  add(25, 3, "인문/일반 독서활동", 10, cnt(d.generalBooksExtracted));
  const volOf = (h: unknown) => ((h as number) >= 30 ? 5 : (h as number) >= 20 ? 3 : 1);
  let vol = 0, volMore = remYears * 5;
  // 해마다 더함(원장님 2027-01-03): 학년별 칸이 있는 새 진단은 학년마다 한 번씩. 없는 진단(그 전에 저장 · 옮겨 온 것)은 원본 셈 그대로(같은 시간 수를 하나로) — 저장된 총점과 어긋나지 않게
  const volYears = d.volunteerHoursByYear;
  for (const h of volYears && typeof volYears === "object" ? Object.values(volYears) : dedupe(d.volunteerHoursExtracted)) vol += volOf(h);
  // 남은 점수: 남은 학년의 봉사가 이미 셈에 있으면(2-1까지만 쓰인 생기부의 2학년) 한 학년 만점 5점에서 그만큼 뺀다. 학년 없는 목록은 뽑은 차례를 학년으로 본다
  if (remYears && volYears && typeof volYears === "object") for (const [k, h] of Object.entries(volYears)) if (!(years ?? []).includes(Array.isArray(volYears) ? String(Number(k) + 1) : k)) volMore -= volOf(h);
  add(26, 3, "봉사활동 시간 충족도", 10, vol, volMore);
  add(27, 3, "예체능 활동 참여도", 5, cnt(d.artsSportsExtracted) * 2);
  add(28, 3, "학생회/임원 활동", 10, cnt(d.leadershipRolesExtracted) * 2);
  add(29, 3, "교우관계 및 사회성", 10, perKey(d.peerRelationsExtracted, years, (v) => (cnt(v.altruisticArr) > 0 ? 5 : cnt(v.friendlyArr) > 0 ? 3 : 2)), remYears * 5);
  const neg = obj(d.negativeCharacterExtracted);
  const negScore = -Math.min(35, cnt(neg.fatalArr) * 30 + cnt(neg.highArr) * 7 + cnt(neg.midArr) * 5 + cnt(neg.lowArr) * 3);
  items.push({ no: 30, area: 3, title: "부정적 평가 감점", kind: "penalty", max: 0, current: negScore, remaining: 0, status: negScore < 0 ? "penalized" : "safe", unconfirmed: [], note: "" });

  const sum = (arr: Item[], f: (i: Item) => number) => arr.reduce((a, x) => a + f(x), 0);
  const areaCurrent = [1, 2, 3].map((a) => sum(items.filter((i) => i.area === a), (i) => i.current));
  const currentTotal = sum(items, (i) => i.current), bestCaseTotal = currentTotal + sum(items, (i) => i.remaining);
  return {
    stage, stageLabel: st.label, items, areaCurrent, areaMax: AREA_MAX.slice(), currentTotal, bestCaseTotal, targetScore: TARGET,
    gapToTarget: Math.max(0, TARGET - currentTotal), reachableTarget: bestCaseTotal >= TARGET,
    currentBand: bandFor(currentTotal, CUT), bestCaseBand: bandFor(bestCaseTotal, CUT),
    priorities: items.filter((i) => i.remaining > 0).sort((a, b) => b.remaining - a.remaining)
      .map((i) => ({ no: i.no, title: i.title, remaining: i.remaining, current: i.current, max: i.max })),
    penaltiesAtRisk: items.filter((i) => i.kind === "penalty" && (i.status === "pending" || i.status === "penalized"))
      .map((i) => ({ no: i.no, title: i.title, current: i.current, max: i.max, unconfirmed: i.unconfirmed ?? [] })),
  };
}

/** 옛 과학고 '성적 누락' 표시(🚨, 원본 evaluateStudentRecord): 수학·과학 성적 글자에 2-1·2-2·3-1 중 하나라도 없으면 참 */
export function missingGradeTerms(d0: unknown): boolean {
  const d = obj(d0), txt = (a: unknown) => [...new Set(Array.isArray(a) ? a : [])].join(" ");
  const m = txt(d.mathGrades), s = txt(d.sciGrades);
  return ["2-1", "2-2", "3-1"].some((t) => !m.includes(t) || !s.includes(t));
}

/** 새 진단(engine 'record')에서 성적이 빠진 학기: 고른 반영 학기 안의 2-1·2-2·3-1 가운데 수학 · 과학 성취도가 없는 학기(그 학기는 감점이 없어 만점으로 셈).
 *  1학년은 성적을 내지 않는 학기가 있어 보지 않는다. 옛 과학고 원본(backend_logic.js 641~646줄)처럼 수학·과학 가운데 하나만 없어도 알린다: 둘 다 없으면 "2-1", 하나만 없으면 "2-1 과학"(원장님 12-28) */
export function missingTermsOf(d0: unknown, stage: Stage): string[] {
  const d = obj(d0), list = (a: unknown) => (Array.isArray(a) ? a : []);
  if (![d.mathGrades, d.sciGrades, d.allGrades].some(Array.isArray)) return []; // 뽑은 성적 자료가 없는 진단(옮겨 온 것 등)은 알 수 없음 — 알리지 않는다
  const rows = list(d.allGrades).map(obj).filter((g) => /[A-E]/i.test(String(g.grade ?? "")));
  const has = (t: string, own: unknown, re: RegExp) => list(own).some((x) => String(x).includes(t)) || rows.some((g) => String(g.term ?? "").trim() === t && re.test(String(g.subject ?? "")));
  return GRADE_TERMS_MATH_SCI.filter((t) => STAGES[stage]?.terms.includes(t)).flatMap((t) => {
    const m = has(t, d.mathGrades, /수학/), s = has(t, d.sciGrades, /과학|물리|화학|생명|지구/);
    return m && s ? [] : [m ? `${t} 과학` : s ? `${t} 수학` : t];
  });
}

// ---- 내신(성취도) 관문 (원본 gateByStage) ----
const EXCLUDE = /음악|미술|체육|스포츠|예술|생활|중국어|일본어|독일어|프랑스어|스페인어|러시아어|아랍어|베트남어|한문/;
const MATHSCI = /수학|과학|물리|화학|생명|지구/;
const LEVEL: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4 };
export type GateStatus = "pass" | "warn" | "fail";
export type Gate = {
  status: GateStatus; counted: number; bCount: number; cCount: number; mathSciB: string[]; belowA: string[]; reasons: string[];
  remainingTerms: string[]; mustKeepAllA: boolean; message: string;
};
export function gateMessage(status: GateStatus): string {
  return status === "fail"
    ? "내신 관리가 최우선 과제입니다. 현재 내신 기준으로는 서류 평가에서 불리한 상태입니다. 남은 학기 전 과목 A 유지가 필수입니다. 특히 수학·과학은 B 1개도 발생하지 않도록 즉각적이고 철저하게 관리하십시오."
    : status === "warn"
    ? "내신 관리에 각별한 주의가 필요합니다. 남은 학기 전 과목 A 유지가 필수이며, 수학·과학은 B 1개도 허용되지 않습니다."
    : "현재 내신 기준은 안정적입니다. 남은 학기도 전 과목 A를 유지하십시오.";
}
/** 반영할 성적이 한 과목도 없는 관문 — 셈(gateByStage)은 원본처럼 '통과'지만 화면 · 조언에는 통과라 하지 않는다(원본과 일부러 다름, 대조표 52 의 12-3) */
export const GATE_BLANK_MSG = "반영할 과목 성취도를 찾지 못해 내신으로 지원할 수 있는지 판단하지 않았습니다. 생기부에 성적이 있는지 확인해 주세요.";
export const gateBlank = (g: unknown): boolean => obj(g).counted === 0;
/** 위기: 수학·과학 B 이하 1개 이상, B 3개 이상, C 이하 1개 이상 · 주의: B 정확히 2개 · 그 밖은 통과. 예체능·제2외국어·한문 제외 */
export function gateByStage(d0: unknown, stage: Stage): Gate {
  const terms = STAGES[stage].terms, d = obj(d0);
  const list = (Array.isArray(d.allGrades) ? d.allGrades : []).map((g0) => {
    const g = obj(g0);
    return { term: String(g.term || "").trim(), subject: String(g.subject || "").trim(), grade: (String(g.grade || "").toUpperCase().match(/[A-E]/) || [""])[0] };
  }).filter((g) => g.grade && g.subject && terms.includes(g.term) && !EXCLUDE.test(g.subject));
  const below = list.filter((g) => LEVEL[g.grade] >= 1), mathSciB = below.filter((g) => MATHSCI.test(g.subject));
  const bList = below.filter((g) => g.grade === "B"), cList = below.filter((g) => LEVEL[g.grade] >= 2);
  const fmt = (g: { term: string; subject: string; grade: string }) => `${g.term} ${g.subject} ${g.grade}`;
  const reasons: string[] = [];
  if (mathSciB.length) reasons.push(`수학·과학 B 이하 ${mathSciB.length}개 (${mathSciB.map(fmt).join(", ")})`);
  if (bList.length >= 3) reasons.push(`B ${bList.length}개 (3개 이상)`);
  if (cList.length >= 1) reasons.push(`C 이하 ${cList.length}개 (${cList.map(fmt).join(", ")})`);
  const remainingTerms = SETEUK_TERMS.filter((t) => !terms.includes(t)).concat(stage === "ALL" ? [] : ["3-1"]);
  const status: GateStatus = reasons.length ? "fail" : bList.length === 2 ? "warn" : "pass";
  return { status, counted: list.length, bCount: bList.length, cCount: cList.length, mathSciB: mathSciB.map(fmt), belowA: below.map(fmt), reasons,
    remainingTerms, mustKeepAllA: status !== "fail", message: gateMessage(status) };
}
