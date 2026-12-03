// 공용 화면 조각: 알림, 대화상자, 날짜
import { html, render, type TemplateResult } from "lit-html";

export function toast(msg: string, kind: "" | "ok" | "bad" = ""): void {
  const box = document.getElementById("toasts");
  if (!box) return;
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), kind === "bad" ? 5000 : 2500);
}

/** 시간 제한 신호: ms 뒤에 끊는다(서버 호출 api() 가 쓴다). AbortSignal.timeout 은 Safari 15.x 에 없어
 *  모든 브라우저에서 같게 AbortController + setTimeout 으로 만든다. 끝나면 clear() 로 타이머를 지운다. */
export function timeoutSignal(ms: number): { signal: AbortSignal; clear: () => void; fired: () => boolean } {
  const c = new AbortController();
  let hit = false;
  const t = setTimeout(() => { hit = true; c.abort(); }, ms);
  return { signal: c.signal, clear: () => clearTimeout(t), fired: () => hit };
}

/** 주기 작업(공용 장치, 타이머는 이 파일에만): ms 마다 fn 을 부른다. fn 이 false 를 돌려주거나 stop() 하면 멈춘다. 앞 호출이 끝나기 전에는 다음을 부르지 않는다. */
const LOOPS = new Set<() => void>();
export function every(ms: number, fn: () => Promise<boolean | void> | boolean | void): () => void {
  let on = true, t: ReturnType<typeof setTimeout> | undefined;
  const stop = () => { on = false; if (t) clearTimeout(t); LOOPS.delete(stop); };
  const tick = async () => {
    if (!on) return;
    let go: boolean | void = true;
    try { go = await fn(); } catch { /* 다음 차례에 다시 */ }
    if (on && go !== false) t = setTimeout(tick, ms); else stop();
  };
  LOOPS.add(stop);
  t = setTimeout(tick, ms);
  return stop;
}
/** 돌고 있는 주기 작업을 모두 멈춘다 — 로그아웃·로그인 만료 때(5-B 검수 L-1: 로그인 화면 뒤에서 5초 확인이 401 을 계속 부르지 않게). 화면은 다시 들어올 때 스스로 다시 켠다 */
export function stopLoops(): void { for (const s of [...LOOPS]) s(); }

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 대화상자 하나를 띄운다. body 는 열려 있는 동안 redraw() 로 다시 그린다. */
export function openDialog(title: string, body: (close: () => void, redraw: () => void) => TemplateResult): { close: () => void; redraw: () => void } {
  const d = document.createElement("dialog");
  d.setAttribute("aria-label", title);
  document.body.appendChild(d);
  const close = () => { d.close(); d.remove(); };
  const redraw = () => render(html`<div class="dh"><h2>${title}</h2><div class="sp"></div>
      <button class="btn sm" @click=${close} aria-label="닫기">✕</button></div>${body(close, redraw)}`, d);
  d.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  redraw();
  d.showModal();
  return { close, redraw };
}

export function ymd(v: unknown): string {
  if (!v) return "";
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function ymdhm(v: unknown): string {
  if (!v) return "";
  const d = new Date(String(v));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${ymd(v)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 확인 창(브라우저 confirm 대신) */
export function ask(title: string, msg: string, okLabel = "확인"): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v: boolean, close: () => void) => { if (!done) { done = true; close(); resolve(v); } };
    const d = openDialog(title, (close) => html`<div class="db">${msg}</div>
      <div class="df"><button class="btn" @click=${() => fin(false, close)}>취소</button>
      <button class="btn pri" @click=${() => fin(true, close)}>${okLabel}</button></div>`);
    void d;
  });
}
