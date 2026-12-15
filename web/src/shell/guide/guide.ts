// 사용 안내 창 하나(뼈대 11절): 위 띠 오른쪽 [사용 안내]·왼쪽 목록 맨 아래 '사용 안내' 줄 두 곳에서 연다(공용 큰 창 openHelp).
//   위 갈래 = '이 메뉴 사용법'(지금 메뉴, 있으면 먼저 열림) · '전체 사용법'. 갈래 안 = 왼쪽 '하려는 일' 목록 → 고른 일의 단계(글 한 줄 + 움직이는 그림 + [그 화면으로 가기]).
//   그림은 WebM 영상(소리 없음, 재생·멈춤 단추 있음): 움직임 줄이기를 켠 분에게는 저절로 재생하지 않고 첫 장면에 멈춘 채 둔다.
//   글·그림 이름은 content.ts, 그림 만들기는 npm run guide:clips(tests/e2e/guide_steps.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { parseRoute, type Route } from "../../shared/core/route";
import { icon } from "../../shared/ui/icons";
import { openHelp } from "../../shared/ui/ui";
import { BY_MENU, GENERAL, type GuideStep, type GuideTask } from "./content";
import "./guide.css";

const CLIPS = import.meta.glob<string>("./clips/*.webm", { eager: true, query: "?url", import: "default" });
const clipUrl = (name: string): string | undefined => CLIPS[`./clips/${name}.webm`];
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 위 띠 오른쪽 단추: 1400 이상 글 단추 · 768~1399 는 빼고 내 계정 창 [사용 안내]로(메뉴 7개 자리) · 767 아래 동그라미 '?' 만 */
export const guideBtn = (): TemplateResult => html`<button class="guide-btn" aria-label="사용 안내" title="사용 안내" @click=${openGuide}><i aria-hidden="true">?</i><span>사용 안내</span></button>`;
/** 왼쪽 화면 목록 맨 아래 줄(접어도 그림으로 남음) */
export const guideRow = (): TemplateResult => html`<button class="item nav gd-row" title="사용 안내" @click=${openGuide}>${icon("help")}<span class="tx">사용 안내</span></button>`;

type Tab = "menu" | "all";
export function openGuide(): void {
  const cur = parseRoute();
  const mine = BY_MENU[cur.menu];
  // [그 화면으로 가기]는 이 분이 열 수 있는 메뉴만(위 띠에 보이는 메뉴 = 권한 있고 완성된 메뉴)
  const can = new Set([...document.querySelectorAll<HTMLAnchorElement>("header.top nav.menu a")].map((a) => parseRoute(a.getAttribute("href") ?? "").menu));
  const st: { tab: Tab; pick: Record<Tab, string> } = { tab: mine ? "menu" : "all", pick: { menu: mine?.tasks[0]?.id ?? "", all: GENERAL[0].id } };
  openHelp("사용 안내", (close, redraw) => {
    const tasks = st.tab === "menu" ? mine?.tasks ?? [] : GENERAL;
    const task = tasks.find((t) => t.id === st.pick[st.tab]) ?? tasks[0];
    const tab = (k: Tab, label: string) => html`<button role="tab" id=${`gd-tab-${k}`} class=${st.tab === k ? "on" : ""} aria-selected=${st.tab === k ? "true" : "false"} aria-controls="gd-panel"
      @click=${() => { if (st.tab !== k) { st.tab = k; redraw(); } }}>${label}</button>`;
    return html`<div class="db gd">
      <div class="seg gd-tabs" role="tablist" aria-label="사용 안내 갈래">${tab("menu", mine ? `이 메뉴 사용법 · ${mine.name}` : "이 메뉴 사용법")}${tab("all", "전체 사용법")}</div>
      <div class="gd-body" id="gd-panel" role="tabpanel" aria-labelledby=${`gd-tab-${st.tab}`}>${task ? html`
        <nav class="gd-tasks" aria-label="하려는 일"><div class="grp">하려는 일</div>${tasks.map((t) => html`<button class="gd-task ${t === task ? "on" : ""}" aria-current=${t === task ? "true" : "false"}
          @click=${() => { st.pick[st.tab] = t.id; redraw(); }}>${t.title}</button>`)}</nav>
        ${steps(task, cur, can, close)}` : html`<div class="empty gd-none">이 메뉴의 사용법은 아직 없습니다. <b>전체 사용법</b>을 보세요.</div>`}</div>
    </div>`;
  });
}

function steps(task: GuideTask, cur: Route, can: Set<string>, close: () => void): TemplateResult {
  return html`<section class="gd-steps" aria-label=${task.title}><h3>${task.title}</h3><ol>${task.steps.map((s, i) => step(s, i, cur, can, close))}</ol></section>`;
}

function step(s: GuideStep, i: number, cur: Route, can: Set<string>, close: () => void): TemplateResult {
  const url = clipUrl(s.clip);
  const go = s.go?.(cur);
  return html`<li class="gd-step" data-clip=${s.clip}>
    <p class="gd-t"><b class="gd-n" aria-hidden="true">${i + 1}</b><span>${s.text}</span></p>
    ${url ? html`<video class="gd-clip" src=${url} .muted=${true} loop playsinline controls ?autoplay=${!reduced()} preload=${reduced() ? "metadata" : "auto"} aria-label=${`움직이는 그림: ${s.text}`}></video>` : nothing}
    ${go && can.has(go.menu) ? html`<a class="btn sm gd-go" href=${go.href} @click=${close}>그 화면으로 가기</a>` : nothing}
  </li>`;
}
