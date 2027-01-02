// 저장된 줄의 고르기 칸(학교 · 학년 · 상태): 칸을 펼칠 때 보이던 값과 그 줄의 학생을 적어 둔다 — 펼쳐 둔 사이 다른 분이 바꾼 것을 묻지 않고 덮거나, 바뀐 학생에게 넣지 않게(틀359).
import { leftPick, seenPick, seePick } from "../../../shared/ui/pick_seen";
import { kidLeft, kidOpened } from "./hold_cell";
import { cellKey, D, type Field, kidNow } from "./save";
import { nameOf, type Row } from "./state";

/** @mousedown · @keydown. val = 칸에 보이는 값. 내가 바꾼 이름의 답을 기다리는 줄은 학생을 적지 않는다(묻지 않게) */
export function pickOpen(e: Event, r: Row, f: Field, val: string): void {
  const k = cellKey(r.id, f);
  seePick(e, k, val, 0);
  if (kidNow(r) === (r.student_id ?? "")) kidOpened(e, k, r, nameOf(r));
}
/** @input: 펼칠 때 본 값을 '고치기 전 값'으로 */
export const pickInput = (k: string) => (e: Event): void => { const o = seenPick(k); if (o && D.from(k) === undefined) D.value(k, o.val); D.input(k)(e); };
/** @blur */
export const pickLeft = (k: string) => (e: Event): void => { leftPick(e); kidLeft(k); };
