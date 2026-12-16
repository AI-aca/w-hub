// 관리 화면 표의 좁은 화면(767 이하) 칸 차례(홈·관리 둘러보기 H5 총괄 결정): 첫 칸(좁은 화면에서 고정되는 칸) = 이름,
// 그 다음 가장 중요한 칸이 오게 차례만 바꾼다. 나머지는 공용 표 규칙(표 안에서 옆으로 밀기 + 더 있음 표시)에 맡긴다. 카드 꼴은 만들지 않는다.
import type { Col } from "../../shared/ui/table";

const mq = typeof matchMedia === "function" ? matchMedia("(max-width:767px)") : null;
let watching = false;

/** 좁은 화면이면 order 의 칸을 그 차례로 앞에, 나머지는 원래 차례로 뒤에. 넓이가 경계를 넘으면 다시 그린다 */
export function narrowOrder<T>(cols: Col<T>[], order: string[], redraw: () => void): Col<T>[] {
  if (mq && !watching) { watching = true; mq.addEventListener("change", () => redraw()); }
  if (!mq?.matches) return cols;
  const head = order.map((k) => cols.find((c) => c.key === k)).filter((c): c is Col<T> => !!c);
  return [...head, ...cols.filter((c) => !order.includes(c.key))];
}
