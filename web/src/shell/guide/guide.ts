// 사용 안내 창 하나(뼈대 11절): 위 띠 오른쪽 [사용 안내](어느 폭·어느 화면에서나 내 계정 단추 바로 앞)에서 연다. 왼쪽 목록 맨 아래 '사용 안내' 줄은 덧붙임(공용 큰 창 openHelp).
//   위 두 갈래(고칠 것 17번, 12-27 — 걸음 아래에 긴 글이 이어 붙어 내리다 보면 글만 남던 것을 나눔):
//     '따라 하기'(처음) = 왼쪽 '하려는 일' 목록(이 메뉴 · 전체 사용법 두 묶음, 고정) → 고른 일의 단계(글 한 줄 + 움직이는 그림 + [그 화면으로 가기], 오른쪽만 스크롤).
//     '규칙 · 셈 설명' = 왼쪽 주제 목록(고정) → 주제마다 카드 한 장, 셈 규칙은 표(topics.ts). 글은 메뉴마다 영역 파일에 있다(아래 RULES). 없는 메뉴는 없다고 알린다.
//   일은 이 분의 권한(can)으로 거른다(owner 가 붙은 관리 일은 원장 계정만). 전체 사용법 예시는 위 띠에 보이는 메뉴 가운데 예시 한 벌이 있는 맨 앞 메뉴의 것(없으면 공통 글).
//   입시 네 메뉴는 같은 규칙 글 하나(areas/admission/guide.ts — 권한 범위에 따라 보이는 절이 다름). 입시 일은 작업공간마다 화면이 달라 ws 가 붙은 일은 그 작업공간에서만 보인다.
//   그림은 WebM 영상(소리 없음, 그림 아래 [멈춤]·[재생] — clip.ts): 처음엔 첫 장면 정보만 받고, 창 안에 보이는 그림만 받아 재생한다(안 보이면 멈춤).
//   그림을 누르면 화면 가득 커진다(새 창이 아니라 같은 창 안의 한 겹). 다시 누르기·바깥 누르기·Esc·[닫기]로 접힌다.
//   움직임 줄이기를 켠 분에게는 저절로 재생하지 않고 첫 장면에 멈춘 채 둔다(첫 장면은 그려 둠).
//   글·그림 이름은 content.ts, 그림 만들기는 npm run guide:clips(tests/e2e/guide_steps.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { isAdmMenu } from "../../shared/core/admroute";
import { parseRoute, type Route } from "../../shared/core/route";
import { openHelp } from "../../shared/ui/ui";
import { guideScope, guideTopics } from "../../areas/admission/guide";
import { mockGuideText } from "../../areas/scores/guide_text";
import { naesinGuideText } from "../../areas/scores/naesin/help";
import { analysisGuideText } from "../../areas/analysis/help";
import { classGuideText } from "../../areas/class/guide_text";
import { dailyGuideText } from "../../areas/daily/help";
import { can, type App, wsName } from "../app";
import { BY_MENU, GENERAL_BASE, GENERAL_BY_MENU, type GuideStep, type GuideTask } from "./content";
import { afterGrow, afterShrink, type Big, bigAt, bigView, clearClips, clipPic, clipPlay } from "./clip";
import { type Topic, topicCards } from "./topics";
import "./guide.css";

const CLIPS = import.meta.glob<string>("./clips/*.webm", { eager: true, query: "?url", import: "default" });
const clipUrl = (name: string): string | undefined => CLIPS[`./clips/${name}.webm`];
/** 메뉴별 '규칙 · 셈 설명' 글. 내신 = 성적 글 + 기출 분석 글. 없는 메뉴: 홈 · 학생 · 온라인 진단 · 관리 */
const RULES: Partial<Record<string, (app: App) => Topic[]>> = { mock: mockGuideText, class: (app) => classGuideText(wsName(app)), naesin: (app) => [...naesinGuideText(app.ws === "weiz"), ...analysisGuideText()], daily: dailyGuideText };

let A: App | null = null;
/** 위 띠 오른쪽 단추(내 계정 단추 바로 앞): 1400 이상 '사용 안내' · 1399 아래는 짧은 글자 '안내'(이름은 aria-label·title) */
export const guideBtn = (app: App): TemplateResult => {
  A = app;
  return html`<button class="guide-btn" aria-label="사용 안내" title="사용 안내" @click=${openGuide}><i aria-hidden="true">?</i><span>사용 안내</span><span class="gs" aria-hidden="true">안내</span></button>`;
};

const allowed = (t: GuideTask): boolean => (!t.owner || !!A?.me.user.is_owner) && (!t.ws || A?.ws === t.ws) && (!t.need || (!!A && can(A, t.need.area, t.need.role)));
/** 위 띠에 보이는 메뉴(권한 있고 완성된 메뉴) — 띠 차례 그대로 */
const shownMenus = (): string[] => [...new Set([...document.querySelectorAll<HTMLAnchorElement>("header.top nav.menu a")].map((a) => parseRoute(a.getAttribute("href") ?? "").menu))];

type Tab = "do" | "rules";
const TABS: [Tab, string][] = [["do", "따라 하기"], ["rules", "규칙 · 셈 설명"]];
/** 왼쪽 목록에서 다른 일을 고르면 오른쪽은 맨 위부터 */
const paneTop = (): void => { const p = document.querySelector(".gd-pane"); if (p) p.scrollTop = 0; };
/** 지금 맨 위에 보이는 주제(왼쪽 목록에 표시) */
const topicAt = (pane: Element): number => {
  const y = pane.getBoundingClientRect().top + 24, cards = [...pane.querySelectorAll(".gd-topic")];
  if (pane.scrollTop > 0 && pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2) return cards.length - 1;
  return Math.max(0, cards.filter((c) => c.getBoundingClientRect().top <= y).length - 1); // 카드는 위에서 아래로 차례대로
};
export function openGuide(): void {
  const cur = parseRoute();
  const menus = shownMenus();
  const reach = new Set(menus);
  const adm = isAdmMenu(cur.menu) && !!A;
  const name = BY_MENU[cur.menu]?.name ?? "";
  const topics = !A ? [] : adm ? guideTopics(A) : RULES[cur.menu]?.(A) ?? [];
  const exKey = menus.find((m) => GENERAL_BY_MENU[m]);
  // 일마다 열쇠 = 묶음:id(이 메뉴와 전체 사용법에 같은 일이 있어도 따로)
  const groups = [
    { key: "menu", label: name ? `이 메뉴 · ${name}` : "이 메뉴", tasks: (BY_MENU[cur.menu]?.tasks ?? []).filter(allowed) },
    { key: "all", label: "전체 사용법", tasks: (exKey ? GENERAL_BY_MENU[exKey] : GENERAL_BASE).filter(allowed) },
  ];
  const all = groups.flatMap((g) => g.tasks.map((t) => ({ key: `${g.key}:${t.id}`, t })));
  clearClips();
  const st: { tab: Tab; pick: string; topic: number; bad: Set<string>; big: Big | null } = { tab: "do", pick: all[0]?.key ?? "", topic: 0, bad: new Set(), big: null };
  /** 커진 그림 접기(없으면 false — 그때 Esc 는 창을 닫는다) */
  const shrink = (): boolean => {
    const b = st.big, at = bigAt();
    if (!b) return false;
    st.big = null; h.redraw(); afterShrink(b, at);
    return true;
  };
  const h = openHelp("사용 안내", (close, redraw) => {
    const go = (k: Tab) => { if (st.tab !== k) { st.tab = k; st.topic = 0; redraw(); paneTop(); } };
    // 갈래는 둘뿐: ←·→·Home·End 로 옮기고 초점도 따라감
    const tabKey = (e: KeyboardEvent) => {
      const k: Tab | null = e.key === "ArrowLeft" || e.key === "Home" ? "do" : e.key === "ArrowRight" || e.key === "End" ? "rules" : null;
      if (!k) return;
      e.preventDefault(); go(k);
      requestAnimationFrame(() => document.getElementById(`gd-tab-${k}`)?.focus());
    };
    const item = (on: boolean, label: string, fn: () => void) => html`<button class="gd-task ${on ? "on" : ""}" aria-current=${on ? "true" : "false"} @click=${fn}>${label}</button>`;
    const task = (all.find((x) => x.key === st.pick) ?? all[0])?.t;
    const doing = () => html`<nav class="gd-tasks" aria-label="하려는 일">${groups.map((g) => html`<div class="gd-grp" role="group" aria-label=${g.label}><div class="grp">${g.label}</div>
        ${g.tasks.length ? g.tasks.map((t) => item(t === task, t.title, () => { st.pick = `${g.key}:${t.id}`; redraw(); paneTop(); })) : html`<p class="gd-note gd-none">이 메뉴의 사용법은 아직 없습니다.</p>`}</div>`)}</nav>
      <div class="gd-pane">${task ? steps(task, { cur, reach, close, bad: st.bad, redraw, grow: (b) => { st.big = b; redraw(); afterGrow(); } }) : nothing}</div>`;
    const jump = (i: number) => { document.getElementById(`gd-r-${i}`)?.scrollIntoView({ block: "start" }); st.topic = i; redraw(); };
    const rules = () => html`<nav class="gd-tasks" aria-label="주제">${topics.map((t, i) => html`${t.group && t.group !== topics[i - 1]?.group ? html`<div class="grp">${t.group}</div>` : nothing}${item(i === st.topic, t.title, () => jump(i))}`)}</nav>
      <div class="gd-pane gd-rules" role="region" tabindex="0" aria-label=${`${adm ? "입시" : name} 규칙 · 셈 설명`} @scroll=${(e: Event) => { const i = topicAt(e.target as Element); if (i !== st.topic) { st.topic = i; redraw(); } }}>
        ${adm ? html`<p class="gd-note">${guideScope(A!)}</p>` : nothing}${topicCards(topics)}</div>`;
    return html`<div class="db gd">
      <div class="seg gd-tabs" role="tablist" aria-label="사용 안내 갈래" @keydown=${tabKey}>${TABS.map(([k, label]) => html`<button role="tab" id=${`gd-tab-${k}`} class=${st.tab === k ? "on" : ""} aria-selected=${st.tab === k ? "true" : "false"} aria-controls="gd-panel"
        tabindex=${st.tab === k ? "0" : "-1"} @click=${() => go(k)}>${label}</button>`)}</div>
      <div id="gd-panel" role="tabpanel" aria-labelledby=${`gd-tab-${st.tab}`}>${st.tab === "do" ? html`<div class="gd-body">${doing()}</div>`
        : topics.length ? html`<div class="gd-body">${rules()}</div>` : html`<div class="empty">이 메뉴에는 따로 적은 규칙 · 셈 설명이 없습니다. <b>따라 하기</b>를 보세요.</div>`}</div>
    </div>${st.big ? bigView(st.big, shrink, redraw) : nothing}`;
  }, shrink);
}

interface Ctx { cur: Route; reach: Set<string>; close: () => void; bad: Set<string>; redraw: () => void; grow: (b: Big) => void }
function steps(task: GuideTask, c: Ctx): TemplateResult {
  const noClip = !task.steps.some((s) => s.clip);
  return html`<section class="gd-steps" aria-label=${task.title}><h3>${task.title}</h3>
    ${noClip ? html`<p class="gd-note">이 일은 그림 없이 글로만 안내합니다.</p>` : nothing}
    <ol>${task.steps.map((s, i) => step(s, i, c))}</ol></section>`;
}

function step(s: GuideStep, i: number, c: Ctx): TemplateResult {
  const url = s.clip && !c.bad.has(s.clip) ? clipUrl(s.clip) : undefined;
  const go = s.go?.(c.cur), to = go && c.reach.has(go.menu) ? go.href : "";
  // 그림이 있어야 하는데 파일이 없거나 불러오지 못하면 빈 상자 대신 알림 한 줄
  const pic = url ? { clip: s.clip!, url, n: i + 1 } : null;
  const media = pic ? clipPic(pic, { bad: () => { c.bad.add(pic.clip); c.redraw(); }, redraw: c.redraw, grow: c.grow })
    : s.clip ? html`<p class="gd-note">그림을 불러오지 못했습니다. 글을 따라 해 주세요.</p>` : nothing;
  return html`<li class="gd-step" data-clip=${s.clip ?? ""}>
    <p class="gd-t"><b class="gd-n" aria-hidden="true">${i + 1}</b><span>${s.text}</span></p>
    ${media}
    ${pic || to ? html`<div class="gd-acts">${pic ? clipPlay(pic) : nothing}${to ? html`<a class="btn sm" href=${to} @click=${c.close}>그 화면으로 가기</a>` : nothing}</div>` : nothing}
  </li>`;
}
