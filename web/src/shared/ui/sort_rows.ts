// 모의고사 · 내신 결과 표의 칸 머리 정렬 한 벌(종합성적 · 두 시험 합산 · 비교 · 순위별 정리 · 성적 통계 · 학생별 추이 · 우수자 명단). 엑셀도 보이는 차례 그대로 나간다(순위별 정리가 하던 대로).
//   점수는 큰 것부터 · 나머지는 작은 것부터(가나다순), 다시 누르면 거꾸로. 빈 값은 어느 쪽이든 맨 아래, 값이 같으면 처음 차례 그대로.
//   고른 정렬은 다른 화면에 갔다 와도 그대로, 새로 고치면 처음 차례.
import { html, nothing, type TemplateResult } from "lit-html";
import { R9 } from "../core/round1";

export interface Sort { key: string; asc: boolean }
export interface SortBox { sort: Sort | null }
/** 다시 그리기만 쓴다(화면 전체 app 을 넘겨도 됨) */
interface Draw { redraw: () => void }
type V = string | number | null | undefined;
const blank = (v: V): boolean => v == null || v === "" || v === "-" || (typeof v === "number" && Number.isNaN(v));

/** 처음 차례로 놓인 줄을 고른 칸의 차례로(rows 는 그대로 둠). 셈 끝자리만 다른 같은 점수(R9)는 같은 값 */
export function sortBy<T>(rows: T[], val: (r: T) => V, asc: boolean): T[] {
  return rows.map((r) => [r, val(r)] as const).sort(([, x], [, y]) => {
    if (blank(x) || blank(y)) return Number(blank(x)) - Number(blank(y));
    const d = typeof x === "number" && typeof y === "number" ? R9(x - y) : String(x).localeCompare(String(y), "ko");
    return asc ? d : -d;
  }).map(([r]) => r);
}

/** 눌러서 정렬하는 칸 머리. big = 처음 누르면 큰 것부터(점수 · 차이), num = 숫자 칸, span = 세로로 합친 줄 수 */
export function sortTh(app: Draw, st: SortBox, key: string, label: TemplateResult | string, o: { big?: boolean; num?: boolean; cls?: string; span?: number } = {}): TemplateResult {
  const cur = st.sort?.key === key ? st.sort : null;
  return html`<th class="${o.num ? "num " : ""}${o.cls ? o.cls + " " : ""}click" rowspan=${o.span ?? nothing} aria-sort=${cur ? (cur.asc ? "ascending" : "descending") : "none"}
    @click=${() => { st.sort = { key, asc: cur ? !cur.asc : !o.big }; app.redraw(); }}>${label}${cur ? html`<span class="sort-ar"> ${cur.asc ? "▲" : "▼"}</span>` : ""}</th>`;
}

/** 정렬했을 때만 보이는 [처음 차례로] */
export const sortBack = (app: Draw, st: SortBox): TemplateResult | typeof nothing => (st.sort ? html`<button class="btn sm" @click=${() => { st.sort = null; app.redraw(); }}>처음 차례로</button>` : nothing);
