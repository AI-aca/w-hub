// 홈(첫 화면): 서버 조회 하나(homeData, docs/홈화면_조회.md)로 세 묶음을 그린다.
//   ① 오늘 챙길 숫자 카드(최대 4개, 공용 kpiGrid) ② 지금 바로 할 일(묶음마다 최대 5줄 + 모두 보기) ③ 이어서 하기(최근 내가 고친 것 3건).
// 어느 카드·할 일을 보일지는 서버가 권한·열림으로 정해 준다(화면은 고르지 않는다). 보이는 차례는 갈 곳 메뉴의 위 띠 차례(menu.ts 한 곳 — 뼈대 확정 1절),
//   같은 메뉴끼리는 서버가 준 차례 그대로.
// 내 권한 목록은 오른쪽 위 내 계정 메뉴로 옮겼다(myperm.ts, 화면_기준 1-9).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { menuRank } from "../../shared/core/menu";
import { kpiGrid } from "../../shared/ui/kpi";
import { dt, ymdhm } from "../../shared/ui/ui";
import { type App, can, type View } from "../../shell/app";
import { head, visibleMenus } from "../../shell/layout";
import { type Go, goHref } from "./go";
import "./home.css";

interface Card { key: string; label: string; value: number; unit: string; note: string; go: Go }
interface Item { text: string; sub: string; go: Go }
interface Todo { key: string; title: string; total: number; items: Item[]; more: Go; view?: true } // view = 보기 권한뿐(서버가 가름 — H3)
interface Recent { what: string; did: string; at: string; go: Go }
interface HomeData { ws: string; today: string; cards: Card[]; todos: Todo[]; recent: Recent[] }

// seq = 마지막으로 보낸 요청 번호. 늦게 온 옛 응답(작업공간을 바꿨거나 다시 들어온 뒤)이 새 것을 덮지 않게 번호가 같을 때만 받는다.
const H = { ws: "", data: null as HomeData | null, err: "", busy: "", seq: 0 };

function load(app: App): void {
  if (H.busy === app.ws || (H.ws === app.ws && (H.data || H.err))) return;
  const ws = app.ws, seq = ++H.seq;
  H.busy = ws;
  api<HomeData>("homeData").then(
    (d) => { if (H.seq !== seq) return; Object.assign(H, { ws, data: d, err: "", busy: "" }); app.redraw(); },
    (e: unknown) => { if (H.seq !== seq) return; Object.assign(H, { ws, data: null, err: e instanceof Error ? e.message : String(e), busy: "" }); app.redraw(); },
  );
}
/** 홈에 다시 들어올 때마다 새로 받는다(다른 화면에서 고친 숫자가 바로 보이게, main.ts). 보낸 요청의 응답은 버린다 */
export const resetHome = (): void => { Object.assign(H, { ws: "", data: null, err: "", busy: "", seq: H.seq + 1 }); };

/** 갈 곳의 메뉴 차례(입시는 page 로 네 메뉴 가운데 하나, 없으면 생기부) */
const goRank = (g: Go): number => menuRank(g.menu === "admission" ? String(g.params?.page ?? "") || "record" : g.menu);
const byMenu = <T,>(xs: T[], go: (x: T) => Go): T[] => [...xs].sort((a, b) => goRank(go(a)) - goRank(go(b)));

function cardsPart(app: App, cards: Card[]): TemplateResult | typeof nothing {
  if (!cards.length) return nothing;
  return html`<section aria-label="오늘 챙길 숫자">${kpiGrid(byMenu(cards, (c) => c.go).map((c) => ({
    k: c.label, v: html`${c.value.toLocaleString()}<small>${c.unit}</small>`, s: dt(c.note), href: goHref(app.ws, c.go),
  })))}</section>`;
}

/** 할 일 묶음의 세는 말 = 같은 것을 센 위 카드와 같게(승인 대기 계정 n개 · 집중관리·진단 전 학생 n명, 나머지 건) */
const TODO_UNIT: Record<string, string> = { pending: "개", weekly_focus: "명", admission: "명" };

function todoGroup(app: App, t: Todo): TemplateResult {
  const rest = t.total - t.items.length, unit = TODO_UNIT[t.key] ?? "건";
  return html`<section class="ht-g" data-key=${t.key} aria-label=${t.title}>
    <div class="ht-h"><h4>${t.title}</h4><span class="chip ${t.view ? "" : "warn"}">${t.total.toLocaleString()}${unit}</span></div>
    <ul class="ht-list">${t.items.map((i) => html`<li><a href=${goHref(app.ws, i.go)}><b>${i.text}</b><span>${dt(i.sub)}</span></a></li>`)}</ul>
    <a class="ht-more" href=${goHref(app.ws, t.more)}>모두 보기${rest > 0 ? ` (${rest.toLocaleString()}${unit} 더)` : ""} ›</a>
  </section>`;
}

/** 할 일 = 이 계정이 실제로 할 수 있는 일만. 보기 권한뿐인 묶음(view)은 아래 '현황(보기만)'으로 내린다 — 숫자·갈 곳은 그대로(H3 총괄 결정) */
function todosPart(app: App, todos: Todo[]): TemplateResult {
  const doing = todos.filter((t) => !t.view), seeing = todos.filter((t) => t.view);
  const grid = (ts: Todo[], label: string) => html`<div class="cb ht-grid" aria-label=${label}>${byMenu(ts, (t) => t.more).map((t) => todoGroup(app, t))}</div>`;
  return html`<div class="card home-todo">
    <div class="ch"><h3>지금 바로 할 일</h3>${doing.length ? html`<span class="note">눌러서 바로 처리할 화면으로 갑니다.</span>` : nothing}</div>
    ${doing.length ? grid(doing, "지금 바로 할 일") : html`<div class="cb home-none">지금 할 일이 없습니다.</div>`}
    ${seeing.length ? html`<div class="ch ht-view"><h3>현황(보기만)</h3><span class="note">보기 권한이라 고치지는 못하고, 눌러서 볼 수 있습니다.</span></div>
      ${grid(seeing, "현황(보기만)")}` : nothing}
  </div>`;
}

function recentPart(app: App, recent: Recent[]): TemplateResult {
  return html`<div class="card home-recent">
    <div class="ch"><h3>이어서 하기</h3><span class="note">최근 30일 동안 내가 고친 것</span></div>
    ${recent.length ? html`<ul class="hr-list">${recent.map((r) => html`<li><a href=${goHref(app.ws, r.go)}>
        <b>${r.what}</b><span class="hr-did">${r.did}</span><span class="hr-at">${dt(ymdhm(r.at))}</span></a></li>`)}</ul>`
      : html`<div class="cb home-none">최근 30일 동안 고친 것이 없습니다. 자주 쓰는 메뉴는 위쪽 띠에서 고르세요.</div>`}
  </div>`;
}

export function homeView(app: App): View {
  load(app);
  // 이름이 비면 '선생님님'이 되던 것(처음 들어오는 길 둘러보기 12-17): 이름이 있으면 '이름님', 없으면 '선생님'
  const name = app.me.user.name;
  const title = head({ title: `${name ? `${name}님` : "선생님"}, 안녕하세요` });
  const d = H.ws === app.ws ? H.data : null;
  if (H.ws === app.ws && H.err) {
    return { main: html`${title}<div class="content"><div class="card"><div class="cb home-none" role="alert">홈 자료를 불러오지 못했습니다. ${H.err}
      <div class="home-retry"><button class="btn" @click=${() => { resetHome(); app.redraw(); }}>다시 불러오기</button></div></div></div></div>` };
  }
  if (!d) return { main: html`${title}<div class="content"><div class="loading">불러오는 중…</div></div>` };
  // '쓸 수 있는 메뉴가 없음'은 위 띠에 홈 말고 보이는 메뉴가 하나도 없을 때만(서버 카드·할 일이 비었다고 메뉴가 없는 것은 아님 — 둘러보기 H1)
  const menus = visibleMenus(app).filter((m) => m.key !== "home");
  const empty = !menus.length;
  // '이어서 하기(내가 고친 것)'는 이 작업공간에서 고칠 권한이 하나라도 있을 때만(모든 영역이 보기뿐이면 고친 것이 생길 수 없다 — 둘러보기 H2)
  const edits = app.me.user.is_owner || menus.some((m) => m.areas.some((a) => can(app, a, "editor")));
  return {
    main: html`${title}
    <div class="content home">
      ${empty ? html`<div class="card"><div class="cb home-none">이 작업공간에서 쓸 수 있는 메뉴가 아직 없습니다. 원장님께 권한을 요청하세요.</div></div>` : html`
      ${cardsPart(app, d.cards)}
      <div class="home-cols ${edits ? "" : "one"}">${todosPart(app, d.todos)}${edits ? recentPart(app, d.recent) : nothing}</div>`}
    </div>`,
  };
}
