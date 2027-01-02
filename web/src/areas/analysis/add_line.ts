// 내신 › 문항 입력의 새 줄을 서버에 넣는 차례. 새 줄은 하나씩 넣는다: 윗줄 답이 오기 전에 아랫줄을 보내면 '바로 위 저장된 줄'이 윗줄을 건너뛰어,
//   화면은 1·2·3 인데 새로 고치면 줄 순서가 뒤섞였다(12-27).
import type { SheetQ } from "./editor";

let line: Promise<void> = Promise.resolve();
/** 넣은 새 줄 → 서버 줄 번호(화면이 다른 시험으로 옮겨 가 있어도 윗줄을 찾게) */
const made = new WeakMap<SheetQ, number>(), removed = new WeakSet<SheetQ>();

/** 앞 새 줄이 끝난 뒤 fn 을 부른다(fn 은 던지지 않는다) */
export const inLine = (fn: () => Promise<void>): Promise<void> => (line = line.then(fn));
/** 저장된 줄에 붙여넣는 동안 쓴 새 줄은 붙여넣기의 답이 온 뒤에 넣는다. 함께 보내면 붙여넣기의 답(시험 전체)에 그 줄이 없어, 저장은 됐는데 화면에서 사라졌다 */
export const rowsWait = <T,>(fn: () => Promise<T>): Promise<T> => { const p = line.then(fn); line = p.then(() => {}, () => {}); return p; };
export const madeAs = (row: SheetQ, id: number): void => { made.set(row, id); };
/** 모두 비워 서버가 지운 줄의 자리에 남은 빈 줄(그 번호를 잡고 있던 일이 이 줄을 찾게) */
const left = new Map<number, SheetQ>();
export const leftBlank = (id: number, row: SheetQ): SheetQ => { left.set(id, row); return row; };
export const isMade = (row: SheetQ): boolean => made.has(row);
/** 기다리는 사이 [삭제]한 새 줄은 보내지 않는다 */
export const dropNew = (row: SheetQ): void => { removed.add(row); };
export const isDropped = (row: SheetQ): boolean => removed.has(row);
/** 앞서 잡아 둔 줄이 지금 표에서 어느 줄인지(저장 답이 오면 줄이 새 것으로 바뀌므로 번호로 찾는다. 넣는 중이던 새 줄은 받은 번호로) */
export function rowNow(row: SheetQ, rows: SheetQ[]): SheetQ | undefined {
  const id = row.id || made.get(row);
  const now = id ? rows.find((x) => x.id === id) : rows.find((x) => x === row), rest = id && !now ? left.get(id) : undefined;
  return rest ? rowNow(rest, rows) : now;
}
/** 바로 위 저장된 줄의 번호(0 = 맨 위). above = 쓸 때의 윗줄들(지금 화면에 그 줄이 없으면 이것으로) */
export function afterOf(row: SheetQ, rows: SheetQ[], above: SheetQ[]): number {
  const at = rows.indexOf(row);
  for (const x of (at >= 0 ? rows.slice(0, at) : [...above]).reverse()) { const id = x.id || made.get(x); if (id) return id; }
  return 0;
}
