// 모의고사 계산은 서버와 한 파일을 같이 쓴다(supabase/functions/api/lib/mock_calc.ts). 화면은 여기서 가져다 쓴다.
// 옛 모의고사 원본 계산과 차이 0 은 tests/server/mock_calc_test.ts 가 확인한다. 화면에서 계산 규칙을 따로 만들지 않는다.
export * from "../../../../supabase/functions/api/lib/mock_calc";
/** 서버가 준 한 학생의 시험 줄(mockScoresOf · studentScores)에서 환산 석차 · 상위 % 가 빈 까닭: 총점은 있는데 환산만 없으면 그 시험의 환산 비율이 잘못된 것이다(calc 는 총점이 있으면 늘 환산을 낸다) */
export const convGap = (r: { tot: number | null; conv: number | null } | undefined, dash: string): string => (r && r.tot != null && r.conv == null ? "비율 오류" : dash);
