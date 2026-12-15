// 입시 목록 위에 뜨는 큰 창(뼈대 확정 12절 — 출력물·원본을 '확인'하는 창): 진단 결과표 · 점수 근거 · 자소서 보기 · 생기부 보기.
//   창에도 주소가 있다: 목록 주소 + ?v=<종류>.<학생>.<번호>… — 뒤로 가기는 창을 닫고, 새로 고쳐도 같은 창이 뜨고, 주소를 주면 같은 것이 열린다.
//   [◀ 앞 학생]·[뒤 학생 ▶]는 목록의 지금 차례·거름 그대로(같은 창 종류를 열 수 있는 학생만). 앞·뒤로 옮길 때는 주소를 바꿔 적어(replace) 뒤로 가기 한 번에 목록으로 돌아온다.
//   창에서는 읽고 뽑기만 한다. 고치는 일은 그 화면에서([고치러 가기]). 공용 창(#156)이 합쳐지면 크기·움직임을 그 부품에 맞춘다.
//   인쇄: 창이 떠 있는 동안 인쇄하면 뒤 목록은 빼고 창 안의 종이만 찍힌다(bigview.css @media print).
import { replaceHash } from "../../shared/core/route";
import "./bigview.css";
import { html, nothing, type TemplateResult } from "lit-html";
import { ref } from "lit-html/directives/ref.js";

/** 이 창을 목록에서 눌러 열었는지(그러면 닫기 = 뒤로 가기, 아니면 = 목록 주소로 바꿔 적기) */
let pushed = false;
export const markOpen = (): void => { pushed = true; };

/** 창 닫기: 목록에서 열었으면 뒤로 가기(창 주소 하나만 쌓였으므로 목록으로 돌아감), 주소로 바로 왔으면 목록 주소로 바꿔 적는다 */
export function closeTo(listHref: string): void {
  if (pushed) { pushed = false; history.back(); } else replaceHash(listHref);
}
/** 앞·뒤 학생: 주소를 바꿔 적는다(뒤로 가기 기록을 늘리지 않음) */
export const swapTo = (h: string) => (e: Event): void => { e.preventDefault(); replaceHash(h); };

export interface BigNav { prev?: string; next?: string; pos?: string }
export function bigView(o: { label: string; title: string | TemplateResult; close: () => void; nav?: BigNav; tabs?: TemplateResult; actions?: TemplateResult; body: TemplateResult }): TemplateResult {
  // ref 는 새 틀이 문서에 붙기 전에 불릴 수 있다 — 붙은 뒤(다음 그림 차례)에 연다
  const open = (d: HTMLDialogElement) => { if (d.isConnected && !d.open) { d.showModal(); document.body.classList.add("bv-on"); } };
  const show = (el?: Element) => { const d = el as HTMLDialogElement | undefined; if (!d) return; if (d.isConnected) open(d); else requestAnimationFrame(() => open(d)); };
  const nav = o.nav;
  return html`<dialog class="bv" aria-label=${o.label} ${ref(show)}
      @cancel=${(e: Event) => { e.preventDefault(); o.close(); }}
      @click=${(e: Event) => { if (e.target === e.currentTarget) o.close(); }}
      @close=${() => document.body.classList.remove("bv-on")}>
    <div class="bv-h noprint">
      <h2 class="bv-t">${o.title}</h2>
      ${nav ? html`<div class="bv-nav" role="group" aria-label="앞뒤 학생">
        ${nav.prev ? html`<a class="btn sm" href=${nav.prev} @click=${swapTo(nav.prev)}>◀ 앞 학생</a>` : html`<button class="btn sm" disabled>◀ 앞 학생</button>`}
        ${nav.pos ? html`<span class="note">${nav.pos}</span>` : nothing}
        ${nav.next ? html`<a class="btn sm" href=${nav.next} @click=${swapTo(nav.next)}>뒤 학생 ▶</a>` : html`<button class="btn sm" disabled>뒤 학생 ▶</button>`}</div>` : nothing}
      <div class="sp"></div>${o.actions ?? nothing}
      <button class="btn sm" aria-label="닫기" @click=${o.close}>✕</button>
    </div>
    ${o.tabs ? html`<div class="bv-tabs noprint">${o.tabs}</div>` : nothing}
    <div class="bv-b">${o.body}</div>
  </dialog>`;
}
