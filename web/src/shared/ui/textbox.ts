// 글 칸(여러 줄) 공용 부품 하나(docs/화면_기준.md 4-2): 잡아 늘리는 손잡이 없이(resize:none) 글 분량에 맞게 높이가 늘고 준다.
// 한 줄 높이에서 시작해 화면 높이의 절반(50vh)까지 늘고, 그보다 길면 칸 안에서 굴린다.
// 쓰는 법: html`<textarea ${grow()} .value=${v} @input=${…}></textarea>` — 사이트의 모든 <textarea> 가 이것을 쓴다(tools/ui-check.mjs 가 검사).
// 높이를 다시 재는 때: 처음 그릴 때 · 값이 밖에서 바뀌어 다시 그릴 때 · 입력·붙여넣기(input) · 칸 넓이가 바뀔 때(줄바꿈이 달라짐) · 숨어 있다가 보일 때.
import { noChange } from "lit-html";
import { Directive, directive, PartType, type ElementPart, type PartInfo } from "lit-html/directive.js";

const MAX_SHARE = 0.5; // 화면 높이의 절반

/** 칸 하나의 높이를 지금 글에 맞춘다. 글 칸을 감싼 굴림 영역의 위치는 그대로 둔다(높이를 잠시 auto 로 바꿀 때 화면이 튀지 않게) */
export function fitText(el: HTMLTextAreaElement): void {
  if (!el.isConnected) return;
  const box = el.closest(".content, .db, .main") as HTMLElement | null;
  const top = box?.scrollTop ?? 0;
  const cs = getComputedStyle(el);
  const border = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
  el.style.height = "auto";
  const want = el.scrollHeight + border;
  const max = Math.round(innerHeight * MAX_SHARE);
  el.style.height = `${Math.min(want, max)}px`;
  el.style.overflowY = want > max ? "auto" : "hidden";
  if (box && box.scrollTop !== top) box.scrollTop = top;
}

/** 넓이가 바뀐 칸만 다시 잰다(높이만 바뀐 것은 무시 — 높이를 바꿀 때마다 다시 재면 끝없이 돈다) */
const widths = new WeakMap<Element, number>();
const watcher = typeof ResizeObserver === "function"
  ? new ResizeObserver((list) => {
    for (const e of list) {
      const w = Math.round(e.contentRect.width);
      if (widths.get(e.target) === w) continue;
      widths.set(e.target, w);
      fitText(e.target as HTMLTextAreaElement);
    }
  })
  : null;
if (typeof window !== "undefined") addEventListener("resize", () => { for (const el of document.querySelectorAll<HTMLTextAreaElement>("textarea.ta")) fitText(el); });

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
      watcher?.observe(el);
    }
    // 같은 틀의 값 바인딩(.value)이 이 부품보다 뒤에 들어가도 다 그린 뒤에 잰다(lit 은 한 번에 다 그리고 끝난다)
    queueMicrotask(() => fitText(el));
    return noChange;
  }
}
/** 글 칸 공용 부품: <textarea ${grow()}> */
export const grow = directive(Grow);
