// 공용 창 부품(화면_기준 4-6): 가운데 창(openDialog) · 옆 창(openSheet) · 확인 창(ask).
// 셋 다 같은 규칙: [닫기]·Esc·바깥 누르기·아래 줄 [취소]로 닫힘 — 창 안 입력 칸을 고쳤으면 먼저 묻는다(화면이 dirty 를 넘기면 그것이 앞선다),
// 커서는 창 안에만, 닫으면 연 단추로 커서가 돌아감, 뒤 화면은 안 움직임, 화면(주소의 경로)을 옮기면 닫힘,
// 좁은 화면(767 이하)은 화면 가득, 움직임은 변수(--dur-*·--ease-*). 창 위에 겹칠 수 있는 것은 확인 창(ask)뿐이다.
// 알림(toast)은 열린 창이 있으면 맨 위 창 안으로 옮겨 늘 보이고 읽히게 하고, 실패 알림은 그 창의 오류 줄에도 적는다(#156 검수 M-1).
import { html, nothing, render, type TemplateResult } from "lit-html";
import { logo } from "../core/brand";
import { parseRoute } from "../core/route";

export type DialogSize = "s" | "m" | "l";
export interface DialogOpt {
  /** 창 크기: s 작음(확인·짧은 안내) · m 보통(입력 한 묶음, 기본) · l 큼(표·사용법) */
  size?: DialogSize;
  /** 고친 것이 있는지(있으면 닫을 때 ask() 로 묻는다). 넘기지 않으면 창이 스스로 본다: 열린 뒤 본문의 입력 칸·고르기 칸·체크 칸이 바뀌었고
   *  그 칸이 아직 창 안에 있으면 고친 것(찾기 칸 type=search·data-nodirty 는 빼고). 저장 뒤 닫기(close)는 묻지 않는다 */
  dirty?: () => boolean;
  /** 머리 줄 단추(제목 오른쪽). 주면 ✕ 대신 [닫기] 글자 단추(출력물 보기 창) */
  tools?: () => TemplateResult;
  /** 머리에 그 작업공간의 출력물 로고(사용 안내 창, 화면_기준 4-9) */
  logo?: boolean;
  /** 창에 붙일 class */
  className?: string;
  /** 닫힌 뒤(어떤 길로 닫혀도 한 번) */
  onClose?: () => void;
  /** 주소가 바뀔 때 닫기를 화면이 스스로 한다(출력물 보기 창 — 사람이 닫았는지 주소로 닫혔는지를 화면이 가려야 해서). 없으면 경로가 바뀌면 닫힘 */
  ownRoute?: boolean;
}
/** body 에 넘기는 것: close(바로 닫기 — 저장 뒤 등), redraw(다시 그리기), cancel(사람이 닫기 — 바뀐 것이 있으면 묻는다) */
export type DialogBody = (close: () => void, redraw: () => void, cancel: () => void) => TemplateResult;
export interface DialogHandle { close: () => void; redraw: () => void; cancel: () => void }

/** 열린 창(연 차례) — 뒤 화면 멈춤·알림 자리·Esc 는 늘 이 목록에서 계산한다(켜고 끄는 셈이 어긋나 멈춤이 남지 않게 — #156 검수 H-1) */
interface Live { d: HTMLDialogElement; cancel: () => void; close: () => void; err: (m: string) => void; plain: boolean }
const OPEN: Live[] = [];
const top = (): Live | undefined => OPEN[OPEN.length - 1];
function sync(): void {
  for (let i = OPEN.length - 1; i >= 0; i--) if (!OPEN[i].d.isConnected) OPEN.splice(i, 1);
  document.documentElement.classList.toggle("dlg-open", OPEN.length > 0);
  document.documentElement.classList.toggle("dlg-full", !!top() && !top()!.d.classList.contains("confirm"));
  raiseToasts();
}
/** 알림 상자(#toasts)는 창 밖 본문의 한 자리에 둔다(창 안으로 옮기지 않음 — 창의 [닫기]와 이름이 섞이지 않게).
 *  창은 맨 위 층(top layer)이라 보통 상자는 창 뒤에 깔린다 → 상자를 popover 로 맨 위 층에 올리고, 창이 열리고 닫힐 때마다 다시 올려 늘 창 위에 보이게 한다.
 *  창이 열린 동안 창 밖은 비활성이라 알림의 [닫기]는 창을 닫은 뒤 누른다. 실패 글은 창 안 오류 줄(.dlg-err)에도 적어 창 안에서 읽힌다 */
export function raiseToasts(): void {
  const box = typeof document === "undefined" ? null : document.getElementById("toasts");
  if (!box || typeof box.showPopover !== "function") return;
  if (box.matches(":popover-open")) box.hidePopover();
  box.showPopover();
}
/** 맨 위 창의 오류 줄에 글을 적는다(창이 없으면 false). toast(…, "bad") 가 부른다 — 창을 여는 화면마다 오류 자리를 따로 만들지 않게 */
export function dialogError(msg: string): boolean {
  const t = top();
  if (!t) return false;
  t.err(msg);
  return true;
}
const pathOf = (h: string) => h.split("?")[0];
let lastPath = typeof location === "undefined" ? "" : pathOf(location.hash);
if (typeof window !== "undefined") {
  // Esc 는 브라우저에 맡기지 않고 여기서(closedby=none): 고친 것이 있으면 몇 번을 눌러도 묻는다. 커서가 창 밖(본문)에 있어도 맨 위 창이 받는다
  addEventListener("keydown", (e) => { const t = top(); if (e.key === "Escape" && t) { e.preventDefault(); e.stopPropagation(); t.cancel(); } }, true);
  // 화면(경로)을 옮기면 창을 닫는다(주소의 ? 뒤만 바뀌는 것은 같은 화면). 옆 창은 아래 openSheet 에서 주소가 바뀌면 늘 닫는다
  addEventListener("hashchange", () => {
    const p = pathOf(location.hash);
    if (p !== lastPath) for (const x of [...OPEN].reverse()) if (x.plain) x.close();
    lastPath = p;
  });
}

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
  d.setAttribute("closedby", "none"); // 브라우저가 Esc 로 직접 닫지 않게(Esc 는 위 keydown 에서 cancel)
  // lit 은 이 표 앞까지만 그린다 — 뒤에 옮겨 오는 알림 상자를 다시 그릴 때 지우지 않게
  const end = document.createComment("dlg-end");
  d.appendChild(end);
  document.body.appendChild(d);
  let shut = false;
  let err = "";
  const close = () => {
    if (shut) return;
    shut = true;
    const i = OPEN.findIndex((x) => x.d === d);
    if (i >= 0) OPEN.splice(i, 1);
    sync(); // 목록에서 뺀 뒤 알림 상자를 다음 창이나 본문으로 먼저 옮기고
    ghost(d, kind === "sheet");
    d.remove();
    if (d.open) d.close();
    opt.onClose?.();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };
  // 고친 칸(열린 뒤 바뀐 본문 입력 칸). 그 칸이 다시 그려져 없어졌으면(저장 뒤 '끝' 화면 등) 고친 것으로 치지 않는다
  const touched = new Set<Element>();
  const isDirty = () => (opt.dirty ? opt.dirty() : [...touched].some((x) => x.isConnected && d.contains(x)));
  let asking = false;
  const cancel = () => {
    if (shut || asking) return;
    if (!isDirty()) { close(); return; }
    asking = true;
    void ask("닫을까요?", "고친 내용이 저장되지 않았습니다. 닫으면 고친 내용이 없어집니다.", "버리고 닫기").then((y) => { asking = false; if (y) close(); });
  };
  // 오류 줄은 본문을 다시 그리지 않고 글만 바꾼다(다시 그리면 live() 로 묶인 칸이 저장된 값으로 되돌아가 사람이 쓴 글이 없어짐 — 총평 3000자 넘김 등)
  //   창 본문이 같은 글을 이미 자기 알림(role=alert)으로 보이면 오류 줄은 숨긴다(같은 글 두 번 — 홈페이지 보내기 창 등). 본문은 실패 뒤에 다시 그려지므로 그린 뒤에도 다시 본다
  const showErr = () => {
    const el = d.querySelector<HTMLElement>(":scope > .dlg-err");
    if (!el) return;
    const dup = !!err && [...d.querySelectorAll("[role=alert]")].some((x) => x !== el && !x.closest("#toasts") && (x.textContent ?? "").includes(err));
    const on = !!err && !dup;
    el.textContent = err; el.hidden = !on;
    if (on) el.setAttribute("role", "alert"); else el.removeAttribute("role"); // 비어 있거나 숨길 때는 알림 자리로 세지 않게(화면 읽기·시험)
  };
  const setErr = (m: string) => { err = m; showErr(); if (m) requestAnimationFrame(showErr); };
  const redraw = () => { if (!shut) { render(html`${head()}<div class="dlg-err" hidden></div>${body(close, redraw, cancel)}`, d, { renderBefore: end }); showErr(); } };
  const onEdit = (e: Event) => {
    const t = e.target;
    if (t instanceof Element && t.matches("input,select,textarea") && !t.matches("[type=search],[data-nodirty]") && t.closest(".db")) touched.add(t);
    if (err) setErr(""); // 다시 고치기 시작하면 앞 실패 글은 지움
  };
  d.addEventListener("input", onEdit, true);
  d.addEventListener("change", onEdit, true);
  // 다른 길로 닫혀도(다른 브라우저의 Esc·코드의 close()) 정리는 한곳(close)에서
  d.addEventListener("cancel", (e) => { e.preventDefault(); cancel(); });
  d.addEventListener("close", () => { if (!shut) close(); });
  // 아래 줄 [취소] = 사람이 닫기: 고친 것이 있으면 화면의 취소(바로 닫기)보다 먼저 묻는다(확인 창 자신의 [취소]는 그대로)
  d.addEventListener("click", (e) => {
    const b = e.target instanceof Element ? e.target.closest("button") : null;
    if (!opt.confirm && b && b.closest(".df") && b.textContent?.trim() === "취소" && isDirty()) { e.stopPropagation(); e.preventDefault(); cancel(); }
  }, true);
  // 커서 가두기: 창 안 마지막 칸에서 Tab 이면 첫 칸으로, 첫 칸에서 Shift+Tab 이면 마지막 칸으로(브라우저 주소 칸으로 빠지지 않게)
  d.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const f = [...d.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.hasAttribute("disabled") && x.getClientRects().length > 0);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1], at = document.activeElement;
    if (e.shiftKey && (at === first || !d.contains(at))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !d.contains(at))) { e.preventDefault(); first.focus(); }
  });
  // 바깥(어두운 바탕) 누르기: 누름과 뗌이 둘 다 바탕일 때만(창 안 글을 끌어 고르다 바깥에서 뗀 것은 닫지 않는다). 고친 것이 있으면 묻는다(모든 창 같은 규칙)
  let downOut = false;
  d.addEventListener("pointerdown", (e) => { downOut = e.target === d; });
  d.addEventListener("click", (e) => { if (e.target === d && downOut) cancel(); downOut = false; });
  redraw();
  d.showModal();
  OPEN.push({ d, cancel, close, err: setErr, plain: kind === "dialog" && !opt.confirm && !opt.ownRoute });
  sync();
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
    const id = `dlg-msg-${++askSeq}`;
    const m = mount("dialog", title, () => html`<div class="dh"><h2>${title}</h2><div class="sp"></div>${closeBtn(() => { fin(false); m.close(); })}</div>`,
      (close) => html`<div class="db" id=${id}>${msg}</div>
      <div class="df"><button class="btn" @click=${() => { fin(false); close(); }}>취소</button>
      <button class="btn pri" @click=${() => { fin(true); close(); }}>${okLabel}</button></div>`, { size: "s", confirm: true, onClose: () => fin(false) });
    m.el.setAttribute("aria-describedby", id); // 화면 읽기 프로그램이 제목과 함께 본문 설명도 읽게(#156 검수 L-4)
  });
}
let askSeq = 0;
