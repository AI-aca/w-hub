// 홈(첫 화면, 항목 117 공용 틀의 대시보드): 서버 조회 하나(homeData, docs/홈화면_조회.md)로 한 화면에 '어떻게 되어 가는가'와 '지금 무엇을 할까'를 읽힌다.
//   ① 진행 판 줄 — 진행 판 · 수 하나 판(할 일이 아닌 숫자 카드) · 기록 학생, 칸 수 고정 ② 지금 할 일 — 묶음마다 처음 5줄(칸 높이를 맞춰 상자에 빈 곳이 생기면 8줄까지) + 모두 보기, 묶음 수에 맞춘 격자(빈 칸 없이)
//   ③ 이어서 하기(최근 내가 고친 것, 오른쪽 좁은 칸 — 할 일 칸 높이에 들어가는 만큼).
//   짜임(항목 117 총괄 12-19 홈 짜임 결정): 진행 판 한 줄 → 본문 = 왼쪽 할 일 묶음 세 칸 + 오른쪽 '이어서 하기' 칸. 1707 한 화면에 다섯 묶음이 다 보이게(줄 높이를 줄임).
// 어느 카드·할 일을 보일지는 서버가 권한·열림으로 정해 준다(화면은 고르지 않는다). 보이는 차례는 갈 곳 메뉴의 위 띠 차례(menu.ts 한 곳 — 뼈대 확정 1절),
//   같은 메뉴끼리는 서버가 준 차례 그대로.
// 내 권한 목록은 오른쪽 위 내 계정 메뉴로 옮겼다(myperm.ts, 화면_기준 1-9).
import { html, nothing, type TemplateResult } from "lit-html";
import { api, saveCount } from "../../shared/core/api";
import { menuRank } from "../../shared/core/menu";
import { dt, hm, mdw, ymd } from "../../shared/ui/ui";
import { type App, can, centersOf, type View } from "../../shell/app";
import { centerPick, head, visibleMenus } from "../../shell/layout";
import { href } from "../../shared/core/route";
import { type Go, goHref } from "./go";
import "./home.css";

interface Card { key: string; label: string; value: number; unit: string; note: string; basis?: string; go: Go; note_go?: Go } // note_go = 덧글만 따로 가는 곳(일일보고: 덧글 'n월 마감 전' → 월별 보고)
interface Item { text: string; sub: string; go: Go }
interface Todo { key: string; title: string; total: number; items: Item[]; more: Go; view?: true; word?: string } // word = 서버가 정한 묶음 앞 말 · view = 보기 권한뿐(서버가 가름 — H3)
interface Recent { what: string; head?: string; sub?: string; did: string; at: string; go: Go }
interface Prog { key: string; label: string; done: number; total: number | null; unit: string; note: string; basis?: string; parts?: { name: string; n: number }[]; go: Go; open?: true } // open = 누르면 go 로 가는 판(내신 점수 안 넣은 줄 — 원장님 12-29)
interface HomeData { ws: string; today: string; cards: Card[]; progress?: Prog[]; roster?: { n: number; parts: { name: string; n: number }[] } | null; todos: Todo[]; recent: Recent[] }

// seq = 마지막으로 보낸 요청 번호. 늦게 온 옛 응답(작업공간을 바꿨거나 다시 들어온 뒤)이 새 것을 덮지 않게 번호가 같을 때만 받는다.
const H = { ws: "", data: null as HomeData | null, err: "", busy: "", seq: 0, center: "", at: 0 }; // at = 읽기 시작한 때의 끝난 저장 수
// 이어서 하기 보이는 줄 수(fit — 할 일 칸 높이에 들어가는 만큼, 그린 뒤 재서 정함. null = 다시 잼) · 펼침(open)
const R = { fit: null as number | null, open: false, app: null as App | null };
/** 이어서 하기 칸이 할 일 칸보다 아래로 내려가지 않는 줄 수를 잰다(넓은 화면 두 칸일 때만. 한 칸이면 3줄). 바뀌면 다시 그린다 */
function measureRecent(): void {
  const body = document.querySelector<HTMLElement>(".hm-body.two"), todo = body?.querySelector<HTMLElement>(".home-todo"), card = body?.querySelector<HTMLElement>(".home-recent");
  if (!body || !todo || !card || !R.app) return;
  const lis = Array.from(card.querySelectorAll<HTMLElement>(".hr-list>li"));
  let fit = lis.length; // 한 단이면 칸 높이 제한이 없어 다 보임(총괄 061139 C — 좁은 폭에서는 서버가 준 줄을 다)
  if (getComputedStyle(body).gridTemplateColumns.trim().split(/\s+/).length > 1) {
    const pad = parseFloat(getComputedStyle(card).paddingBottom) + 1, more = 32; // 아래 여백 + 테두리 · '더 보기' 줄 높이
    const end = (todo.lastElementChild ?? todo).getBoundingClientRect().bottom; // 할 일 칸 내용의 아래 끝(두 칸은 줄 높이를 같이 써 늘어나므로 상자 끝이 아님)
    fit = lis.filter((li, i) => li.getBoundingClientRect().bottom + pad + (i < lis.length - 1 ? more : 0) <= end).length;
    if (fit < lis.length) fit = lis.filter((li) => li.getBoundingClientRect().bottom + pad + more <= end).length;
  }
  R.fit = Math.max(1, fit);
  if (R.fit < lis.length) R.app.redraw();
}
/** 빈 곳 채우기(총괄 051252 새1 — 빈 곳이 있는데 줄을 숨기지 않음): 칸 높이를 맞춰 늘어난 상자(할 일 단의 마지막 묶음 · 이어서 하기)에서
 *  마지막 줄 아래 ~ [모두 보기]·[더 보기] 위 빈 곳에 숨긴 첫 줄이 들어가면 한 줄 더 보인다(할 일은 서버가 8줄까지 줌). 숨긴 줄은 지우지 않고 hidden 으로 그려 두어
 *  그 줄의 실제 높이(이어서 하기 줄은 이름 길이에 따라 꺾여 높이가 다름)로 본다 — 잠깐 보이게 해 잰 뒤 되돌림(그리기 전이라 화면에 안 나옴, 총괄 결정 msg_b0ef09f2de12).
 *  이어서 하기 줄 수(R.fit)를 정한 뒤에만 잰다 — 그 전에는 이어서 하기가 다 그려져 할 일 칸이 늘어나 있다. 바뀌면 다시 그리고 다시 잼(많아야 열두 번) */
const FIRST = 5;
const T = { more: {} as Record<string, number>, pass: 0 };
/** 상자 안 숨긴 첫 줄이 마지막 보이는 줄과 [더 보기] 사이 빈 곳에 들어가는가 */
function nextFits(box: Element, more: string): boolean {
  const m = box.querySelector(more), shown = box.querySelectorAll("li:not([hidden])"), next = box.querySelector<HTMLElement>("li[hidden]");
  if (!m || !shown.length || !next) return false;
  next.hidden = false;
  const h = next.getBoundingClientRect().height;
  next.hidden = true;
  return m.getBoundingClientRect().top - shown[shown.length - 1].getBoundingClientRect().bottom >= h;
}
function fillRoom(): void {
  if (!R.app || T.pass >= 12 || (R.fit === null && document.querySelector(".hm-body.two>.home-recent .hr-list>li"))) return;
  let grew = false;
  // 할 일 묶음은 흐름 단(내용 높이 — 총괄 결정 msg_4cb28463b030 가)이라 늘어난 빈 곳이 없어 채우지 않는다. 이어서 하기만
  const card = document.querySelector<HTMLElement>(".hm-body.two>.home-recent");
  if (card && R.fit !== null && !R.open && nextFits(card, ".hr-more")) { R.fit++; grew = true; }
  if (grew) { T.pass++; R.app.redraw(); } // 늘었을 때만 셈(그 밖의 다시 그림 — 읽는 중 · 글꼴 — 이 횟수를 먹어 다 그려진 뒤에 못 재던 것)
}
/** 상자 크기가 그린 뒤에 바뀌면(옆 칸 · 위 카드가 늦게 와 줄 높이가 늘어남) 다시 잼 — 그린 바로 뒤 한 번만 재면 늦게 생긴 빈 곳을 못 채움(한 센터 계정 사진) */
let RO: ResizeObserver | null = null, watched = new WeakSet<Element>();
function watchBoxes(): void {
  if (typeof ResizeObserver === "undefined") return;
  RO ??= new ResizeObserver(() => requestAnimationFrame(fillRoom));
  for (const g of document.querySelectorAll(".home .ht-g, .home .home-recent")) if (!watched.has(g)) { watched.add(g); RO.observe(g); }
}
const refit = () => { T.more = {}; T.pass = 0; RO?.disconnect(); watched = new WeakSet(); };
if (typeof window !== "undefined") addEventListener("resize", () => { refit(); if (R.fit !== null && !R.open) R.fit = null; R.app?.redraw(); });

/** 읽기 시작한 뒤에 끝난 저장이 있으면 보이던 것은 둔 채 한 번 더 읽는다 — 저장이 끝나기 전에 홈을 열면 앞 숫자가 그대로 남았다(틀74, 틀69 와 같은 꼴) */
function load(app: App): void {
  const has = H.ws === app.ws && !!H.data;
  if (H.busy === app.ws || (H.ws === app.ws && H.err) || (has && H.at === saveCount())) return;
  const ws = app.ws, seq = ++H.seq;
  H.busy = ws; H.at = saveCount();
  api<HomeData>("homeData", H.center ? { center: Number(H.center) } : {}).then(
    (d) => { if (H.seq !== seq) return; Object.assign(H, { ws, data: d, err: "", busy: "" }); refit(); app.redraw(); },
    (e: unknown) => { if (H.seq !== seq) return; if (has) { H.busy = ""; return; } Object.assign(H, { ws, data: null, err: e instanceof Error ? e.message : String(e), busy: "" }); app.redraw(); },
  );
}
/** 홈에 다시 들어올 때마다 새로 받는다(다른 화면에서 고친 숫자가 바로 보이게, main.ts). 보낸 요청의 응답은 버린다 */
export const resetHome = (): void => { Object.assign(H, { ws: "", data: null, err: "", busy: "", seq: H.seq + 1 }); Object.assign(R, { fit: null, open: false }); AI_OPEN.clear(); };
/** 홈이 떠 있을 때 위 띠의 [홈](로고도)을 다시 누르면 주소가 그대로라 아무 일도 없었다(그사이 다른 창 · 다른 분이 끝낸 일이 그대로 남음): 보이던 수와 고른 센터는 둔 채 한 번 더 읽는다 */
if (typeof document !== "undefined") document.addEventListener("click", (e) => {
  const a = (e.target as Element | null)?.closest?.("header.top a[href]");
  if (!a || !R.app || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  if (R.app.route.menu !== "home" || a.getAttribute("href") !== href(R.app.ws, "home")) return;
  if (H.err) resetHome(); else H.at = -1;
  R.app.redraw();
});
/** 제목 옆 센터 표시(다른 화면과 같은 자리 — 항목 117 16번): 볼 수 있는 센터가 여럿이면 전체/센터 고르기, 하나면 이름만. 작업공간 B(센터 하나)도 이름만 — 문서의 "작업공간 B 센터 고르기를 두지 않는다"(계획서 349 · tasks 5 · 7 · 8)는 고르기 이야기라 이름만 꼴은 둠(총괄 결정 msg_4cb28463b030 다) */
/** 제목 옆에 보이는 센터 이름(한 센터 계정 · 센터를 고른 때) — 기록 학생 상자가 같은 이름을 다시 찍지 않게(같은 글 두 번 없음, 072532 의심 4) */
let ctrShown = "";
function homeCenter(app: App): TemplateResult | undefined {
  ctrShown = "";
  // 내가 볼 수 있는 센터만: 센터를 쓰는 영역(uses_centers) 권한의 센터 제한을 모두 합침 — 제한 없는 영역이 하나라도 있으면 전체. 한 센터만 맡으면 이름만(요구 27 · 28)
  const acc = app.me.areas.filter((x) => x.workspace_id === app.ws && x.uses_centers).map((x) => app.me.access[app.ws]?.[x.area]), ids = new Set(acc.flatMap((a) => a?.center_ids ?? []));
  const all = app.me.user.is_owner || !acc.length || acc.some((a) => a && !a.center_ids);
  const cs = centersOf(app).filter((c) => all || ids.has(c.id));
  if (!cs.length) return undefined;
  if (H.center && !cs.some((c) => String(c.id) === H.center)) H.center = "";
  ctrShown = cs.length < 2 ? cs[0].name : cs.find((c) => String(c.id) === H.center)?.name ?? "";
  if (cs.length < 2) return centerPick({ name: cs[0].name });
  return centerPick({ name: "", value: H.center, options: [["", "전체 센터"], ...cs.map((c): [string, string] => [String(c.id), c.name])],
    onPick: (v) => { H.center = v; resetHome(); app.redraw(); } });
}

/** 갈 곳의 메뉴 차례(입시는 page 로 네 메뉴 가운데 하나, 없으면 생기부) */
const goRank = (g: Go): number => menuRank(g.menu === "admission" ? String(g.params?.page ?? "") || "record" : g.menu);
const byMenu = <T,>(xs: T[], go: (x: T) => Go): T[] => [...xs].sort((a, b) => goRank(go(a)) - goRank(go(b)));

/** 할 일을 센 카드(승인 대기·실전특강 미입력·과목 경보·집중관리·진단 전) — 같은 수가 왼쪽 할 일 묶음에 있으므로 판으로 그리지 않는다(한 정보는 한 번만).
 *  나머지 카드(모의고사 응시 · 기출 · 일일보고 등 — 진행 판 · 기록 학생에 이미 있는 것 빼고)는 따로 현황 상자를 두지 않고 진행 판 줄에 같은 꼴의 판으로(총괄 결정 msg_b381a217f346
 *  — 홈의 짜임은 계정에 따라 달라지지 않는다). 수 하나 판 = 이름표 · 큰 수 · 덧글(막대 없음 — 막대는 진행에만) */
const TODO_CARD = new Set(["pending", "weekly_missing", "weekly_alerts", "weekly_focus", "admission"]);
const cardPanels = (all: Card[], skip: string[]): Card[] => byMenu(all.filter((c) => !TODO_CARD.has(c.key) && !skip.includes(c.key)), (c) => c.go);

/** 기록 학생 상자(남색 — 요구 37번, 총괄 12-19 H8): 기록 학생 수는 이 한 곳. 센터별 수는 '센터 이름 · n명' 글 줄(막대 없음 — 진행 막대는 진행에만, 총괄 051252 결정 2).
 *  누르는 것이 아니다(학생 메뉴는 위 띠) */
function rosterBox(r: NonNullable<HomeData["roster"]>): TemplateResult {
  const parts = r.parts.filter((x) => x.n > 0);
  return html`<div class="pg roster" data-key="students"><span class="pg-k">기록 학생</span>
    <span class="pg-v"><b>${r.n.toLocaleString()}</b><small>명</small></span>
    <span class="pg-s pg-ctr">${parts.length > 1 ? parts.map((x) => html`<span><span data-proper>${x.name}</span> · ${x.n.toLocaleString()}명</span>`) : parts[0] ? (parts[0].name === ctrShown ? nothing : html`<span data-proper>${parts[0].name}</span>`) : "기록 학생 없음"}</span></div>`; // 센터가 둘 이상일 때만 센터마다 "이름 · n명", 하나면 이름만 — 제목 옆에 같은 센터 이름이 보이면 그것도 뺌(상자의 큰 수가 그 센터의 수 — 같은 수 두 번 없음, 총괄 결정 msg_3977030b586d). 센터 이름 = 자료의 고유 이름 표시 data-proper(점수표가 수로 읽지 않음 — msg_71a114c81294)
}

/** 갈 곳이 둘인 판(일일보고): 위 = 오늘 보고 적기(일별) · 아래 = 마감(월별). 판 전체를 누르게 두면 '마감 전' 글을 눌러도 일별이 열려, 누르는 곳 둘을 줄로 갈라 각각 가는 화면 이름을 적는다(찾기 시험 아홉째) */
const twoCard = (app: App, c: Card, sub: Go): TemplateResult => html`<div class="pg pg-one pg-two" data-key=${c.key}>
    <a class="pg-main" data-go="main" href=${goHref(app.ws, c.go, H.center)}><span class="pg-k">${c.label}</span><span class="pg-v"><b>${c.value.toLocaleString()}</b><small>${c.unit}</small><em>일별 보고 ›</em></span></a>
    <a class="pg-sub" data-go="note" href=${goHref(app.ws, sub, H.center)}><span>${dt(c.note)}</span><em>월별 보고 ›</em></a></div>`;

/** 진행 판(할 일 위 한 줄, 서버 progress): 큰 수(끝낸 것) / 전체 + 가는 진행 막대 하나 + 덧글. 판은 누르는 것이 아니다 —
 *  그 화면으로 가는 길은 아래 할 일 묶음의 '모두 보기' 하나(같은 곳으로 가는 것을 두 번 두지 않음, 항목 117 B). 할 일 묶음이 없는 내신 점수만 누르면 점수 안 넣은 줄로(open — 원장님 12-29) */
function progPart(app: App, ps: Prog[] | undefined, cards: Card[], roster: HomeData["roster"]): TemplateResult | typeof nothing {
  if (!ps?.length && !cards.length && !roster) return nothing;
  ps ??= [];
  // 다 끝났을 때만 100%, 하나도 안 했을 때만 0%(199/200 이 반올림으로 100% · 1/300 이 0% 로 보이지 않게)
  const pct = (a: number, b: number) => (b <= 0 || a <= 0 ? 0 : a >= b ? 100 : Math.min(99, Math.max(1, Math.round((a / b) * 100))));
  const bar = (p: Prog) => (p.total !== null
    ? html`<span class="pg-bar" role="img" aria-label=${`${pct(p.done, p.total)}%`}><i style=${`width:${pct(p.done, p.total)}%`}></i></span>`
    : nothing);
  // 판이 같은 꼴(총괄 12-19 H4): 전체가 있으면 다 끝나도 '/ 전체 · %'. 두 칸 짜임이면 판 셋 + 기록 학생 상자 = 아래 할 일 세 칸 + 이어서 하기 칸과 같은 세로 금(H1)
  // 칸 수(판 + 기록 학생) → 12칸 바탕 눈금 위 짜임(home.css .hm-prog.nN — 총괄 결정 msg_8957def742e7 · msg_be2c5afd2fa6): 6 = 3열 2줄 · 5 = 첫 줄 셋 + 둘째 줄 둘 · 4 = 4열 · 3 = 3열 · 2 = 2열 · 1 = 한 줄 전체
  const n = ps.length + cards.length + (roster ? 1 : 0);
  const one = (p: Prog) => html`<span class="pg-k">${p.label}</span>
    <span class="pg-v"><b>${p.done.toLocaleString()}</b>${p.total !== null && p.total > 0 ? html`<small>/ ${p.total.toLocaleString()}${p.unit}</small><em>${pct(p.done, p.total)}%</em>` : html`<small>${p.unit}</small>`}</span>
    ${bar(p)}<span class="pg-s">${dt(p.note)}${p.open ? html` <em class="lnk">모아 보기 ›</em>` : nothing}</span>${p.basis ? html`<span class="pg-b" data-opt>${p.basis}</span>` : nothing}`;
  return html`<section class="hm-prog n${Math.min(n, 6)} ${roster ? "has-roster" : ""}" aria-label="진행">${ps.map((p) => p.open ? html`<a class="pg" data-key=${p.key} href=${goHref(app.ws, p.go, H.center)}>${one(p)}</a>` : html`<div class="pg" data-key=${p.key}>${one(p)}</div>`)}${cards.map((c) => c.note_go ? twoCard(app, c, c.note_go) : html`<a class="pg pg-one" data-key=${c.key} href=${goHref(app.ws, c.go, H.center)}>
    <span class="pg-k">${c.label}</span><span class="pg-v"><b>${c.value.toLocaleString()}</b><small>${c.unit}</small></span><span class="pg-s">${dt(c.note)}</span>${c.basis ? html`<span class="pg-b" data-opt>${c.basis}</span>` : nothing}</a>`)}${roster ? rosterBox(roster) : nothing}</section>`;
}

/** 할 일 묶음의 세는 말 = 같은 것을 센 위 카드와 같게(승인 대기 계정 n개 · 집중관리·진단 전 학생 n명, 나머지 건) */
const TODO_UNIT: Record<string, string> = { pending: "개", weekly_missing: "개", weekly_focus: "명", adm_essay: "명", adm_iq: "명", adm_pass: "명", admission: "명", class_todo: "개" };

/** 입시 묶음 줄의 덧글: 묶음 이름이 이미 입시 메뉴 이름이라 앞의 '입시'를 되풀이하지 않는다 — 뒤의 상태('최종 합불 미입력')가 말줄임으로 잘리지 않게(본문 폭을 맞춘 뒤, 요구 1) */
const subOf = (key: string, sub: string): string => (key.startsWith("adm") ? sub.replace(/^입시 (?=\d{4}학년도)/, "") : sub);
/** 급한 정도(원장님 12-19 '현대적이고 깔끔한 대시보드' — 묶음마다 건수·급한 정도가 한눈에): 학생·계정이 기다리는 일 = 급함, 이번 주 기록 = 이번 주, 나머지 = 천천히 */
const URG: Record<string, [number, string, string]> = { weekly_alerts: [0, "bad", "급함"], weekly_focus: [0, "bad", "급함"], pending: [0, "bad", "급함"], weekly_missing: [1, "warn", "이번 주"], ai_fail: [1, "warn", "이번 주"] };
/** 그 자리에서 펼친 묶음(AI가 못 끝낸 일 — 여러 화면의 것이라 '모두 보기'로 갈 목록이 없음). 홈에 다시 들어오면 접힌 채 */
const AI_OPEN = new Set<string>();
const urg = (t: Todo): [number, string, string] => { const [n, tone, w] = URG[t.key] ?? [2, "info", "천천히"]; return [n, tone, t.word ?? w]; };
/** AI가 못 끝낸 일의 [더 보기]·[접기](그 자리에서 펼침). over = 서버가 준 줄보다 더 있는 수 */
function aiMore(app: App, id: string, opened: boolean, hid: number, over: number): TemplateResult | typeof nothing {
  const set = (on: boolean) => { if (on) AI_OPEN.add(id); else AI_OPEN.delete(id); app.redraw(); };
  if (hid > 0) return html`<button class="ht-more lnk" aria-expanded="false" @click=${() => set(true)}>더 보기 (${(hid + over).toLocaleString()}건)</button>`;
  return html`${over > 0 ? html`<span class="note">최근 것부터 보입니다. 앞의 것을 다시 하면 나머지 ${over.toLocaleString()}건이 나옵니다.</span>` : nothing}${opened
    ? html`<button class="ht-more lnk" aria-expanded="true" @click=${() => set(false)}>접기</button>` : nothing}`;
}
function todoGroup(app: App, t: Todo): TemplateResult {
  // 좁은 폭(767 아래)은 쪽 전체가 굴러 높이 제한이 없으므로 서버가 준 줄을 다 보임(총괄 061139 C)
  // 넓은 폭: 묶음마다 보이는 줄 상한은 하나(FIRST). 숨길 줄이 한 줄뿐이면 숨기지 않고 다 보임("1명 더"를 만들지 않음 — 총괄 판정 102516 7, 계정 · 단 수와 상관없이 같음)
  const here = t.key === "ai_fail", id = t.view ? "view" : "do", opened = here && AI_OPEN.has(id);
  const cap = Math.min(t.items.length, FIRST), shown = matchMedia("(max-width:767px)").matches || opened ? t.items.length : t.total - cap === 1 && t.items.length > cap ? cap + 1 : cap;
  const rest = t.total - shown, unit = TODO_UNIT[t.key] ?? "건", [, tone, word] = urg(t);
  // data-more = 그 묶음 전체 목록 주소('모두 보기'가 가는 곳 — 링크는 다 못 보인 줄이 있을 때만 보이므로 시험이 늘 같은 표시로 찾게, 총괄 공통 규칙 12-20 (3))
  return html`<section class="ht-g" data-u=${tone} data-key=${t.key} data-more=${goHref(app.ws, t.more, H.center)} aria-label=${t.title}>
    <div class="ht-h"><span class="ht-u">${word}</span><h4>${t.title}</h4><span class="ht-n"><b>${t.total.toLocaleString()}</b>${unit}</span></div>
    <ul class="ht-list">${t.items.map((i, n) => html`<li ?hidden=${n >= shown}><a href=${goHref(app.ws, i.go)}><b>${i.text}</b><span title=${i.sub}>${dt(subOf(t.key, i.sub))}</span><em class="ht-go lnk">가기</em></a></li>`)}</ul>
    ${here ? aiMore(app, id, opened, t.items.length - shown, t.total - t.items.length) : rest > 0 ? html`<a class="ht-more lnk" href=${goHref(app.ws, t.more, H.center)}>모두 보기 (${rest.toLocaleString()}${unit} 더)</a>` : nothing}
  </section>`;
}

/** 할 일 = 이 계정이 실제로 할 수 있는 일만. 보기 권한뿐인 묶음(view)은 아래 '다른 분이 할 일(보기만)'로 내린다 — 숫자·갈 곳은 그대로(H3 총괄 결정) */
function todosPart(app: App, todos: Todo[]): TemplateResult {
  const doing = todos.filter((t) => !t.view), seeing = todos.filter((t) => t.view);
  // 묶음을 단(묶음 수, 많아야 3)에 나눠 담는다: 급한 것·큰 묶음부터 지금 가장 낮은 단에(줄 수로 높이를 셈) — 단 높이가 고르게(항목 117 14번)
  const split = (ts: Todo[], n: number) => {
    const cols: Todo[][] = Array.from({ length: n }, () => []), h = new Array<number>(n).fill(0);
    for (const t of [...ts].sort((a, b) => urg(a)[0] - urg(b)[0] || b.items.length - a.items.length || b.total - a.total)) {
      const i = h.indexOf(Math.min(...h));
      cols[i].push(t); h[i] += t.items.length + 2; // 제목 줄 + 모두 보기 줄
    }
    return { cols, gap: (Math.max(...h) - Math.min(...h)) / Math.max(...h) };
  };
  const grid = (ts: Todo[], label: string) => {
    // 단 수 = 묶음 수(많아야 3). 묶음이 하나 · 둘이면 그 묶음이 할 일 칸 폭을 나눠 채운다(요구 11 "어디는 반토막", 총괄 task_b489edf234f1 — 앞의 "늘 세 단" msg_be2c5afd2fa6 을 바꿈). data-flow = 흐름 단(msg_4cb28463b030 가)
    const k = Math.min(3, Math.max(1, ts.length)), { cols } = split(ts, k);
    return html`<div class="cb ht-grid c${k}" data-flow aria-label=${label}>${cols.filter((c) => c.length).map((c) => html`<div class="ht-col">${c.map((t) => todoGroup(app, t))}</div>`)}</div>`;
  };
  const n = doing.reduce((a, t) => a + t.total, 0);
  // 머리(지금 바로 할 일)는 칸 밖 따로 — 두 칸 짜임에서 오른쪽 이어서 하기 칸 위 끝이 묶음 상자 위 끝과 맞게(총괄 12-19 H2)
  return html`<div class="ht-head"><h3>지금 바로 할 일</h3>${doing.length ? html`<span class="ht-sum">모두 ${n.toLocaleString()}건</span>` : nothing}</div>
  <div class="home-todo">
    ${doing.length ? grid(doing, "지금 바로 할 일") : html`<div class="cb home-none">지금 할 일이 없습니다.</div>`}
    ${seeing.length ? html`<div class="ch ht-view"><h3>다른 분이 할 일(보기만)</h3></div>
      ${grid(seeing, "다른 분이 할 일(보기만)")}` : nothing}
  </div>`;
}

/** 이어서 하기: 할 일 오른쪽 좁은 칸(최근 30일 내가 고친 것, 서버 최대 12건). 줄은 두 줄 꼴 — 첫 줄 대상(head), 둘째 줄 학년도·날짜(sub) · 한 일 · 때(요일 뺀 날짜 · 시각) · 열기(총괄 061139 A). 할 일 칸 높이에 들어가는 만큼만 보이고 나머지는 [더 보기 (n건)] — 그 자리에서 펼침,
 *  펼친 뒤 [접기]. 다른 화면으로 가는 '모두 보기 ›'와 동작이 달라 글자·꼴을 달리함(총괄 12-19). 펼쳐도 할 일 세 칸은 그대로(칸이 아래로 길어질 뿐) */
function recentPart(app: App, all: Recent[]): TemplateResult {
  R.app = app;
  if (R.fit === null && all.length) requestAnimationFrame(measureRecent);
  const fit = R.open || R.fit === null ? all.length : R.fit, rest = all.length - Math.min(fit, all.length); // 숨긴 줄도 hidden 으로 그림(빈 곳 채우기가 그 높이를 잼)
  const toggle = (open: boolean) => { R.open = open; if (!open) { R.fit = null; refit(); } app.redraw(); };
  return html`<section class="home-recent" aria-label="이어서 하기"><h3>이어서 하기</h3>
    ${all.length ? html`<ul class="hr-list">${all.map((r, n) => html`<li ?hidden=${n >= fit}><a href=${goHref(app.ws, r.go)}>
        <b>${r.head ?? r.what}</b><span class="hr-did">${r.sub ? `${r.sub} · ` : ""}${r.did} · ${dt(`${mdw(r.at).slice(0, 5)} ${hm(r.at)}`)}</span><em class="ht-go lnk">열기</em></a></li>`)}</ul>`
      : html`<div class="empty">최근 30일 동안 고친 것이 없습니다.</div>`}
    ${rest > 0 ? html`<button class="lnk hr-more" aria-expanded="false" @click=${() => toggle(true)}>더 보기 (${rest}건)</button>`
      : R.open ? html`<button class="lnk hr-more" aria-expanded="true" @click=${() => toggle(false)}>접기</button>` : nothing}
  </section>`;
}

/** 그린 뒤 빈 곳 채우기를 한 번 부른다(그리는 글은 없음) */
const fillLater = (): typeof nothing => { requestAnimationFrame(() => { fillRoom(); watchBoxes(); }); return nothing; };

export function homeView(app: App): View {
  R.app = app; // 빈 곳 채우기가 다시 그릴 때 씀(이어서 하기 칸이 없을 때도 — 한 센터 계정)
  // 이름이 비면 '선생님님'이 되던 것(처음 들어오는 길 둘러보기 12-17): 이름이 있으면 '이름님', 없으면 '선생님'
  const name = app.me.user.name;
  const d = H.ws === app.ws ? H.data : null;
  const title = head({ title: `${name ? `${name}님` : "선생님"}, 안녕하세요`, center: homeCenter(app), chips: d?.today ? html`<span class="hm-day">${ymd(d.today)}</span>` : undefined });
  load(app); // 제목(homeCenter) 뒤에: 앞 작업공간에서 고른 센터를 비운 다음 읽는다 — 먼저 읽으면 '없는 센터입니다'로 홈이 안 열렸다
  if (H.ws === app.ws && H.err) {
    return { solo: true, main: html`${title}<div class="content"><div class="card"><div class="cb home-none" role="alert">홈 자료를 불러오지 못했습니다. ${H.err}
      <div class="home-retry"><button class="btn" @click=${() => { resetHome(); app.redraw(); }}>다시 불러오기</button></div></div></div></div>` };
  }
  if (!d) return { solo: true, main: html`${title}<div class="content"><div class="loading">불러오는 중…</div></div>` };
  // '쓸 수 있는 메뉴가 없음'은 위 띠에 홈 말고 보이는 메뉴가 하나도 없을 때만(서버 카드·할 일이 비었다고 메뉴가 없는 것은 아님 — 둘러보기 H1)
  const menus = visibleMenus(app).filter((m) => m.key !== "home");
  const empty = !menus.length;
  // 권한은 있는데 그 메뉴를 아직 켜지 않은 때와 권한이 없는 때를 가린다(작업공간 B 걷기 12-26 — 권한이 있는데 '권한을 요청하세요'라고 하던 것)
  const off = empty && app.me.areas.some((a) => a.workspace_id === app.ws && !a.ready && can(app, a.area, "viewer"));
  // '이어서 하기(내가 고친 것)'는 이 작업공간에서 고칠 권한이 하나라도 있을 때만(모든 영역이 보기뿐이면 고친 것이 생길 수 없다 — 둘러보기 H2)
  const edits = app.me.user.is_owner || menus.some((m) => m.areas.some((a) => can(app, a, "editor")));
  return {
    solo: true,
    main: html`${title}
    <div class="content home">
      ${empty ? html`<div class="card"><div class="cb home-none">${off ? "권한은 받았지만 이 작업공간에서 아직 켜지 않은 메뉴입니다. 원장님이 메뉴를 켜면 위에 나타납니다." : "이 작업공간에서 쓸 수 있는 메뉴가 아직 없습니다. 관리자에게 권한을 요청하세요."}</div></div>` : html`
      ${progPart(app, d.progress, cardPanels(d.cards, [...(d.progress ?? []).map((p) => p.key), ...(d.roster ? ["students"] : [])]), d.roster)}
      <div class="hm-body ${edits ? "two" : ""}" ?data-flow=${edits}>${todosPart(app, d.todos)}${edits ? recentPart(app, d.recent) : nothing}</div>`}${fillLater()}
    </div>`,
  };
}
