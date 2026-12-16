// 누름 점검(click_audit.spec.ts)과 그 자기 시험(audit_tool_self.spec.ts)이 같이 쓰는 부품(항목 117 도구 고침 B).
//   RECORDER = 화면 안 기록기(누른 순간부터의 시계 · 화면 상태 · 주기 작업이 보낸 요청 표시) · markBg = 그 표시를 요청 목록에 붙임 ·
//   calm = 불러오는 중·'계산 중'이 사라질 때까지 기다림 · raceCheck = 늦은 응답이 덮는가(빠른 두 번) 한 번 재기.
// 화면 코드는 고치지 않고 재기만 한다.
import type { Page } from "@playwright/test";
import type { J } from "./click_audit_seed";
/** 화면 상태(RECORDER 의 state() 가 돌려주는 것) */
export type St = { hash: string; h1: string; txt: string; loading: boolean; error: boolean; retry: boolean; blank: boolean; noneMsg: boolean; sig: string; errText: string };

// ---------- 화면 안 기록기(누른 순간부터의 시계) ----------
/** page.addInitScript 로 넣는다(문자열로 옮겨지므로 바깥 값을 쓰지 않는다).
 *  주기 작업 표시: 2초 이상 뒤에 도는 타이머(setTimeout·setInterval) 안에서 곧바로 부른 서버 요청을 `동작|본문` 으로 __ca.bg 에 적는다.
 *  화면의 주기 확인(web/src/shared/ui/ui.ts every — 10초마다 시험 목록 등)은 누른 사람이 기다리는 요청이 아니다(앱도 같은 기준으로 불러오는 띠를 켜지 않음).
 *  짧은 타이머(입력 기다림 등)는 누름에서 이어진 것일 수 있어 표시하지 않는다. */
export const RECORDER = () => {
  const w = window as unknown as { __ca: J };
  type J = Record<string, any>;
  const main = () => document.querySelector("main");
  const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return `${s.length}:${h}`; };
  const vis = (el: Element | null) => !!el && (el as HTMLElement).offsetParent !== null;
  /** 견줄 글: 본문에서 조건 줄(.cond — 펼침·접힘에 따라 글이 바뀜)을 뺀 것 */
  const bodyText = () => {
    const m = main();
    if (!m) return "";
    const c = m.cloneNode(true) as Element;
    for (const x of c.querySelectorAll(".cond")) x.remove();
    return (c.textContent ?? "").replace(/\s+/g, " ").trim();
  };
  const state = () => {
    // 불러오는 중·오류 판정은 main 전체로, 견줄 글(txt·sig)은 조건 줄을 뺀 본문으로
    const m = main(), t = (m?.textContent ?? "").replace(/\s+/g, " ").trim(), b = bodyText();
    const loading = [...document.querySelectorAll(".loading,[aria-busy=true],[role=progressbar],.spin,.spinner")].some(vis) || /불러오는 중|불러오고 있|읽는 중|잠시만/.test(t);
    // 누르기 전부터 떠 있던 경고(늘 있는 경고 줄 등)는 세지 않는다 — 누른 뒤 새로 생긴 것만
    const old: Set<Element> = w.__ca?.oldAlerts ?? new Set();
    const alerts = [...document.querySelectorAll("[role=alert],.toast.bad,.err")].filter((e) => !old.has(e) && vis(e) && (e.textContent ?? "").trim());
    const errSent = (t.match(/[^.!?]{0,40}(못했습니다|실패했|응답하지 않|연결하지 못|오류가)/g) ?? []).filter((x) => !(w.__ca?.oldErrText ?? "").includes(x));
    const error = alerts.length > 0 || errSent.length > 0;
    const retry = [...document.querySelectorAll("button,a")].some((x) => vis(x) && /다시 (시도|불러|읽)|새로 고침/.test(x.textContent ?? ""));
    const noneMsg = /자료가 없습니다|없습니다\.|아직 없|0명/.test(t);
    const h1 = (document.querySelector("main h1")?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    return { hash: location.hash, h1, txt: b.slice(0, 3000), loading, error, retry, blank: t.length < 15, noneMsg, sig: hash(b), errText: alerts.map((a) => (a.textContent ?? "").trim()).join(" / ").slice(0, 120) };
  };
  w.__ca = { armed: false, t0: 0, first: null, firstKind: "", content: null, samples: [], timer: 0, state, el: null, oldAlerts: new Set(), oldErrText: "", bg: [] };
  // 주기 작업이 보낸 요청 표시(위 설명)
  let inTimer = 0;
  const wrap = (fn: unknown, ms: unknown) => (typeof fn !== "function" || !(Number(ms) >= 2000) ? fn
    : function (this: unknown, ...a: unknown[]) { inTimer++; try { return (fn as (...x: unknown[]) => unknown).apply(this, a); } finally { inTimer--; } });
  const oTimeout = window.setTimeout.bind(window), oInterval = window.setInterval.bind(window), oFetch = window.fetch.bind(window);
  window.setTimeout = ((fn: unknown, ms?: number, ...a: unknown[]) => oTimeout(wrap(fn, ms) as TimerHandler, ms, ...a)) as unknown as typeof window.setTimeout;
  window.setInterval = ((fn: unknown, ms?: number, ...a: unknown[]) => oInterval(wrap(fn, ms) as TimerHandler, ms, ...a)) as unknown as typeof window.setInterval;
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (inTimer > 0) {
      try { const j = JSON.parse(String(init?.body ?? "{}")); const action = j.action ?? "?"; delete j.token; delete j.action; w.__ca.bg.push(`${action}|${JSON.stringify(j)}`); } catch { /* 글이 아님(파일 올리기 등) */ }
    }
    return oFetch(input, init);
  }) as unknown as typeof window.fetch;
  /** 누르기 직전에: 지금 떠 있는 경고·오류 글을 적어 둔다(그 뒤 새로 생긴 것만 센다). 주기 작업 표시도 비운다 */
  w.__ca.arm = () => {
    const c = w.__ca;
    c.oldAlerts = new Set(document.querySelectorAll("[role=alert],.toast.bad,.err"));
    c.oldErrText = (main()?.textContent ?? "").replace(/\s+/g, " ").trim();
    c.bg = [];
    c.armed = true;
  };
  const mark = (kind: string, inMain: boolean) => {
    const c = w.__ca;
    if (!c.t0) return;
    const t = Math.round(performance.now() - c.t0);
    if (c.first === null) { c.first = t; c.firstKind = kind; }
    if (inMain && c.content === null) c.content = t;
  };
  document.addEventListener("pointerdown", (ev) => {
    const c = w.__ca;
    if (!c.armed) return;
    c.el = ev.target instanceof Element ? (ev.target.closest("button,a,[role=tab],[role=button],summary,select,input,tr") ?? ev.target) : null;
    c.armed = false; c.t0 = performance.now(); c.first = null; c.firstKind = ""; c.content = null; c.samples = [];
    clearInterval(c.timer);
    const until = c.sampleFor ?? 3000;
    c.timer = oInterval(() => {
      const t = Math.round(performance.now() - c.t0);
      c.samples.push({ t, ...state() });
      if (t > until) clearInterval(c.timer);
    }, 100) as unknown as number;
  }, true);
  addEventListener("hashchange", () => mark("주소", false));
  new MutationObserver((ms) => {
    const c = w.__ca;
    if (!c.t0) return;
    const m = main();
    for (const x of ms) {
      const el = (x.target.nodeType === 1 ? x.target : x.target.parentElement) as Element | null;
      if (!el) continue;
      // 반응으로 세는 것: 누른 요소 · main · aside · dialog (주소는 hashchange). 토스트·head·위 띠의 다른 곳 변화는 누른 것과 상관없을 수 있어 뺀다
      if (el.closest("#toasts") || document.head.contains(el)) continue;
      const pressed = !!c.el && (c.el === el || c.el.contains(el));
      if (!pressed && !el.closest("main, aside, dialog")) continue;
      const inMain = !!(m && m.contains(el) && !el.closest(".head"));
      mark(el.closest("aside") ? "왼쪽" : el.closest("header") ? "위 띠" : el.closest("dialog") ? "창" : "본문", inMain);
      if (inMain) break;
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
};

/** 주기 작업 표시(__ca.bg 의 `동작|본문`)를 요청 목록에 bg: true 로 붙인다 — 같은 것이 여럿이면 표시 수만큼만 */
export function markBg<T extends { action: string; body: string; bg?: boolean }>(reqs: T[], bg: string[]): T[] {
  const left = [...bg];
  for (const q of reqs) {
    const i = left.indexOf(`${q.action}|${q.body}`);
    if (i >= 0) { q.bg = true; left.splice(i, 1); }
  }
  return reqs;
}
/** 지금 화면에서 모은 주기 작업 표시를 읽는다 */
export const readBg = (page: Page): Promise<string[]> => page.evaluate(() => [...((window as unknown as { __ca: J }).__ca.bg as string[])]).catch(() => []);

/** 화면 상태 하나 */
export const stateOf = (page: Page): Promise<St> => page.evaluate(() => (window as unknown as { __ca: J }).__ca.state() as St);
/** 불러오는 중·'계산 중'이 사라질 때까지(최대 max) 기다린 뒤의 화면 상태 — 늦은 응답 시험의 '기대'·'실제'를 셈이 끝난 화면으로 찍는다(5절 5번: '계산 중'일 때 찍은 기대) */
export async function calm(page: Page, max = 15_000): Promise<St> {
  const s = Date.now();
  let st = await stateOf(page);
  while ((st.loading || /계산 중/.test(st.txt)) && Date.now() - s < max) {
    await page.waitForTimeout(200);
    st = await stateOf(page);
  }
  return st;
}

/** 늦은 응답이 덮는가 한 번: 시작 상태 → 앞 누름(응답 3초 늦춤) → 0.3초 뒤 나중 누름(응답 바로) → 끝 화면을 '나중 것만 고른 화면'과 견준다.
 *  기대는 빠른 두 번을 한 **뒤**, 같은 브라우저 기억(고른 학교 등) 상태에서 시작 상태로 돌아가 나중 것만 골라 찍는다(5절 3번: 기억이 바뀌어 다른 화면을 기대로 찍음).
 *  누름을 하나라도 하지 못하면 흠이 아니라 skip(재지 못함)으로 돌려준다(5절 6번: 둘째 줄을 못 찾아 두 번이 성립하지 않음). */
export interface RaceOps {
  start: () => Promise<boolean>; // 시작 상태로(못 가면 false)
  pressA: () => Promise<boolean>; // 앞 누름(못 누르면 false)
  pressB: () => Promise<boolean>; // 나중 누름
  slow: () => void; // 지금부터 나가는 요청을 늦춤
  unslow: () => void; // 지금부터 나가는 요청은 바로
  normal: () => void; // 늦춤 끝
  quiet: (max: number) => Promise<unknown>; // 요청이 조용해질 때까지
}
export interface RaceOut { skip: string; ok: boolean; urlOk: boolean; want: St | null; got: St | null }
export async function raceCheck(page: Page, o: RaceOps): Promise<RaceOut> {
  const none = (skip: string): RaceOut => ({ skip, ok: true, urlOk: true, want: null, got: null });
  if (!(await o.start())) return none("시작 화면으로 가지 못함");
  o.slow();
  const a = await o.pressA();
  await page.waitForTimeout(300);
  o.unslow();
  const b = a ? await o.pressB() : false;
  await page.waitForTimeout(3500);
  await o.quiet(8000);
  const got = await calm(page);
  o.normal();
  if (!a) return none("앞 누름 못 함");
  if (!b) return none("둘째 누름 못 함");
  if (!(await o.start())) return none("기대를 찍으러 시작 화면으로 가지 못함");
  if (!(await o.pressB())) return none("기대를 찍으려는 누름 못 함");
  await o.quiet(8000);
  const want = await calm(page);
  // 판정은 본문(sig)으로: 본문이 같고 주소만 다른 것은 화면이 기억한 고름(예: 실전특강 왼쪽 [평가 대시보드]가 앞서 본 반을 주소에 붙임 — …/dash ↔ …/dash/1)이라
  //   늦은 응답이 덮은 것이 아니다(항목 117 #6 재현: 끝 화면 = 나중에 누른 화면). 주소 차이는 urlOk 로 남긴다
  return { skip: "", ok: got.sig === want.sig, urlOk: got.hash === want.hash, want, got };
}

/** 앞서 읽어 둔 링크가 지금 화면에 없을 때 대신 누를 링크: 같은 주소 → 같은 모양(key — 번호만 다름) → 같은 이름(보이는 글)이 하나뿐인 링크.
 *  실전특강 왼쪽 줄처럼 반 번호가 화면을 한 번 다녀온 뒤에야 주소에 붙는 곳은 마디 수가 달라 모양으로 못 찾는다(누름 점검 A 관리 '닿지 못함' 오탐 3건) */
export function pickLive(links: { href: string; text: string }[], href: string, text: string | undefined, key: (h: string) => string): string | null {
  if (links.some((l) => l.href === href)) return href;
  const byKey = links.find((l) => key(l.href) === key(href));
  if (byKey) return byKey.href;
  const t = text?.replace(/\s+/g, " ").trim();
  const byText = t ? [...new Set(links.filter((l) => l.text === t).map((l) => l.href))] : [];
  return byText.length === 1 ? byText[0] : null;
}
