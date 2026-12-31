// 입시 점수의 글 — 점수가 빈 기록(옮겨 온 자료에서 근거가 비었거나 깨진 것)은 어디서나 같은 말로. 0점은 점수다("0점").
//   글 속 = "점수 없음", 표의 점수 칸 = 빈칸(작업공간 B 생기부 목록만 "점수 없음" — 기록이 아예 없는 "진단 전"과 가르려고). 화면은 web/src/shared/core/adm_pt.ts 로 가져다 쓴다.
export const NO_PT = "점수 없음";
export const ptText = (t: number | null | undefined): string => (t == null ? NO_PT : `${t}점`);
