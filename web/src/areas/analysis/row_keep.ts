// 문항 입력 표의 줄 지키기: 답을 기다리는 사이 윗줄이 빠지거나 늘거나 자리가 바뀌어도, 치던 칸과 붙여넣을 줄이 '보고 있던 그 문항'이게 한다.
//   전에는 줄을 몇 번째인지로 그리고 찾아서, 윗줄이 지워지면 커서 밑의 칸이 아랫 문항이 되고(이어 친 글이 그 문항에 저장됨) 붙여넣은 표가 한 줄 아래에 들어갔다.
//   줄 열쇠 = 서버 번호. 새 줄은 보낸 열쇠(ck)이고, 번호를 받은 뒤에도 그 열쇠를 이어 쓴다(열쇠가 바뀌면 칸이 새로 그려져 커서를 잃는다).
import { toast } from "../../shared/ui/ui";
import type { QField } from "../../shared/core/paper_calc";
import { cKey, D, E, makeBlank, nextNo, type SheetQ } from "./editor";
import { rowNow } from "./add_line";

const KEYS = new Map<string, string>(); // 번호를 받은 새 줄(q번호) · 비워서 지워진 줄 자리에 남은 빈 줄(ck) → 처음 열쇠
const own = (x: SheetQ): string => (x.id ? `q${x.id}` : x.ck ?? "");
const rowKey = (x: SheetQ): string => KEYS.get(own(x)) ?? own(x);
/** old 자리에 now 가 들어섬(새 줄이 번호를 받음 · 비운 줄이 빈 줄로 남음): 같은 줄로 그린다 */
export const sameRow = (old: SheetQ, now: SheetQ): void => { KEYS.set(own(now), rowKey(old)); };
/** 그릴 줄과 열쇠. 같은 열쇠가 둘이면(답을 잃은 새 줄을 다시 보내 이미 있는 줄을 받음) 뒤엣것에 표를 붙인다 */
export function keyed(rows: SheetQ[]): { k: string; row: SheetQ; i: number }[] {
  const seen = new Set<string>();
  return rows.map((row, i) => { let k = rowKey(row); while (seen.has(k)) k += "+"; seen.add(k); return { k, row, i }; });
}
/** 표를 그리기 앞에 부른다: 커서가 있는 줄의 자리가 옮겨지면 브라우저가 커서를 놓는다 → 그린 뒤 그 칸 · 그 글자 자리로 되돌린다.
 *  치던 줄 자체가 지워졌으면(다른 분이 지움) 칸이 사라지므로, 저장하지 못한 글을 [닫기]까지 보인다 */
export function keepCursor(): void {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || !a.closest("table.qin")) return;
  const text = a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement ? a : null, s = text?.selectionStart ?? null, e = text?.selectionEnd ?? null;
  const qid = Number(a.closest<HTMLElement>("tr[data-qid]")?.dataset.qid), pid = E.paper?.id, was = qid && text?.dataset.f ? D.from(cKey(qid, text.dataset.f as QField)) : undefined;
  queueMicrotask(() => {
    const mine = text?.value.trim() ?? "";
    if (!a.isConnected && was !== undefined && mine && mine !== was.trim() && E.paper?.id === pid && !E.rows.some((x) => x.id === qid)) toast(`쓰던 줄이 지워져 이 글은 저장하지 않았습니다: ‘${mine}’`, "bad", { keep: true });
    if (!a.isConnected || document.activeElement === a || document.activeElement !== document.body) return;
    a.focus({ preventScroll: true });
    if (!text) return;
    if (s != null) text.setSelectionRange(s, e ?? s);
    text.addEventListener("blur", () => text.dispatchEvent(new Event("change", { bubbles: true })), { once: true }); // 커서를 다시 놓으면 브라우저는 그 앞에 친 글의 change 를 내지 않는다(같은 글이면 저장이 저절로 거른다)
  });
}
/** 붙여넣을 줄들: 누른 때에 보이던 줄(seen)이 지금 표에서 어느 줄인지 + 모자라 더 만드는 줄. 그사이 지워진 줄이 있으면 null */
export function pasteRows(seen: SheetQ[], n: number, rows: SheetQ[]): { to: SheetQ[]; extra: SheetQ[] } | null {
  const to: SheetQ[] = [], extra: SheetQ[] = [];
  for (let i = 0; i < n; i++) {
    const was = seen[i] as SheetQ | undefined, now = was && rowNow(was, rows);
    if (was?.id && !now) return null;
    if (now) to.push(now);
    else { const add = was ?? makeBlank(nextNo([...rows, ...extra])); extra.push(add); to.push(add); } // 아직 쓰지 않은 빈 줄은 새로 받으면 화면에서 빠진다
  }
  return { to, extra };
}
