// 뼈대: 사이트 전체가 같은 네 자리(docs/화면_기준.md 3-0)
//   위쪽 띠 = 어느 일인가(메뉴) · 왼쪽 = 이 메뉴의 화면 목록(screenNav) · 조건 줄 = 무엇을 볼지(condBar, 머리 안) · 본문 = 일하는 곳.
//   화면이 하나뿐인 메뉴(홈·학생 목록)는 왼쪽이 없다. 한 건(학생 한 명)을 열었을 때만 왼쪽에 옆 건 명단(맨 위에 목록으로 가는 길).
import { html, nothing, type TemplateResult } from "lit-html";
import { Directive, directive, type ElementPart, type PartInfo, PartType } from "lit-html/directive.js";
import { noChange } from "lit-html";
import { ADMIN_MENU, MENUS, type MenuDef } from "../shared/core/menu";
import { href } from "../shared/core/route";
import { icon, navItem } from "../shared/ui/icons";
import { askLeave } from "../shared/ui/dialog";
import { myPerms } from "../areas/home/myperm";
import type { App, View } from "./app";
import { logo } from "../shared/core/brand";
import { guideBtn } from "./guide/guide";
import { fitTables } from "./table_fit";
import { pickMenu } from "../shared/ui/pick_menu";

/** 위 띠 왼쪽 로고(흰 바탕, 항목 117 공용 틀): 서버가 준 그 작업공간의 top 로고 → 작업공간 A 는 저장소의 확정 로고(원 + W, 밝은 바탕용 — 홈페이지 머리와 같은 판)
 *  → 없으면 글자 표시 W. 옆의 'W-HUB' 글자는 늘 둔다(그림은 대체 글자를 비워 이름이 두 번 읽히지 않게) */
const A_MARK = (h: number) => `${import.meta.env.BASE_URL}brand/a-mark-h${h}.png`;
const topLogo = (ws: string) => {
  const l = logo(ws, "top");
  if (l) return html`<img class="brand-top" src=${l.url} alt="" width=${l.w} height=${l.h}>`;
  return ws === "weiz" ? html`<img class="brand-top" src=${A_MARK(40)} srcset=${`${A_MARK(40)} 1x, ${A_MARK(80)} 2x, ${A_MARK(120)} 3x`} alt="" width="42" height="40">` : html`<i>W</i>`;
};

/** 이 사람이 이 작업공간에서 볼 수 있는 메뉴: 권한이 있고 완성된(ready) 영역이 하나라도 있는 메뉴만(만들지 않은 것은 섞어 보이지 않는다) */
export function visibleMenus(app: App): MenuDef[] {
  const acc = app.me.access[app.ws] ?? {};
  const ready = new Set(app.me.areas.filter((a) => a.workspace_id === app.ws && a.ready).map((a) => a.area));
  const out = MENUS.filter((m) => m.key === "home" || m.areas.some((a) => acc[a] && ready.has(a)));
  if (app.me.user.is_owner) out.push(ADMIN_MENU);
  return out;
}

/* 위 띠 메뉴 줄. 같은 group 이 붙은 메뉴(입시 넷)는 한 상자(옅은 남색 바탕, PC 는 이름표 숨김 — frame.css)로 묶는다(뼈대 확정 1절).
   휴대폰(767px 아래)은 상자 대신 이름표 한 칸('입시')만 두고, 누르면 마지막에 쓴 그 묶음 메뉴가 열린다. 그 묶음 안에 있을 때만 띠 아래에 네 칸 줄(.msub).
   넓은 화면·휴대폰 모양은 CSS 가 고른다(둘 다 그려 두고 하나만 보임). 마지막에 쓴 묶음 메뉴는 브라우저에 기억.
   관리(ADMIN_MENU)는 메뉴 줄(.mlist — 넘치면 이것만 옆으로 민다)과 떨어져 같은 nav 의 오른쪽 끝에 선다(뼈대 확정 1절 '(빈 칸) · 관리').
   밀리는 줄 밖이라 어느 폭에서도 숨지 않고, 글 차례(Tab)도 보이는 차례와 같다. 휴대폰(767 아래)은 둘째 줄 메뉴 칸의 맨 끝 */
const LAST_KEY = "whub.lastGroupMenu.";
function menuBar(app: App, menus: MenuDef[]): { bar: TemplateResult; adm: TemplateResult | typeof nothing; sub: TemplateResult | typeof nothing } {
  const on = app.route.menu;
  const link = (m: MenuDef, cls = "") => html`<a href=${href(app.ws, m.key)} class=${[cls, m.key === on ? "on" : ""].filter(Boolean).join(" ")} aria-current=${m.key === on ? "page" : "false"}>${m.name}</a>`;
  const out: TemplateResult[] = [];
  let sub: TemplateResult | typeof nothing = nothing, adm: TemplateResult | typeof nothing = nothing;
  for (let i = 0; i < menus.length; i++) {
    if (menus[i].key === ADMIN_MENU.key) { adm = link(menus[i], "madm"); continue; }
    const g = menus[i].group;
    if (!g) { out.push(link(menus[i])); continue; }
    let n = i;
    while (n < menus.length && menus[n].group === g) n++;
    const ms = menus.slice(i, n);
    i = n - 1;
    const here = ms.some((m) => m.key === on);
    let last = "";
    try { if (here) localStorage.setItem(LAST_KEY + g, on); last = localStorage.getItem(LAST_KEY + g) ?? ""; } catch { /* 저장 불가 브라우저 */ }
    const first = ms.find((m) => m.key === last) ?? ms[0];
    out.push(html`<span class="mgrp" role="group" aria-label=${g} title=${g}><span class="mgl" aria-hidden="true">${g}</span>${ms.map((m) => link(m))}</span><a class="mfold ${here ? "on" : ""}" href=${href(app.ws, first.key)} aria-current=${here ? "page" : "false"}>${g}</a>`);
    if (here) sub = html`<nav class="msub" aria-label=${`${g} 묶음`} @click=${(e: Event) => menuTap(app, e)}>${ms.map((m) => link(m))}</nav>`;
  }
  document.body.classList.toggle("msub-on", sub !== nothing);
  return { bar: html`${out}`, adm, sub };
}

let popOpen = false;
/* 내 계정 창: Esc·창 밖 누르기·다른 화면으로 옮기기에 닫힌다(공용 pick_menu 와 같은 규칙) — 열어 둔 채 다른 화면에 가도 본문을 가리던 것(홈·관리 둘러보기) */
function closePop(focus = false): void {
  if (!popOpen) return;
  popOpen = false;
  lastApp?.redraw();
  if (focus) document.querySelector<HTMLElement>(".top .me > button")?.focus();
}
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (e) => { if (popOpen && !(e.target as Element | null)?.closest?.(".top .me")) closePop(); }, true);
  document.addEventListener("keydown", (e) => { if (popOpen && e.key === "Escape" && !document.querySelector("dialog[open]")) closePop(true); });
  addEventListener("hashchange", () => closePop());
}
/* 작업공간 바꾸기 접기(총괄 결정, 검수 Rv164 뒤): 768 이상에서 위 띠 메뉴가 다 들어가지 않으면 작업공간 칸을 단추 하나(지금 이름 + ▾ → 목록, 공용 pick_menu)로 접는다.
   메뉴는 줄이지 않는다. 넓어서 펼쳐도 들어가면 다시 펼친다(펼친 넓이는 접기 전에 잰 값). 767 아래(메뉴가 둘째 줄)는 그대로. 그린 뒤·넓이가 바뀔 때·글꼴을 받은 뒤 잰다 */
const wideMq = typeof matchMedia === "function" ? matchMedia("(min-width:768px)") : null;
let wsFull = 0, logoFull = 0; // 접기 전에 잰 작업공간 칸·로고 넓이(접히면 로고 글자도 숨김 — frame.css .ws-fold .logo)
function fitWs(): void {
  const top = document.querySelector<HTMLElement>("header.top");
  if (!top) return; else if (!wideMq?.matches) { top.classList.remove("ws-fold"); return; }
  const menu = top.querySelector<HTMLElement>(":scope > nav.menu"), list = menu?.querySelector<HTMLElement>(":scope > .mlist");
  const full = top.querySelector<HTMLElement>(":scope > .ws-switch, :scope > .chip.wsname");
  if (!menu || !list || !full) return;
  // 밀리는 메뉴 줄(.mlist)이 다 들어가는지 잰다. 관리(.madm)는 줄 밖 오른쪽 끝이라 그 사이 빈 칸이 남는 자리
  const usedW = (): number => { const m = list.getBoundingClientRect(), kids = [...list.children].filter((k) => (k as HTMLElement).offsetParent !== null);
    return kids.length ? Math.max(...kids.map((k) => k.getBoundingClientRect().right)) + list.scrollLeft - m.left + parseFloat(getComputedStyle(list).paddingRight) : 0; };
  const isOver = (u = usedW()): boolean => list.scrollWidth > list.clientWidth + 1 || u > list.clientWidth + 1;
  const logo = top.querySelector<HTMLElement>(":scope > .logo"), foldNow = (): void => { wsFull = full.offsetWidth; logoFull = logo?.offsetWidth ?? 0; top.classList.add("ws-fold"); };
  const used = usedW(), over = isOver(used);
  if (!top.classList.contains("ws-fold")) { if (over) foldNow(); return; }
  const fold = top.querySelector<HTMLElement>(":scope > .ws-pick, :scope > .chip.wsname"), adm = menu.querySelector<HTMLElement>(":scope > .madm");
  const free = menu.clientWidth - Math.max(used, list.offsetWidth) - (adm?.offsetWidth ?? 0);
  if (over || free - 4 < wsFull - (fold?.offsetWidth ?? 0) + Math.max(0, logoFull - (logo?.offsetWidth ?? 0))) return;
  top.classList.remove("ws-fold"); if (isOver()) foldNow(); // 펼쳐 본 뒤 넘치면(접을 때 잰 넓이가 다른 폭 — 768 에서 접고 1440 으로) 바로 다시 접고 지금 폭으로 다시 잰다
}
let fitQueued = false;
const queueFit = () => { if (fitQueued) return; fitQueued = true; requestAnimationFrame(() => { fitQueued = false; fitWs(); }); };
if (typeof window !== "undefined") { addEventListener("resize", queueFit); void document.fonts?.ready.then(queueFit); }
// 왼쪽 접기: 접으면 아이콘만 남는다. 브라우저에 기억(다음에 열어도 그대로).
const MINI_KEY = "whub.sideMini";
let mini = (() => { try { return localStorage.getItem(MINI_KEY) === "1"; } catch { return false; } })();
// 좁은 화면(1100px 아래, 큰 글씨로 확대한 화면 포함)에서는 왼쪽을 저절로 접는다. 그때 펼치면 본문 위에 겹쳐 보이고(본문이 좁아지지 않게),
// 다른 화면으로 옮기면 다시 접힌다. 넓은 화면의 접기 선택(mini)은 따로 기억한다. 휴대폰(767px 아래)은 접으면 왼쪽을 아예 숨기고
// 본문 위 [화면 목록] 단추 하나로 연다(본문을 아이콘 줄만큼도 좁히지 않게).
const narrowMq = typeof matchMedia === "function" ? matchMedia("(max-width:1099px)") : null;
let narrowOpen = "", lastApp: App | null = null; // narrowOpen = 펼친 때의 화면 주소(화면이 바뀌면 접음)
// 화면 주소 = 조건(?y=…)을 뺀 것: 화면이 조건을 주소에 적어도(keepQ — 이벤트 없이 replaceState) 펼친 목록이 닫히지 않게
const screenOf = (h: string) => (h || "#").split("?")[0];
const here = () => screenOf(location.hash);
narrowMq?.addEventListener("change", () => { narrowOpen = ""; lastApp?.redraw(); });
function toggleMini(app: App): void {
  if (narrowMq?.matches) { narrowOpen = narrowOpen ? "" : here(); arrive = ""; app.redraw(); return; }
  mini = !mini;
  try { localStorage.setItem(MINI_KEY, mini ? "1" : "0"); } catch { /* 저장 불가 브라우저 */ }
  app.redraw();
}
/** 지금 왼쪽 목록이 접혀 있는지(아래 layout 의 folded 와 같은 셈). 접히면 왼쪽 위 칸(.s1)이 안 보이므로,
 *  그 칸의 고르기(실전특강 과정·학기)를 화면 조건 줄 맨 앞으로 옮기는 데 쓴다 — 같은 고르기가 두 곳에 있지 않게 */
export function sideFolded(): boolean {
  if (!narrowMq?.matches) return mini;
  // 위 띠에서 막 고른 메뉴(휴대폰): 화면이 그 메뉴를 그리는 동안 이미 펼친 것으로 센다(본문이 먼저 그려지고 layout 이 펼침 — 그 사이 고르기가 조건 줄에 갔다 오지 않게)
  if (arrive && phoneMq?.matches && menuOf(location.hash) === arrive) return false;
  return !narrowOpen || narrowOpen !== here();
}
// 좁은 화면에서 펼친 왼쪽의 항목(a.item)을 고르면 저절로 닫는다(주소가 안 바뀌는 고르기도 본문을 가리지 않게). 넓은 화면은 그대로.
/** 펼친 목록 닫기(목록 밖 본문 자리 누름 · Esc). 좁은 화면에서 펼쳐 있을 때만 */
function closeOver(app: App): void {
  if (!narrowMq?.matches || !narrowOpen) return;
  narrowOpen = "";
  arrive = "";
  app.redraw();
}
// Esc: 창(dialog)이 떠 있으면 창이 먼저 받는다(창만 닫힘)
if (typeof addEventListener === "function") addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !lastApp || document.querySelector("dialog[open]")) return;
  closeOver(lastApp);
});
function closeOnPick(app: App, ev: Event): void {
  if (!narrowMq?.matches || !narrowOpen) return;
  if (!(ev.target as Element | null)?.closest?.("a.item")) return;
  narrowOpen = "";
  arrive = "";
  app.redraw();
}
/* 휴대폰(767px 아래)은 접힌 왼쪽이 아예 숨어, 위 띠에서 메뉴를 고른 뒤 [화면 목록]을 한 번 더 눌러야 화면을 골랐다(찾기 시험 390 '3번 넘음'의 네 번째 누름).
   위 띠에서 메뉴를 고르면 그 메뉴의 화면 목록을 펼친 채 연다 — 홈 → 메뉴 → 줄 두 번. 줄을 고르면 곧 닫혀 본문이 보인다(closeOnPick).
   768~1099 는 접혀도 아이콘 줄이 남아 바로 누를 수 있으므로 그대로. 메뉴가 처음 화면으로 주소를 바꿔 적어도(replaceHash — 코드가 쏜 hashchange 는 isTrusted 가 아님)
   펼친 채 따라가고, 사람이 다른 메뉴로 옮기면 펼치기 예약을 지운다 */
const phoneMq = typeof matchMedia === "function" ? matchMedia("(max-width:767px)") : null;
phoneMq?.addEventListener("change", () => lastApp?.redraw()); // 조건 줄의 범위 칸 자리(condBar)가 폭에 따라 다르다
let arrive = ""; // 위 띠에서 고른 메뉴(그 메뉴의 왼쪽 목록이 그려지면 펼침)
const menuOf = (h: string) => h.replace(/^#\/?/, "").split(/[/?]/)[1] ?? "";
function menuTap(app: App, ev: Event): void {
  if (!phoneMq?.matches) return;
  const a = (ev.target as Element | null)?.closest?.("a[href]");
  if (!a) return;
  const to = a.getAttribute("href") ?? "";
  arrive = menuOf(to);
  if (to === location.hash) app.redraw(); // 주소가 같으면 hashchange 가 없다 — 지금 그대로 펼친다
}
if (typeof addEventListener === "function") addEventListener("hashchange", (e) => {
  const now = here();
  if (!e.isTrusted) { if (narrowOpen && narrowOpen === screenOf(new URL(e.oldURL).hash)) narrowOpen = now; return; }
  if (arrive && menuOf(now) !== arrive) arrive = "";
});

/* 머리의 경로·제목은 화면마다 손으로 쓰지 않고 왼쪽 화면 목록 정의 한 곳에서 나온다(화면_기준 3장 3번, 12-11 총괄 결정):
   제목(h1) = 왼쪽에서 켜진 화면 이름 · 경로 = 위 메뉴 이름(묶음이 있으면 '위 메뉴 › 묶음').
   screenNav 가 켜진 줄을 적어 두고(navOn), layout 이 이번에 그릴 값(shown)으로 넘긴다. 머리(head)는 그 값을 그릴 때 읽는다(directive) —
   영역 코드가 head 를 screenNav 보다 먼저 불러도 같은 값이 나오게. 한 건을 연 화면(왼쪽 = 옆 건 명단)은 영역이 준 경로·제목을 그대로 쓴다. */
let navOn: { group?: string; label: string } | null = null;
let shown: { crumb: string; title: string } | null = null;
class FromNav extends Directive {
  render(part: "crumb" | "title", given: unknown): unknown {
    if (part === "title") return shown ? shown.title : given;
    // 경로 글: 왼쪽 화면 목록이 있는 화면은 두지 않는다(위 띠 · 왼쪽 목록이 이미 자리를 알림 — 총괄 결정 12-19, 되풀이 B). 한 건을 연 화면만 영역이 준 경로
    return !shown && given ? html`<div class="crumb">${given}</div>` : nothing;
  }
}
const fromNav = directive(FromNav);

/** 머리 + 본문 한 틀. 본문이 불러오는 중 · 못 받음 · 다 받음으로 바뀌어도 바깥 틀이 같아 머리(조건 줄의 날짜 칸 · 초점)를 다시 만들지 않는다.
 *  화면마다 상태별로 `${hd}<div…>` 틀을 따로 돌려주면 받는 순간 머리가 통째로 새로 그려져 칸이 바뀌고 고르던 초점이 사라진다 */
export const withHead = (hd: TemplateResult, body: TemplateResult): TemplateResult => html`${hd}${body}`;

/** 넘치는 가로 줄의 '더 있음' 표시(둘러보기 8): 왼쪽·오른쪽에 숨은 것이 있으면 data-more="l"/"r"/"lr" — 그 끝을 흐리게(app.css [data-more]).
 *  굴릴 때·크기가 바뀔 때 다시 잰다(요소마다 한 번만 붙임) */
const watched = new WeakSet<HTMLElement>();
/** 크기가 바뀌었다는 알림에 표를 다시 맞출지. 맞추면 표의 높이(때로는 상자의 폭)가 바뀌어 같은 알림이 또 오므로, 그대로 두면 '재고 → 맞추고 → 알림'이 끝없이 돌 수 있다(총괄 12-25 표 떨림).
 *  ① 맞춘 뒤로 상자 폭이 그대로면 맞추지 않는다(글이 바뀌면 watchMore 가 따로 부른다)
 *  ② 폭이 두 값 사이를 되풀이하면(a → b → a → b, 0.3초 안) 거기서 멈춘다 */
const widths = new WeakMap<HTMLElement, [number, number][]>();
function again(box: HTMLElement): boolean {
  const w = box.clientWidth, now = performance.now();
  if (box.dataset.fitW === String(w)) return false;
  const h = [...(widths.get(box) ?? []), [w, now] as [number, number]].slice(-4);
  widths.set(box, h);
  return !(h.length === 4 && h[0][0] === h[2][0] && h[1][0] === h[3][0] && now - h[0][1] < 300);
}
export function markMore(box: HTMLElement): void {
  const set = (fit = true) => {
    if (fit && box.matches(".tbox")) fitTables(box); // 목록 표 남는 폭 나눔(table_fit.ts) — 넘침을 재기 전에
    // 머리 단추 묶음(.hacts): 가장 넓은 단추 폭(+ 초점 테두리 자리) = 제목 줄에 남아야 하는 폭(app.css 767 아래 flex-basis). 그만큼 남으면 제목 줄에서 밀고,
    //   아니면 다음 줄 — 어느 쪽이든 초점 간 단추 하나는 늘 다 보인다(제목 줄 자리가 단추 하나보다 좁아 잘린 채로 남지 않게).
    //   넘침(data-more)보다 먼저 잰다: 이 값을 바꾸면 상자 자리가 바뀌는데, 바뀐 뒤 크기가 앞서 알린 크기와 같으면 ResizeObserver 가 다시 부르지 않아
    //   넘침을 바꾸기 전 배치로 잰 채 남는다(검사 서버 390 '넘치면 오른쪽 끝을 흐림' 실패)
    if (box.classList.contains("hacts")) {
      const pad = parseFloat(getComputedStyle(box).paddingLeft) + parseFloat(getComputedStyle(box).paddingRight);
      const w = `${Math.ceil(Math.max(0, ...[...box.children].map((c) => (c as HTMLElement).offsetWidth)) + pad)}px`;
      if (box.style.getPropertyValue("--hacts-min") !== w) box.style.setProperty("--hacts-min", w);
    }
    // 옆으로 굴릴 수 있는 상자만(넓은 화면의 표 상자처럼 굴림이 없는 상자는 넘쳐도 흐리지 않음 — 굴려 볼 수 없으므로)
    const ox = getComputedStyle(box).overflowX;
    const max = ox === "auto" || ox === "scroll" ? box.scrollWidth - box.clientWidth : 0;
    const v = max <= 1 ? "" : `${box.scrollLeft > 1 ? "l" : ""}${box.scrollLeft < max - 1 ? "r" : ""}`;
    if (v) box.dataset.more = v; else delete box.dataset.more;
    // 표 상자의 흐림 띠(app.css ::after)가 굴려도 보이는 오른쪽 끝에 있게 굴린 거리(속성 바뀜은 watchMore 가 보지 않음)
    const l = `${box.scrollLeft}px`, t = `${box.scrollTop}px`;
    if (box.style.getPropertyValue("--more-l") !== l) box.style.setProperty("--more-l", l);
    if (box.style.getPropertyValue("--more-t") !== t) box.style.setProperty("--more-t", t);
  };
  if (!watched.has(box)) {
    watched.add(box);
    box.addEventListener("scroll", () => set(false), { passive: true }); // 굴릴 때는 칸 폭이 그대로라 표를 다시 맞추지 않는다
    // 크기 바뀜은 다음 그림에서 잰다(상자마다 하나만 기다림). 감시 콜백 안에서 --hacts-min 을 바로 고치면 그 상자 크기가 같은 차례에 또 바뀌어
    //   'ResizeObserver loop completed with undelivered notifications' 경고가 난다. 그림 틀에서 고친 크기는 다음 차례에 새 알림으로 온다.
    //   set 안 차례(--hacts-min 먼저 → 넘침)는 그대로 — 고친 뒤 읽는 scrollWidth 가 바뀐 배치를 잰다. 스크롤·처음 한 번은 바로 잰다
    let frame = 0;
    const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; set(again(box)); }); };
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(later).observe(box);
    // 머리 단추·칩 줄: 키보드 초점이 간 것이 줄 끝에 걸쳐 있으면 다 보이게 민다(브라우저는 반쯤 보이면 밀지 않는다 — 보이는 차례 = Tab 차례)
    if (box.matches(".hacts, .hchips")) box.addEventListener("focusin", (e) => {
      const el = e.target as HTMLElement;
      if (el === box) return;
      const cs = getComputedStyle(box), b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
      const l = b.left + parseFloat(cs.paddingLeft), rt = b.right - parseFloat(cs.paddingRight);
      if (r.left < l) box.scrollLeft -= l - r.left; else if (r.right > rt) box.scrollLeft += r.right - rt;
    });
  }
  set();
}
/** 화면 어디든 가로로 넘치는 줄(탭 줄·단추 묶음 .seg·좁은 위 띠의 입시 보조 메뉴·390 위 메뉴 줄·표 상자)에 '더 있음' 표시(항목 117 2절 표 25~28).
 *  본문·창(dialog)이 바뀌면 그 차례가 끝날 때(그리기 전) 한 번 모아서 단다(속성 바뀜은 보지 않아 data-more 를 다는 것으로 다시 불리지 않음). main.ts 가 처음 한 번 켠다.
 *  다음 그림 차례로 미루면 표 맞춤 전의 표가 한 번 그려져 카드 밖으로 넘친 채 보이고(가로 굴림 막대 깜빡임), 그 틈에 잰 시험이 실패했다(CI admission_sci 277, 총괄 msg_713b3f42516f) */
const MORE_SEL = ".tabs, .seg, .top .msub, .top .menu, .tbox, .gridwrap, .hacts, .hchips";
export function watchMore(root: HTMLElement = document.body): void {
  const run = () => { for (const el of root.querySelectorAll<HTMLElement>(MORE_SEL)) markMore(el); };
  new MutationObserver(run).observe(root, { childList: true, subtree: true, characterData: true });
  document.fonts?.addEventListener("loadingdone", run); // 글꼴이 늦게 오면 상자 폭은 그대로여도 글 폭이 바뀐다
  run();
}
/** 탭 줄이 넘쳐 옆으로 밀릴 때 켜진 탭이 보이게(뼈대 확정 3절 — 좁은 화면). 그릴 때마다 켜진 탭이 상자 밖이면 그만큼만 민다.
 *  넘치면 끝을 흐려 더 있음을 보인다(markMore — 탭 줄 부품을 쓰는 모든 화면) */
class KeepOn extends Directive {
  constructor(info: PartInfo) { super(info); if (info.type !== PartType.ELEMENT) throw new Error("keepOn: 요소에만"); }
  render(_on: string | undefined) { return noChange; }
  override update(part: ElementPart, [_on]: [string | undefined]) {
    const box = part.element as HTMLElement;
    requestAnimationFrame(() => {
      const a = box.querySelector<HTMLElement>("a.on");
      if (a && box.scrollWidth > box.clientWidth) {
        const b = box.getBoundingClientRect(), r = a.getBoundingClientRect();
        if (r.left < b.left) box.scrollLeft += r.left - b.left - 8;
        else if (r.right > b.right) box.scrollLeft += r.right - b.right + 8;
      }
      markMore(box);
    });
    return noChange;
  }
}
const keepOn = directive(KeepOn);

export function layout(app: App, view: View, onLogout: () => void): TemplateResult {
  const menus = visibleMenus(app);
  const menuName = [...MENUS, ADMIN_MENU].find((m) => m.key === app.route.menu)?.name ?? "";
  // 묶음 이름이 위 메뉴 이름과 같으면(입시 › [생기부] 묶음) 경로에 되풀이하지 않는다
  shown = view.side && navOn ? { crumb: navOn.group && navOn.group !== menuName ? `${menuName} › ${navOn.group}` : menuName, title: navOn.label } : null;
  navOn = null;
  const wss = app.me.workspaces;
  const u = app.me.user;
  lastApp = app;
  const narrow = !!narrowMq?.matches;
  if (narrowOpen && narrowOpen !== here()) narrowOpen = "";
  // 위 띠에서 고른 메뉴의 화면 목록이 그려지면 펼친 채(휴대폰만 — 위 menuTap)
  if (arrive && phoneMq?.matches && view.side && app.route.menu === arrive) { narrowOpen = here(); arrive = ""; }
  const folded = narrow ? !narrowOpen : mini;
  const mb = menuBar(app, menus);
  queueFit();
  return html`
  <header class="top">
    <a class="logo" href=${href(app.ws, "home")}>${topLogo(app.ws)}W-HUB</a>
    ${wss.length > 1 ? html`<div class="ws ws-switch" role="tablist">${wss.map((w) => html`
      <button role="tab" class=${w.id === app.ws ? "on" : ""} aria-selected=${w.id === app.ws}
        @click=${() => { location.hash = href(w.id, "home"); }}>${w.name}</button>`)}</div>${pickMenu({ id: "ws-pick", name: "작업공간 바꾸기", cls: "ws-pick",
        items: wss.map((w) => ({ key: w.id, label: w.name })), on: app.ws, onPick: (k) => { location.hash = href(k, "home"); }, redraw: () => app.redraw() })}`
      : html`<span class="chip wsname" title=${wss[0]?.name ?? ""}>${wss[0]?.name}</span>`}
    <nav class="menu" aria-label="메뉴" @click=${(e: Event) => menuTap(app, e)}><div class="mlist">${mb.bar}</div>${mb.adm}</nav>
    <div class="sp"></div>
    ${guideBtn(app)}
    <div class="me">
      <button @click=${() => { popOpen = !popOpen; app.redraw(); }} aria-label="내 계정" title=${u.name || u.email}><i>${(u.name || u.email)[0]}</i><span class="me-n">${u.name || u.email}</span></button>
      ${popOpen ? html`<div class="pop"><div class="em">${u.name ? html`<b class="nm">${u.name}</b><br>` : nothing}${u.email}${u.is_owner ? html`<br><span class="chip info owner">원장</span>` : nothing}</div>
        ${myPerms(app)}
        <button class="btn wide" @click=${async () => { popOpen = false; if (await askLeave()) onLogout(); else app.redraw(); }}>로그아웃</button></div>` : nothing}
    </div>
    ${mb.sub}
  </header>
  <div class="body">
    ${view.side ? html`<aside class="side ${folded ? "mini" : narrow ? "over" : ""}" @click=${(ev: Event) => closeOnPick(app, ev)}>
      <div class="s0"><button class="tog" @click=${() => toggleMini(app)} title=${folded ? "화면 목록 펼치기" : "화면 목록 접기"}
        aria-label=${folded ? "화면 목록 펼치기" : "화면 목록 접기"} aria-expanded=${!folded}>${icon("panel")}${folded ? nothing : html`<span>목록 접기</span>`}</button></div>
      ${view.side}</aside>` : nothing}
    <main class=${view.solo && !view.side ? `main solo${mini ? " solo-m" : ""}` : "main"}>${view.side && narrow && folded ? html`<button class="sidebtn" @click=${() => toggleMini(app)} aria-expanded="false">${icon("panel")}<span>화면 목록</span></button>` : nothing}${view.main}</main>
    ${view.side && narrow && !folded ? html`<div class="side-scrim" aria-hidden="true" @click=${() => closeOver(app)}></div>` : nothing}
  </div>`;
}

/** 왼쪽 화면 목록 부품 하나(docs/화면_기준.md 3장 2번): 세 칸이 자리로 갈린다.
 *  위 칸(top, .s1) = 메뉴 전체에 걸치는 고르기·'새로 만들기'(있을 때만) · 가운데(.s2) = 일하는 줄을 모두 펼침 ·
 *  아래 칸(bottom, .s3, 바닥에 붙음) = 'OO 설정'·'사용 안내'(OO = 위 띠 메뉴 이름). extra = 줄 묶음 아래 그 화면의 거름 상자(생기부 진단 chipside.ts).
 *  묶음이 둘 이상이면 묶음마다 상자 + 묶음 제목(줄이 하나인 묶음도 — 뼈대 2절 '묶음 제목은 늘 보이고'), 묶음이 하나뿐이면 상자 하나에 제목 없이 줄만(항목 117 점검 21 총괄 결정). 권한 없는 화면은 부르는 쪽이 빼고 넘긴다.
 *  켜진 줄(on)의 이름·묶음이 머리의 제목·경로가 된다(위 navOn). 아래 칸 줄의 경로는 위 메뉴 이름만. */
export interface NavLink { href: string; label: string; icon: string; on: boolean; badge?: string | number; off?: string }
export function screenNav(groups: { title?: string; items: NavLink[] }[], o: { top?: TemplateResult; extra?: TemplateResult; bottom?: NavLink[]; label?: string } = {}): TemplateResult {
  const gs = groups.filter((g) => g.items.length);
  const bottom = o.bottom ?? [];
  const titled = gs.length > 1;
  // 묶음 이름이 화면 이름과 같으면(실전특강 [성적 입력] › 성적 입력) 경로는 위 메뉴만 — 경로에 화면 이름을 되풀이하지 않는다(3장 3번)
  for (const g of gs) for (const i of g.items) if (i.on) navOn = { group: titled && g.title !== i.label ? g.title : undefined, label: i.label };
  for (const i of bottom) if (i.on) navOn = { label: i.label };
  // 가운데·아래 칸은 한 길잡이(nav) 안에 둔다 — 화면 목록 하나를 두 덩이로 나눠 읽히지 않게(가운데만 굴러가고 아래 칸은 바닥에 붙음)
  // 제목이 있는 묶음은 role=group + aria-labelledby 로 감싸 화면 읽기 프로그램도 묶음 경계를 읽는다(검수 L-4). 제목 id 는 차례 번호
  return html`${o.top ? html`<div class="s1 mtop">${o.top}</div>` : nothing}<nav class="snav" aria-label=${o.label ?? "화면 목록"}><div class="s2 tight">${gs.map((g, n) => titled && g.title
    ? html`<div class="sgrp" role="group" aria-labelledby=${`snav-g${n}`}><div class="grp" id=${`snav-g${n}`}>${g.title}</div>${g.items.map((i) => navItem(i))}</div>`
    : html`<div class="sgrp" role="group" aria-label=${g.title ?? "화면"}>${g.items.map((i) => navItem(i))}</div>`)}${o.extra ?? nothing}</div><div class="s3">${bottom.map((i) => navItem(i))}</div></nav>`;
}

/** 조건 줄 부품 하나(머리 3줄째): 칸들이 한 줄로 놓이고 좁으면 줄이 바뀐다. 휴대폰(600px 아래)에서는 고른 값 요약 한 줄 → 누르면 펼친다.
 *  summary = 지금 고른 값을 짧게(예: '2026학년도 · 소라 · 수학 · 1학기 중간').
 *  leadLast = 넓은 화면에서 lead 를 맨 뒤에(내신: 학년도 → 과목 → 학교급 → 학교 → 학년 → 학기, 원장님 결정 12-24). 좁은 화면은 그대로 접지 않고 위에 */
let condOpen = false, condMenu = "";
/*  lead = 그 화면의 첫째 조건(시험·회차·날짜 가운데 하나): 좁은 화면에서도 접지 않고 고르기 칸 그대로 보인다(나머지만 [바꾸기] 안에, 덧붙임 9-10).
 *  넓은 화면에서는 다른 칸과 한 줄(맨 앞). summary(접은 요약)는 전과 같이 lead 값까지 모두 적는다 */
/*  first = 범위 칸(센터 · 학년도 같은 기간, 항목 117): 넓은 화면에서 늘 맨 앞(lead 보다도 앞) — 고르는 칸 차례는 사이트 전체가 센터 → 기간 → 대상 → 검색.
 *  좁은 화면에서는 [바꾸기]로 펼칠 때만 보인다(접힌 요약 글에는 들어 있음). center = 센터 표시(centerPick): 거름 줄이 아니라 화면 제목 바로 옆(head 가 받아 그림 — 같은 그리기 차례에서 condBar 가 먼저 불림) */
let headCenter: TemplateResult | undefined;
export function condBar(app: App, o: { summary: string; body?: TemplateResult; lead?: TemplateResult; first?: TemplateResult; center?: TemplateResult; leadLast?: boolean }): TemplateResult {
  headCenter = o.center;
  if (condMenu !== app.route.menu) { condMenu = app.route.menu; condOpen = false; }
  // 좁은 화면은 범위 칸을 접힌 칸 맨 앞에 둔다(그리는 차례 = 보이는 차례 = Tab 차례)
  const ph = !!phoneMq?.matches, first = o.first ? html`<div class="cond-first">${o.first}</div>` : nothing, last = !!o.leadLast && !ph, lead = o.lead ? html`<div class="cond-lead">${o.lead}</div>` : nothing;
  return html`<div class="cond ${condOpen ? "open" : ""} ${o.lead ? "has-lead" : ""} ${last ? "lead-last" : ""}" role="group" aria-label="조건">${ph ? nothing : first}${last ? nothing : lead}
    ${o.body || o.first ? html`<button class="cond-sum" aria-expanded=${condOpen ? "true" : "false"} @click=${() => { condOpen = !condOpen; app.redraw(); }}>
      <span class="cond-v">${o.summary || "조건"}</span><b>${condOpen ? "접기" : "바꾸기"}</b></button>
    <div class="cond-f">${ph ? first : nothing}${o.body ?? nothing}</div>` : nothing}${last ? lead : nothing}</div>`;
}
/** 센터 표시(항목 117 틀 확정): 화면 제목 바로 옆 하나. 볼 수 있는 센터가 하나면 이름만(누르지 않음),
 *  여럿이면 다른 고르기와 같은 꼴의 고르기(select.sel — 남색으로 채우지 않음, 총괄 12-19 '같은 것은 같은 모양'). 센터가 있는 모든 화면이 condBar 의 center 로 넘긴다 */
export function centerPick(o: { name: string; value?: string; options?: [string, string][]; onPick?: (v: string) => void }): TemplateResult {
  if (!o.options || o.options.length < 2 || !o.onPick) return html`<span class="hctr" title="센터">${o.name}</span>`;
  const on = o.onPick;
  return html`<span class="hctr pick"><select class="sel" aria-label="센터" @change=${(e: Event) => on((e.target as HTMLSelectElement).value)}>
    ${o.options.map(([v, l]) => html`<option value=${v} ?selected=${v === o.value}>${l}</option>`)}</select></span>`;
}
/** 조건 줄 칸 하나(보이는 이름이 필요할 때만 label) */
export const cf = (ctl: TemplateResult, label = "", hl = false): TemplateResult => html`<div class=${hl ? "cf cf-hl" : "cf"}>${label ? html`<span class="cf-l">${label}</span>` : nothing}${ctl}</div>`; // hl = 1599 아래 이름표 숨김(고르기 첫 줄이 스스로 뜻을 말하고 aria-label 이 있을 때만 — frame.css .cf-hl)

/** 화면 머리 하나(docs/화면_기준.md 3-3): 1줄 경로(한 건을 연 화면만) · 2줄 제목(h1 하나) + 건수 + 오른쪽에 저장 표시(save) · 보조 단추 · 맨 오른쪽 주 단추 하나(primary, .btn.pri — 항목 117 E) ·
 *  보조 단추(actions, 사용법 포함 — 767 아래는 줄바꿈 없이 한 줄(.hacts)로 두고 넘치면 옆으로 민다. 감추지 않음. 칩(.hchips)도 같게) · 3줄 조건 줄(cond, 있을 때만) · 4줄 한 화면 안의 갈래 탭(있을 때만). 아직 만들지 않은 탭(off)은 그리지 않는다(1-6). */
export interface Tab {
  key: string; label: string; href?: string; off?: boolean;
  /** 같은 group 이 이어진 탭은 위 띠의 묶음처럼 한 상자(옅은 바탕·가는 테두리·맨 앞 작은 이름표) — 학생 한 명의 입시 넷(뼈대 확정 3절) */
  group?: string;
  /** 탭 이름 아래 작은 한 줄(예: 기록 없음 · 대상 아님) */
  sub?: string;
  /** 기록이 없어 흐리게(자리는 지키고 누를 수 있음) */
  dim?: boolean;
}
/** 탭 줄: 같은 group 이 이어지면 한 상자로 묶는다 */
function tabRow(tabs: Tab[], on: string | undefined): TemplateResult[] {
  const a = (t: Tab) => html`<a role="tab" href=${t.href ?? "#"} class=${[t.key === on ? "on" : "", t.dim ? "dim" : ""].join(" ").trim()} aria-selected=${t.key === on}
    data-tab=${t.key} title=${t.sub ?? nothing}>${t.label}${t.sub ? html`<small>${t.sub}</small>` : nothing}</a>`;
  const out: TemplateResult[] = [];
  for (let i = 0; i < tabs.length; i++) {
    const g = tabs[i].group;
    if (!g) { out.push(a(tabs[i])); continue; }
    let n = i;
    while (n < tabs.length && tabs[n].group === g) n++;
    out.push(html`<span class="tgrp"><span class="tgl" aria-hidden="true">${g}</span>${tabs.slice(i, n).map(a)}</span>`);
    i = n - 1;
  }
  return out;
}
export function head(o: { crumb?: string | TemplateResult; title: string | TemplateResult; chips?: TemplateResult; actions?: TemplateResult; primary?: TemplateResult;
  save?: TemplateResult | typeof nothing; cond?: TemplateResult; tabs?: Tab[]; tab?: string; center?: TemplateResult; tabEnd?: TemplateResult }): TemplateResult { // tabEnd = 탭 줄 오른쪽 끝(그 탭에만 쓰는 고르기 — 모의고사 시험 둘 합계의 견줄 시험, 총괄 msg_51e70bd50811)
  const tabs = (o.tabs ?? []).filter((t) => !t.off);
  // 센터 표시: 직접 준 것, 없으면 이 머리의 조건 줄(condBar)이 넘긴 것. 한 번 쓰면 비운다(다른 화면으로 새지 않게)
  const center = o.center ?? (o.cond ? headCenter : undefined);
  headCenter = undefined;
  return html`<div class="head ${tabs.length ? "" : "notabs"}">
    ${fromNav("crumb", o.crumb)}
    <div class="hrow"><h1 class="title">${fromNav("title", o.title)}</h1>${center ?? nothing}${o.chips ? html`<div class="hchips">${o.chips}</div>` : nothing}<div class="sp"></div>${o.save && o.save !== nothing ? html`<span class="hsave">${o.save}</span>` : nothing}${o.actions ? html`<div class="hacts" role="group" aria-label="화면 단추">${o.actions}</div>` : nothing}${o.primary ?? nothing}</div>
    ${o.cond ?? nothing}
    ${tabs.length ? (o.tabEnd ? html`<div class="tabrow"><div class="tabs" role="tablist" ${keepOn(o.tab)}>${tabRow(tabs, o.tab)}</div><div class="tabend">${o.tabEnd}</div></div>` : html`<div class="tabs" role="tablist" ${keepOn(o.tab)}>${tabRow(tabs, o.tab)}</div>`) : nothing}
  </div>`;
}
