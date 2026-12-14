// 영재학교·과학고 입시 — 옛 과학고 채점 결과의 '점수 근거' 화면(52번 결정 P-3). 순수 계산(DB 없음).
//   원본(옛 과학고 저장소 eb11e38): generateScoreCardsData(backend_logic.js L1108~L1243) · openScoreDetailsModal 의 보고서 다듬기(script.js L3779~L3795)
//   · renderScoreBasisCards 의 역할별 근거 문장 거르기(script.js L3836~L3842)를 W-HUB 로 옮긴 것.
//   원본 줄은 tests/server/wadmission/sci_more_original.js 에 손대지 않고 떼어 두었고 tests/server/admission_scibasis_test.ts 가 무작위 자료로 비교한다(차이 0).
//   점수는 저장된 숫자가 아니라 근거 JSON 에 계산을 다시 돌려 만든다(원본과 같음 — 6-2 계산 모듈 scoreByStage 단계 '전체' = calculateRecordScore).
//   역할: 관리 권한 = 원본 '관리자'(점수/배점·설명·소계), 그 밖(열람·입력) = 원본 '교사'(근거 문장만). 거르기는 서버가 한다(원본은 화면이 숨김 — 52번 4-10).
import { scoreByStage, toSciShape } from "./admission_score.ts";
import { cleanReport } from "./admission_reporttext.ts";

export interface SciCard { title: string; max: number; score: number; desc: string; quote: unknown[] }
type O = Record<string, unknown>;
const o = (v: unknown) => v as O;

/** 원본 generateScoreCardsData(d, scores, '관리자') — 원본처럼 이상한 자료면 던진다(부르는 쪽이 원본 getScoreDetailsBasis 처럼 빈 카드로) */
export function sciCards(d: unknown, scores: Record<string, number>): SciCard[] {
  const getArrText = (arr: unknown): unknown[] => {
    if (!arr || (arr as { length?: number }).length === 0) return [];
    return [...new Set(arr as Iterable<unknown>)];
  };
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
    return [...new Set(list)].map((s) => (String(s).includes("누락") ? String(s).replace(/누락/g, "미산출 (만점 반영)") : s));
  };
  const grades = (v: unknown) => {
    const arr = getArrText(v), joined = arr.join(" ");
    for (const term of ["2-1", "2-2", "3-1"]) if (!joined.includes(term)) arr.push(`${term}학기 미산출 (만점 반영)`);
    return arr;
  };
  const seteuk = (v: O) => Math.min(4, count(v.deepArr) * 2 + count(v.basicArr) * 1 - count(v.negativeArr) * 1);
  const rec = (v: O) => { let s = 0; if (count(v.topRecArr) > 0) s += 3; if (count(v.goodRecArr) > 0) s += 2; return Math.min(4, s); };
  const two = (a: string, b: string, top: number) => (v: O) => { const p = count(v[a]), n = count(v[b]); return Math.min(top, (p === 0 && n === 0) ? 1 : p * 5 + n * 3); };
  const D = o(d);
  const specs: [string, string, number, string, () => unknown[]][] = [
    ["area1_item1", "1. 최근 3학기 수학 성취도", 40, "B등급 -15점, C등급 -20점, D/E등급 -25점", () => grades(D.mathGrades)],
    ["area1_item2", "2. 최근 3학기 과학 성취도", 40, "B등급 -15점, C등급 -20점, D/E등급 -25점", () => grades(D.sciGrades)],
    ["area1_item3", "3. 주요과목 등급 유지도", 25, "국/영 -10점, 사/역/정 -5점, 도덕/기가 -3점 (1회당)", () => getDropText(D.gradeDropsExtracted)],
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
    ["area3_item8", "26. 봉사활동 시간 충족도", 10, "30시간 이상 5점, 20시간 이상 3점, 그외 1점", () => getArrText(D.volunteerHoursExtracted).map((v) => v + "시간")],
    ["area3_item9", "27. 예체능 활동 참여도", 5, "활동 언급당 2점 가산 (최대 5점)", () => getArrText(D.artsSportsExtracted)],
    ["area3_item10", "28. 학생회/임원 활동", 10, "학기당 2점 가산", () => getArrText(D.leadershipRolesExtracted)],
    ["area3_item11", "29. 교우 관계 및 사회성", 10, "학년별 합산 (이타성: 5점, 원만함: 3점, 기본: 2점) / 최대 10점",
      () => getNestedArrText(D.peerRelationsExtracted, (v) => (count(v.altruisticArr) > 0 ? 5 : count(v.friendlyArr) > 0 ? 3 : 2))],
    ["area3_item12", "30. 부정적 평가 감점", 0, "학교폭력 -30점, 치명적 -7점, 보통 -5점, 경미 -3점 (최대 -35점)", () => getNestedArrText(D.negativeCharacterExtracted)],
  ];
  return specs.map(([key, title, max, desc, quote]) => ({ title, max, score: scores[key] !== undefined ? scores[key] : 0, desc, quote: quote() }));
}

/** 원본 openScoreDetailsModal 의 보고서 다듬기: SYSTEM_DATA 뒤 지우기 → 영역·합계 점수를 카드 점수로 바꿔 끼우기 → ADMIN_ONLY 구역 지우기(누구에게나).
 *  지우기 두 식은 작업공간 B 와 같은 함수(lib/admission_reporttext.ts cleanReport, 기본값 = 원본 그대로) */
export function sciReport(report: string | null | undefined, cards: { score: number }[], total: number | null | undefined): string {
  const sum = (a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) if (cards[i]) s += cards[i].score; return s; };
  const a1 = sum(0, 12), a2 = sum(12, 18), a3 = sum(18, 30), fin = total || (a1 + a2 + a3) || 0;
  return cleanReport(report || "분석 리포트가 존재하지 않습니다.", {
    between: (r) => r
      .replace(/\*\*학업역량.*\*\*.*점/g, "**학업역량 (210점 만점)**: " + a1 + " 점")
      .replace(/\*\*진로적합성.*\*\*.*점/g, "**진로적합성 (75점 만점)**: " + a2 + " 점")
      .replace(/\*\*인성.*\*\*.*점/g, "**인성 (115점 만점)**: " + a3 + " 점")
      .replace(/\*\*🔥 종합 생기부 평가 점수\*\*:.*만점/g, "**🔥 종합 생기부 평가 점수**: " + fin + " 점 / 400점 만점"),
  });
}

/** 원본 renderScoreBasisCards 의 근거 문장 거르기: 관리자가 아니면 '소계 N점' 지움, 교사는 '(-25점)'도 지움 */
export function sciQuote(q: unknown, admin: boolean): unknown {
  let s = q;
  if (!admin) s = String(s).replace(/소계\s*\d+(\.\d+)?점/g, "").trim();
  if (!admin) s = String(s).replace(/\(-25점\)/g, "").trim();
  return s;
}

/** 화면에 보낼 점수 근거 한 건. 관리 = 점수/배점·설명·소계까지, 그 밖 = 제목과 근거 문장만(점수·배점·설명은 보내지 않음) */
export function sciBasis(extracted: unknown, report: string | null, total: number | null, admin: boolean) {
  let cards: SciCard[] = [];
  try { cards = sciCards(extracted, toSciShape(scoreByStage(extracted, "ALL")).scores); } catch { cards = []; } // 원본 getScoreDetailsBasis 처럼 이상한 자료면 빈 카드
  return {
    report: sciReport(report, cards, total),
    cards: cards.map((c) => (admin ? c : { title: c.title, quote: c.quote.map((q) => sciQuote(q, false)) })),
  };
}
