// 글 칸(여러 줄) 공용 부품 하나(docs/화면_기준.md 4-2): 잡아 늘리는 손잡이 없이(resize:none) 글 분량에 맞게 높이가 늘고 준다.
// 한 줄 높이에서 시작해 화면 높이의 절반(50vh)까지 늘고, 그보다 길면 칸 안에서 굴린다.
//   창 전체가 이미 굴러가는 곳(성적표 보기 창의 코멘트)은 class="ta-full" 을 붙인다: 글 전체를 펼쳐 굴림이 창 하나뿐(칸 안 굴림과 겹치지 않음).
// 쓰는 법: html`<textarea ${grow()} .value=${v} @input=${…}></textarea>` — 사이트의 모든 <textarea> 가 이것을 쓴다(tools/ui-check.mjs 가 검사).
// 높이를 다시 재는 때: 처음 그릴 때 · 값이 밖에서 바뀌어 다시 그릴 때 · 입력·붙여넣기(input) · 칸 넓이가 바뀔 때(줄바꿈이 달라짐) · 숨어 있다가 보일 때.
import { noChange } from "lit-html";
import { Directive, directive, PartType, type ElementPart, type PartInfo } from "lit-html/directive.js";

const MAX_SHARE = 0.5; // 화면 높이의 절반

/** 칸 하나의 높이를 지금 글에 맞춘다. 글 칸을 감싼 굴림 영역의 위치는 그대로 둔다(높이를 잠시 auto 로 바꿀 때 화면이 튀지 않게) */
export function fitText(el: HTMLTextAreaElement): void { fitMany([el]); }

/** 넓이가 바뀐 칸만 다시 잰다(높이만 바뀐 것은 무시 — 높이를 바꿀 때마다 다시 재면 끝없이 돈다) */
const widths = new WeakMap<Element, number>();
const watcher = typeof ResizeObserver === "function"
  ? new ResizeObserver((list) => {
    for (const e of list) {
      const w = Math.round(e.contentRect.width);
      if (widths.get(e.target) === w) continue;
      widths.set(e.target, w);
      fitLater(e.target as HTMLTextAreaElement);
    }
  })
  : null;
if (typeof window !== "undefined") addEventListener("resize", () => fitMany([...document.querySelectorAll<HTMLTextAreaElement>("textarea.ta")]));

/** 여러 칸을 한 번에 잰다 — 칸마다 '높이 auto → 높이 읽기'를 되풀이하면 칸 수만큼 화면 배치를 다시 해서(문항 입력 표 200줄 × 글 칸 2개) 느려진다.
 *  모두 auto 로 바꾼 뒤 한 번에 읽고 한 번에 쓴다. 감싼 굴림 영역의 위치는 그대로 둔다 */
const fitted = new WeakMap<HTMLTextAreaElement, string>(); // 마지막으로 잰 때의 글(같은 글로 다시 그릴 때는 다시 재지 않음)
function fitMany(all: HTMLTextAreaElement[]): void {
  const els = all.filter((el) => el.isConnected);
  if (!els.length) return;
  const boxes = new Map<HTMLElement, number>();
  for (const el of els) {
    const b = el.closest(".content, .db, .main") as HTMLElement | null;
    if (b && !boxes.has(b)) boxes.set(b, b.scrollTop);
  }
  const border = els.map((el) => { const cs = getComputedStyle(el); return parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth); });
  for (const el of els) el.style.height = "auto";
  const want = els.map((el, i) => el.scrollHeight + border[i]);
  const half = Math.round(innerHeight * MAX_SHARE);
  els.forEach((el, i) => {
    const max = el.classList.contains("ta-full") ? Infinity : half;
    el.style.height = `${Math.min(want[i], max)}px`;
    el.style.overflowY = want[i] > max ? "auto" : "hidden";
    fitted.set(el, el.value);
  });
  for (const [b, top] of boxes) if (b.scrollTop !== top) b.scrollTop = top;
}
let queued: Set<HTMLTextAreaElement> | null = null;
/** 이번 그리기가 끝난 뒤(작은 일 차례) 모아서 한 번에 잰다 */
function fitLater(el: HTMLTextAreaElement): void {
  if (!queued) {
    queued = new Set();
    queueMicrotask(() => { const q = queued!; queued = null; fitMany([...q]); });
  }
  queued.add(el);
}

class Grow extends Directive {
  private el: HTMLTextAreaElement | null = null;
  constructor(info: PartInfo) {
    super(info);
    if (info.type !== PartType.ELEMENT) throw new Error("grow() 는 textarea 태그 안에만 씁니다");
  }
  render(): unknown { return noChange; }
  override update(part: ElementPart): unknown {
    const el = part.element as HTMLTextAreaElement;
    if (this.el !== el) {
      this.el = el;
      el.classList.add("ta");
      el.rows = 1;
      el.addEventListener("input", () => fitText(el));
      // 칸에 들어갈 때 다시 잰다: 표의 글 칸처럼 칸을 떠나 있을 때는 CSS 로 한 줄만 보이다가 들어가면 글 전체를 펼치는 곳(문항 입력 표)
      el.addEventListener("focus", () => fitText(el));
      watcher?.observe(el);
    }
    // 같은 틀의 값 바인딩(.value)이 이 부품보다 뒤에 들어가도 다 그린 뒤에 잰다(lit 은 한 번에 다 그리고 끝난다).
    // 글이 지난번에 잰 때와 같으면 다시 재지 않는다(넓이가 바뀌면 위 감시가 잼) — 큰 표를 다시 그릴 때마다 모든 칸을 재지 않게
    queueMicrotask(() => { if (fitted.get(el) !== el.value) fitLater(el); });
    return noChange;
  }
}
/** 글 칸 공용 부품: <textarea ${grow()}> */
export const grow = directive(Grow);
