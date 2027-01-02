// 글을 치는 중인 줄은 커서가 떠날 때까지 표의 제자리에 둔다.
//   학교 · 학년을 바꾸고 답이 오기 전에 그 줄의 점수를 치면, 답이 온 순간 줄이 거르기 밖으로 빠지거나 다른 자리로 옮겨 가며 커서가 사라지고
//   그때까지 친 글만 저장된다(55 를 치는데 5). 그래서 커서가 글 칸에 있는 줄은 앞에 그린 자리(앞 줄 · 덩이 · 학교 묶음)에 그대로 그리고, 그 줄을 떠나면 빼거나 옮긴다.
import type { Row } from "./state";
import { rowSel } from "./stay";

type Place = Pick<Row, "level" | "school_name">;
let drawn: number[] = [], pin: ({ id: number } & Place) | null = null;
const was = new Map<number, Place & { sort: string }>();
const sortOf = (r: Row) => [r.level, r.school_id, r.school_name, r.grade_at, r.name, r.name_no].join("|");

/** 그릴 줄(거르고 차례를 세운 것)에 붙잡은 줄을 앞에 그린 자리로 끼운다. all = 그 시험의 줄 모두 */
export function hold(rows: Row[], all: Row[]): Row[] {
  const a = document.activeElement, on = a && a !== document.body; // 커서가 옮겨 가는 참(아직 아무 데도 없음)에는 붙잡은 그대로
  const id = on ? Number(a.closest<HTMLElement>("tr[data-row]")?.dataset.row ?? 0) : pin?.id ?? 0, r = id ? all.find((x) => x.id === id) : undefined, old = was.get(id);
  if (pin?.id !== id || !r) pin = null;
  if (r && old && !pin && a instanceof HTMLInputElement && old.sort !== sortOf(r)) pin = { id, level: old.level, school_name: old.school_name };
  if (r && pin) {
    const rest = rows.filter((x) => x.id !== id), at = new Map(rest.map((x, i) => [x.id, i])), i = drawn.indexOf(id);
    const up = drawn.slice(0, i).reverse().find((x) => at.has(x)), down = drawn.slice(i + 1).find((x) => at.has(x));
    rest.splice(up !== undefined ? at.get(up)! + 1 : down !== undefined ? at.get(down)! : 0, 0, r);
    rows = rest;
  }
  drawn = rows.map((x) => x.id);
  was.clear();
  for (const x of rows) was.set(x.id, { level: x.level, school_name: x.school_name, sort: sortOf(x) });
  return rows;
}
/** 줄을 그릴 덩이(중 · 고)와 학교 묶음: 붙잡은 줄은 앞에 그린 대로 */
export const placeOf = (r: Row): Place => (pin?.id === r.id ? pin : r);
/** 커서가 줄을 떠남: 붙잡았던 줄이면 다시 그려 빼거나 옮긴다. 누르는 중이면 손을 뗀 뒤에(누르던 단추가 움직이면 눌리지 않는다) */
export function leaveRow(e: FocusEvent, redraw: () => void): void {
  const tr = e.currentTarget as HTMLElement, id = pin?.id;
  if (!id || tr.dataset.row !== String(id) || (e.relatedTarget instanceof Node && tr.contains(e.relatedTarget))) return;
  const go = () => void requestAnimationFrame(() => { if (pin?.id !== id || document.activeElement?.closest(rowSel(id))) return; pin = null; redraw(); });
  if (document.querySelector(":active")) addEventListener("pointerup", go, { once: true }); else go();
}
