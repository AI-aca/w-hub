// 바로 저장되는 고르기 칸(select): 칸을 펼칠 때(누름 · 글쇠) 보던 값과 그 줄의 판을 적어 둔다. 쓰는 화면: 모의고사 › 성적 입력의 학년 칸 · 모의고사 설정의 문항 영역 칸.
//   펼쳐 둔 사이 뒤에서 도는 확인이 다른 분의 새 값을 받아 오면 화면 자료는 새 값이 되는데, 그것을 '고치기 전 값'으로 보내면 본 적 없는 값을 묻지 않고 덮는다.
// 쓰는 법: html`<select @mousedown=${(e) => seePick(e, 칸 열쇠, 보이는 값, 판)} @keydown=${(e) => seePick(…)} @blur=${leftPick} @change=…>` — 고른 때 seenPick(칸 열쇠)의 val 을 앞 값으로 보낸다.
//   판이 없는 표는 ver 를 0 으로 둔다. 칸 열쇠는 화면마다 겹치지 않아야 한다(칸마다 따로 적어 둔다).
//   잇달아 펼치면 새 칸의 누름이 앞 칸의 떠남보다 먼저 온다. 앞 칸의 고름까지 늦게 와도(시험 크롬에서는 안 남) 앞 칸에서 본 값이 남게 칸마다 적는다.
interface Seen { val: string; ver: number; /** 펼친 칸 */ el: EventTarget | null; /** 펼쳐져 있는가(그사이 누른 글쇠로는 다시 적지 않는다) */ open: boolean }
const S = new Map<string, Seen>();
const OPENS = [" ", "Enter", "F4"], MOVES = ["Tab", "Shift", "Control", "Alt", "Escape"];

/** @mousedown · @keydown: 지금 칸에 보이는 값(보내는 중이면 고른 값)과 판 */
export function seePick(e: Event, key: string, val: string, ver: number): void {
  let open = true;
  if (e instanceof KeyboardEvent) {
    const s = S.get(key);
    if (s?.open && s.el === e.currentTarget) { if (OPENS.includes(e.key) || MOVES.includes(e.key)) s.open = false; return; } // 고르거나 그만둠: 적어 둔 것은 이어 오는 change 가 쓴다
    if (MOVES.includes(e.key)) return;
    open = OPENS.includes(e.key) || e.altKey;
  }
  S.set(key, { val, ver, open, el: e.currentTarget });
}
/** 내가 고른 값이 저장됨: 답이 오기 전에 그 칸을 다시 펼쳤으면 본 값은 내 것이므로 판만 새것으로(내가 이어서 고치는 것을 다른 분이 바꿨다고 묻지 않게) */
export const pickSaved = (key: string, val: string, ver: number): void => { const s = S.get(key); if (s?.val === val) s.ver = ver; };
/** @blur: 떠난 그 칸에 적어 둔 것만 지운다(고름은 떠남보다 먼저 온다) */
export const leftPick = (e: Event): void => { for (const [k, s] of S) if (s.el === e.currentTarget) S.delete(k); };
/** 고른 때: 그 칸을 펼칠 때 본 것(없으면 null — 지금 자료를 쓴다). 한 번 쓰면 지운다 */
export function seenPick(key: string): { val: string; ver: number } | null {
  const s = S.get(key);
  S.delete(key);
  return s ? { val: s.val, ver: s.ver } : null;
}
