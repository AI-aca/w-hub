// 수업 계획서 › '덜 쓴 과목만': 열어 둔 동안 다 쓴 과목도 목록에 남긴다(내신 성적 입력의 '점수 빈 줄만'과 같은 규칙 — scores/naesin/blank.ts).
//   전에는 마지막 칸의 저장 답이 오는 순간 그 과목이 빠지며 카드가 한 칸 당겨져, 다음 과목에 치던 칸이 그다음 과목의 칸이 됐다(이어 친 글이 그 과목에 저장됨).
const W = { key: "", ids: new Set<number>() };
/** 덜 쓴 과목 + 열어 둔 동안 다 쓴 과목(받은 차례 그대로). key = 학기 · 고른 조건 — 바뀌면 처음부터 다시 거른다 */
export function wipKept<T extends { id: number }>(list: T[], key: string, done: (s: T) => boolean): T[] {
  if (W.key !== key) { W.key = key; W.ids = new Set(); }
  for (const s of list) if (!done(s)) W.ids.add(s.id);
  return list.filter((s) => W.ids.has(s.id));
}
/** 거르기를 다시 고름 · 다른 화면으로 감: 다음에 열 때는 덜 쓴 과목만 */
export const wipForget = (): void => { W.key = ""; };
if (typeof addEventListener === "function") addEventListener("hashchange", wipForget);
