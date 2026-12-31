/** 한 학생의 모의고사 환산 총점을 최근 3회까지 평균한 값(서버 lib/weekly_eval.ts mockRecent — 본 회차가 3회보다 적으면 본 회차만)의 이름 하나.
 *  평가(반 명단 · 위 카드 · 학생 상세)와 학생 화면 [실전특강] 탭이 같이 쓴다. 리포트 기간의 평균은 다른 값이라 이 이름을 쓰지 않는다.
 *  만점은 보통 200점이고, 다른 회가 들었으면 그 만점을 적는다(mock_full.ts fullShort). 학생 탭은 회마다 만점을 받지 않아 이름만 쓴다 */
export const MOCK_MEAN = "최근 모의고사 평균";
export const mockMean = (full: string): string => `${MOCK_MEAN}(${full})`;
/** 한 학생의 것은 본 수대로: 최근 모의고사 2번 평균(200점). seen = 그 학생이 본 시험 수 */
export const mockMeanOf = (seen: number, full: string): string => (seen > 0 ? `최근 모의고사 ${Math.min(3, seen)}번 평균(${full})` : mockMean(full));
