// 모의고사 › 성적 입력의 학년 고르기 칸: 칸을 펼칠 때(누름 · 글쇠) 보던 값과 응시 줄 판을 적어 둔다.
//   펼쳐 둔 사이 5초 확인이 다른 분의 새 학년을 받아 오면 화면 자료는 새 값이 되는데, 그것을 '고치기 전 값'으로 보내면 본 적 없는 학년을 묻지 않고 덮는다.
const S = { key: "", grade: "", ver: 0, /** 펼쳐져 있는가(그사이 누른 글쇠로는 다시 적지 않는다) */ open: false };
const OPENS = [" ", "Enter", "F4"], MOVES = ["Tab", "Shift", "Control", "Alt", "Escape"];

/** @mousedown · @keydown: 지금 칸에 보이는 학년(보내는 중이면 고른 값)과 판 */
export function seeGrade(e: Event, key: string, grade: string, ver: number): void {
  let open = true;
  if (e instanceof KeyboardEvent) {
    if (S.key === key && S.open) { if (OPENS.includes(e.key) || MOVES.includes(e.key)) S.open = false; return; } // 고르거나 그만둠: 적어 둔 것은 이어 오는 change 가 쓴다
    if (MOVES.includes(e.key)) return;
    open = OPENS.includes(e.key) || e.altKey;
  }
  Object.assign(S, { key, grade, ver, open });
}
/** 내가 고른 학년이 저장됨: 답이 오기 전에 그 칸을 다시 펼쳤으면 본 값은 내 것이므로 판만 새것으로(내가 이어서 고치는 것을 다른 분이 바꿨다고 묻지 않게) */
export const gradeSaved = (key: string, grade: string, ver: number): void => { if (S.key === key && S.grade === grade) S.ver = ver; };
/** @blur */
export const leftGrade = (): void => { S.key = ""; S.open = false; };
/** 고른 때: 그 칸을 펼칠 때 본 것(없으면 null — 지금 자료를 쓴다). 한 번 쓰면 지운다 */
export function seenGrade(key: string): { grade: string; ver: number } | null {
  const s = S.key === key ? { grade: S.grade, ver: S.ver } : null;
  leftGrade();
  return s;
}
