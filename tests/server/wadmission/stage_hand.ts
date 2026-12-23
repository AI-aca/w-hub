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
// 남은 학기 최대 도달(bestCase) 손 계산 — 항목마다 남은 점수 = min(만점 − 지금, 한도). 감점형(1·2·3·24·30)은 0.
//   한도: 개수로 세는 항목(4~9 · 13 · 14 · 19~23 · 25 · 27 · 28)은 없음(만점까지) · 학기 항목(10 · 11 · 15 · 16 · 17)은 남은 세특 학기 × 4
//   · 학년 항목 12 는 남은 학년 × 8, 18 · 26 · 29 는 남은 학년 × 5. 세특 학기 = 1-1 · 1-2 · 2-1 · 2-2, 학년 = 1 · 2. 3-1(ALL)은 남은 것 없음.
//   1-2(A): 남은 학기 2(한도 8) · 남은 학년 1
//     영역 1 = 4:8 + 5:8 + 6:6 + 7:8 + 8:10 + 9:6 + 10:min(12,8)=8 + 11:8 + 12:min(10,8)=8 = 70
//     영역 2 = 13:2 + 14:13 + 15:8 + 16:8 + 17:8 + 18:min(10,5)=5 = 44
//     영역 3 = 19:8 + 20~23:10×4 + 25:7 + 26:min(7,5)=5 + 27:5 + 28:10 + 29:min(5,5)=5 = 80 → 157 + 194 = 351
//   2-1(B): 남은 학기 1(한도 4) · 남은 학년 1 → 영역 1 = 46 + 4 + 4 + 8 = 62 · 영역 2 = 2 + 13 + 4 × 3 + 5 = 32 · 영역 3 = 80 → 135 + 174 = 309
//   2-2(C): 남은 학기 0 · 남은 학년 0 → 학기·학년 항목 0. 영역 1 = 46 · 영역 2 = 15 · 영역 3 = 80 − 26의 5 − 29의 5 = 70 → 125 + 131 = 256
//   지원 구간(처음 값 310 · 290 · 270 · 250): 351 = 매우 안정적 · 309 = 다소 안정적 · 256 = 불안정 · 105 = 서류 탈락 유력
export const BEST: Record<Stage, number> = { A: 351, B: 309, C: 256, ALL: 105 };
export const AREA_REM: Record<Stage, number[]> = { A: [70, 44, 80], B: [62, 32, 80], C: [46, 15, 70], ALL: [0, 0, 0] };
export const BEST_BAND: Record<Stage, string> = { A: "지원 매우 안정적(적극 권장)", B: "지원 다소 안정적(권장)", C: "지원 불안정(비권장)", ALL: "서류 탈락 유력(지원 불가)" };
