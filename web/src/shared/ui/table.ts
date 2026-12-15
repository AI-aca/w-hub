// 공용 목록 표: 열 정의만 주면 정렬·행 클릭이 된다. 정렬·폭 규칙은 app.css table.t(내용 폭, 가운데 기본, 이름·제목 칸 left). (점수 입력표는 grid.ts — 성적 단계에서)
import { html, nothing, type TemplateResult } from "lit-html";

export interface Col<T> {
  key: string;
  label: string;
  value: (r: T) => string | number | null;
  cell?: (r: T) => TemplateResult | string;
  /** 숫자 칸: 가운데 정렬 그대로, 자릿수 맞춤(tabular-nums) */
  num?: boolean;
  /** 이름·제목처럼 긴 글자 칸: 왼쪽 정렬(나머지 칸은 가운데 — 화면_기준 4-3) */
  left?: boolean;
  /** 긴 글 칸(내용·메모·비고·안내·칩 목록). 좁은 화면에서 이 칸만 띄어쓰기에서 줄바꿈(최소 200px), 나머지 칸은 한 줄(화면_기준 4-3). */
  wrap?: boolean;
}
export interface TableState { sort: string; desc: boolean }

/** 표가 보이는 차례 그대로(정렬 칸·방향). 창의 [◀ 앞 학생]·[뒤 학생 ▶]처럼 표 바깥에서 같은 차례가 필요할 때 */
export function sortRows<T>(rows: T[], cols: Col<T>[], st: TableState): T[] {
  const col = cols.find((c) => c.key === st.sort);
  return col
    ? [...rows].sort((a, b) => {
      const x = col.value(a), y = col.value(b);
      const r = x == null ? 1 : y == null ? -1 : typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ko");
      return st.desc ? -r : r;
    })
    : rows;
}

export function table<T>(rows: T[], cols: Col<T>[], st: TableState, opt: { onRow?: (r: T) => void; redraw: () => void; empty?: string }): TemplateResult {
  const sorted = sortRows(rows, cols, st);
  const click = (k: string) => { st.desc = st.sort === k ? !st.desc : false; st.sort = k; opt.redraw(); };
  // 표 상자(.tbox): 좁은 화면에서 이 상자 안에서만 옆으로 밀린다(화면_기준 4-3)
  return html`<div class="tbox"><table class="t">
    <thead><tr>${cols.map((c) => html`<th @click=${() => click(c.key)} class=${c.left || c.wrap ? "l sort" : "sort"}>${c.label}${st.sort === c.key ? html` <span class="sort-ar">${st.desc ? "▼" : "▲"}</span>` : ""}</th>`)}</tr></thead>
    <tbody>${sorted.length ? sorted.map((r) => html`<tr class=${opt.onRow ? "click" : ""} tabindex=${opt.onRow ? "0" : nothing} @click=${() => opt.onRow?.(r)} @keydown=${(e: KeyboardEvent) => { if (opt.onRow && e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); opt.onRow(r); } }}>
        ${cols.map((c) => html`<td class=${[c.num ? "num" : "", c.left ? "l" : ""].join(" ").trim()} data-wrap=${c.wrap ? "" : nothing}>${c.cell ? c.cell(r) : c.value(r) ?? ""}</td>`)}</tr>`)
      : html`<tr><td colspan=${cols.length} class="empty">${opt.empty ?? "자료가 없습니다."}</td></tr>`}</tbody>
  </table></div>`;
}
