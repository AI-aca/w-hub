// 새 줄 → 저장된 줄로 이어받기: 새 줄을 서버에 만들고 답이 오면 화면의 줄이 저장된 줄로 바뀐다(다른 tr). 그 사이 사람은 계속 치고 있다.
//   커서와 치던 글을 저장된 줄의 같은 칸으로 옮기고(cursorIn · cursorTo), 옮겨 간 칸에서 이어 치는 글은 멈추거나 떠날 때 저장한다(idleSave).
//   두 줄의 칸은 이름(data-f)으로 잇는다. 줄은 고르는 글(예: 'tr[data-new="3"]')로 가리킨다. 내신 성적 입력 · 모의고사 커트라인이 같이 쓴다.
import { after } from "./ui";

export interface Cur { f: string; s: number | null; e: number | null }
type Cell = HTMLInputElement | HTMLSelectElement;

/** 그 줄에 커서가 있으면 어느 칸 · 글 안 어디인지 */
export function cursorIn(row: string): Cur | null {
  const a = document.activeElement as Cell | null;
  if (!a?.dataset.f || !a.closest(row)) return null;
  return a instanceof HTMLInputElement ? { f: a.dataset.f, s: a.selectionStart, e: a.selectionEnd } : { f: a.dataset.f, s: null, e: null };
}
/** 그 줄의 같은 칸으로 커서를 옮긴다. typed = 그 칸에 치던 글(저장된 줄에는 아직 없는 글이면) */
export function cursorTo(row: string, c: Cur, typed?: string): Cell | null {
  const el = document.querySelector<Cell>(`${row} [data-f="${c.f}"]`);
  if (!el || el.disabled) return null;
  if (typed !== undefined) el.value = typed;
  el.focus({ preventScroll: true });
  if (el instanceof HTMLInputElement && c.s != null) el.setSelectionRange(c.s, c.e ?? c.s); // 숫자 칸(type=number)은 자리를 알려 주지 않는다(s = null)
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  return el;
}

/** 한글을 조합하는 중에 칸이 바뀌면 글자가 갈라진다(김 → 기ㅁ). 그 줄에서 조합 중이면 끝나거나 1초 쉴 때까지 기다린다 */
const IME = { on: false, at: 0 }, waits = new Set<() => void>();
for (const t of ["compositionstart", "compositionupdate", "compositionend"]) addEventListener(t, () => {
  IME.on = t !== "compositionend"; IME.at = Date.now();
  if (!IME.on) after(0, () => { for (const w of [...waits]) w(); }); // 마지막 글자의 input 까지 지난 뒤
}, true);
export async function calm(row: string): Promise<void> {
  while (IME.on && cursorIn(row) && Date.now() - IME.at < 1000) await new Promise<void>((ok) => {
    const go = () => { stop(); waits.delete(go); ok(); }, stop = after(1000 - (Date.now() - IME.at), go);
    waits.add(go);
  });
}

/** 커서가 옮겨 간 칸 하나를 지킨다. 코드로 글을 넣은 칸은 더 치지 않고 떠나면 change 가 나지 않으므로, 치기를 멈추거나(ms) 칸을 떠나면 저장을 부른다 */
export interface IdleSave {
  /** 아직 보내지 않은 글이 있음(머리는 '저장 중…', 창 닫기 경고) */
  readonly waiting: boolean;
  /** 지킬 칸을 정한다(앞 칸은 놓음) */
  arm(key: string): void;
  /** 그 칸에 글을 침: 멈추면 save 를 부른다. 지키는 칸이 아니면 아무 일도 하지 않는다. 돌려줌 = 지키는 칸인지 */
  typed(key: string, save: () => void): boolean;
  /** 그 칸을 떠남: 아직 안 보낸 글이 있으면 바로 저장하고 놓는다 */
  leave(key: string): void;
  /** 저장이 따로 시작됨(change) · 로그인이 바뀜 등: 저장하지 않고 놓는다. key 를 주면 그 칸일 때만 */
  drop(key?: string): void;
}
export function idleSave(ms = 700): IdleSave {
  let at = "", off: null | (() => void) = null, go: null | (() => void) = null; // off = 기다리는 저장을 멈추기
  const stop = () => { off?.(); off = null; go = null; };
  const drop = (key?: string) => { if (key === undefined || key === at) { stop(); at = ""; } };
  const run = () => { const f = go, k = at; stop(); f?.(); at = k; }; // 저장이 drop 을 불러도, 아직 그 칸에 있으면 더 치는 글도 이어서
  return {
    get waiting() { return !!off; },
    arm(key) { stop(); at = key; },
    typed(key, save) { if (key !== at) return false; off?.(); go = save; off = after(ms, run); return true; },
    leave(key) { if (key !== at) return; run(); drop(); },
    drop,
  };
}
