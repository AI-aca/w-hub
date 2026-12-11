// 공용 화면 조각: 알림, 대화상자, 날짜
import { html, render, type TemplateResult } from "lit-html";

/** 로그아웃·만료로 화면을 다시 불러올 때 그 직전 알림(만료·버린 칸)을 다시 불러온 뒤에도 보이게 잠시 이 창(sessionStorage)에 맡긴다 */
const HELD = "whub_held_toasts";
let holding = false;
export function holdToasts(): void { holding = true; }
export function replayToasts(): void {
  let a: [string, "" | "ok" | "bad"][] = [];
  try { a = JSON.parse(sessionStorage.getItem(HELD) ?? "[]"); sessionStorage.removeItem(HELD); } catch { /* 저장 불가 브라우저 */ }
  for (const [m, k] of a) toast(m, k);
}
/** 화면을 다시 불러온다(로그아웃·만료: 앞 사람이 보던 자료가 메모리에 남지 않게, 5-B 확인 검수 R-2). 창 닫기 경고는 건너뛴다 */
let leaving = false;
export const leavingPage = (): boolean => leaving;
export function reloadPage(): void { leaving = true; location.reload(); }

export function toast(msg: string, kind: "" | "ok" | "bad" = ""): void {
  if (holding) { try { const a = JSON.parse(sessionStorage.getItem(HELD) ?? "[]") as unknown[]; a.push([msg, kind]); sessionStorage.setItem(HELD, JSON.stringify(a.slice(-5))); } catch { /* 저장 불가 브라우저 */ } }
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
/** 그 손잡이의 주기 작업이 아직 도는지(stopLoops 로 멈췄으면 false) — 손잡이만 들고 '켜져 있다'고 믿지 않게(5-B 확인 검수 L-1′) */
export const loopAlive = (stop: (() => void) | null | undefined): boolean => !!stop && LOOPS.has(stop);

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

// 날짜 모양은 하나: '2026-12-05 (토)'. 좁은 칸(표 머리 등)만 '12-05 (토)'. 시각이 붙으면 '2026-12-05 (토) 14:30'.
// 날짜 함수는 보통 띄어쓰기만 돌려준다(복사·내려받기·주소·검색에 특수 글자가 섞이지 않게). 줄바꿈 막기는 화면에 그릴 때만 nw·dt·dtcell 로.
const WDAY = ["일", "월", "화", "수", "목", "금", "토"];
const pad2 = (n: number) => String(n).padStart(2, "0");
/** 날짜만 있는 글('2026-12-05')은 그 날 그대로(시간대 때문에 하루 밀리지 않게) */
function toDate(v: unknown): Date | null {
  if (!v) return null;
  const s = String(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}
export function ymd(v: unknown): string {
  const d = toDate(v);
  return d ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} (${WDAY[d.getDay()]})` : "";
}
/** 좁은 칸용: '12-05 (토)' */
export function mdw(v: unknown): string {
  const d = toDate(v);
  return d ? `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} (${WDAY[d.getDay()]})` : "";
}
export function ymdhm(v: unknown): string {
  const d = toDate(v);
  return d ? `${ymd(v)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : "";
}
/** 시각만: '14:30' */
export function hm(v: unknown): string {
  const d = toDate(v);
  return d ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : "";
}
/** 표 칸(화면_기준 4-3): 짧은 글(날짜(요일)·이름표 등)을 한 줄로 묶는다. 크롬은 '2026-'·'단원·' 뒤에서도 줄을 나누므로 글자 규칙만으로는 못 막는다. */
export const nw = (s: string): TemplateResult | string => (s ? html`<span class="nw">${s}</span>` : s);
/** 표 칸의 날짜+시각: 날짜(요일) 한 줄 + 시각 한 줄까지만. 글자는 ymdhm 과 같다. */
export function dtcell(v: unknown): TemplateResult | string {
  const s = ymd(v);
  return s ? html`<span class="nw">${s}</span> <span class="nw">${hm(v)}</span>` : "";
}
/** 표 밖(숫자 카드·안내 줄 등): 글 속 날짜(2026-12-12·12-12)만 한 줄로 묶는다 — 날짜 뒤·요일 앞에서만 줄이 나뉠 수 있다. 글자는 그대로. */
export function dt(s: string): TemplateResult | string {
  if (!s) return s;
  const parts = s.split(/(\d{4}-\d{2}-\d{2}|\d{2}-\d{2})/);
  return parts.length < 2 ? s : html`${parts.map((p, i) => (i % 2 ? html`<span class="nw">${p}</span>` : p))}`;
}

/** 누가 고쳤는지 보이기: 이름이 있으면 이름, 없으면 이메일 전체(앞부분만 잘라 'owner' 처럼 보이지 않게). 서버가 이름을 주지 않아도 내 이메일이면 내 이름. */
export function personName(email: string | null | undefined, name?: string | null, me?: { email: string; name: string }): string {
  if (name) return name;
  if (!email) return "";
  if (me && me.name && me.email === email) return me.name;
  return email;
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
