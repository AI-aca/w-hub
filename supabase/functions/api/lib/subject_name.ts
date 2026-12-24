// 실전특강 과목 이름과 모의고사 영역 이름이 같은 과목인지(원장님 12-25 '과목 선생님이 넣어요' · 총괄 결정 12-25 묶음 나).
//   띄어쓰기는 보지 않고, 생물 = 생명과학 · 지학 = 지구과학. 점수 입력(lib/mock_own.ts · 화면 scores/state.ts) · 평가(weekly/dashboard.ts) · 실전특강 설정이 이 규칙 하나를 쓴다.
const ALIAS: Record<string, string> = { 생물: "생명과학", 지학: "지구과학" };
export const subjKey = (s: string): string => { const n = s.replace(/\s+/g, ""); return ALIAS[n] ?? n; };
export const sameSubj = (a: string, b: string): boolean => subjKey(a) !== "" && subjKey(a) === subjKey(b);
