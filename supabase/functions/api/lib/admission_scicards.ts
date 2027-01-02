// 영재학교·과학고 입시 — 옛 과학고 채점 결과의 '점수 근거' 화면(52번 결정 P-3). 순수 계산(DB 없음).
//   원본(옛 과학고 저장소 eb11e38): generateScoreCardsData(backend_logic.js L1108~L1243) · openScoreDetailsModal 의 보고서 다듬기(script.js L3779~L3795)
//   · renderScoreBasisCards 의 역할별 근거 문장 거르기(script.js L3836~L3842)를 W-HUB 로 옮긴 것.
//   원본 줄은 tests/server/wadmission/sci_more_original.js 에 손대지 않고 떼어 두었고 tests/server/admission_scibasis_test.ts 가 무작위 자료로 비교한다(차이 0 — 성적 없는 학기를 이르는 말만 일부러 다름, admission_pub.ts NO_TERM).
//   점수는 저장된 숫자가 아니라 근거 JSON 에 계산을 다시 돌려 만든다(원본과 같음 — 6-2 계산 모듈 scoreByStage 단계 '전체' = calculateRecordScore).
//   역할: 관리 권한 = 원본 '관리자'(점수/배점·탐색 범위·설명·소계), 그 밖(열람·입력) = 원본 '교사'(근거 문장만). 거르기는 서버가 한다(원본은 화면이 숨김 — 52번 4-10).
import { AREA_MAX, GATE_BLANK_MSG, gateBlank, scoreByStage, type Stage, STAGES, toSciShape, withinStage } from "./admission_score.ts";
import { unknownTerms } from "./admission_termtag.ts";
import { type Mode, NO_TERM, noPoints, noTermWord, sayAi, sayTo } from "./admission_pub.ts";
import { cleanReport } from "./admission_reporttext.ts";

/** 30항목의 탐색 범위 글(옛 과학고 원본 generateScoreCardsData 의 range, backend_logic.js 1179~1242줄 — 앞의 그림 글자만 뺌).
 *  원본은 화면에 보일 자리(script.js 3868줄, 관리자)까지 두고도 돌려줄 때 이 칸을 빠뜨려 보이지 않았다. 여기서는 원본이 뜻한 대로 관리에게만 보인다(원장님 12-29 "옛 사이트처럼") */
export const SCI_RANGE: readonly string[] = [
  "교과학습발달상황(성취도) 표 전체 (1, 2, 3학년 총 3개 학년)",
  "교과학습발달상황(성취도) 표 전체 (1, 2, 3학년 총 3개 학년)",
  "교과학습발달상황(성취도) 표 전체 (1, 2, 3학년 총 3개 학년)",
  "창의적 체험활동 중 동아리활동 (1, 2, 3학년 총 3개 학년)",
  "수상경력 표 전체 (1, 2, 3학년 총 3개 학년)",
  "수상경력 표 전체 (1, 2, 3학년 총 3개 학년)",
  "교과세특 및 창의적체험활동(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)",
  "교과세특 및 창의적체험활동(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)",
  "독서활동상황 표 전체 (1, 2, 3학년 총 3개 학년)",
  "교과학습발달상황(세부능력 및 특기사항) 내 수학 교과 (1-1, 1-2, 2-1, 2-2 총 4개 학기)",
  "교과학습발달상황(세부능력 및 특기사항) 내 과학 교과 (1-1, 1-2, 2-1, 2-2 총 4개 학기)",
  "행동특성 및 종합의견 전체 (1, 2학년 총 2개 학년)",
  "진로희망상황 표 전체 (1, 2, 3학년 총 3개 학년)",
  "창의적 체험활동 중 진로 및 동아리활동 (1, 2, 3학년 총 3개 학년)",
  "교과학습발달상황(세부능력 및 특기사항) 내 수학 교과 (1-1, 1-2, 2-1, 2-2 총 4개 학기)",
  "교과학습발달상황(세부능력 및 특기사항) 내 과학 교과 (1-1, 1-2, 2-1, 2-2 총 4개 학기)",
  "교과학습발달상황(세부능력 및 특기사항) 내 정보 및 기타 과목 (1-1, 1-2, 2-1, 2-2 총 4개 학기)",
  "행동특성 및 종합의견 전체 (1, 2학년 총 2개 학년)",
  "자유학기(1-1), 창체 및 교과세특(수학/과학 제외)(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)",
  "자유학기(1-1), 창체 및 교과세특(수학/과학 제외)(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)",
  "자유학기(1-1), 창체 및 교과세특(수학/과학 제외)(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)",
  "자유학기(1-1), 창체 및 교과세특(수학/과학 제외)(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)",
  "자유학기(1-1), 창체 및 교과세특(수학/과학 제외)(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)",
  "출결상황 표 전체 (1, 2, 3학년 총 3개 학년)",
  "독서활동상황 표 전체 (1, 2, 3학년 총 3개 학년)",
  "창의적 체험활동 중 봉사활동 (1, 2학년 총 2개 학년)",
  "창의적 체험활동 전체 (1, 2, 3학년 총 3개 학년)",
  "창의적체험활동(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)",
  "행동특성 및 종합의견 전체 (1, 2학년 총 2개 학년)",
  "학교폭력 조치상황 및 생기부 전체 텍스트",
];
export interface SciCard { title: string; max: number; score: number; desc: string; quote: unknown[] }
type O = Record<string, unknown>;
const o = (v: unknown) => v as O;

/** 원본 generateScoreCardsData(d, scores, '관리자') — 원본처럼 이상한 자료면 던진다(부르는 쪽이 원본 getScoreDetailsBasis 처럼 빈 카드로).
 *  일부러 다름(글만, 점수는 원본 그대로 — 총괄 01-02): 1 · 2번 제목은 그 진단이 실제로 세는 학기(전체 = 전 학기, 학기까지 진단 = 2-1 · 2-2 · 3-1), 3번 설명은 등급별 배수까지 */
export function sciCards(d: unknown, scores: Record<string, number>, stage: Stage = "ALL"): SciCard[] {
  const span = stage === "ALL" ? "전 학기" : "최근 3학기";
  const getArrText = (arr: unknown): unknown[] => {
    if (!arr || (arr as { length?: number }).length === 0) return [];
    return [...new Set(arr as Iterable<unknown>)];
  };
  const by = o(d ?? {}).volunteerHoursByYear, volYears = by && typeof by === "object" ? by : null; // 봉사활동을 해마다 더한 진단(admission_score.ts 26번)
  const count = (val: unknown): number => {
    if (!val) return 0;
    const arr = Array.isArray(val) ? val : [val];
    return [...new Set(arr)].length;
  };
  const getNestedArrText = (obj: unknown, scorerFn?: (v: O) => number): unknown[] => {
    const list: unknown[] = [];
    if (!obj) return list;
    for (const k in obj as O) {
      const v = o(obj)[k];
      if (scorerFn) {
        const suffix = k.includes("-") ? "학기" : "학년";
        list.push(`[${k}${suffix}] 소계 ${scorerFn(o(v))}점`);
      }
      for (const [keys, tag] of [[["praiseArr", "deepArr", "giftedArr", "topRecArr", "proactiveArr", "altruisticArr"], "[상(탁월)] "],
        [["normalArr", "basicArr", "excellentArr", "goodRecArr", "sincereArr", "friendlyArr"], "[중(일반)] "], [["negativeArr"], "[하(미흡)] "]] as [string[], string][]) {
        for (const key of keys) {
          const x = o(v)[key];
          if (x) for (const t of (Array.isArray(x) ? x : [x])) list.push(tag + t);
        }
      }
      if (Array.isArray(v)) list.push(...v);
    }
    return [...new Set(list)];
  };
  const getDropText = (obj: unknown): unknown[] => {
    if (!obj) return [];
    const list: unknown[] = [], x = o(obj);
    if (x.korEng) list.push(...(x.korEng as Iterable<unknown>));
    if (x.socHisInfo) list.push(...(x.socHisInfo as Iterable<unknown>));
    if (x.moralTech) list.push(...(x.moralTech as Iterable<unknown>));
    return [...new Set(list)].map((s) => (String(s).includes("누락") ? String(s).replace(/누락/g, NO_TERM) : s));
  };
  const grades = (v: unknown) => {
    const arr = getArrText(v), joined = arr.join(" ");
    for (const term of ["2-1", "2-2", "3-1"]) if (!joined.includes(term)) arr.push(`${term}학기 ${NO_TERM}`);
    return arr;
  };
  const seteuk = (v: O) => Math.min(4, count(v.deepArr) * 2 + count(v.basicArr) * 1 - count(v.negativeArr) * 1);
  const rec = (v: O) => { let s = 0; if (count(v.topRecArr) > 0) s += 3; if (count(v.goodRecArr) > 0) s += 2; return Math.min(4, s); };
  const two = (a: string, b: string, top: number) => (v: O) => { const p = count(v[a]), n = count(v[b]); return Math.min(top, (p === 0 && n === 0) ? 1 : p * 5 + n * 3); };
  const D = o(d);
  const specs: [string, string, number, string, () => unknown[]][] = [
    ["area1_item1", `1. ${span} 수학 성취도`, 40, "B등급 -15점, C등급 -20점, D/E등급 -25점", () => grades(D.mathGrades)],
    ["area1_item2", `2. ${span} 과학 성취도`, 40, "B등급 -15점, C등급 -20점, D/E등급 -25점", () => grades(D.sciGrades)],
    ["area1_item3", "3. 주요과목 등급 유지도", 25, "국/영 -10점, 사/역/정 -5점, 도덕/기가 -3점 (B 1배 · C 2배 · D 3배 · E 4배)", () => getDropText(D.gradeDropsExtracted)],
    ["area1_item4", "4. 수/과학 관련 동아리", 10, "동아리 개수당 2점 가산", () => getArrText(D.mathSciClubsExtracted)],
    ["area1_item5", "5. 학기당 수상 실적", 10, "실적당 2점 가산 (교과상 제외)", () => getArrText(D.totalAwardsExtracted)],
    ["area1_item6", "6. 수/과학 관련 수상", 10, "실적당 4점 가산 (최대 10점)", () => getArrText(D.mathSciAwardsExtracted)],
    ["area1_item7", "7. 수학 탐구 주제 명기", 10, "주제 언급당 2점 가산", () => getArrText(D.mathResearchExtracted)],
    ["area1_item8", "8. 과학 탐구 주제 명기", 10, "주제 언급당 2점 가산", () => getArrText(D.sciResearchExtracted)],
    ["area1_item9", "9. 수/과학 독서활동", 10, "권당 2점 가산", () => getArrText(D.mathSciBooksExtracted)],
    ["area1_item10", "10. 수학 세특 교과우수성", 15, "학기별 합산 (상:+2점, 중:+1점, 하:-1점) / 최대 15점 (학기별 최대 4점)", () => getNestedArrText(D.mathSeteukExtracted, seteuk)],
    ["area1_item11", "11. 과학 세특 교과우수성", 15, "학기별 합산 (상:+2점, 중:+1점, 하:-1점) / 최대 15점 (학기별 최대 4점)", () => getNestedArrText(D.sciSeteukExtracted, seteuk)],
    ["area1_item12", "12. 행특 수/과학 행동특성", 15, "학년별 합산 (영재성:+5점, 우수성:+3점, 기본:+1점) / 최대 15점 (학년별 최대 8점)", () => getNestedArrText(D.mathSciBehaviorExtracted, two("giftedArr", "excellentArr", 8))],
    ["area2_item1", "13. 진로희망 일치성", 5, "일치 연수당 3점 가산 (최대 5점)", () => getArrText(D.careerGoalsExtracted)],
    ["area2_item2", "14. 진로활동 수/과학 연계", 15, "연계 언급 1회당 1점 가산 (최대 15점)", () => getArrText(D.interestMentionsExtracted)],
    ["area2_item3", "15. 수학 교사 추천 등급", 15, "학기별 합산 (적극추천:+3점, 일반추천:+2점) / 최대 15점 (학기별 최대 4점)", () => getNestedArrText(D.mathRecommendExtracted, rec)],
    ["area2_item4", "16. 과학 교사 추천 등급", 15, "학기별 합산 (적극추천:+3점, 일반추천:+2점) / 최대 15점 (학기별 최대 4점)", () => getNestedArrText(D.sciRecommendExtracted, rec)],
    ["area2_item5", "17. 정보/기타 교사 추천", 15, "학기별 합산 (적극추천:+3점, 일반추천:+2점) / 최대 15점 (학기별 최대 4점)", () => getNestedArrText(D.infoRecommendExtracted, rec)],
    ["area2_item6", "18. 탐구태도 우수성", 10, "학년별 합산 (주도적:+5점, 성실함:+3점, 기본:+1점) / 최대 10점 (학년별 최대 5점)", () => getNestedArrText(D.studyAttitudeExtracted, two("proactiveArr", "sincereArr", 5))],
    ["area3_item1", "19. 협업/공동체 활동", 10, "활동 언급당 2점 가산", () => getArrText(D.groupProjectsExtracted)],
    ["area3_item2", "20. 의사소통/토론", 10, "활동 언급당 2점 가산", () => getArrText(D.logicDebatesExtracted)],
    ["area3_item3", "21. 나눔/배려/봉사", 10, "활동 언급당 2점 가산", () => getArrText(D.helpSharingExtracted)],
    ["area3_item4", "22. 리더십 역량", 10, "리더십 언급당 2점 가산", () => getArrText(D.leadershipExtracted)],
    ["area3_item5", "23. 규칙 준수/성실성", 10, "준수 언급당 2점 가산", () => getArrText(D.ruleComplianceExtracted)],
    ["area3_item6", "24. 출결 상태 성실성", 20, "미인정결석 -10점, 지각 -5점, 조퇴/결과 -3점, 기타결석 -2점", () => {
      const att = o(D.attendanceExtracted || {}), result: string[] = [];
      if (att.unexcusedAbsences) result.push(`미인정결석: ${att.unexcusedAbsences}회`);
      if (att.unexcusedLates) result.push(`미인정지각: ${att.unexcusedLates}회`);
      if (att.unexcusedEarlyLeaves) result.push(`미인정조퇴및결과: ${att.unexcusedEarlyLeaves}회`);
      if (att.otherAbsences) result.push(`기타결석: ${att.otherAbsences}회`);
      return result.length ? result : ["특이사항 없음"];
    }],
    ["area3_item7", "25. 인문/일반 독서활동", 10, "권당 1점 가산 (최대 10점)", () => getArrText(D.generalBooksExtracted)],
    ["area3_item8", "26. 봉사활동 시간 충족도", 10, volYears ? "학년마다 30시간 이상 5점, 20시간 이상 3점, 그외 1점을 더함" : "30시간 이상 5점, 20시간 이상 3점, 그외 1점",
      () => volYears ? Object.entries(volYears).map(([y, v]) => `${Array.isArray(volYears) ? "" : `${y}학년 `}${v}시간`) : getArrText(D.volunteerHoursExtracted).map((v) => v + "시간")],
    ["area3_item9", "27. 예체능 활동 참여도", 5, "활동 언급당 2점 가산 (최대 5점)", () => getArrText(D.artsSportsExtracted)],
    ["area3_item10", "28. 학생회/임원 활동", 10, "학기당 2점 가산", () => getArrText(D.leadershipRolesExtracted)],
    ["area3_item11", "29. 교우 관계 및 사회성", 10, "학년별 합산 (이타성: 5점, 원만함: 3점, 기본: 2점) / 최대 10점",
      () => getNestedArrText(D.peerRelationsExtracted, (v) => (count(v.altruisticArr) > 0 ? 5 : count(v.friendlyArr) > 0 ? 3 : 2))],
    ["area3_item12", "30. 부정적 평가 감점", 0, "학교폭력 -30점, 치명적 -7점, 보통 -5점, 경미 -3점 (최대 -35점)", () => getNestedArrText(D.negativeCharacterExtracted)],
  ];
  return specs.map(([key, title, max, desc, quote]) => ({ title, max, score: scores[key] !== undefined ? scores[key] : 0, desc, quote: quote().map((q) => (typeof q === "string" ? noTermWord(q) : q)) }));
}

/** 30개 항목 점수 → 영역 1 · 2 · 3 합. [점수 근거]의 종합 평가 글과 결과 요약의 영역 막대가 이 셈 하나를 쓴다 */
const areaSums = (cards: { score: number }[]): number[] =>
  [[0, 12], [12, 18], [18, 30]].map(([a, b]) => cards.slice(a, b).reduce((n, c) => n + c.score, 0));

/** 원본 openScoreDetailsModal 의 보고서 다듬기: SYSTEM_DATA 뒤 지우기 → 영역·합계 점수를 카드 점수로 바꿔 끼우기 → ADMIN_ONLY 구역 지우기(누구에게나).
 *  지우기 두 식은 작업공간 B 와 같은 함수(lib/admission_reporttext.ts cleanReport, 기본값 = 원본 그대로) */
export function sciReport(report: string | null | undefined, cards: { score: number }[], total: number | null | undefined): string {
  const l = sumLines(cards, total);
  return noTermWord(cleanReport(report || NO_REPORT, { between: (r) => putLines(r, l) }));
}
const NO_REPORT = "진단 결과표가 아직 없습니다.";
/** 숫자 칸으로 만드는 네 줄: 영역 1 · 2 · 3 점수와 총점 */
function sumLines(cards: { score: number }[], total: number | null | undefined): string[] {
  const [a1, a2, a3] = areaSums(cards), fin = total || (a1 + a2 + a3) || 0;
  return [`**학업역량 (210점 만점)**: ${a1} 점`, `**진로적합성 (75점 만점)**: ${a2} 점`, `**인성 (115점 만점)**: ${a3} 점`, `**🔥 종합 생기부 평가 점수**: ${fin} 점 / 400점 만점`];
}
/** 원본 식: 보고서의 그 네 줄을 준 글로 바꿔 끼운다 */
const putLines = (r: string, l: string[]): string => r
  .replace(/\*\*학업역량.*\*\*.*점/g, () => l[0]).replace(/\*\*진로적합성.*\*\*.*점/g, () => l[1])
  .replace(/\*\*인성.*\*\*.*점/g, () => l[2]).replace(/\*\*🔥 종합 생기부 평가 점수\*\*:.*만점/g, () => l[3]);
/** 입시 관리 권한이 없는 계정의 종합 평가 글: 저장된 글의 점수 글자는 모두 지우고, 네 줄만 숫자 칸에서 만들어 제자리에 넣는다. 깨진 관리자 구역도 지운다(strict) */
export function publicReport(report: string | null | undefined, cards: { score: number }[], total: number | null | undefined): string {
  const l = sumLines(cards, total), at = l.map((_, i) => String.fromCharCode(0xe020 + i)); // 자리 표시(글에 없는 글자)
  const text = cleanReport((report || NO_REPORT).replace(/[\uE010-\uE02F]/g, ""), { strict: true, between: (r) => putLines(r, at) });
  return sayTo(text, "teacher", false).replace(/[\uE020-\uE023]/g, (c) => l[c.charCodeAt(0) - 0xe020]);
}

/** 점수도 근거도 빈 기록(옛 자료를 옮길 때 근거가 비었거나 깨진 것 — 저장된 항목 점수도 없음). 빈 근거로 다시 셈하면 '성적 없음(감점 없음)'으로 모두 만점(40/40)이 나온다.
 *  근거가 일부라도 있는 기록은 해당하지 않는다(전과 같이 다시 셈) */
export const noBasis = (extracted: unknown, scores0: unknown, total: number | null): boolean =>
  total == null && !(extracted && typeof extracted === "object" && Object.keys(extracted).length) && !storedScores(scores0);
/** 그런 기록의 점수 근거: 지어낸 카드도, 종합 평가 글의 영역 점수 네 줄(숫자 칸으로 만드는 줄)도 없이 저장된 글만(작업공간 B 는 foreign.ts 가 같은 때 카드를 비운다) */
export function emptyBasis(report: string | null, admin: boolean) {
  const cut = (r: string) => putLines(r, ["", "", "", ""]);
  return { report: admin ? noTermWord(cleanReport(report ?? "", { between: cut })) : sayTo(cleanReport(report ?? "", { strict: true, between: cut }), "teacher", false),
    cards: [], missing: [], recomputed: false, none: true };
}

/** 원본 renderScoreBasisCards 의 근거 문장 거르기: 관리자가 아니면 '소계 N점' 지움, 교사는 '(-25점)'도 지움 */
export function sciQuote(q: unknown, admin: boolean): unknown {
  let s = q;
  if (!admin) s = String(s).replace(/소계\s*\d+(\.\d+)?점/g, "").trim();
  if (!admin) s = String(s).replace(/\(-25점\)/g, "").trim();
  return s;
}

/** 옮겨 온 채점 결과의 30개 항목 카드: 저장된 근거로 계산을 다시 돌린 점수. 이상한 자료면 빈 카드(원본 getScoreDetailsBasis 처럼) */
function sciScored(extracted: unknown): SciCard[] {
  try { return sciCards(extracted, toSciShape(scoreByStage(extracted, "ALL")).scores); } catch { return []; }
}
/** 옮겨 온 채점 결과의 영역별 점수(결과 요약의 막대) = [점수 근거] 화면 항목 점수의 합. 저장된 근거가 없거나 계산할 수 없으면 null.
 *  합이 저장된 총점과 다를 수 있다 — 총점은 저장된 값을 그대로 두고 화면이 다르다고 알린다 */
export function sciAreas(extracted: unknown): { areaCurrent: number[]; areaMax: number[] } | null {
  if (!extracted || typeof extracted !== "object" || !Object.keys(extracted).length) return null;
  const cards = sciScored(extracted), areaCurrent = areaSums(cards);
  return cards.length === 30 && areaCurrent.every(Number.isFinite) ? { areaCurrent, areaMax: AREA_MAX.slice() } : null;
}

/** 화면에 보낼 점수 근거 한 건. 관리 = 점수/배점·탐색 범위·설명·소계까지, 그 밖 = 종합 평가 글과 카드의 제목 · 근거 문장만(원장님 12-29 "옛 사이트처럼").
 *  그 밖의 종합 평가 글은 publicReport */
export function sciBasis(extracted: unknown, report: string | null, total: number | null, admin: boolean) {
  const cards = sciScored(extracted);
  return {
    report: admin ? sciReport(report, cards, total) : publicReport(report, cards, total),
    cards: cardsFor(cards, admin),
  };
}
/** 원본 거르기(sciQuote)는 '소계 N점' · '(-25점)' 두 꼴만 지운다. 점수는 관리만 본다는 원칙대로 '숫자 + 점'을 모두 지운다(일부러 다름, 대조표 52) */
const noPoint = (q: unknown): string => noPoints(sciQuote(q, false)).trim();
/** 보기에 맞춘 카드: 관리 = 점수/배점·탐색 범위·설명·소계까지, 그 밖 = 제목·근거 문장만 */
const cardsFor = (cards: SciCard[], admin: boolean) =>
  cards.map((c, i) => (admin ? { ...c, range: SCI_RANGE[i] } : { title: c.title, quote: c.quote.map(noPoint) }));

/** 3-1까지 진단에 붙이는 안내(옛 과학고 원본 backend_logic.js 650줄의 평가 기준 안내) */
export const YEAR3_NOTE = "3학년의 창의적 체험활동 · 세부능력 및 특기사항 · 행동특성 및 종합의견은 원서를 내기 전에 모두 알 수 없어 반영하지 않은 점수입니다.";

// ── 새 진단·옮겨 온 옛 생기부분석 결과(engine 'record')도 같은 '점수 근거' 모양으로(항목 116 고칠 것 2) ──────────────
//   AI 를 새로 부르지 않는다: 저장된 항목별 추출(extracted_json)·점수(scores_json.items)·조언(advice_json)으로 채운다.
//   점수: 진단할 때 저장한 항목 점수(scores_json.items 의 no → 현재 점수) — 그 진단의 반영 학기 기준 그대로.
//         옛 생기부분석에서 옮긴 결과에 항목 점수가 없거나 모양이 다르면(빠진 칸) 저장된 추출에 같은 단계로 계산을 다시 돌린다(recomputed — 화면에 한 줄 알림).
//   근거 문장: 옛 과학고와 같은 추출 칸 이름이라 sciCards 를 그대로 쓴다(빠진 칸은 '- 기재 내용 없음 -'). 반영 학기 밖의 기록은 점수를 셀 때처럼 뺀다(withinStage).
//   종합 평가 글: 영역 점수 · 적합도 + 영역별 총평(report_md, lib/admission_scireport.ts) + 조언 요약 · 감점 주의. 총평이 없는 진단(예전 것 · 지시문 없음)은 조언 요약으로 채우고 그 까닭을 한 줄 둔다.
//   역할: 관리 = 점수/배점·설명·소계, 그 밖 = 근거 문장만(sciBasis 와 같음). 조언 글은 보기마다 진단지와 같은 거르기(pub — 관리 admin, 그 밖 teacher).

/** 저장된 scores_json.items → 옛 과학고 점수 열쇠(area1_item1 …). 30항목이 다 있고 숫자면 그것, 아니면 null(다시 계산) */
function storedScores(scores0: unknown): Record<string, number> | null {
  const items = Array.isArray(o(scores0 ?? {}).items) ? o(scores0).items as unknown[] : [];
  const out: Record<string, number> = {};
  for (const x of items) {
    const no = Number(o(x).no), cur = Number(o(x).current);
    if (!Number.isInteger(no) || no < 1 || no > 30 || !Number.isFinite(cur)) continue;
    const [a, k] = no <= 12 ? [1, no] : no <= 18 ? [2, no - 12] : [3, no - 18];
    out[`area${a}_item${k}`] = cur;
  }
  return Object.keys(out).length === 30 ? out : null;
}

const STAGE_OK = new Set(["A", "B", "C", "ALL"]);

/** 화면에 보낼 새 진단 점수 근거 한 건 */
const FIN_GATE = { fail: "3학년 1학기까지 반영한 내신 기준으로는 서류 평가에서 불리한 상태입니다. 남은 학기가 없어 내신은 이대로 반영되니, 서류·면접 준비에 집중하세요.",
  warn: "3학년 1학기까지 반영한 내신에 B가 2개 있습니다. 남은 학기가 없어 내신은 이대로 반영됩니다.", pass: "3학년 1학기까지 반영한 내신 기준이 안정적입니다." } as const;
export function recordBasis(extracted: unknown, scores0: unknown, advice0: unknown, stage: string, total: number | null, admin: boolean, overall = "") {
  const st = (STAGE_OK.has(stage) ? stage : "ALL") as Stage;
  let saved = storedScores(scores0), recomputed = false;
  if (!saved) {
    try { saved = toSciShape(scoreByStage(extracted, st)).scores; recomputed = true; } catch { saved = null; }
  }
  let cards: SciCard[] = [];
  try { cards = sciCards(withinStage(extracted ?? {}, st), saved ?? {}, st); } catch { cards = []; }
  const sum = (a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) if (cards[i]) s += cards[i].score; return s; };
  const fin = total ?? (sum(0, 30) || 0), mode: Mode = admin ? "admin" : "teacher";
  // 다시 계산한 카드의 합이 진단에 저장된 총점과 다르면 둘 다 보인다(검수 낮음 4 — 어느 쪽이 화면 점수인지 숨기지 않음)
  const re = sum(0, 30);
  const finTxt = admin && recomputed && total != null && cards.length && re !== total ? `저장 총점 ${total}점 / 다시 계산 합 ${re}점` : `${fin} 점`;
  const adv = advice0 && typeof advice0 === "object" ? o(advice0) : null;
  const gate = o(o(scores0 ?? {}).gate ?? {});
  const lines = [
    `**학업역량 (210점 만점)**: ${sum(0, 12)} 점`, `**진로적합성 (75점 만점)**: ${sum(12, 18)} 점`, `**인성 (115점 만점)**: ${sum(18, 30)} 점`,
    `**🔥 종합 생기부 평가 점수**: ${finTxt} / 400점 만점`,
    ...(o(scores0 ?? {}).currentBand ? [`**지원학교 적합도**: ${o(scores0).currentBand}`] : []),
  ];
  if (st === "ALL") lines.unshift(YEAR3_NOTE);
  const parts = [lines.join("\n\n")];
  // 3학년 1학기까지(ALL)는 남은 학기가 없다 — 저장된 관문 문장('남은 학기 전 과목 A 유지')대신 끝난 생기부 문장(진단지 report.ts 와 같은 말)
  const gm = gateBlank(gate) ? GATE_BLANK_MSG : st === "ALL" && typeof gate.status === "string" && gate.status in FIN_GATE ? FIN_GATE[gate.status as keyof typeof FIN_GATE] : gate.message;
  if (typeof gm === "string" && gm) parts.push(`**내신으로 지원할 수 있나**: ${sayTo(gm, mode, admin)}`);
  const summary = adv ? sayAi(adv.summary, mode, admin).trim() : "";
  const whole = sayAi(overall, mode, admin).trim(), lost = unknownTerms(extracted, STAGES[st]);
  if (whole) parts.push(`**영역별 총평**\n\n${whole.replace(/\s*(\[종합 총평\])/, "\n\n$1")}`);
  if (summary) parts.push(`**${whole ? "조언 요약" : "총평"}**\n\n${summary}`);
  const warns = adv && Array.isArray(adv.penaltyWarnings) ? (adv.penaltyWarnings as unknown[]).map((w) => sayAi(w, mode, admin).trim()).filter(Boolean) : [];
  if (warns.length) parts.push(`**감점 주의**\n\n${warns.map((w) => `- ${w}`).join("\n")}`);
  // 없앤 관리자용 진단지에만 있던 것(원장님 12-29): 항목마다 남은 학기에 더 얻을 수 있는 점수 · 사례 부족 분류
  const left = new Map((Array.isArray(o(scores0 ?? {}).items) ? o(scores0).items as unknown[] : []).map((x) => [Number(o(x).no), Number(o(x).remaining) || 0]));
  const shortage = adv && admin && Array.isArray(adv.exampleShortage) ? (adv.exampleShortage as unknown[]).map((x) => `${o(x).label ?? ""} ${Number(o(x).have) || 0}/${Number(o(x).need) || 0}건`) : [];
  return {
    shortage,
    report: parts.join("\n\n---\n\n"),
    // 옛 과학고 화면에 있었으나 새 진단 결과로 채울 수 없는 칸 — 한 줄(무엇이 없는지 + 어디서 하는지, 항목 170 · 총괄 msg_72c7e6cd6bf7).
    // 화면 글: 선생님이 모르는 옛 사이트 이름을 쓰지 않음(둘러보기 7)
    missing: [...(whole ? [] : [summary ? "영역별 강점·약점 글이 없어 조언 요약으로 대신합니다."
      : "영역별 강점·약점 글과 조언이 없습니다. [생기부 진단] 탭에서 조언을 만들면 나옵니다."]), ...(lost ? [`적힌 학기를 알 수 없는 기록 ${lost}건은 빼지 않고 점수에 넣었습니다.`] : [])],
    recomputed: admin && recomputed, // '다시 계산함'은 항목 점수를 보는 관리에게만 뜻이 있다
    cards: cardsFor(cards, admin).map((c, i) => (admin && st !== "ALL" && (left.get(i + 1) ?? 0) > 0 ? { ...c, remaining: left.get(i + 1)! } : c)),
  };
}
