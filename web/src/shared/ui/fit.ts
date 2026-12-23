// 오른쪽 붙박이 칸 공용 부품(자소서 편집 · 학생 링크 자소서 · 면접 예상질문): 칸 높이를 창 안에 맞춘다(원장님 지적 12-23, 1707×850).
// 쓰는 법: html`<div class="ps-side" ${fitDown()}>…</div>` · 격자 전체를 맞출 때 ${fitDown(true)} — 칸에 fit 표시와 --fit-h(남은 높이 px)를 붙인다. 안쪽 나눔(무엇이 굴러가는가)은 그 화면 CSS 가 정한다.
// 남은 높이 = 본문 굴림 상자(main.main>.content, 학생 링크 화면은 창)의 보이는 높이 − 칸을 감싼 격자의 위치(굴리지 않았을 때) − 격자 아래 줄 − 본문 아래 여백.
//   위 안내 띠 · 학교 탭 줄이 있으면 그만큼 줄어든다. 좁은 화면(767px 아래 한 칸 차례)에서는 맞추지 않는다(글 길이대로).
// 다시 재는 때: 그릴 때마다(띠가 생기고 없어짐) · 창 크기 · 본문 상자 크기가 바뀔 때.
import { noChange } from "lit-html";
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
