// 줄이 수백 개인 입력 표의 고르기 칸(select): 보기를 모두 만들어 두지 않고, 칸을 쓰려는 순간(누름 · 커서 들어옴)에 채운다.
//   보통의 고르기 칸은 줄마다 보기(option)를 모두 만들어 390줄 × 세 칸이면 2만 개가 넘는다(화면 요소의 70% — 여는 시간의 대부분).
//   채우기 전에도 고른 보기 하나는 들어 있어 겉모습 · 값(value) · 화면 읽어 주는 도구가 읽는 글은 같다.
// 쓰는 법: html`<select ${lazyOpts(보기들, 지금 값)} …></select>` — 안쪽(자식)은 이 부품이 맡으므로 비워 둔다.
// 채우는 때: 목록이 펼쳐지기 전에 오는 일(pointerdown · mousedown · focus)에서 바로(다시 그리기를 기다리면 빈 목록이 펼쳐진다). 한 번 채우면 그대로 둔다.
import { noChange } from "lit-html";
import { Directive, directive, PartType, type ElementPart, type PartInfo } from "lit-html/directive.js";

export type Opt = [value: string, label: string];

class LazyOpts extends Directive {
  private el: HTMLSelectElement | null = null;
  private opts: Opt[] = [];
  private val = "";
  private full = false;
  private drawn = ""; // 지금 들어 있는 보기들(같으면 다시 만들지 않음 — 펼쳐 둔 목록을 다시 그리기가 닫지 않게)
  constructor(info: PartInfo) {
    super(info);
    if (info.type !== PartType.ELEMENT) throw new Error("lazyOpts 는 <select> 에만 답니다.");
  }
  render(_opts: Opt[], _val: string): unknown { return noChange; }
  override update(part: ElementPart, [opts, val]: [Opt[], string]): unknown {
    const first = !this.el, moved = val !== this.val;
    if (!this.el) {
      this.el = part.element as HTMLSelectElement;
      for (const t of ["pointerdown", "mousedown", "focus"]) this.el.addEventListener(t, () => this.fill());
    }
    this.opts = opts;
    this.val = val;
    this.draw(first || moved);
    return noChange;
  }
  private fill(): void {
    if (this.full) return;
    this.full = true;
    this.draw(true);
  }
  /** set = 고른 값도 맞춤. 값이 그대로면 건드리지 않는다(사람이 펼쳐 놓고 고르는 중일 수 있음) */
  private draw(set: boolean): void {
    const el = this.el!;
    // 보기에 없는 값이면 첫 보기(보통의 고르기 칸이 보여 주는 것과 같음)
    const list = this.full ? this.opts : [this.opts.find(([v]) => v === this.val) ?? this.opts[0]].filter(Boolean);
    const key = JSON.stringify(list);
    if (key !== this.drawn) {
      this.drawn = key;
      el.replaceChildren(...list.map(([v, l]) => new Option(l, v)));
      set = true;
    }
    if (set) el.value = list.some(([v]) => v === this.val) ? this.val : list[0]?.[0] ?? "";
  }
}

export const lazyOpts = directive(LazyOpts);
