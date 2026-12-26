// 사용 안내의 움직이는 그림 하나: 단계 안의 그림(누르면 커지는 단추) · 화면 가득 커진 그림 · [멈춤]/[재생].
//   커진 그림은 새 창이 아니다(창 위에 보통 창을 겹치지 않는다 — 화면_기준 4-6): 같은 창 안에서 화면을 덮는 한 겹이다.
//   접기: 그림 다시 누르기 · 둘레(바깥) 누르기 · Esc(dialog.ts escFirst — 창은 그대로 남음) · [닫기]. 접으면 커서는 눌렀던 그림으로, 그림은 보던 장면부터.
//   움직임 줄이기를 켠 분에게는 저절로 재생하지 않는다([재생]을 누르면 재생). 사람이 멈춘 그림은 안 보였다 다시 보여도 멈춘 채 둔다.
import { html, type TemplateResult } from "lit-html";
import { keyed } from "lit-html/directives/keyed.js";
import { ref } from "lit-html/directives/ref.js";

export interface Clip { clip: string; url: string; n: number }
/** 커진 그림: 어느 그림을 어느 장면부터 */
export interface Big extends Clip { at: number }
export interface ClipUse { bad: () => void; redraw: () => void; grow: (b: Big) => void }

const reduced = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** 사람이 [멈춤]을 누른 그림 · [재생]을 누른 그림(움직임 줄이기여도 재생) · 지금 도는 그림 — 모두 그림 이름 */
const held = new Set<string>(), asked = new Set<string>(), running = new Set<string>();
/** 창을 새로 열 때: 지난번에 멈춘 것은 잊는다 */
export const clearClips = (): void => { held.clear(); asked.clear(); running.clear(); };
const mayPlay = (clip: string): boolean => !held.has(clip) && (!reduced() || asked.has(clip));
const nameOf = (v: HTMLVideoElement): string => v.dataset.name ?? "";
const start = (v: HTMLVideoElement): void => { if (mayPlay(nameOf(v))) void v.play().catch(() => {}); };

// 창 안에 보이는 그림만 받고 재생(안 보이면 멈춤). 커진 그림이 있는 동안 뒤의 작은 그림은 돌리지 않는다
const vis = new WeakSet<Element>();
const bigVideo = (): HTMLVideoElement | null => document.querySelector(".gd-big video");
const smallVideo = (clip: string): HTMLVideoElement | null => document.querySelector(`video.gd-clip[data-name="${clip}"]`);
const resume = (v: HTMLVideoElement): void => { if (vis.has(v) && !bigVideo()) start(v); };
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

/** 돌기 시작함 · 멈춤 → 단추 글을 맞춘다 */
const turned = (redraw: () => void) => (e: Event): void => {
  const v = e.target as HTMLVideoElement, c = nameOf(v);
  if (v.paused ? running.delete(c) : !running.has(c) && running.add(c)) redraw();
};
const playBtn = (c: Clip, find: () => HTMLVideoElement | null): TemplateResult => {
  const word = running.has(c.clip) ? "멈춤" : "재생";
  return html`<button class="btn sm" aria-label=${`움직이는 그림 ${c.n} ${word}`} @click=${() => {
    const v = find();
    if (!v) return;
    if (v.paused) { held.delete(c.clip); asked.add(c.clip); start(v); } else { held.add(c.clip); asked.delete(c.clip); v.pause(); }
  }}>${word}</button>`;
};

/** 단계 안의 그림: 전체가 [크게 보기] 단추 하나(오른쪽 아래에 이름이 보임) */
export const clipPic = (c: Clip, u: ClipUse): TemplateResult => html`<button class="gd-zoom" aria-label=${`움직이는 그림 ${c.n} 크게 보기`} aria-haspopup="dialog"
    @click=${() => { const v = smallVideo(c.clip); u.grow({ ...c, at: v?.currentTime ?? 0 }); }}>${keyed(c.clip, html`<video class="gd-clip" data-name=${c.clip} src=${c.url} .muted=${true} loop playsinline preload="metadata" ${ref(watch)}
      @loadeddata=${(e: Event) => resume(e.target as HTMLVideoElement)} @play=${turned(u.redraw)} @pause=${turned(u.redraw)} aria-label=${`움직이는 그림 ${c.n}`} @error=${u.bad}></video>`)}<span class="gd-zoom-t" aria-hidden="true">크게 보기</span></button>`;
/** 단계 안 그림의 [멈춤]/[재생] */
export const clipPlay = (c: Clip): TemplateResult => playBtn(c, () => smallVideo(c.clip));

/** 화면 가득 커진 그림. shrink = 접기 */
export const bigView = (b: Big, shrink: () => void, redraw: () => void): TemplateResult => html`<div class="gd-big" role="dialog" aria-modal="true" aria-label=${`움직이는 그림 ${b.n} 크게 보기`}
    @click=${(e: Event) => { if (!(e.target as Element).closest(".gd-big-acts")) shrink(); }} @keydown=${tabInside}>
  <video data-name=${b.clip} src=${b.url} .muted=${true} loop playsinline preload="auto" aria-label=${`크게 본 움직이는 그림 ${b.n}`} title="누르면 닫힙니다"
    @loadedmetadata=${(e: Event) => { (e.target as HTMLVideoElement).currentTime = b.at; }} @loadeddata=${(e: Event) => start(e.target as HTMLVideoElement)}
    @play=${turned(redraw)} @pause=${turned(redraw)}></video>
  <div class="gd-big-acts">${playBtn(b, bigVideo)}<button class="btn sm gd-big-x" @click=${shrink}>닫기</button></div></div>`;
/** Tab 은 커진 그림의 단추 둘 안에서만(뒤에 가린 창의 단추로 가지 않게 — 창 부품의 Tab 가두기보다 먼저) */
function tabInside(e: KeyboardEvent): void {
  if (e.key !== "Tab") return;
  e.preventDefault(); e.stopPropagation();
  const bs = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("button")], at = bs.indexOf(document.activeElement as HTMLElement);
  bs[(at + (e.shiftKey ? bs.length - 1 : 1)) % bs.length]?.focus();
}
/** 커진 뒤: 뒤의 작은 그림을 멈추고 커서를 [닫기]로 */
export function afterGrow(): void {
  for (const v of document.querySelectorAll<HTMLVideoElement>("video.gd-clip")) v.pause();
  document.querySelector<HTMLElement>(".gd-big-x")?.focus({ preventScroll: true });
}
/** 접은 뒤: 눌렀던 그림으로 커서를 돌려주고, 크게 보던 장면(at)부터 이어 재생 */
export function afterShrink(b: Big, at: number): void {
  const v = smallVideo(b.clip);
  if (v) v.currentTime = at;
  v?.closest<HTMLElement>(".gd-zoom")?.focus({ preventScroll: true });
  for (const x of document.querySelectorAll<HTMLVideoElement>("video.gd-clip")) resume(x);
}
/** 크게 보던 지금 장면(접기 전에 잰다) */
export const bigAt = (): number => bigVideo()?.currentTime ?? 0;
