// 사용 안내 창 하나(뼈대 11절): 위 띠 오른쪽 [사용 안내](어느 폭·어느 화면에서나 내 계정 단추 바로 앞)에서 연다. 왼쪽 목록 맨 아래 '사용 안내' 줄은 덧붙임(공용 큰 창 openHelp).
//   위 갈래 = '이 메뉴 사용법'(지금 메뉴, 있으면 먼저 열림) · '전체 사용법'. 갈래 안 = 왼쪽 '하려는 일' 목록 → 고른 일의 단계(글 한 줄 + 움직이는 그림 + [그 화면으로 가기]).
//   일은 이 분의 권한(can)으로 거른다(owner 가 붙은 관리 일은 원장 계정만). 전체 사용법 예시는 위 띠에 보이는 메뉴 가운데 예시 한 벌이 있는 맨 앞 메뉴의 것(없으면 공통 글).
//   입시 네 메뉴의 '이 메뉴 사용법' = 하려는 일(단계·그림) 아래에 옛 입시 사용 안내 글(areas/admission/guide.ts)을 그대로(머리 줄의 제목만 빼고, 권한 범위 칩은 남김).
//   입시 일은 작업공간마다 화면이 달라 ws 가 붙은 일은 그 작업공간에서만 보인다.
//   모의고사의 '이 메뉴 사용법' = 하려는 일(단계·그림) 아래에 옛 모의고사 사용법 글(areas/scores/guide_text.ts)을 그대로(검수 Cf164 H1).
//   실전특강도 같은 자리에 사용법 글(areas/class/guide_text.ts — 화면 표 위에서 옮긴 안내, 항목 117 Q4).
//   그림은 WebM 영상(소리 없음, 재생·멈춤 단추 있음): 처음엔 첫 장면 정보만 받고, 창 안에 보이는 그림만 받아 재생한다(안 보이면 멈춤).
//   움직임 줄이기를 켠 분에게는 저절로 재생하지 않고 첫 장면에 멈춘 채 둔다(첫 장면은 그려 둠).
//   글·그림 이름은 content.ts, 그림 만들기는 npm run guide:clips(tests/e2e/guide_steps.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { ref } from "lit-html/directives/ref.js";
import { isAdmMenu } from "../../shared/core/admroute";
import { parseRoute, type Route } from "../../shared/core/route";
import { openHelp } from "../../shared/ui/ui";
import { guideMain as admissionGuide } from "../../areas/admission/guide";
import { mockGuideText } from "../../areas/scores/guide_text";
import { naesinGuideText } from "../../areas/scores/naesin/help";
import { analysisGuideText } from "../../areas/analysis/help";
import { classGuideText } from "../../areas/class/guide_text";
import { dailyGuideText } from "../../areas/daily/help";
import { can, type App, wsName } from "../app";
import { BY_MENU, GENERAL_BASE, GENERAL_BY_MENU, type GuideStep, type GuideTask } from "./content";
import "./guide.css";

const CLIPS = import.meta.glob<string>("./clips/*.webm", { eager: true, query: "?url", import: "default" });
const clipUrl = (name: string): string | undefined => CLIPS[`./clips/${name}.webm`];
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** 메뉴별 사용법 글(하려는 일 아래에 둠): 모의고사 = 옛 글 그대로, 실전특강 = 화면 표 위에서 옮긴 안내, 내신 = 머리 [사용법 안내] 창에 있던 글(항목 117 — 안내는 위 띠 한 곳) — 성적 글 + 기출 분석 글(msg_7f6aa2614db5), 일일보고 = 머리 [사용법 안내] 넷에 있던 글(msg_4d54a2e12db3) */
const LEGACY: Partial<Record<string, (app: App) => TemplateResult>> = { mock: mockGuideText, class: (app) => classGuideText(wsName(app)), naesin: () => html`${naesinGuideText()}${analysisGuideText()}`, daily: dailyGuideText };

// 보이는 그림만 받고 재생(안 보이면 멈춤). 움직임 줄이기면 받기만 하고 재생은 하지 않는다.
// 다른 일을 고르면 같은 video 칸에 그림(src)만 바뀌어 보임 알림이 다시 오지 않는다 — 보이는 칸은 기억해 두고 새 그림을 받으면 이어 재생.
const vis = new WeakSet<Element>();
const resume = (v: HTMLVideoElement): void => { if (vis.has(v) && !reduced()) void v.play().catch(() => {}); };
let seen: IntersectionObserver | null = null;
const watch = (el: Element | undefined): void => {
  if (!el || typeof IntersectionObserver === "undefined") return;
  seen ??= new IntersectionObserver((es) => {
    for (const e of es) {
      const v = e.target as HTMLVideoElement;
      if (e.isIntersecting) { vis.add(v); v.preload = "auto"; resume(v); } else { vis.delete(v); v.pause(); }
    }
  }, { threshold: 0.25 });
  seen.observe(el);
};

let A: App | null = null;
/** 위 띠 오른쪽 단추(내 계정 단추 바로 앞): 1400 이상 '사용 안내' · 1399 아래는 짧은 글자 '안내'(이름은 aria-label·title) */
export const guideBtn = (app: App): TemplateResult => {
  A = app;
  return html`<button class="guide-btn" aria-label="사용 안내" title="사용 안내" @click=${openGuide}><i aria-hidden="true">?</i><span>사용 안내</span><span class="gs" aria-hidden="true">안내</span></button>`;
};

const allowed = (t: GuideTask): boolean => (!t.owner || !!A?.me.user.is_owner) && (!t.ws || A?.ws === t.ws) && (!t.need || (!!A && can(A, t.need.area, t.need.role)));
/** 위 띠에 보이는 메뉴(권한 있고 완성된 메뉴) — 띠 차례 그대로 */
const shownMenus = (): string[] => [...new Set([...document.querySelectorAll<HTMLAnchorElement>("header.top nav.menu a")].map((a) => parseRoute(a.getAttribute("href") ?? "").menu))];

type Tab = "menu" | "all";
export function openGuide(): void {
  const cur = parseRoute();
  const menus = shownMenus();
  const reach = new Set(menus);
  const adm = isAdmMenu(cur.menu) && !!A;
  const mine = BY_MENU[cur.menu] ? { name: BY_MENU[cur.menu].name, tasks: BY_MENU[cur.menu].tasks.filter(allowed) } : null;
  // 입시 네 메뉴는 같은 옛 입시 안내 글 하나(제목은 '입시 사용법 글')
  const legacy = adm ? (app: App) => html`<div class="gd-legacy">${admissionGuide(app)}</div>` : LEGACY[cur.menu];
  const exKey = menus.find((m) => GENERAL_BY_MENU[m]);
  const general = (exKey ? GENERAL_BY_MENU[exKey] : GENERAL_BASE).filter(allowed);
  const st: { tab: Tab; pick: Record<Tab, string>; bad: Set<string> } = { tab: mine && (mine.tasks.length || legacy) ? "menu" : "all", pick: { menu: mine?.tasks[0]?.id ?? "", all: general[0]?.id ?? "" }, bad: new Set() };
  openHelp("사용 안내", (close, redraw) => {
    const tasks = st.tab === "menu" ? mine?.tasks ?? [] : general;
    const task = tasks.find((t) => t.id === st.pick[st.tab]) ?? tasks[0];
    const go = (k: Tab) => { if (st.tab !== k) { st.tab = k; redraw(); } };
    const tab = (k: Tab, label: string) => html`<button role="tab" id=${`gd-tab-${k}`} class=${st.tab === k ? "on" : ""} aria-selected=${st.tab === k ? "true" : "false"} aria-controls="gd-panel"
      tabindex=${st.tab === k ? "0" : "-1"} @click=${() => go(k)}>${label}</button>`;
    // 갈래는 둘뿐: ←·→·Home·End 로 옮기고 초점도 따라감
    const tabKey = (e: KeyboardEvent) => {
      const k: Tab | null = e.key === "ArrowLeft" || e.key === "Home" ? "menu" : e.key === "ArrowRight" || e.key === "End" ? "all" : null;
      if (!k) return;
      e.preventDefault(); go(k);
      requestAnimationFrame(() => document.getElementById(`gd-tab-${k}`)?.focus());
    };
    const old = st.tab === "menu" && legacy ? html`<section class=${adm ? "gd-old adm" : "gd-old"} aria-labelledby="gd-old-h"><h3 id="gd-old-h">${adm ? "입시" : mine!.name} 사용법 글</h3>${legacy(A!)}</section>` : nothing;
    const body = task ? html`<div class="gd-body">
        <nav class="gd-tasks" aria-label="하려는 일"><div class="grp">하려는 일</div>${tasks.map((t) => html`<button class="gd-task ${t === task ? "on" : ""}" aria-current=${t === task ? "true" : "false"}
          @click=${() => { st.pick[st.tab] = t.id; redraw(); }}>${t.title}</button>`)}</nav>
        ${steps(task, { cur, reach, close, bad: st.bad, redraw })}</div>${old}`
      : legacy && st.tab === "menu" ? old
      : html`<div class="empty gd-none">이 메뉴의 사용법은 아직 없습니다. <b>전체 사용법</b>을 보세요.</div>`;
    return html`<div class="db gd">
      <div class="seg gd-tabs" role="tablist" aria-label="사용 안내 갈래" @keydown=${tabKey}>${tab("menu", mine ? `이 메뉴 사용법 · ${mine.name}` : "이 메뉴 사용법")}${tab("all", "전체 사용법")}</div>
      <div id="gd-panel" role="tabpanel" aria-labelledby=${`gd-tab-${st.tab}`}>${body}</div>
    </div>`;
  });
}

interface Ctx { cur: Route; reach: Set<string>; close: () => void; bad: Set<string>; redraw: () => void }
function steps(task: GuideTask, c: Ctx): TemplateResult {
  const noClip = !task.steps.some((s) => s.clip);
  return html`<section class="gd-steps" aria-label=${task.title}><h3>${task.title}</h3>
    ${noClip ? html`<p class="gd-note">이 일은 그림 없이 글로만 안내합니다.</p>` : nothing}
    <ol>${task.steps.map((s, i) => step(s, i, c))}</ol></section>`;
}

function step(s: GuideStep, i: number, c: Ctx): TemplateResult {
  const url = s.clip && !c.bad.has(s.clip) ? clipUrl(s.clip) : undefined;
  const go = s.go?.(c.cur);
  // 그림이 있어야 하는데 파일이 없거나 불러오지 못하면 빈 상자 대신 알림 한 줄
  const media = url ? html`<video class="gd-clip" src=${url} .muted=${true} loop playsinline controls preload="metadata" ${ref(watch)} @loadeddata=${(e: Event) => resume(e.target as HTMLVideoElement)}
      aria-label=${`움직이는 그림 ${i + 1}`} @error=${() => { c.bad.add(s.clip!); c.redraw(); }}></video>`
    : s.clip ? html`<p class="gd-note">그림을 불러오지 못했습니다. 글을 따라 해 주세요.</p>` : nothing;
  return html`<li class="gd-step" data-clip=${s.clip ?? ""}>
    <p class="gd-t"><b class="gd-n" aria-hidden="true">${i + 1}</b><span>${s.text}</span></p>
    ${media}
    ${go && c.reach.has(go.menu) ? html`<a class="btn sm gd-go" href=${go.href} @click=${c.close}>그 화면으로 가기</a>` : nothing}
  </li>`;
}
