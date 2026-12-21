// 생기부 진단 반영 학기별 손 계산 자료(가상) — 서버 시험 admission_stagecalc_test.ts 와 화면 시험 admission_stagecalc.spec.ts 가 같이 쓴다.
//   기대 값은 lib 계산을 부르지 않고 숫자로 적는다(계산이 바뀌면 두 시험이 걸림).
// 손 계산(lib/admission_score.ts 규칙 — 항목마다 근거 몇 개 × 점수, 단계 밖 학기 글은 뺌):
//   항목 1 수학 성취도 40 − (B 15 · C 20): A 는 2-1·2-2·3-1 성적이 아직 없어 40, B·C 는 '2-1 B' 만 → 25, ALL 은 B·C 둘 다 → 5
//   항목 2 과학 성취도: '2-2 B' — A·B 40, C·ALL 25
//   항목 3 주요과목 등급 유지 25 − 국영 하락 B(1단위 × 10): '2-1' 글이라 A 25, 그 밖 15
//   항목 4 동아리 1개 × 2 = 2 · 5 수상(교과상 뺌) 1개 × 2 = 2 · 6 수과학 수상 1개 × 4 = 4 · 7 수학 탐구 1개 × 2 = 2 · 8 과학 탐구 0 · 9 독서 2권 × 2 = 4
//   항목 10 수학 세특(학기마다 깊이 2 + 기본 1, 0~4): 1-1 = 3 · 2-2 = 2 → A·B 3, C·ALL 5 · 11 과학 세특 0
//   항목 12 행특 영재성(학년마다 영재 5 · 우수 3, 8까지): 1학년 5 · 2학년 3 → A·B 5, C·ALL 8
//   영역 1 = A 127 · B 102 · C 92 · ALL 72
//   항목 13 진로희망 1개 × 3 = 3 · 14 진로활동 2개 = 2 · 15 수학 교사 추천(2-1 최상 3): A 0, 그 밖 3 · 16·17·18 0 → 영역 2 = A 5 · 그 밖 8
//   항목 19 협업 1개 × 2 = 2 · 24 출결 20 − 미인정 지각 1 × 5 = 15 · 25 독서 3권 = 3 · 26 봉사 25시간 = 3 · 29 교우(1학년 이타 5) = 5 · 30 부정 평가 낮음 1개 = −3
//   영역 3 = 2 + 15 + 3 + 3 + 5 − 3 = 25(모든 단계)
//   총점 = A 157 · B 135 · C 125 · ALL 105
/** 손으로 만든 가상 근거(AI 가 뽑았다고 치는 값) */
export const HAND = {
  mathGrades: ["1-1 수학 A", "2-1 수학 B", "3-1 수학 C"],
  sciGrades: ["2-2 과학 B"],
  gradeDropsExtracted: { korEng: ["2-1 국어 B"], socHisInfo: [], moralTech: [] },
  mathSciClubsExtracted: ["가상 수학 동아리"],
  totalAwardsExtracted: ["가상 교과상", "가상 과학탐구대회"],
  mathSciAwardsExtracted: ["가상 과학탐구대회"],
  mathResearchExtracted: ["1-2 가상 수학 탐구"],
  sciResearchExtracted: [],
  mathSciBooksExtracted: ["가상 책 하나", "가상 책 둘"],
  mathSeteukExtracted: { "1-1": { deepArr: ["가상 깊은 탐구"], basicArr: ["가상 기본"], negativeArr: [] }, "2-2": { deepArr: ["가상 깊은 탐구 둘"], basicArr: [], negativeArr: [] } },
  sciSeteukExtracted: {},
  mathSciBehaviorExtracted: { "1": { giftedArr: ["가상 영재성"], excellentArr: [] }, "2": { giftedArr: [], excellentArr: ["가상 우수"] } },
  careerGoalsExtracted: ["가상 과학자"],
  interestMentionsExtracted: ["가상 관심 하나", "가상 관심 둘"],
  mathRecommendExtracted: { "2-1": { topRecArr: ["가상 최상 추천"], goodRecArr: [] } },
  sciRecommendExtracted: {}, infoRecommendExtracted: {}, studyAttitudeExtracted: {},
  groupProjectsExtracted: ["가상 협업"], logicDebatesExtracted: [], helpSharingExtracted: [], leadershipExtracted: [], ruleComplianceExtracted: [],
  attendanceExtracted: { unexcusedAbsences: 0, unexcusedLates: 1, unexcusedEarlyLeaves: 0, otherAbsences: 0 },
  generalBooksExtracted: ["가상 책 셋", "가상 책 넷", "가상 책 다섯"],
  volunteerHoursExtracted: [25],
  artsSportsExtracted: [], leadershipRolesExtracted: [],
  peerRelationsExtracted: { "1": { altruisticArr: ["가상 배려"], friendlyArr: [] } },
  negativeCharacterExtracted: { fatalArr: [], highArr: [], midArr: [], lowArr: ["가상 낮은 지적"] },
};
export type Stage = "A" | "B" | "C" | "ALL";
export const STAGES: Stage[] = ["A", "B", "C", "ALL"];
export const TERM: Record<Stage, string> = { A: "1-2", B: "2-1", C: "2-2", ALL: "3-1" };
/** 손 계산 기대 값: 영역 1·2·3, 총점, 항목별(번호 → 점수) */
export const ITEM: Record<Stage, Record<number, number>> = (() => {
  const same = { 4: 2, 5: 2, 6: 4, 7: 2, 8: 0, 9: 4, 11: 0, 13: 3, 14: 2, 16: 0, 17: 0, 18: 0, 19: 2, 20: 0, 21: 0, 22: 0, 23: 0, 24: 15, 25: 3, 26: 3, 27: 0, 28: 0, 29: 5, 30: -3 };
  return {
    A: { ...same, 1: 40, 2: 40, 3: 25, 10: 3, 12: 5, 15: 0 },
    B: { ...same, 1: 25, 2: 40, 3: 15, 10: 3, 12: 5, 15: 3 },
    C: { ...same, 1: 25, 2: 25, 3: 15, 10: 5, 12: 8, 15: 3 },
    ALL: { ...same, 1: 5, 2: 25, 3: 15, 10: 5, 12: 8, 15: 3 },
  };
})();
export const AREA: Record<Stage, number[]> = { A: [127, 5, 25], B: [102, 8, 25], C: [92, 8, 25], ALL: [72, 8, 25] };
export const TOTAL: Record<Stage, number> = { A: 157, B: 135, C: 125, ALL: 105 };
