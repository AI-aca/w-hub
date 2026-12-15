// 서버를 기다리는 동안·실패했을 때 무엇이 보이는지 사이트 전체에서 한 곳(docs/화면_기준.md 4-8).
//   api() 가 요청마다 begin() → done()/fail() 을 부른다. 화면 코드는 따로 부르지 않아도 된다.
//   · 누른 단추(링크·탭)는 응답이 올 때까지 바쁜 모양(aria-busy)이고 다시 눌리지 않는다.
//   · 0.2초 넘게 걸리면 본문 위에 불러오는 띠. 주소를 바꾼 때(메뉴·탭·조건)는 앞 자료를 옅게 하고 '없습니다' 같은 빈 상태 글을 가린다.
//   · 8초 넘으면 '오래 걸리고 있습니다' + [그만두기] [다시 시도].
//   · 누른 사람이 기다리던 요청이 실패했는데 화면이 아무것도 알리지 않았으면 실패 띠 + [다시 시도](같은 주소를 다시 불러옴).
//   · 주기 확인(every 안에서 부른 요청)은 띠를 켜지 않고, 세 번 잇달아 실패할 때만 '연결이 끊겼습니다' 한 줄.
import { html, type TemplateResult } from "lit-html";
import { after, inLoop } from "./ui";

/** 화면 안 그 자리의 실패 표시(목록·표·탭이 자료를 못 받았을 때) — 무엇이 안 됐는지 + 까닭 한 줄 + [다시 시도](그 자리만 다시 부름). 실패 띠와 같은 모양.
 *  old = 앞 자료를 그대로 보이는 중(그 위에 놓을 때) */
export function failHere(msg: string, retry: () => void, old = false): TemplateResult {
  return html`<div class="net-band net-here" role="alert"><span>${old ? "새로 불러오지 못했습니다(앞 자료를 보고 있습니다)" : "불러오지 못했습니다"}: ${msg}</span><button type="button" class="btn sm" @click=${retry}>다시 시도</button></div>`;
}

/** 누른 뒤 이 안에 시작한 요청이 그 누름의 요청이다 */
const ARM_MS = 1000;
/** 이보다 빨리 오면 띠를 켜지 않는다(번쩍이지 않게) */
const SHOW_MS = 200;
const LONG_MS = 8000;
/** 앞 요청이 끝나고 이어 부르는 요청(목록 → 자세히)을 같은 기다림으로 묶는 틈 */
const CHAIN_MS = 60;
const BG_FAILS = 3;

type Kind = "nav" | "press" | "quiet";
interface Req { el: Element | null; kind: Kind; abort: () => void }
let armed: { el: Element | null; kind: Kind; at: number } | null = null;
const live = new Set<Req>();
/** 바쁜 요소 → 기다리는 요청 수. stop = 다시 누름을 막는 요소(쓰기 단추 등, kind press). 길잡이(링크·탭·조건 칸·◀ ▶)는 바쁜 모양만 — 빨리 두 번 넘기기를 막지 않는다 */
const busyEls = new Map<Element, { n: number; stop: boolean }>();
let lastKind: Kind = "press", lastEl: Element | null = null, lastEnd = -1;
let cancelShow: (() => void) | null = null, cancelLong: (() => void) | null = null, cancelIdle: (() => void) | null = null;
let bgFails = 0;
const now = () => performance.now();

const PRESS = "button, a[href], [role=tab], [role=button], summary, select, input[type=checkbox], input[type=radio]";
function arm(target: EventTarget | null, kind?: Kind): void {
  const el = target instanceof Element ? target.closest(PRESS) : null;
  if (!el && !kind) return;
  const nav = kind ?? (el?.matches("a[href^='#'], [role=tab], select") || el?.closest(".cond, nav, .snav, .tabs") ? "nav" : "press");
  armed = { el, kind: nav, at: now() };
}

/** 요청 하나를 시작할 때(api.ts). 돌려받은 값을 done/fail 에 넘긴다. null = 배경 확인 */
export function begin(abort: () => void): Req | null {
  if (inLoop()) return null;
  const t = now();
  let r: Req | null = null;
  if (armed && t - armed.at < ARM_MS) r = { el: armed.el, kind: armed.kind, abort };
  else if (live.size || t - lastEnd < CHAIN_MS) r = { el: lastEl, kind: lastKind, abort };
  if (!r) return { el: null, kind: "quiet", abort }; // 누름과 상관없는 요청(칸 저장 등): 띠·실패 띠를 켜지 않는다(그 부품이 스스로 알린다 — cell_queue 의 [다시 보내기])
  live.add(r);
  lastKind = r.kind; lastEl = r.el;
  if (r.el) {
    const b = busyEls.get(r.el) ?? { n: 0, stop: false };
    b.n++; if (r.kind === "press") b.stop = true;
    busyEls.set(r.el, b); r.el.setAttribute("aria-busy", "true");
  }
  cancelIdle?.(); cancelIdle = null;
  if (!cancelShow && !ui.bar) cancelShow = after(SHOW_MS, showBar);
  if (!cancelLong) cancelLong = after(LONG_MS, showLong);
  return r;
}

function release(r: Req | null): void {
  if (!r || !live.delete(r)) return;
  const b = r.el ? busyEls.get(r.el) : undefined;
  if (r.el && !(b && --b.n > 0)) { busyEls.delete(r.el); r.el.removeAttribute("aria-busy"); }
  if (live.size) return;
  lastEnd = now();
  cancelIdle?.();
  cancelIdle = after(CHAIN_MS, () => { cancelIdle = null; if (!live.size) idle(); });
}
function idle(): void {
  cancelShow?.(); cancelShow = null; cancelLong?.(); cancelLong = null;
  ui.bar?.remove(); ui.bar = null; ui.long?.remove(); ui.long = null;
  const m = mainEl();
  m?.removeAttribute("aria-busy"); m?.removeAttribute("data-net");
  place();
}

export function done(r: Req | null): void {
  if (r === null) { if (bgFails) { bgFails = 0; ui.conn?.remove(); ui.conn = null; place(); } return; }
  release(r);
}

/** 실패: 화면이 스스로 알렸는지(실패 알림·본문·창 안 오류 줄에 그 글이 보이는지) 잠깐 뒤 보고, 아무것도 없으면 실패 띠 */
export function fail(r: Req | null, msg: string, cancelled: boolean): void {
  if (r === null) {
    if (++bgFails === BG_FAILS) showConn();
    return;
  }
  release(r);
  if (cancelled || r.kind === "quiet") return;
  const hash = location.hash, kind = r.kind;
  after(300, () => { if (location.hash === hash && !shownSomewhere(msg)) showBand(msg, kind); });
}
function shownSomewhere(msg: string): boolean {
  const key = msg.slice(0, 24);
  for (const el of document.querySelectorAll<HTMLElement>("#toasts .toast.bad, main.main, dialog[open]")) if (el.innerText.includes(key)) return true;
  return false;
}

// ── 그리기(본문 위 고정 자리 하나: 불러오는 띠 · 오래 걸림 · 실패 띠 · 연결 끊김) ──
const ui: { box: HTMLElement | null; bar: HTMLElement | null; long: HTMLElement | null; band: HTMLElement | null; conn: HTMLElement | null } = { box: null, bar: null, long: null, band: null, conn: null };
const mainEl = () => document.querySelector<HTMLElement>("main.main");
function box(): HTMLElement {
  if (ui.box?.isConnected) return ui.box;
  const b = document.createElement("div");
  b.id = "net";
  document.body.appendChild(b);
  return (ui.box = b);
}
/** 자리: 본문(main)의 왼쪽 끝·폭에 맞춘다. 띠가 본문 머리를 가리지 않게 본문을 그 높이만큼 내린다 */
function place(): void {
  const m = mainEl(), b = ui.box;
  if (!b) return;
  const shown = !!(ui.band || ui.long || ui.conn);
  if (m) {
    const r = m.getBoundingClientRect();
    b.style.left = `${r.left}px`; b.style.width = `${r.width}px`;
    m.style.paddingTop = shown ? `${b.offsetHeight}px` : "";
  }
}
function btn(label: string, fn: () => void): HTMLButtonElement {
  const x = document.createElement("button");
  x.type = "button"; x.className = "btn sm"; x.textContent = label;
  x.addEventListener("click", fn);
  return x;
}
function line(cls: string, role: string, text: string, ...btns: HTMLButtonElement[]): HTMLElement {
  const d = document.createElement("div");
  d.className = cls; d.setAttribute("role", role);
  const s = document.createElement("span"); s.textContent = text; d.appendChild(s);
  for (const x of btns) d.appendChild(x);
  return d;
}
function showBar(): void {
  cancelShow = null;
  if (!live.size) return;
  const b = box();
  if (!ui.bar) {
    const bar = document.createElement("div");
    bar.className = "net-bar"; bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-label", "불러오는 중");
    b.prepend(bar); ui.bar = bar;
  }
  const m = mainEl();
  m?.setAttribute("aria-busy", "true");
  if ([...live].some((r) => r.kind === "nav")) m?.setAttribute("data-net", "load");
  place();
}
function showLong(): void {
  cancelLong = null;
  if (!live.size || ui.long) return;
  ui.long = line("net-long", "status", "오래 걸리고 있습니다. 서버 응답을 기다리는 중입니다.",
    btn("그만두기", () => { for (const r of [...live]) r.abort(); }),
    btn("다시 시도", () => location.reload()));
  box().appendChild(ui.long);
  place();
}
function showBand(msg: string, kind: Kind): void {
  ui.band?.remove();
  const m = mainEl();
  const old = !!m && !m.querySelector(".loading") && m.innerText.trim().length > 40;
  const what = kind === "nav" ? (old ? "새로 불러오지 못했습니다(지금 보이는 것은 앞 자료입니다)" : "불러오지 못했습니다") : "서버가 처리하지 못했습니다";
  ui.band = line("net-band", "alert", `${what}: ${msg}`,
    btn("다시 시도", () => location.reload()),
    btn("닫기", () => { ui.band?.remove(); ui.band = null; place(); }));
  box().appendChild(ui.band);
  place();
}
function showConn(): void {
  if (ui.conn) return;
  ui.conn = line("net-conn", "status", "서버와 연결이 끊겼습니다. 저절로 다시 확인하고 있습니다.");
  box().appendChild(ui.conn);
  place();
}

/** 시작할 때 한 번(main.ts). 화면 그리기(hashchange)보다 먼저 듣도록 가장 먼저 부른다 */
export function initNet(): void {
  document.addEventListener("pointerdown", (e) => arm(e.target), true);
  document.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") arm(e.target); }, true);
  document.addEventListener("change", (e) => arm(e.target), true);
  // 바쁜 단추를 또 누르면 막는다(같은 저장이 두 번 나가지 않게 — 같은 내용의 요청 합치기는 api.ts)
  document.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target.closest("[aria-busy=true]") : null;
    if (t && busyEls.get(t)?.stop) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  window.addEventListener("hashchange", () => {
    if (!armed || now() - armed.at > ARM_MS) armed = { el: null, kind: "nav", at: now() };
    else armed.kind = "nav";
    ui.band?.remove(); ui.band = null; place();
  });
  window.addEventListener("resize", place);
}
