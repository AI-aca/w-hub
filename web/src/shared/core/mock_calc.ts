// 모의고사 계산은 서버와 한 파일을 같이 쓴다(supabase/functions/api/lib/mock_calc.ts). 화면은 여기서 가져다 쓴다.
// 옛 모의고사 원본 계산과 차이 0 은 tests/server/mock_calc_test.ts 가 확인한다. 화면에서 계산 규칙을 따로 만들지 않는다.
export * from "../../../../supabase/functions/api/lib/mock_calc";
