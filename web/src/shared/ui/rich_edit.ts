// 서식 글 칸 공용 부품 하나: 굵게·기울임·밑줄 막대 + 기호 고르기 + 붙여넣기 정리(문항·지문·보기·묶음 글).
//   원본(옛 온라인 진단)의 편집 막대는 굵게·기울임·밑줄, 기호는 ※ → ↓ ①②③④⑤ ★, 붙여넣으면 굵게·밑줄·기울임·줄바꿈만 남겼다.
//   값은 거른 HTML 글(shared/core/rich_text 의 cleanRich — 서버 저장과 같은 거름). 칸 안의 글은 거름 나무(richTree)로 요소를 하나씩 만들어 넣는다(HTML 글을 통째로 넣지 않음).
//   붙여넣기: 다른 곳의 서식 중 굵게·기울임·밑줄·줄바꿈만 남기고 나머지(글꼴·색·크기·표·그림)는 뺀다.
//   한 줄 칸(oneLine): Enter 는 줄을 바꾸지 않는다(보기·묶음 질문).
import { html, noChange, nothing, type TemplateResult } from "lit-html";
import { Directive, directive, PartType, type ElementPart, type PartInfo } from "lit-html/directive.js";
import { cleanRich, type RichNode, richTree } from "../core/rich_text";
import "./rich.css";

/** 기호 고르기: 원본의 여섯 + 문항에 자주 쓰는 것 */
export const SYMBOLS = ["※", "→", "←", "↓", "↑", "①", "②", "③", "④", "⑤", "★", "☆", "○", "×", "△", "□", "■", "▶", "㉠", "㉡", "㉢", "㉣", "ⓐ", "ⓑ", "ⓒ", "ⓓ", "…", "·", "“", "”", "‘", "’"];

/** 거름 나무 → 요소(정해진 태그만 만든다) */
function build(nodes: RichNode[], into: Node): void {
  for (const n of nodes) {
    if (typeof n === "string") {
      n.split("\n").forEach((line, i) => {
        if (i) into.appendChild(document.createElement("br"));
        if (line) into.appendChild(document.createTextNode(line));
      });
      continue;
    }
    const el = document.createElement(n.t);
    build(n.k, el);
    into.appendChild(el);
  }
}
/** 거른 글 → 조각 */
export function richFragment(raw: unknown): DocumentFragment {
  const f = document.createDocumentFragment();
  build(richTree(raw), f);
  return f;
}

/** 칸이 마지막으로 내보낸 값(밖에서 같은 값으로 다시 그리면 칸을 건드리지 않음 — 커서가 튀지 않게) */
const shown = new WeakMap<Element, string>();
class Fill extends Directive {
  constructor(p: PartInfo) {
    super(p);
    if (p.type !== PartType.ELEMENT) throw new Error("richFill 은 요소에만 씁니다");
  }
  render(_v: string): unknown { return noChange; }
  override update(part: ElementPart, [v]: [string]): unknown {
    const el = part.element;
    if (shown.get(el) === v) return noChange;
    shown.set(el, v);
    el.replaceChildren(richFragment(v));
    return noChange;
  }
}
const richFill = directive(Fill);

/** 칸의 지금 글 → 거른 값 */
const valueOf = (el: Element): string => cleanRich(el.innerHTML);

/** 붙여넣은 글: 서식 글이 있으면 그것을 거르고, 없으면 글자(줄바꿈 살림) */
export function pasteValue(htmlText: string, plain: string): string {
  // HTML 안의 줄바꿈 글자는 빈칸과 같다(줄은 p·div·br 로만 바뀜)
  if (htmlText.trim()) return cleanRich(htmlText.replace(/\s+/g, " "));
  return cleanRich(plain.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r\n?/g, "\n").replace(/\n/g, "<br>"));
}

/** 지금 커서 자리에 조각 넣기(고른 글은 바꿈) */
function insertAt(el: HTMLElement, frag: DocumentFragment, oneLine: boolean): void {
  if (oneLine) for (const br of [...frag.querySelectorAll("br")]) br.replaceWith(document.createTextNode(" "));
  const sel = getSelection();
  let r = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  if (!r || !el.contains(r.commonAncestorContainer)) { r = document.createRange(); r.selectNodeContents(el); r.collapse(false); }
  r.deleteContents();
  const last = frag.lastChild;
  r.insertNode(frag);
  if (last && sel) { const after = document.createRange(); after.setStartAfter(last); after.collapse(true); sel.removeAllRanges(); sel.addRange(after); }
}

export interface RichEditOpts {
  value: string; set: (v: string) => void; label: string;
  /** 한 줄 칸(보기·묶음 질문) */ oneLine?: boolean; testid?: string; placeholder?: string; disabled?: boolean;
}
/** 막대가 붙은 서식 글 칸 */
export function richEdit(o: RichEditOpts): TemplateResult {
  const box = (e: Event) => (e.currentTarget as HTMLElement).closest(".rich-ed")?.querySelector<HTMLElement>(".rich-in") ?? null;
  const emit = (el: HTMLElement) => { const v = valueOf(el); shown.set(el, v); o.set(v); };
  // 막대 단추는 누를 때 칸의 커서를 빼앗지 않는다(mousedown 막음)
  const keep = (e: Event) => e.preventDefault();
  const fmt = (cmd: "bold" | "italic" | "underline" | "removeFormat") => (e: Event) => {
    const el = box(e);
    if (!el || o.disabled) return;
    el.focus();
    document.execCommand(cmd);
    emit(el);
  };
  const sym = (s: string) => (e: Event) => {
    const el = box(e);
    if (!el || o.disabled) return;
    el.focus();
    const f = document.createDocumentFragment();
    f.append(s);
    insertAt(el, f, false);
    emit(el);
  };
  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    if (o.disabled) return;
    const v = pasteValue(e.clipboardData?.getData("text/html") ?? "", e.clipboardData?.getData("text/plain") ?? "");
    insertAt(el, richFragment(v), !!o.oneLine);
    emit(el);
  };
  // 서식 단축키(Ctrl+B·I·U)는 브라우저가 하고 input 으로 값을 다시 읽는다. 한 줄 칸은 Enter 를 막는다
  const onKey = (e: KeyboardEvent) => { if (o.oneLine && e.key === "Enter") e.preventDefault(); };
  return html`<div class="rich-ed ${o.oneLine ? "one" : ""} ${o.disabled ? "off" : ""}">
    <div class="rich-bar" role="toolbar" aria-label=${`${o.label} 서식`}>
      <button type="button" class="btn sm" aria-label="굵게" title="굵게 (Ctrl+B)" ?disabled=${o.disabled} @mousedown=${keep} @click=${fmt("bold")}><b>가</b></button>
      <button type="button" class="btn sm" aria-label="기울임" title="기울임 (Ctrl+I)" ?disabled=${o.disabled} @mousedown=${keep} @click=${fmt("italic")}><i>가</i></button>
      <button type="button" class="btn sm" aria-label="밑줄" title="밑줄 (Ctrl+U)" ?disabled=${o.disabled} @mousedown=${keep} @click=${fmt("underline")}><u>가</u></button>
      <button type="button" class="btn sm" aria-label="서식 빼기" title="고른 글의 굵게·기울임·밑줄 빼기" ?disabled=${o.disabled} @mousedown=${keep} @click=${fmt("removeFormat")}>서식 빼기</button>
      <details class="rich-sym"><summary class="btn sm" aria-label="기호 넣기" title="기호 넣기" @mousedown=${keep}>기호</summary>
        <div class="rich-syms" role="group" aria-label="기호">${SYMBOLS.map((s) => html`<button type="button" class="btn sm" aria-label=${`기호 ${s}`} ?disabled=${o.disabled}
          @mousedown=${keep} @click=${sym(s)}>${s}</button>`)}</div></details>
    </div>
    <div class="rich-in" role="textbox" aria-multiline=${o.oneLine ? "false" : "true"} aria-label=${o.label} data-testid=${o.testid ?? nothing}
      data-ph=${o.placeholder ?? ""} contenteditable=${o.disabled ? "false" : "true"} spellcheck="false" ${richFill(o.value)}
      @input=${(e: Event) => emit(e.currentTarget as HTMLElement)} @paste=${onPaste} @keydown=${onKey} @blur=${(e: Event) => emit(e.currentTarget as HTMLElement)}></div>
  </div>`;
}
