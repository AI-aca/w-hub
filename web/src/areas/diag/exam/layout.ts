// 응시 화면 쪽 나누기(대조서 B-06 — 원본 examPageSize·updateExamGrid): 한 쪽에 보일 문항 수 · 문항 칸의 열 수.
//   학생이 위 띠에서 고르고, 이 PC 에 남긴다(다음 응시자도 같은 모양으로 시작 — 고정 PC). 한 쪽 1문항이 기본(지금까지와 같음).
//   쪽은 문항 차례대로 자른다. 지금 문항(idx)이 든 쪽이 보인다 — 번호판을 누르면 그 문항이 든 쪽으로 가서 그 문항으로 내려간다.
import { html, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";

export interface Layout { /** 한 쪽 문항 수(0 = 모두) */ size: number; /** 문항 칸 열 수 */ cols: 1 | 2 }
export const SIZES = [1, 3, 5, 10, 0] as const;
const KEY = "whub_diag_layout";
export const DEFAULT_LAYOUT: Layout = { size: 1, cols: 1 };

/** 이 PC 에 남긴 모양(없거나 틀리면 기본) */
export function loadLayout(store: Pick<Storage, "getItem"> | null = globalThis.localStorage ?? null): Layout {
  try {
    const v = JSON.parse(store?.getItem(KEY) ?? "null") as Partial<Layout> | null;
    const size = SIZES.includes(v?.size as typeof SIZES[number]) ? v!.size! : DEFAULT_LAYOUT.size;
    return { size, cols: v?.cols === 2 ? 2 : 1 };
  } catch { return { ...DEFAULT_LAYOUT }; }
}
export function saveLayout(l: Layout, store: Pick<Storage, "setItem"> | null = globalThis.localStorage ?? null): void {
  try { store?.setItem(KEY, JSON.stringify(l)); } catch { /* 저장소를 못 써도 이 화면에서는 그대로 */ }
}

/** idx 문항이 든 쪽의 [처음, 끝) 차례와 쪽 번호·쪽 수 */
export function pageOf(idx: number, total: number, size: number): { from: number; to: number; page: number; pages: number } {
  const n = size <= 0 ? Math.max(1, total) : size;
  const pages = Math.max(1, Math.ceil(total / n)), page = Math.min(pages - 1, Math.max(0, Math.floor(idx / n)));
  return { from: page * n, to: Math.min(total, page * n + n), page, pages };
}

/** 위 띠의 쪽 모양 고르기 */
export function layoutPicker(l: Layout, set: (l: Layout) => void): TemplateResult {
  return html`<span class="dx-lay" role="group" aria-label="쪽 모양">
    <label>한 쪽에 <select class="sel" data-testid="dx-size" .value=${live(String(l.size))} @change=${(e: Event) => set({ ...l, size: Number((e.target as HTMLSelectElement).value) })}>
      ${SIZES.map((n) => html`<option value=${String(n)} ?selected=${l.size === n}>${n ? `${n}문항` : "모두"}</option>`)}</select></label>
    <label>열 <select class="sel" data-testid="dx-cols" ?disabled=${l.size === 1} .value=${live(String(l.cols))} @change=${(e: Event) => set({ ...l, cols: (e.target as HTMLSelectElement).value === "2" ? 2 : 1 })}>
      <option value="1" ?selected=${l.cols === 1}>1</option><option value="2" ?selected=${l.cols === 2}>2</option></select></label>
  </span>`;
}
