// 공용 입력 표 부품(docs/화면_기준.md 4-3): 성적 입력·문항 입력이 같은 틀(머리 고정, 키보드 이동, + 1줄·+ 5줄, 안내 한 줄)을 쓴다.
import { html, nothing, type TemplateResult } from "lit-html";

/** 입력 권한이 없는 분이 입력 화면을 열었을 때 표 위 한 줄(입력 방법 글 대신). what = "점수는"·"문항은" */
export const viewOnlyLine = (what: string): TemplateResult =>
  html`<div class="note" role="note" data-testid="view-only" style="margin:0 0 8px"><b>보기 전용입니다.</b> ${what} 입력 권한이 있는 분이 넣습니다.</div>`;

/** 키보드 이동: Enter·↑·↓ 는 같은 열 위/아래 칸, ←·→ 는 select 이거나 input 양 끝에서 같은 줄 좌/우 칸. 마지막 줄 Enter 는 onEndEnter */
export function gridMove(e: KeyboardEvent, r: number, c: number, opts?: { onEndEnter?: () => void }): void {
  const k = e.key;
  if (k === "Enter" || k === "ArrowDown" || k === "ArrowUp") {
    if (k === "Enter" && e.target instanceof HTMLTextAreaElement) e.preventDefault(); // 표의 글 칸은 한 줄 값 — Enter 는 줄바꿈이 아니라 칸 이동
    const to = k === "ArrowUp" ? r - 1 : r + 1;
    const next = document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[data-gr="${to}"][data-gc="${c}"]`);
    if (next) { e.preventDefault(); next.focus(); if (!(next instanceof HTMLSelectElement)) next.select(); }
    else if (k === "Enter" && opts?.onEndEnter) { e.preventDefault(); opts.onEndEnter(); }
    return;
  }
  if (k === "ArrowLeft" || k === "ArrowRight") {
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) { // 표의 글 칸(textarea — 문항 입력 표 문항 내용·비고)도 입력 칸처럼
      const s = t.selectionStart ?? 0, end = t.selectionEnd ?? 0;
      if (k === "ArrowLeft" && (s > 0 || end > 0)) return;
      if (k === "ArrowRight" && (s < t.value.length || end < t.value.length)) return;
    } else if (!(t instanceof HTMLSelectElement)) return;
    const step = k === "ArrowLeft" ? -1 : 1;
    for (let dc = step; Math.abs(dc) <= 12; dc += step) {
      const next = document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[data-gr="${r}"][data-gc="${c + dc}"]`);
      if (next && !next.disabled) { e.preventDefault(); next.focus(); if (!(next instanceof HTMLSelectElement)) next.select(); return; }
    }
  }
}

export interface GridAdd {
  on1: () => void;
  on5: () => void;
  on10?: () => void;
  disabled?: boolean;
  unit?: string;
}

/** 공용 입력 표: .gridwrap.tbox > table.g + 아래 [+ 1줄][+ 5줄] + 안내 한 줄 */
export function inputGrid(o: {
  label: string;
  cols?: TemplateResult;
  head: TemplateResult;
  body: TemplateResult;
  cls?: string;
  style?: string;
  add?: GridAdd | null;
  note?: string | TemplateResult;
  extra?: TemplateResult;
  /** 보기 전용이면 표 위에 viewOnlyLine(이 값) — 입력 방법(note)은 넘기지 않는다 */
  viewOnly?: string;
}): TemplateResult {
  const unit = o.add?.unit ?? "줄";
  return html`${o.viewOnly ? viewOnlyLine(o.viewOnly) : nothing}
    <div class="gridwrap tbox"><table class=${`g ${o.cls ?? ""}`.trim()} aria-label=${o.label} style=${o.style ?? nothing}>
      ${o.cols ?? nothing}
      <thead>${o.head}</thead>
      <tbody>${o.body}</tbody>
    </table></div>
    ${o.add || o.note || o.extra ? html`<div class="pickbar" style="margin-top:10px">
      ${o.add ? html`
        <button class="btn sm" ?disabled=${!!o.add.disabled} @click=${o.add.on1}>+ 1${unit}</button>
        <button class="btn sm" ?disabled=${!!o.add.disabled} @click=${o.add.on5}>+ 5${unit}</button>
        ${o.add.on10 ? html`<button class="btn sm" ?disabled=${!!o.add.disabled} @click=${o.add.on10}>+ 10${unit}</button>` : nothing}` : nothing}
      ${o.extra ?? nothing}
      ${o.note ? html`<span class="note">${o.note}</span>` : nothing}
    </div>` : nothing}`;
}
