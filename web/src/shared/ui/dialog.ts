// 공용 창 부품(화면_기준 4-6): 가운데 창(openDialog) · 옆 창(openSheet) · 확인 창(ask).
// 셋 다 같은 규칙: [닫기]·Esc·바깥 누르기로 닫힘, 커서는 창 안에만, 닫으면 연 단추로 커서가 돌아감, 뒤 화면은 안 움직임,
// 좁은 화면(767 이하)은 화면 가득, 움직임은 변수(--dur-*·--ease-*). 창 위에 겹칠 수 있는 것은 확인 창(ask)뿐이다.
import { html, nothing, render, type TemplateResult } from "lit-html";
import { logo } from "../core/brand";
import { parseRoute } from "../core/route";

export type DialogSize = "s" | "m" | "l";
export interface DialogOpt {
  /** 창 크기: s 작음(확인·짧은 안내) · m 보통(입력 한 묶음, 기본) · l 큼(표·사용법) */
  size?: DialogSize;
  /** 입력이 바뀐 채 닫으려 하면 ask() 로 한 번 묻는다. 저장 뒤 닫기(close)는 묻지 않는다 */
  dirty?: () => boolean;
  /** 머리 줄 단추(제목 오른쪽). 주면 ✕ 대신 [닫기] 글자 단추(출력물 보기 창) */
  tools?: () => TemplateResult;
  /** 머리에 그 작업공간의 출력물 로고(사용 안내 창, 화면_기준 4-9) */
  logo?: boolean;
  /** 창에 붙일 class */
  className?: string;
  /** 닫힌 뒤(어떤 길로 닫혀도 한 번) */
  onClose?: () => void;
}
/** body 에 넘기는 것: close(바로 닫기 — 저장 뒤 등), redraw(다시 그리기), cancel(사람이 닫기 — 바뀐 것이 있으면 묻는다) */
export type DialogBody = (close: () => void, redraw: () => void, cancel: () => void) => TemplateResult;
export interface DialogHandle { close: () => void; redraw: () => void; cancel: () => void }

let openCount = 0;
/** 뒤 화면 멈추기: 창이 하나라도 열려 있으면 html 에 dlg-open */
const lock = (on: boolean) => {
  openCount = Math.max(0, openCount + (on ? 1 : -1));
  document.documentElement.classList.toggle("dlg-open", openCount > 0);
};

/** CSS 변수의 시간(예: '200ms')을 ms 숫자로 */
export const cssMs = (name: string, dflt: number): number => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(v);
  return Number.isFinite(n) ? (v.endsWith("ms") ? n : v.endsWith("s") ? n * 1000 : n) : dflt;
};
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 닫힐 때의 움직임: 창은 바로 없애고(시험·다음 창이 옛 창을 잡지 않게) 같은 자리에 빈 판만 잠깐 남겨 사라지게 한다.
 *  '움직임 줄이기'면 판을 만들지 않는다. 시간·곡선은 변수(--dur-*·--ease-in) */
function ghost(d: HTMLDialogElement, sheet: boolean): void {
  const r = d.getBoundingClientRect();
  if (!r.width || reduced() || !("animate" in Element.prototype)) return;
  const g = document.createElement("div");
  g.className = "dlg-ghost" + (sheet ? " sheet" : "");
  g.setAttribute("aria-hidden", "true");
  g.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
  document.body.appendChild(g);
  const ease = getComputedStyle(document.documentElement).getPropertyValue("--ease-in").trim() || "ease-in";
  const frames = sheet ? [{ transform: "translateX(0)" }, { transform: "translateX(100%)" }] : [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.98)" }];
  const an = g.animate(frames, { duration: cssMs(sheet ? "--dur-mid" : "--dur-fast", 150), easing: ease, fill: "forwards" });
  void an.finished.then(() => g.remove(), () => g.remove());
}

function mount(kind: "dialog" | "sheet", title: string, head: () => TemplateResult, body: DialogBody, opt: DialogOpt & { confirm?: boolean; className?: string; onClose?: () => void }): DialogHandle & { el: HTMLDialogElement } {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const d = document.createElement("dialog");
  d.className = [kind === "sheet" ? "sheet" : "dlg size-" + (opt.size ?? "m"), opt.confirm ? "confirm" : "", opt.className ?? ""].filter(Boolean).join(" ");
  d.setAttribute("aria-label", title);
  document.body.appendChild(d);
  let shut = false;
  const close = () => {
    if (shut) return;
    shut = true;
    ghost(d, kind === "sheet");
    if (d.open) d.close();
    d.remove();
    lock(false);
    opt.onClose?.();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };
  let asking = false;
  const cancel = () => {
    if (shut || asking) return;
    if (!opt.dirty?.()) { close(); return; }
    asking = true;
    void ask("닫을까요?", "고친 내용이 저장되지 않았습니다. 닫으면 고친 내용이 없어집니다.", "버리고 닫기").then((y) => { asking = false; if (y) close(); });
  };
  const redraw = () => { if (!shut) render(html`${head()}${body(close, redraw, cancel)}`, d); };
  d.addEventListener("cancel", (e) => { e.preventDefault(); cancel(); });
  // 커서 가두기: 창 안 마지막 칸에서 Tab 이면 첫 칸으로, 첫 칸에서 Shift+Tab 이면 마지막 칸으로(브라우저 주소 칸으로 빠지지 않게)
  d.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const f = [...d.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.hasAttribute("disabled") && x.getClientRects().length > 0);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1], at = document.activeElement;
    if (e.shiftKey && (at === first || !d.contains(at))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !d.contains(at))) { e.preventDefault(); first.focus(); }
  });
  // 바깥(어두운 바탕) 누르기: 누름과 뗌이 둘 다 바탕일 때만(창 안 글을 끌어 고르다 바깥에서 뗀 것은 닫지 않는다).
  // 입력 칸이 있는데 dirty 를 넘기지 않은 창(아직 옮기지 않은 화면)은 바깥 누르기로 닫지 않는다 — 고치던 값이 묻지도 않고 사라지지 않게
  let downOut = false;
  const outsideOk = () => !!opt.dirty || !d.querySelector(".db :is(input,select,textarea)");
  d.addEventListener("pointerdown", (e) => { downOut = e.target === d; });
  d.addEventListener("click", (e) => { if (e.target === d && downOut && outsideOk()) cancel(); downOut = false; });
  redraw();
  d.showModal();
  lock(true);
  // 처음 커서: 본문의 첫 입력 칸(없으면 브라우저 기본 = 창 안 첫 단추)
  d.querySelector<HTMLElement>(".db :is(input:not([type=checkbox]):not([disabled]),select:not([disabled]),textarea:not([disabled]))")?.focus();
  return { el: d, close, redraw, cancel };
}

const FOCUSABLE = "a[href],button,input,select,textarea,[tabindex]:not([tabindex=\"-1\"])";
const closeBtn = (cancel: () => void) => html`<button class="btn sm dlg-x" @click=${cancel} aria-label="닫기">✕</button>`;

/** 가운데 창 하나를 띄운다. body 는 열려 있는 동안 redraw() 로 다시 그린다.
 *  body 는 <div class="db">(본문 — 이것만 스크롤) 와 <div class="df">(아래 줄 — 주 단추 하나는 오른쪽 끝) 를 그린다. */
export function openDialog(title: string, body: DialogBody, opt: DialogOpt = {}): DialogHandle {
  let h: DialogHandle | null = null;
  const lg = opt.logo ? logo(parseRoute().ws, "doc") : null;
  const m = mount("dialog", title, () => html`<div class="dh">${lg ? html`<img class="dlg-logo" src=${lg.url} alt="">` : nothing}<h2>${title}</h2><div class="sp"></div>${opt.tools
    ? html`${opt.tools()}<button class="btn" @click=${() => h?.cancel()}>닫기</button>` : closeBtn(() => h?.cancel())}</div>`, body, opt);
  h = m;
  return { close: m.close, redraw: m.redraw, cancel: m.cancel };
}

/** 사용 안내 창: 큰 창 + 머리에 그 작업공간의 출력물 로고(있을 때) */
export const openHelp = (title: string, body: DialogBody): DialogHandle => openDialog(title, body, { size: "l", logo: true });

/** 옆 창(오른쪽에서 나옴, 폭 하나). head 는 제목 아래 작은 글(subtitle)까지. 주소가 바뀌면 닫는다 */
export function openSheet(title: string, body: DialogBody, opt: { subtitle?: () => TemplateResult | string; dirty?: () => boolean; className?: string } = {}): DialogHandle {
  let h: DialogHandle | null = null;
  const m = mount("sheet", title, () => html`<div class="dh"><div><h2>${title}</h2>${opt.subtitle ? html`<div class="note">${opt.subtitle()}</div>` : ""}</div>
    <div class="sp"></div>${closeBtn(() => h?.cancel())}</div>`, body, opt);
  const onHash = () => m.close();
  addEventListener("hashchange", onHash);
  const close = () => { removeEventListener("hashchange", onHash); m.close(); };
  h = { close, redraw: m.redraw, cancel: m.cancel };
  return h;
}

/** 확인 창(브라우저 confirm 대신). 다른 창 위에 겹칠 수 있는 유일한 창 */
export function ask(title: string, msg: string, okLabel = "확인"): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v: boolean) => { if (!done) { done = true; resolve(v); } };
    const m = mount("dialog", title, () => html`<div class="dh"><h2>${title}</h2><div class="sp"></div>${closeBtn(() => { fin(false); m.close(); })}</div>`,
      (close) => html`<div class="db">${msg}</div>
      <div class="df"><button class="btn" @click=${() => { fin(false); close(); }}>취소</button>
      <button class="btn pri" @click=${() => { fin(true); close(); }}>${okLabel}</button></div>`, { size: "s", confirm: true, onClose: () => fin(false) });
    void m;
  });
}
