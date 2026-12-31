// 물어보기 창: 위 띠 오른쪽 단추([사용 안내] 바로 앞) → 가운데 창(보통 크기). 물음을 적으면 사용 안내에서 맞는 걸음 · 화면을 찾아 보인다.
//   답은 서버가 고른 안내 글 그대로다(supabase/functions/api/areas/ask/actions.ts guideAsk). 자료를 바꾸는 일은 없다.
//   화면이나 학생을 열어 달라는 말이고 갈 곳이 하나로 분명하면(서버의 open) 창을 닫고 그 화면으로 넘어간다. 여럿이면 고르는 줄을 보인다.
//   마지막 답만 걸음을 펼치고(가장 맞는 걸음의 그림 하나만 받는다 — 그림 부품은 사용 안내와 같은 guide/clip.ts), 앞의 답은 제목과 갈 곳만 남긴다.
//   말 주고받기는 이 화면을 떠나지 않는 동안만 기억한다(작업공간을 옮기거나 새로 고치면 비움). 규칙은 talk.ts.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { gradeOf } from "../../shared/core/grade";
import { onlyHere, parseRoute } from "../../shared/core/route";
import { type DialogHandle, openDialog } from "../../shared/ui/dialog";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../app";
import { BY_MENU, GENERAL_BASE, GENERAL_BY_MENU, type GuideTask } from "../guide/content";
import { afterGrow, afterShrink, type Big, bigAt, bigView, clearClips, clipPic, clipPlay } from "../guide/clip";
import { guideBtn } from "../guide/guide";
import { again, type Answer, ASK_NAME, ASK_SHORT, type Guide, isPick, type KidLink, kidRows, MAX_Q, newTalk, openStep, openTo, type Pick, type Screen, settle, start, stepHref, type Talk, type Turn, waiting, whyNot } from "./talk";
import "./ask.css";

const CLIPS = import.meta.glob<string>("../guide/clips/*.webm", { eager: true, query: "?url", import: "default" });
const clipUrl = (name: string): string | undefined => CLIPS[`../guide/clips/${name}.webm`];
const TASKS = new Map<string, GuideTask>([...Object.values(BY_MENU).flatMap((g) => g?.tasks ?? []), ...Object.values(GENERAL_BY_MENU).flatMap((ts) => ts ?? []), ...GENERAL_BASE].map((t) => [t.id, t]));

let T: Talk = newTalk("");
/** 지금 열려 있는 창(하나). 답을 기다리다 창을 닫고 다시 열어도 답은 이 창에 그린다 */
let on: { talk: Talk; show: () => void; close: () => void } | null = null;
/** 위 띠 오른쪽의 도움 단추 둘: [물어보기][사용 안내](layout.ts 가 내 계정 단추 바로 앞에 둔다) */
export const helpBtns = (app: App): TemplateResult => html`${askBtn(app)}${guideBtn(app)}`;
/** 위 띠 단추: 1400 이상은 온 이름, 그 아래는 짧은 글자(사용 안내 단추와 같은 규칙) */
const askBtn = (app: App): TemplateResult => html`<button class="ask-btn" aria-label=${ASK_NAME} title=${ASK_NAME} @click=${() => openAsk(app.ws)}><span class="ask-l">${ASK_NAME}</span><span class="ask-s" aria-hidden="true">${ASK_SHORT}</span></button>`;

export function openAsk(ws: string): void {
  if (T.ws !== ws) T = newTalk(ws);
  const talk = T;
  clearClips();
  const st: { say: string; pick: Map<number, number>; bad: Set<string>; big: Big | null } = { say: "", pick: new Map(), bad: new Set(), big: null };
  let h: DialogHandle | null = null;
  const redraw = () => h?.redraw(), close = () => h?.close();
  const shrink = (): boolean => {
    const b = st.big, at = bigAt();
    if (!b) return false;
    st.big = null; redraw(); afterShrink(b, at);
    return true;
  };
  /** 새 답은 그 물음이 창 위쪽에 오게(긴 답의 끝이 아니라 처음부터 읽게) */
  const show = () => { redraw(); document.querySelector(".ask-turn:last-of-type")?.scrollIntoView({ block: "start" }); };
  const send = async (x: Turn): Promise<void> => {
    st.say = ""; show();
    const here = onlyHere();
    let to = "";
    try {
      const r = await api<Record<string, unknown>>("guideAsk", { ws, menu: parseRoute().menu, ...(x.key ? { key: x.key } : { q: x.q }) });
      if (settle(talk, x.id, r as unknown as Answer)) to = openTo(x.r, ws);
    } catch (e) { settle(talk, x.id, null, errMsg(e)); }
    if (on?.talk !== talk) return; // 기다리다 창을 닫았으면 화면을 옮기지 않는다(답은 남아 다시 열면 보인다)
    if (!to || !here(() => { on?.close(); location.hash = to; })) on.show();
  };
  const submit = (e: Event) => {
    e.preventDefault();
    st.say = whyNot(talk, talk.draft);
    if (st.say) { redraw(); return; }
    const x = start(talk, talk.draft);
    talk.draft = "";
    void send(x);
  };
  const turn = (x: Turn, last: boolean): TemplateResult => html`<section class="ask-turn" aria-label=${`물음: ${x.q}`}>
      <p class="ask-q">${x.q}</p>
      <div class="ask-a" aria-live=${last ? "polite" : "off"}>${x.state === "wait" ? html`<p class="note">찾는 중…</p>`
        : x.state === "fail" ? html`<p class="note bad" role="alert">${x.err}</p>${last ? html`<button class="btn sm" @click=${() => { const y = again(talk, x.id); if (y) void send(y); }}>다시 묻기</button>` : nothing}`
        : answer(x, x.r!, last)}</div></section>`;
  const link = (s: Screen) => html`<a class="btn sm" href=${s.href} @click=${close}>${s.menu === s.name ? s.name : `${s.menu} › ${s.name}`}</a>`;
  const pick = (p: Pick) => html`<button class="btn sm" ?disabled=${waiting(talk)} @click=${() => { void send(start(talk, p.title, p.key)); }}>${p.menu ? `${p.menu} · ` : ""}${p.title}</button>`;
  const row = (label: string, xs: TemplateResult[]) => (xs.length ? html`<div class="ask-row"><span class="note">${label}</span>${xs}</div>` : nothing);
  const kid = (ks: KidLink[]) => html`<li><b>${ks[0].name}</b><span class="note">${[ks[0].school, gradeOf(ks[0].entry_year), ks[0].center].filter(Boolean).join(" · ")}</span>${ks[0].archived ? html`<span class="chip warn">보관</span>` : nothing}${
    ks.map((k) => html`<a class="btn sm" href=${k.href} aria-label=${`${k.name} ${k.at}`} @click=${close}>${k.at}</a>`)}</li>`;
  const answer = (x: Turn, r: Answer, last: boolean): TemplateResult => html`<p>${r.answer}</p>
      ${r.guide ? last ? steps(x, r.guide) : html`<p class="ask-t">${r.guide.title}</p>` : nothing}
      ${r.students.length ? html`<ul class="ask-kids">${kidRows(r.students).map(kid)}</ul>` : nothing}
      ${row("화면", r.screens.map(link))}
      ${row(r.kind === "near" ? "비슷한 것" : "다른 안내", r.more.map((m) => (isPick(m) ? pick(m) : link(m))))}`;
  const steps = (x: Turn, g: Guide): TemplateResult => {
    const at = openStep(g, st.pick.get(x.id)), task = TASKS.get(g.key), cur = parseRoute();
    return html`<h3 class="ask-t">${g.menu ? html`<span class="note">${g.menu}</span> ` : nothing}${g.title}</h3>
      <ol class="ask-ol">${g.steps.map((s, i) => {
        const url = s.clip && !st.bad.has(s.clip) ? clipUrl(s.clip) : undefined, pic = url && i === at ? { clip: s.clip!, url, n: s.n } : null;
        const to = stepHref(s, task?.steps[i]?.go?.(cur).href ?? "", ws);
        return html`<li class=${s.n === g.best ? "best" : ""}><p>${s.text}</p>
          ${pic ? clipPic(pic, { bad: () => { st.bad.add(pic.clip); redraw(); }, redraw, grow: (b) => { st.big = b; redraw(); afterGrow(); } }) : nothing}
          ${url || to ? html`<div class="ask-acts">${pic ? clipPlay(pic) : url ? html`<button class="btn sm" aria-label=${`${s.n}번 그림 보기`} @click=${() => { st.pick.set(x.id, i); redraw(); }}>그림 보기</button>` : nothing}
            ${to ? html`<a class="btn sm" href=${to} @click=${close}>그 화면으로 가기</a>` : nothing}</div>` : nothing}</li>`;
      })}</ol>`;
  };
  const me = { talk, show, close };
  h = openDialog(ASK_NAME, () => html`<div class="db ask" data-testid="ask">
      ${talk.turns.length ? talk.turns.map((x, i) => turn(x, i === talk.turns.length - 1)) : html`<p class="note">하려는 일을 적으면 사용 안내에서 찾아 드립니다. 예: “잘못 넣은 점수 되돌리기”<br>학생 이름과 화면을 적으면 바로 엽니다. 예: “(학생 이름) 생기부 보여줘”</p>`}
    </div>
    <form class="df ask-f" @submit=${submit}>
      <input class="sel" aria-label="물어볼 말" placeholder="물어볼 말" autocomplete="off" data-nodirty data-max=${String(MAX_Q)} .value=${live(talk.draft)} @input=${(e: Event) => { talk.draft = (e.target as HTMLInputElement).value; }}>
      <button class="btn pri" ?disabled=${waiting(talk)}>묻기</button>
      ${st.say ? html`<p class="note bad ask-say" role="alert">${st.say}</p>` : nothing}
    </form>${st.big ? bigView(st.big, shrink, redraw) : nothing}`, { size: "m", leave: null, escFirst: shrink, onClose: () => { if (on === me) on = null; } });
  on = me;
  if (talk.turns.length) show();
}
