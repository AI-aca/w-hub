// 오른쪽 붙박이 칸 공용 부품(자소서 편집 · 학생 링크 자소서 · 면접 예상질문): 칸 높이를 창 안에 맞춘다(원장님 지적 12-23, 1707×850).
// 쓰는 법: html`<div class="ps-side" ${fitDown()}>…</div>` · 격자 전체를 맞출 때 ${fitDown(true)} — 칸에 fit 표시와 --fit-h(남은 높이 px)를 붙인다. 안쪽 나눔(무엇이 굴러가는가)은 그 화면 CSS 가 정한다.
// 남은 높이 = 본문 굴림 상자(main.main>.content, 학생 링크 화면은 창)의 보이는 높이 − 칸을 감싼 격자의 위치(굴리지 않았을 때) − 격자 아래 줄 − 본문 아래 여백.
//   위 안내 띠 · 학교 탭 줄이 있으면 그만큼 줄어든다. 좁은 화면(767px 아래 한 칸 차례)에서는 맞추지 않는다(글 길이대로).
// 다시 재는 때: 그릴 때마다(띠가 생기고 없어짐) · 창 크기 · 본문 상자 크기가 바뀔 때.
import { noChange } from "lit-html";
import { rollAgain, rowsOff, rowsOn, watchRowStop } from "./row_stop";
import { Directive, directive, PartType, type ElementPart, type PartInfo } from "lit-html/directive.js";

const MIN = 320; // 이보다 작게는 줄이지 않는다(낮은 창에서는 본문이 굴러감)
/** 맞출 칸 → 위치를 잴 곳(붙박이 칸은 굴리면 자리가 바뀌어 감싼 격자로 재고, 격자 자체를 맞출 때는 그 자신) */
const live = new Map<HTMLElement, boolean>();
const boxWatch = typeof ResizeObserver === "function" ? new ResizeObserver(() => measureLater()) : null;

function measure(el: HTMLElement, self: boolean): void {
  if (!el.isConnected) { live.delete(el); return; }
  const grid = self ? el : el.parentElement;
  if (!grid || matchMedia("(max-width:767px)").matches) { el.classList.remove("fit"); el.style.removeProperty("--fit-h"); return; }
  // 굴림 상자: 선생님 화면 = main.main>.content, 학생 링크 화면(본문이 창째 굴러감) = 창
  const box = el.closest("main.main>.content") as HTMLElement | null;
  let h: number;
  if (box) {
    boxWatch?.observe(box); // 같은 상자를 여러 번 불러도 한 번만 본다
    const top = grid.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop; // 굴리지 않았을 때 격자 위치(칸 자체는 붙박이라 굴리면 자리가 바뀜 — 격자로 잰다)
    h = box.clientHeight - top - (parseFloat(getComputedStyle(box).paddingBottom) || 0);
  } else {
    const top = grid.getBoundingClientRect().top + scrollY, main = el.closest("main");
    h = innerHeight - top - (main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0);
  }
  h -= tail(grid); // 격자 아래 줄(면접 예상질문의 '만듦' 줄 등)도 창 안에
  el.classList.add("fit");
  el.style.setProperty("--fit-h", `${Math.max(MIN, Math.floor(h))}px`);
}
/** 격자 아래 형제들이 차지하는 높이(바깥 여백 포함) */
function tail(grid: HTMLElement): number {
  let n = 0;
  for (let x = grid.nextElementSibling; x; x = x.nextElementSibling) {
    const cs = getComputedStyle(x);
    if (cs.position === "absolute" || cs.position === "fixed" || cs.display === "none") continue;
    n += x.getBoundingClientRect().height + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
  }
  return n;
}
let queued = false;
function measureLater(): void {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; for (const [el, self] of [...live]) measure(el, self); });
}
if (typeof window !== "undefined") addEventListener("resize", () => measureLater());

class FitDown extends Directive {
  private el: HTMLElement | null = null;
  private self = false;
  constructor(info: PartInfo) {
    super(info);
    if (info.type !== PartType.ELEMENT) throw new Error("fitDown() 은 태그 안에만 씁니다");
  }
  render(_self?: boolean): unknown { return noChange; }
  override update(part: ElementPart, [self]: [boolean?]): unknown {
    this.self = !!self;
    const el = part.element as HTMLElement;
    if (this.el !== el) {
      this.el = el;
      live.set(el, this.self);
    }
    measureLater();
    return noChange;
  }
}
/** 오른쪽 붙박이 칸을 창 높이 안에 맞춘다(위 설명). self = 칸 자체가 격자(면접 예상질문 — 두 칸을 한꺼번에 맞춤) */
export const fitDown = directive(FitDown);

// ---- 본문 표 상자(.gridwrap) 높이: 창에 남은 높이로(사이트 전체 훑기 12-23 — 표 상자도 굴러가고 본문도 굴러가 두 번 내려야 끝이 보였다) ----
// 예전 묶음은 CSS 한 값(calc(100vh - 260px))이라 표 위 줄(고르기 · 안내 · 탭)이 그보다 많으면 본문이 같이 굴렀다. 화면에 숫자를 박지 않고 잰다:
//   본문에 표 상자가 하나 = 그 상자의 최대 높이 = 본문 보이는 높이 − 상자 위치 − 상자 아래 줄 − 본문 아래 여백(본문은 굴러가지 않음).
//     그 높이에 표가 다 들어가지 않으면 본문 아래 여백도 GAP 만 남기고 내준다 — 몇 px 모자라 상자를 묶고 줄 경계까지 줄이면, 맨 아래가 두 줄만큼 비어 있는데 마지막 학생 줄이 상자 안에 숨었다(틀134).
//   남는 높이가 MIN 보다 작거나 표 상자가 여럿 = 상자 높이를 묶지 않음(본문째 하나로 굴림 — 긴 화면이 본문째 굴러가는 것은 괜찮다).
//   창(모달) 안 표 · 767px 아래(좁은 화면은 이미 묶지 않음, frame.css)는 건드리지 않는다. 상자 · 본문의 굴린 자리는 그대로 둔다.
function fitGrids(): void {
  const c = document.querySelector<HTMLElement>("main.main>.content");
  if (!c) return;
  const all = [...c.querySelectorAll<HTMLElement>(".gridwrap")].filter((g) => !g.closest("dialog") && g.getClientRects().length > 0);
  if (!all.length) return;
  if (matchMedia("(max-width:767px)").matches) { for (const g of all) g.style.removeProperty("max-height"); return; }
  if (all.length > 1) { for (const g of all) g.style.maxHeight = "none"; return; }
  const g = all[0], keep = g.scrollTop, keepC = c.scrollTop;
  g.style.maxHeight = "none"; // 제 높이로 펴서 잰다(묶인 높이로 재면 표가 길어져도 늘지 않음)
  const cr = c.getBoundingClientRect(), gr = g.getBoundingClientRect();
  const top = gr.top - cr.top + c.scrollTop, bottom = gr.bottom - cr.top + c.scrollTop;
  let last = bottom;
  for (const k of c.children) {
    const r = k.getBoundingClientRect();
    if (r.height) last = Math.max(last, r.bottom - cr.top + c.scrollTop + (parseFloat(getComputedStyle(k).marginBottom) || 0));
  }
  const pad = parseFloat(getComputedStyle(c).paddingBottom) || 0;
  const h = Math.floor(c.clientHeight - top - (last - bottom) - pad);
  const over = h >= MIN && gr.height > h, toast = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--toast-room")) || 0; // 알림이 떠 있는 자리는 내주지 않는다(맨 아래 단추를 가림)
  g.style.maxHeight = h >= MIN ? `${over ? h + Math.max(0, Math.floor(pad - toast - GAP)) : h}px` : "none";
  g.scrollTop = keep; c.scrollTop = keepC;
  rowEdge(g, keep);
  const used = over ? Math.ceil(g.getBoundingClientRect().height) - h : 0;
  if (used > 0) c.style.setProperty("--row-pad", `${-used}px`); // 내준 만큼 여백을 줄여 본문은 여전히 굴러가지 않게(지우는 곳은 row_stop.ts rowsOff)
}
const GAP = 12; // 표에 내주고도 남겨 둘 본문 아래 여백
const CUT = 96; // 줄 경계에 맞추느라 이보다 많이 줄이지는 않는다(글이 여러 줄인 큰 줄은 그대로 둠)
/** 상자 맨 아래에서 표 줄이 반만 잘려 보이지 않게, 정한 최대 높이를 줄 경계까지 줄인다(맨 위로 굴렸을 때 기준). 높이를 묶지 않은 상자 · 표가 다 들어가는 상자는 그대로 */
function rowEdge(g: HTMLElement, keep: number): void {
  const h = parseFloat(g.style.maxHeight);
  if (!(h > 0) || g.scrollHeight <= g.clientHeight) return;
  const zero = g.getBoundingClientRect().top + g.clientTop - g.scrollTop, frame = g.offsetHeight - g.clientHeight; // frame = 테두리 + 옆 굴림 막대
  let edge = 0;
  for (const r of g.querySelectorAll(":scope>table>tbody>tr")) {
    const b = r.getBoundingClientRect().bottom - zero + frame;
    if (b > h) break;
    edge = b;
  }
  if (edge > 0 && h - edge <= CUT) { g.style.maxHeight = `${Math.ceil(edge)}px`; g.scrollTop = keep; } // 끝까지 굴려 둔 자리는 줄이기 전 높이로는 다 돌아가지 못하므로 다시 맞춘다
}
let gridQueued = false;
function fitGridsLater(): void {
  if (gridQueued) return;
  gridQueued = true;
  requestAnimationFrame(() => { gridQueued = false; rowsOff(); fitGrids(); rowsOn(); });
}
/** 표 폭을 다시 맞춘 뒤(shell/table_fit.ts fitTables): 옆 굴림을 켤지 끌지 다시 정한다. 바뀌었으면 상자 높이 · 본문 아래 여백도 다음 그림에서 다시 잰다 */
export function gridFitted(box: HTMLElement): void {
  if (box.matches(".gridwrap") && rollAgain(box)) fitGridsLater();
}
/** 앱을 띄울 때 한 번(main.ts): 화면이 바뀌거나(본문 안 태그가 늘고 줄 때) 창 크기가 바뀌면 표 상자 높이를 다시 잰다 */
export function watchGridFit(): void {
  watchRowStop();
  new MutationObserver(() => fitGridsLater()).observe(document.body, { childList: true, subtree: true });
  addEventListener("resize", () => fitGridsLater());
}
