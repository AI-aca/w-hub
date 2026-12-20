// 두 구역 나란히(항목 117 공용 틀 — 총괄 결정 msg_03985a4c924e 4): 12칸 바탕 금(사이 16px) 위에 두 구역을 8+4 또는 6+6 으로 나란히 둔다.
//   구역 하나에 상자 여럿을 위아래로 쌓을 수 있다(구역 = 세로 줄, 상자 사이 16px). 넓은 화면(1100 이상)에서만 나란히, 그 아래는 한 줄로 쌓는다(frame.css .duo).
//   두 구역의 아래 끝은 내용대로(data-flow — 흐름 단, 줄 수가 자료마다 다름). 짧은 표 상자를 옆 구역 높이로 늘려 빈 곳을 남기지 않는다(총괄 msg_2bb2779a0563 3).
//   어느 화면에 무엇을 옆에 둘지는 그 화면의 짜임 글에서 정한다. 빈 곳을 채우려고 상자를 넣지 않는다 — 한쪽 구역이 비면 이 부품을 쓰지 않는다.
import { html, type TemplateResult } from "lit-html";

export type DuoForm = "8+4" | "6+6";

/** wide = 넓은 쪽(8 또는 6) · narrow = 좁은 쪽(4 또는 6). 좁은 화면에서 쌓이는 차례는 wide 먼저 */
export function duo(wide: TemplateResult | TemplateResult[], narrow: TemplateResult | TemplateResult[], form: DuoForm = "8+4"): TemplateResult {
  const [a, b] = form === "6+6" ? ["s6", "s6"] : ["s8", "s4"];
  return html`<div class="duo" data-form=${form} data-flow><div class="duo-col ${a}">${wide}</div><div class="duo-col ${b}">${narrow}</div></div>`;
}
