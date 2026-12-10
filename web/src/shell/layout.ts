// 뼈대: 상단(로고·작업공간 전환·메뉴·내 계정) + 왼쪽 3구역 + 오른쪽 작업 영역
import { html, nothing, type TemplateResult } from "lit-html";
import { ADMIN_MENU, MENUS, type MenuDef } from "../shared/core/menu";
import { href } from "../shared/core/route";
import { icon } from "../shared/ui/icons";
import type { App, View } from "./app";

/** 이 사람이 이 작업공간에서 볼 수 있는 메뉴 */
export function visibleMenus(app: App): MenuDef[] {
  const acc = app.me.access[app.ws] ?? {};
  const ready = new Set(app.me.areas.filter((a) => a.workspace_id === app.ws && a.ready).map((a) => a.area));
  const areaName = (a: string) => app.me.areas.find((x) => x.workspace_id === app.ws && x.area === a)?.name;
  const out = MENUS.filter((m) => m.key === "home" || m.areas.some((a) => acc[a] && ready.has(a)))
    .map((m) => (m.nameFromArea ? { ...m, name: areaName(m.nameFromArea) ?? m.name } : m));
  if (app.me.user.is_owner) out.push(ADMIN_MENU);
  return out;
}

let popOpen = false;
// 왼쪽 메뉴 접기: 접으면 아이콘만 남는다. 브라우저에 기억(다음에 열어도 그대로).
const MINI_KEY = "whub.sideMini";
let mini = (() => { try { return localStorage.getItem(MINI_KEY) === "1"; } catch { return false; } })();
// 좁은 화면(1100px 아래, 큰 글씨로 확대한 화면 포함)에서는 왼쪽을 저절로 접는다. 그때 펼치면 본문 위에 겹쳐 보이고(본문이 좁아지지 않게),
// 다른 화면으로 옮기면 다시 접힌다. 넓은 화면의 접기 선택(mini)은 따로 기억한다.
const narrowMq = typeof matchMedia === "function" ? matchMedia("(max-width:1099px)") : null;
let narrowOpen = "", lastApp: App | null = null; // narrowOpen = 펼친 때의 주소(주소가 바뀌면 접음)
narrowMq?.addEventListener("change", () => { narrowOpen = ""; lastApp?.redraw(); });
function toggleMini(app: App): void {
  if (narrowMq?.matches) { narrowOpen = narrowOpen ? "" : location.hash || "#"; app.redraw(); return; }
  mini = !mini;
  try { localStorage.setItem(MINI_KEY, mini ? "1" : "0"); } catch { /* 저장 불가 브라우저 */ }
  app.redraw();
}
// 좁은 화면에서 펼친 왼쪽의 시험·항목(a.item)을 고르면 저절로 닫는다(주소가 안 바뀌는 고르기도 본문을 가리지 않게). 넓은 화면은 그대로.
function closeOnPick(app: App, ev: Event): void {
  if (!narrowMq?.matches || !narrowOpen) return;
  if (!(ev.target as Element | null)?.closest?.("a.item")) return;
  narrowOpen = "";
  app.redraw();
}

export function layout(app: App, view: View, onLogout: () => void): TemplateResult {
  const menus = visibleMenus(app);
  const wss = app.me.workspaces;
  const u = app.me.user;
  lastApp = app;
  const narrow = !!narrowMq?.matches;
  if (narrowOpen && narrowOpen !== (location.hash || "#")) narrowOpen = "";
  const folded = narrow ? !narrowOpen : mini;
  return html`
  <header class="top">
    <a class="logo" href=${href(app.ws, "home")} style="text-decoration:none;color:inherit"><i>W</i>W-HUB</a>
    ${wss.length > 1 ? html`<div class="ws ws-switch" role="tablist">${wss.map((w) => html`
      <button role="tab" class=${w.id === app.ws ? "on" : ""} aria-selected=${w.id === app.ws}
        @click=${() => { location.hash = href(w.id, "home"); }}>${w.name}</button>`)}</div>`
      : html`<span class="chip" style="margin-right:12px">${wss[0]?.name}</span>`}
    <nav class="menu" aria-label="메뉴">${menus.map((m) => html`
      <a href=${href(app.ws, m.key)} class=${m.key === app.route.menu ? "on" : ""}>${m.name}</a>`)}</nav>
    <div class="sp"></div>
    <div class="me">
      <button @click=${() => { popOpen = !popOpen; app.redraw(); }} aria-label="내 계정"><i style="width:30px;height:30px;border-radius:50%;background:#e5e7eb;display:grid;place-items:center;font-style:normal;color:var(--ink2);font-size:12px">${(u.name || u.email)[0]}</i>${u.name || u.email}</button>
      ${popOpen ? html`<div class="pop"><div class="em">${u.name ? html`<b class="nm">${u.name}</b><br>` : nothing}${u.email}${u.is_owner ? html`<br><span class="chip info" style="margin-top:6px">원장</span>` : nothing}</div>
        <button class="btn wide" @click=${() => { popOpen = false; onLogout(); }}>로그아웃</button></div>` : nothing}
    </div>
  </header>
  <div class="body">
    ${view.side ? html`<aside class="side ${folded ? "mini" : narrow ? "over" : ""}" @click=${(ev: Event) => closeOnPick(app, ev)}>
      <div class="s0"><button class="tog" @click=${() => toggleMini(app)} title=${folded ? "메뉴 펼치기" : "메뉴 접기"}
        aria-label=${folded ? "메뉴 펼치기" : "메뉴 접기"} aria-expanded=${!folded}>${icon("panel")}</button></div>
      ${view.side}</aside>` : nothing}
    <main class="main">${view.main}</main>
  </div>`;
}

/** 작업 영역 머리(경로·제목·칩·버튼) + 탭 */
export function head(o: { crumb?: string; title: string | TemplateResult; chips?: TemplateResult; actions?: TemplateResult; tabs?: { key: string; label: string; href?: string; off?: boolean }[]; tab?: string }): TemplateResult {
  return html`<div class="head" style=${o.tabs ? "" : "padding-bottom:14px"}>
    ${o.crumb ? html`<div class="crumb">${o.crumb}</div>` : nothing}
    <div class="hrow"><h1 class="title" style="margin:0">${o.title}</h1>${o.chips ?? nothing}<div class="sp"></div>${o.actions ?? nothing}</div>
    ${o.tabs ? html`<div class="tabs" role="tablist">${o.tabs.map((t) => t.off
      ? html`<a class="off" title="준비 중">${t.label}<span class="soon">준비 중</span></a>`
      : html`<a role="tab" href=${t.href ?? "#"} class=${t.key === o.tab ? "on" : ""}>${t.label}</a>`)}</div>` : nothing}
  </div>`;
}
