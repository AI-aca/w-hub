// 손으로 그리는 표의 정렬 머리 — 공용 표(table.ts)와 같은 화살표 · 같은 누름, 줄 차례는 sortRows 로(빈 값 규칙도 한 곳).
import { html, nothing, type TemplateResult } from "lit-html";
import type { TableState } from "./table";

export type SortTh = (key: string, label: string | TemplateResult, cls?: string, high?: boolean) => TemplateResult;
/** st = 그 표의 정렬 상태(sort '' = 본래 차례). 머리를 누르면 그 칸으로, 한 번 더 누르면 거꾸로.
 *  high = 점수처럼 높은 것을 먼저 볼 칸(table.ts 의 Col.high 와 같은 뜻): 첫 누름이 내림차순 */
export const sortTh = (st: TableState, redraw: () => void): SortTh => (key, label, cls = "", high = false) =>
  html`<th class=${`${cls} sort`.trim()} @click=${() => { st.desc = st.sort === key ? !st.desc : high; st.sort = key; redraw(); }}>${label}${st.sort === key ? html`<span class="sort-ar"> ${st.desc ? "▼" : "▲"}</span>` : nothing}</th>`;
