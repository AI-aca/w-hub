// 공용 목록 표: 열 정의만 주면 정렬·행 클릭이 된다. 정렬·폭 규칙은 app.css table.t(내용 폭, 가운데 기본, 이름·제목 칸 left). (점수 입력표는 grid.ts — 성적 단계에서)
import { html, nothing, type TemplateResult } from "lit-html";
import { repeat } from "lit-html/directives/repeat.js";
import { blankLast } from "../core/blank_last";

export interface Col<T> {
  key: string;
  label: string;
  value: (r: T) => string | number | null;
  cell?: (r: T) => TemplateResult | string;
  /** 숫자 칸: 가운데 정렬 그대로, 자릿수 맞춤(tabular-nums) */
  num?: boolean;
  /** 점수 칸: 머리를 처음 누르면 높은 것부터(나머지 칸은 가나다 · 이른 날 · 1등부터 — 총괄 12-30) */
  high?: boolean;
  /** 이름·제목처럼 긴 글자 칸: 왼쪽 정렬(나머지 칸은 가운데 — 화면_기준 4-3) */
  left?: boolean;
  /** 긴 글 칸(내용·메모·비고·안내·칩 목록). 좁은 화면에서 이 칸만 띄어쓰기에서 줄바꿈(최소 200px), 나머지 칸은 한 줄(화면_기준 4-3). */
  wrap?: boolean;
  /** wrap 과 같이: 글이 짧은 칸 — 꺾임은 그대로, 맞춤만 가운데 */
  mid?: boolean;
  /** 내용 폭 칸(이름·학교처럼 짧고 늘 보는 칸): 표가 넓어져도 늘지 않는다. 남는 폭은 나머지 칸이 나눠 가진다(항목 117 표 규칙) */
  fit?: boolean;
  /** 줄의 할 일 칸(단추·링크): 내용 폭으로 표 오른쪽 끝에 붙고 왼쪽 맞춤 — 줄마다 단추 시작 자리가 같다 */
  act?: boolean;
  /** 센터 칸: 볼 수 있는 센터가 하나뿐인 계정에서는 그리지 않는다(soleCenter — 항목 117 총괄 msg_e5e7a4d3bfdf 2) */
  center?: boolean;
  /** 칸 몫(표 폭의 %). 한 칸이라도 주면 1100 이상에서 칸 폭이 자료와 무관하게 고정된다(표에 .steady — frame.css): 정렬 · 거르기 · 검색으로 보이는 줄이 바뀌어도 그대로.
   *  몫을 주지 않은 칸은 남는 폭을 받는다(늘 한 칸은 비워 둔다). 폭보다 긴 글은 꺾인다 */
  w?: number;
  /** 머리 칸에 글자 대신 그릴 것(예: 고르기 칸 머리의 '모두 고르기' 체크 — 모의고사 성적표와 같은 꼴). 주면 그 머리는 눌러도 정렬하지 않는다. label 은 이름(aria)으로 남는다 */
  head?: TemplateResult;
}
export interface TableState { sort: string; desc: boolean }
/** 줄의 값을 보지 않는 칸(value: () => null — [고치기] · [삭제] 같은 단추 칸)은 차례를 매길 것이 없다: 머리를 눌러도 정렬하지 않는다 */
export const canSort = <T>(c: Pick<Col<T>, "value">): boolean => c.value.length > 0;

/** 표가 보이는 차례 그대로(정렬 칸·방향). 빈 값은 어느 방향이든 맨 아래(blank_last.ts). 창의 [◀ 앞 학생]·[뒤 학생 ▶]처럼 표 바깥에서 같은 차례가 필요할 때 */
export function sortRows<T>(rows: T[], cols: Col<T>[], st: TableState): T[] {
  const col = cols.find((c) => c.key === st.sort);
  return col
    ? [...rows].sort((a, b) => blankLast(col.value(a), col.value(b), st.desc))
    : rows;
}

// 볼 수 있는 센터가 하나뿐인 계정인가(화면을 그릴 때마다 main.ts 가 정함). 목록 표의 센터 칸은 이 값 하나로 빼고 그린다 —
// 열 정의(Col.center)로 그리는 표는 table() 이, 표를 손으로 그리는 곳은 soleCenter() 를 물어 센터 칸을 뺀다
let sole = false;
export const setSoleCenter = (v: boolean): void => { sole = v; };
export const soleCenter = (): boolean => sole;

const narrowMq = typeof matchMedia === "function" ? matchMedia("(max-width:767px)") : null;
let narrowRedraw: (() => void) | null = null;
narrowMq?.addEventListener("change", () => narrowRedraw?.());
/** 좁은 폭 차례(opt.narrow = 칸 열쇠 차례): 좁은 화면(767px 아래)이면 그 칸들을 그 차례로 맨 앞에, 나머지 칸은 본래 차례로 뒤에.
 *  줄 끝 단추가 그 줄의 주된 일인 목록에서 이름 다음에 단추가 보이게(옆으로 밀지 않고). CSS order 가 아니라 그리는 차례 자체를 바꿔 Tab 차례도 보이는 차례와 같다.
 *  넓은 화면은 그대로. 폭이 바뀌면 그 표를 다시 그린다 */
function narrowOrder<C extends { key: string }>(cols: C[], keys: string[] | undefined, redraw: () => void): C[] {
  if (!keys?.length) return cols;
  narrowRedraw = redraw;
  if (!narrowMq?.matches) return cols;
  const first = keys.map((k) => cols.find((c) => c.key === k)).filter((c): c is C => !!c);
  return [...first, ...cols.filter((c) => !first.includes(c))];
}

/** 손으로 그리는 표의 좁은 폭 차례: 머리 글자 차례(heads)에서 keys 칸을 앞으로 옮긴 칸 번호 차례(넓은 화면은 그대로). 폭이 바뀌면 redraw */
export function narrowIdx(heads: string[], keys: string[], redraw: () => void): number[] {
  return narrowOrder(heads.map((h, i) => ({ key: h, i })), keys, redraw).map((c) => c.i);
}

export function table<T>(rows: T[], allCols: Col<T>[], st: TableState, opt: { onRow?: (r: T) => void; redraw: () => void; empty?: string | TemplateResult; narrow?: string[]; wide?: boolean; /** 꺾고 여백을 8px 로 줄여도 넓은 표: 이 표만 6px 까지(frame.css .dense) */ dense?: boolean; label?: string; rowCls?: (r: T) => string;
  /** 줄마다 하나뿐인 번호. 주면 줄을 차례가 아니라 이 번호로 그린다 — 칸에서 바로 저장하는 표: 저장 답이 와 줄이 빠지거나 차례가 바뀌어도 열어 둔 칸이 다른 줄의 칸이 되지 않는다 */ rowKey?: (r: T) => string | number }): TemplateResult {
  const cols = narrowOrder(sole ? allCols.filter((c) => !c.center) : allCols, opt.narrow, opt.redraw);
  const sorted = sortRows(rows, cols, st);
  const click = (c: Col<T>) => { st.desc = st.sort === c.key ? !st.desc : !!c.high; st.sort = c.key; opt.redraw(); };
  const row = (r: T) => html`<tr class=${[opt.onRow ? "click" : "", opt.rowCls?.(r) ?? ""].filter(Boolean).join(" ")} tabindex=${opt.onRow ? "0" : nothing} @click=${() => opt.onRow?.(r)} @keydown=${(e: KeyboardEvent) => { if (opt.onRow && e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); opt.onRow(r); } }}>
        ${cols.map((c) => html`<td class=${[c.num ? "num" : "", c.left ? "l" : "", c.fit ? "fit" : "", c.act ? "act" : ""].join(" ").trim()} data-wrap=${c.wrap ? (c.mid ? "mid" : "") : nothing}>${c.cell ? c.cell(r) : c.value(r) ?? ""}</td>`)}</tr>`;
  // 표 상자(.tbox): 좁은 화면에서 이 상자 안에서만 옆으로 밀린다(화면_기준 4-3). 칸이 8개 이상이면 .many(1600 아래 칸 양옆 12px — 화면_기준 4-11)
  return html`<div class="tbox"><table class=${["t", opt.wide ? "wide" : "", opt.dense ? "dense" : "", cols.length >= 8 ? "many" : "", cols.some((c) => c.w) ? "steady" : ""].filter(Boolean).join(" ")} ?data-narrow=${!!opt.narrow?.length} aria-label=${opt.label ?? nothing}>
    <thead><tr>${cols.map((c) => c.head ? html`<th class=${[c.fit ? "fit" : "", c.act ? "act" : ""].filter(Boolean).join(" ")} aria-label=${c.label}>${c.head}</th>` : html`<th @click=${canSort(c) ? () => click(c) : nothing} style=${c.w ? `--w:${c.w}%` : nothing} class=${[c.left || c.wrap ? "l" : "", c.wrap ? "w" : "", c.fit ? "fit" : "", c.act ? "act" : "", canSort(c) ? "sort" : ""].filter(Boolean).join(" ")}>${c.label}${st.sort === c.key ? html`<span class="sort-ar"> ${st.desc ? "▼" : "▲"}</span>` : ""}</th>`)}</tr></thead>
    <tbody>${sorted.length ? opt.rowKey ? repeat(sorted, opt.rowKey, row) : sorted.map(row)
      : html`<tr><td colspan=${cols.length} class="empty">${opt.empty ?? "자료가 없습니다."}</td></tr>`}</tbody>
  </table></div>`;
}
