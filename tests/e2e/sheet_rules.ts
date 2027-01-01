// 엑셀 기록표 방식 규칙(항목 186 전의 기본값): 모의 = 시험 환산 평균 · 발표 = 넣은 값(0~5점)의 평균 × 20 · 테스트 = 복습 테스트와 주간 테스트의 평균, 빈 발표 · 모의 0점 · 안 본 테스트는 몫을 뺌.
//   새 과정의 기본은 구성 정리 문서 방식(lib/weekly_eval.ts RULES_DEF)으로 바뀌었다. 엑셀 방식으로 손 계산한 화면 시험은 준비 단계에서 이 규칙을 과정에 저장해 두고 시작한다
//   (지난 과정에 설정 화면에서 엑셀 비율을 적어 두는 것과 같은 길). 새 기본 방식의 끝에서 끝 시험 = lecture_walk.spec.ts.
export const SHEET_MODES = { mock_mode: "avg", act_mode: "grade", test_mode: "review" };
export const SHEET_RULES = {
  ...SHEET_MODES, weights: { att: 5, book: 5, beh: 10, hw: 15, act: 5, test: 25, mock: 35 }, cat_weights: { 수학: 60, 과학: 40 },
  hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 0, alert: { drop: 15, gap: 20, rep: 2, days: 7 }, mock_default: {},
};
