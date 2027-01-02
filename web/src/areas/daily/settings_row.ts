// 일일보고 설정의 표 줄 지키기(틀319): 답이 늦거나 다른 분의 고침이 실려 와 줄이 늘거나 빠지거나 자리가 바뀌어도, 치던 칸이 '보고 있던 그 줄'이게 한다.
//   전에는 줄을 몇 번째인지로 그려, 이어 친 글이 다른 날의 기준값이나 다른 비용 구분의 이름에 들어갔다.
import { toast } from "../../shared/ui/ui";

let seq = 0;
/** 비용 구분의 줄 열쇠(목록에는 번호가 없어 이름마다 하나 붙인다) */
const KEYS = new Map<string, number>();
/** 그릴 차례대로의 열쇠. firstOf = 이름을 바꾸는 저장이 도는 동안의 처음 이름. 같은 줄로 보이는 이름이 둘이면 뒤엣것은 제 이름으로 */
export function methodKeys(ms: string[], firstOf: (m: string) => string): string[] {
  const seen = new Set<string>();
  return ms.map((m) => {
    const f = firstOf(m);
    let id = KEYS.get(f);
    if (id === undefined) KEYS.set(f, id = ++seq);
    let k = String(id);
    while (seen.has(k)) k += "+";
    seen.add(k);
    return k;
  });
}
/** 이름 바꾸기가 끝남: 새 이름이 그 줄의 열쇠를 잇는다(열쇠가 바뀌면 칸이 새로 그려져 커서를 잃는다) */
export function methodRenamed(from: string, to: string): void {
  const id = KEYS.get(from);
  if (id === undefined || from === to) return;
  KEYS.delete(from); KEYS.set(to, id);
}

/** 설정의 두 표와 일별의 두 표(그날 줄 · 비용 지출)를 그리기 앞에 부른다: 커서가 있는 줄의 자리가 옮겨지면 브라우저가 커서를 놓는다 → 그린 뒤 그 칸 · 그 글자 자리로 되돌린다.
 *  치던 줄이 지워졌으면(다른 분이 지움) 칸이 사라지므로, 저장하지 못한 글을 [닫기]까지 보인다. data-was = 그 칸의 저장된 값 */
export function keepCursor(): void {
  const a = document.activeElement;
  if (!(a instanceof HTMLInputElement) || !a.closest(".daily-base, .daily-meth, .daily-ent, .daily-exp") || a.dataset.was === undefined) return;
  const was = a.dataset.was, s = a.selectionStart, e = a.selectionEnd, box = a.closest("table");
  queueMicrotask(() => {
    if (!a.isConnected) { if (box?.isConnected && a.value.trim() && a.value !== was) toast(`쓰던 줄이 지워져 이 글은 저장하지 않았습니다: ‘${a.value.trim()}’`, "bad", { keep: true }); return; }
    if (document.activeElement !== document.body) return;
    a.focus({ preventScroll: true });
    if (s != null) a.setSelectionRange(s, e);
    // 커서를 다시 놓으면 브라우저는 그 앞에 친 글의 change 를 내지 않는다 → 나갈 때 한 번도 내지 않았으면 대신 낸다
    let told = false;
    a.addEventListener("change", () => { told = true; }, { once: true });
    a.addEventListener("blur", () => { if (!told && a.value !== a.dataset.was) a.dispatchEvent(new Event("change", { bubbles: true })); }, { once: true });
  });
}
