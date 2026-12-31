// 입시 목록 위에 뜨는 큰 창(뼈대 확정 12절 — 출력물·원본을 '확인'하는 창): 진단 결과표 · 점수 근거 · 자소서 보기 · 생기부 보기.
//   창에도 주소가 있다: 목록 주소 + ?v=<종류>.<학생>.<번호>… — 뒤로 가기는 창을 닫고, 새로 고쳐도 같은 창이 뜨고, 주소를 주면 같은 것이 열린다.
//   [◀ 앞 학생]·[뒤 학생 ▶]는 목록의 지금 차례·거름 그대로(같은 창 종류를 열 수 있는 학생만). 앞·뒤로 옮길 때는 주소를 바꿔 적어(replace) 뒤로 가기 한 번에 목록으로 돌아온다.
//   창에서는 읽고 뽑기만 한다. 고치는 일은 그 화면에서([고치러 가기] — 입력 권한이 있을 때만, fixLink). 공용 창(#156)이 합쳐지면 크기·움직임을 그 부품에 맞춘다.
//   인쇄: 창이 떠 있는 동안 인쇄하면 뒤 목록은 빼고 창 안의 종이만 찍힌다(bigview.css @media print).
import { replaceHash } from "../../shared/core/route";
import { type App, can } from "../../shell/app";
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

/** 창 머리의 [고치러 가기]. 볼 수만 있는 계정은 가도 고칠 것이 없으므로 보이지 않는다(총괄 12-31) */
export const fixLink = (app: App, to: string): TemplateResult => can(app, "admission", "editor") ? html`<a class="btn sm" href=${to}>고치러 가기</a>` : html``;

/** 창을 연 단추. 창이 문서에서 빠지면(닫기·Esc·뒤로 가기 — 주소에서 ?v= 가 빠져 다시 그림) 그 단추로 커서를 돌려준다 */
let opener: HTMLElement | null = null;
/** ref 가 빈 값으로 불림 = 창이 빠졌거나 다시 그리며 새 콜백으로 바뀜. 다음 그림 차례에 열린 큰 창이 없을 때만 닫힌 것으로 본다 */
function gone(): void {
  requestAnimationFrame(() => {
    if (document.querySelector("dialog.bv[open]")) return;
    document.body.classList.remove("bv-on");
    const o = opener; opener = null;
    const at = document.activeElement;
    if (o?.isConnected && (!at || at === document.body)) o.focus({ preventScroll: true });
  });
}

export interface BigNav { prev?: string; next?: string; pos?: string }
export function bigView(o: { label: string; title: string | TemplateResult; close: () => void; nav?: BigNav; tabs?: TemplateResult; actions?: TemplateResult; body: TemplateResult }): TemplateResult {
  // ref 는 새 틀이 문서에 붙기 전에 불릴 수 있다 — 붙은 뒤(다음 그림 차례)에 연다
  const open = (d: HTMLDialogElement) => {
    if (!d.isConnected || d.open) return;
    const at = document.activeElement;
    if (at instanceof HTMLElement && at !== document.body && !d.contains(at)) opener = at; // 연 단추(링크) — 닫으면 커서를 돌려준다(공용 창과 같게)
    d.showModal(); document.body.classList.add("bv-on");
  };
  const show = (el?: Element) => { const d = el as HTMLDialogElement | undefined; if (!d) { gone(); return; } if (d.isConnected) open(d); else requestAnimationFrame(() => open(d)); };
  const nav = o.nav;
  return html`<dialog class="bv" aria-label=${o.label} ${ref(show)}
      @cancel=${(e: Event) => { e.preventDefault(); o.close(); }}
      @click=${(e: Event) => { if (e.target === e.currentTarget) o.close(); }}
      @close=${() => document.body.classList.remove("bv-on")}>
    <div class="bv-h noprint">
      <h2 class="bv-t">${o.title}</h2>
      ${nav ? html`<div class="bv-nav" role="group" aria-label="앞·다음 학생">
        ${nav.prev ? html`<a class="btn sm" href=${nav.prev} @click=${swapTo(nav.prev)}>◀ 앞 학생</a>` : html`<button class="btn sm" disabled>◀ 앞 학생</button>`}
        ${nav.pos ? html`<span class="note">${nav.pos}</span>` : nothing}
        ${nav.next ? html`<a class="btn sm" href=${nav.next} @click=${swapTo(nav.next)}>다음 학생 ▶</a>` : html`<button class="btn sm" disabled>다음 학생 ▶</button>`}</div>` : nothing}
      <div class="sp"></div>${o.actions ?? nothing}
      <button class="btn sm" aria-label="닫기" @click=${o.close}>✕</button>
    </div>
    ${o.tabs ? html`<div class="bv-tabs noprint">${o.tabs}</div>` : nothing}
    <div class="bv-b">${o.body}</div>
  </dialog>`;
}
