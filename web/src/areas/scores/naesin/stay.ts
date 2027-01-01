// 커서가 머문 칸(틀262 — 떠나지 않아도 1.2초 멈추면 저장): 저장해도 되는 글인가 · 그 칸에 마지막으로 저장된 내 값.
//   저장이 끝나면 쓰던 글 보관(drafts)은 '고치기 전 값'을 놓고 다음에 그릴 때의 저장값으로 다시 잡는다. 떠난 칸은 그래도 되지만, 머문 칸은 사람이 이어 치는 중이다:
//   95 가 저장된 뒤 다른 분이 70 으로 고친 것을 5초 확인이 받아 오면 커서 밑의 글이 70 으로 바뀌고, 모르고 이어 친 글이 70 을 고친 것으로 나가 묻지 않고 덮는다.
//   그래서 칸을 떠날 때까지 내 값(95)을 '고치기 전 값'으로 보낸다 — 그사이 다른 분이 바꿨으면 서버가 겹침을 알려 묻는다.
import type { Field } from "./save";

type Val = string | number | null;
const MINE = new Map<string, Val>();
const LIMIT: Partial<Record<Field, number>> = { teacher_name: 40, achievement: 10, rank_grade: 10, memo: 500 }; // 한도 = 서버 lib/naesin_rows.ts TEXT_MAX
/** 머문 채 저장해도 되는 글: 덜 쳤거나 서버가 받지 않을 점수(빈칸 · 8. · 850), 한도를 넘은 글, 줄을 가르는 상세 과목은 떠날 때만 */
export const whole = (f: Field, v: string): boolean => (f === "score" ? /^(100|\d{1,2}(\.\d)?)$/.test(v) : v.length <= (LIMIT[f] ?? -1));
export const rowSel = (id: number): string => `tr[data-row="${id}"]`;
/** 커서가 그 줄의 그 칸(글 칸)에 있으면 그 칸 */
export function cellAt(aid: number, f: Field): HTMLInputElement | null {
  const a = document.activeElement;
  return a instanceof HTMLInputElement && a.dataset.f === f && a.closest(rowSel(aid)) ? a : null;
}
/** 내 값이 저장됨: 커서가 아직 그 칸이면 붙잡는다 */
export const stayed = (key: string, aid: number, f: Field, v: Val): void => { if (cellAt(aid, f)) MINE.set(key, v); else MINE.delete(key); };
/** 칸을 떠남 · 겹침을 물음 · 내가 다른 길(붙여넣기)로 바꿈 · 로그인이 바뀜: 놓는다 */
export const unstay = (key?: string): void => { if (key === undefined) MINE.clear(); else MINE.delete(key); };
/** 붙잡은 내 값(없으면 undefined. 빈 점수는 null) */
export const stayVal = (key: string): Val | undefined => MINE.get(key);
