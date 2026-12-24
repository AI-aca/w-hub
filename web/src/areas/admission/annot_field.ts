// 입시 › 첨삭 색을 쓰는 칸 안에 바로 보이게(항목 116 — 원본 과학고·외고 공통 annot.js 11-25 v3 · iv_annot.js 12-11).
//   쓰는 칸(textarea) 뒤에 같은 글을 한 겹 깔고(글자는 자리만 차지하고 그리지 않음 — visibility:hidden) 그 위 첨삭 자리에만 색을 칠한다. 쓰는 칸은 바탕을 비워 색이 비쳐 보인다.
//   학생 글·글자 수·저장은 건드리지 않는다. 색 자리는 annot_layout.ts 계산(segPieces) 한 곳.
//   맞추는 때: 그릴 때마다 · 칸 크기가 바뀔 때(글 높이·창 넓이·확대) · 칸 안 굴림 · 글꼴을 다 받은 뒤. 글자 모양(글꼴·크기·줄 간격·안쪽 여백·테두리 두께)은 칸에서 그대로 베낀다.
//   칠한 곳에 커서를 두면(누르기·방향키) 메모가 작게 뜬다(원본 onCaret). 목록을 누르면 그 문장을 칸에서 골라 보이게 한다(원본 goTo — annotGoTo).
//   쓰는 곳: 선생님 자소서 편집창(essayedit.ts) · 학생 링크 자소서(stuedit.ts) · 예상질문 답(선생님 iqannot.ts · 학생 링크 stuiq.ts). 작업공간 A·B 같은 부품.
import { html, noChange, nothing, type TemplateResult } from "lit-html";
import { Directive, directive, PartType, type ElementPart, type PartInfo } from "lit-html/directive.js";
import { type AnnotView, hitAt, type Placed, type Seg, segPieces, segPos, segRange } from "./annot_layout";

type Shown = readonly Placed<AnnotView>[];
interface St { seg: Seg; shown: Shown }
const ST = new WeakMap<HTMLTextAreaElement, St>();
/** 칸에서 뒤 층으로 베끼는 글자 모양(원본 COPY) */
const COPY = ["font-family", "font-size", "font-weight", "font-style", "font-variant", "font-stretch", "font-kerning", "font-feature-settings", "line-height", "letter-spacing",
  "word-spacing", "text-indent", "text-align", "text-transform", "tab-size", "word-break", "overflow-wrap", "line-break", "white-space", "direction",
  "padding-top", "padding-left", "padding-bottom", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius", "box-sizing"] as const;

/** 쓰는 칸 + 뒤 색 층. ta = 칸 틀(그 안에 ${annotSync(seg, shown)} 를 넣는다). value = 칸 글 그대로, seg = 칸이 저장 글 어디인지, shown = 칠할 첨삭(layoutAnnots().shown) */
export const annotField = (value: string, seg: Seg, shown: Shown, ta: TemplateResult): TemplateResult =>
  html`<div class="an-wrap"><div class="an-bd" aria-hidden="true"><div class="an-in">${segPieces(value, seg, shown).map((p) => (typeof p === "string" ? p
    : html`<mark class=${`an-mk ${p.a.color}`}><span class="an-tx">${value.slice(p.s, p.e)}</span></mark>`))}${value === "" || value.endsWith("\n") ? " " : nothing}</div></div>${ta}</div>`;

/** 뒤 층을 칸에 맞춘다(자리·크기·글자 모양·굴림) */
function sync(ta: HTMLTextAreaElement): void {
  const bd = ta.previousElementSibling as HTMLElement | null;
  if (!bd?.classList.contains("an-bd") || !ta.isConnected) return;
  const cs = getComputedStyle(ta);
  if (cs.display === "none") { bd.style.display = "none"; return; }
  for (const p of COPY) bd.style.setProperty(p, cs.getPropertyValue(p));
  bd.style.lineHeight = String(Math.round((parseFloat(cs.lineHeight) / parseFloat(cs.fontSize)) * 1e4) / 1e4 || cs.lineHeight); // 줄 높이는 배수(1.7)로: "24.65px" 로 베끼면 칸(배수 → 1/64px 내림)과 반올림이 달라 줄마다 어긋남이 쌓인다(390 에서 88줄 2px)
  const bl = parseFloat(cs.borderLeftWidth) || 0, br = parseFloat(cs.borderRightWidth) || 0;
  const sb = Math.max(0, ta.offsetWidth - ta.clientWidth - bl - br); // 세로 굴림 막대 폭 — 글이 그만큼 좁게 줄바꿈된다
  bd.style.paddingRight = `${(parseFloat(cs.paddingRight) || 0) + sb}px`;
  bd.style.display = "block";
  bd.style.left = `${ta.offsetLeft}px`; bd.style.top = `${ta.offsetTop}px`;
  bd.style.width = `${ta.offsetWidth}px`; bd.style.height = `${ta.offsetHeight}px`;
  bd.classList.toggle("ro", ta.readOnly);
  const inner = bd.firstElementChild as HTMLElement | null;
  if (inner) inner.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`;
}
// 칸 크기 따라가기(PR #151 검수 낮음 5): 같은 칸을 공용 grow() 의 크기 감시(ResizeObserver)와 함께 또 감시하면, grow 가 감시 콜백 안에서 높이를 바꿀 때
//   브라우저가 'ResizeObserver loop completed with undelivered notifications' 오류를 낸다. 그래서 크기 감시를 하나 더 두지 않는다 —
//   칸 높이·넓이 변화는 모두 grow 가 칸의 style(높이)을 고치는 것으로 드러나므로(넓이가 바뀌면 grow 가 다시 잼) 그 style 바뀜을 보고, 다음 그리기 때 한 번 맞춘다.
//   창 크기·글자 모양 바뀜은 아래 resize·MutationObserver 가 따로 본다.
const due = new Set<HTMLTextAreaElement>();
const later = (t: HTMLTextAreaElement) => {
  const first = !due.size;
  due.add(t);
  if (first) requestAnimationFrame(() => { const ts = [...due]; due.clear(); for (const x of ts) sync(x); });
};
const watcher = typeof MutationObserver === "function" ? new MutationObserver((list) => { for (const m of list) later(m.target as HTMLTextAreaElement); }) : null;
const all = new Set<WeakRef<HTMLTextAreaElement>>();
const syncAll = () => { for (const r of all) { const t = r.deref(); if (t?.isConnected) sync(t); else all.delete(r); } };
if (typeof window !== "undefined") {
  addEventListener("resize", () => { syncAll(); hideTip(); });
  void document.fonts?.ready.then(syncAll);
  // 칸 크기는 그대로인데 글자 모양만 바뀌는 경우(글꼴 크기·테마 바꿈 = html·body 의 class/style, 머리의 style 추가)도 다시 맞춘다
  const mo = new MutationObserver(() => { if (all.size) requestAnimationFrame(syncAll); });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
  mo.observe(document.head, { childList: true, subtree: true, characterData: true });
  if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ["class", "style"] });
  // 화면이 굴러가면 떠 있는 메모는 자리가 어긋나므로 닫는다(칸 안 굴림 포함)
  addEventListener("scroll", () => hideTip(), true);
}

/** 칸 안 글 위치의 화면 자리(뒤 층의 같은 글자에서 잰다 — 원본 caretRect) */
function caretRect(ta: HTMLTextAreaElement, pos: number): DOMRect | null {
  const inner = (ta.previousElementSibling as HTMLElement | null)?.firstElementChild;
  if (!inner) return null;
  const w = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT);
  let at = 0, last: Text | null = null;
  for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
    const len = n.data.length;
    if (pos < at + len) {
      const r = document.createRange();
      r.setStart(n, pos - at); r.setEnd(n, pos - at + 1);
      return r.getClientRects()[0] ?? r.getBoundingClientRect();
    }
    at += len; last = n;
  }
  if (!last || !last.data.length) return null;
  const r = document.createRange();
  r.setStart(last, last.data.length - 1); r.setEnd(last, last.data.length);
  const x = r.getClientRects()[0] ?? r.getBoundingClientRect();
  return new DOMRect(x.right, x.top, 0, x.height);
}

// ── 커서 자리 메모(원본 #ps-annot-tip) ───────────────────────────────
let tip: HTMLDivElement | null = null;
function hideTip(): void { if (tip) tip.hidden = true; }
const COLOR_KO = { red: "빨강", green: "초록", blue: "파랑" } as const;
function showTip(ta: HTMLTextAreaElement): void {
  const st = ST.get(ta);
  if (!st || ta.selectionStart !== ta.selectionEnd || document.activeElement !== ta) { hideTip(); return; }
  const hit = hitAt(st.shown, segPos(st.seg, ta.selectionStart));
  const r = hit ? caretRect(ta, ta.selectionStart) : null;
  if (!hit || !r) { hideTip(); return; }
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "an-tip"; tip.setAttribute("role", "tooltip"); tip.id = "an-tip";
    document.body.appendChild(tip);
  }
  // 글은 textContent 로만 넣는다(메모에 꺾쇠가 있어도 글자 그대로)
  const no = document.createElement("span");
  no.className = `ps-no ${hit.a.color}`; no.textContent = String(hit.no); no.setAttribute("aria-label", `${hit.no}번 ${COLOR_KO[hit.a.color]}`);
  const memo = document.createElement("span");
  memo.textContent = hit.a.memo || "(메모 없음)";
  if (!hit.a.memo) memo.className = "note";
  tip.replaceChildren(no, memo);
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  tip.style.top = `${r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
}

class AnnotSync extends Directive {
  private el: HTMLTextAreaElement | null = null;
  constructor(info: PartInfo) {
    super(info);
    if (info.type !== PartType.ELEMENT) throw new Error("annotSync() 는 textarea 태그 안에만 씁니다");
  }
  render(_seg: Seg, _shown: Shown): unknown { return noChange; }
  override update(part: ElementPart, [seg, shown]: [Seg, Shown]): unknown {
    const el = part.element as HTMLTextAreaElement;
    ST.set(el, { seg, shown });
    if (this.el !== el) {
      this.el = el;
      el.classList.add("an-ta");
      all.add(new WeakRef(el));
      el.addEventListener("scroll", () => sync(el));
      for (const ev of ["click", "keyup", "focus"]) el.addEventListener(ev, () => showTip(el));
      el.addEventListener("input", () => { hideTip(); sync(el); });
      el.addEventListener("blur", () => hideTip());
      watcher?.observe(el, { attributes: true, attributeFilter: ["style"] });
    }
    // 글 칸 높이(grow)를 잰 뒤에 맞춘다: 같은 차례의 작은 일 → 다음 그림 차례 한 번 더
    queueMicrotask(() => sync(el));
    requestAnimationFrame(() => sync(el));
    return noChange;
  }
}
/** 쓰는 칸에 다는 부품: <textarea ${grow()} ${annotSync(seg, shown)}> — annotField 안에서 쓴다 */
export const annotSync = directive(AnnotSync);

/** 칸을 감싼, 위아래로 굴러가는 상자 */
function scrollBox(el: HTMLElement): HTMLElement | null {
  for (let e = el.parentElement; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  return null;
}
/** 목록에서 첨삭을 누르면: root 안 쓰는 칸 중 그 문장이 든 칸에서 문장을 고르고, 칸 안·화면을 굴려 보이게 한 뒤 메모를 띄운다.
 *  못 찾으면(원문 수정됨·겹침으로 칠하지 않음) false */
export function annotGoTo(root: ParentNode, x: { s: number; e: number }): boolean {
  if (x.s < 0) return false;
  for (const ta of root.querySelectorAll<HTMLTextAreaElement>("textarea.an-ta")) {
    const st = ST.get(ta), r = st ? segRange(st.seg, x.s, x.e) : null;
    if (!r) continue;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(r.a, r.b);
    const c = caretRect(ta, r.a), tr = ta.getBoundingClientRect();
    if (c) ta.scrollTop += (c.top - tr.top) - ta.clientHeight / 3;
    sync(ta);
    ta.scrollIntoView({ block: "nearest" });
    // 글 전체를 펼친 칸(ta-full — 예상질문 답)은 칸이 아니라 감싼 상자가 굴러간다: 고른 문장이 상자 밖이면 상자를 그 줄로
    const box = scrollBox(ta), at = caretRect(ta, r.a);
    if (box && at) {
      const b = box.getBoundingClientRect();
      if (at.top < b.top || at.top > b.bottom - 40) box.scrollTop += at.top - b.top - box.clientHeight / 3;
    }
    return true;
  }
  return false;
}
