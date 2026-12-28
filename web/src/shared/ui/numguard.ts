// 숫자 칸(type=number) 지킴이: 사이트의 숫자 칸 모두에 한 번에 걸린다(main.ts 에서 한 번).
//   브라우저는 숫자로 읽히지 않는 글("95+" · "1e")이 든 숫자 칸의 value 를 빈 글로 준다. 화면은 그것을 '지움'으로 알고 저장해 있던 점수가 말없이 지워졌다.
//   그래서 칸을 떠나거나 Enter 를 누를 때 읽히지 않는 글이면 그 칸의 저장(change)을 막고, 고치기 전 값으로 되돌리고, 알린다.
//   정말 비운 칸(빈 글이고 badInput 아님)은 그대로 지워진다.
// 붙여넣기: 엑셀의 '95점' · ' 95 ' · '９５' 는 숫자로 읽어 넣고, 읽을 수 없으면 넣지 않고 알린다
//   (브라우저는 숫자 아닌 글자만 골라 버려 '９５' 를 붙이면 있던 값만 지워지고, '9O5' 는 95 가 됐다).
import { toast } from "./ui";

type Num = HTMLInputElement;
/** 고치는 중인 칸: base = 고치기 전 값, junk = 마지막에 친 글이 숫자에 못 쓰는 글자(브라우저가 버려 빈칸만 남음) */
let cur: { el: Num; base: string; junk: boolean } | null = null;
/** 지금 누르는 중인 마우스: bad = 누르느라 떠난 칸이 틀려 되돌렸음 → 이어지는 단추 누름(저장)을 한 번 막는다 */
let press: { bad: boolean } | null = null;

const numEl = (t: EventTarget | null): Num | null => (t instanceof HTMLInputElement && t.type === "number" && !t.disabled && !t.readOnly ? t : null);
/** 지금 숫자로 읽히지 않는 글이 들었는가. 칸 값을 숫자로 바꿔 들고 있다가 곧바로 다시 그리는 칸(@input 에서 Number)은 이때 건너뛴다 — 0 으로 바뀌지 않게 */
export const badNum = (e: Event): boolean => (e.target as Num).validity.badInput;
const isBad = (el: Num): boolean => el.validity.badInput || (cur?.el === el && cur.junk && el.value === "" && cur.base !== "");

/** 붙여넣은 글 → 숫자 글(전각 · 앞뒤 빈칸 · 천 단위 쉼표 · 뒤에 붙은 단위를 떼고 읽음). 숫자로 읽을 수 없으면 null */
export function readNum(text: string): string | null {
  let s = text.normalize("NFKC").replace(/\u2212/g, "-").trim().replace(/\s*(점|회|번|차|분|시간|명|원|개|주|년|학년도)$/, "");
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  return /^-?(\d+(\.\d+)?|\.\d+)$/.test(s) ? s : null;
}

/** 알림에 쓸 칸 이름: aria-label, 없으면 칸을 감싼(또는 for 로 이어진) label 에서 칸 앞에 보이는 글.
 *  label 의 첫 자식을 그대로 읽지 않는다 — 화면 틀이 끼워 둔 표시 주석(<!--?lit$…-->)이 이름으로 나왔다. 작은 안내(.note · small)와 고르는 칸의 글은 이름이 아니라 뺀다 */
export function nameOf(el: HTMLInputElement | HTMLTextAreaElement, none = "숫자 칸"): string {
  const own = el.getAttribute("aria-label")?.trim(), lab = el.labels?.[0] ?? el.closest("label");
  if (own || !lab) return own || none;
  let out = "";
  const w = document.createTreeWalker(lab, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n && el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING; n = w.nextNode()) {
    const skip = n.parentElement?.closest("small, .note, select, textarea, button");
    if (!skip || skip === lab || !lab.contains(skip)) out += n.textContent ?? "";
  }
  return out.replace(/\s+/g, " ").trim() || none;
}
const kept = (v: string) => (v === "" ? "칸은 비어 있던 그대로입니다." : `있던 값(${v})은 그대로입니다.`);

/** 저장을 막고 고치기 전 값으로. 창의 칸은 @input 으로 값을 들고 있으므로 되돌린 값도 input 으로 알린다 */
function reject(el: Num): void {
  const base = cur?.el === el ? cur.base : "";
  cur = null;
  if (press) press.bad = true;
  el.value = base;
  el.dispatchEvent(new InputEvent("input", { bubbles: true }));
  toast(`${nameOf(el)}: 숫자로 읽을 수 없는 글이라 저장하지 않았습니다. ${kept(base)}`, "bad");
}

function onBefore(e: InputEvent): void {
  const el = numEl(e.target);
  if (!el) return;
  if (cur?.el !== el) cur = { el, base: el.value, junk: false };
  if (e.data != null) cur.junk = !/[\d.eE+-]/.test(e.data);
  else if (e.inputType.startsWith("delete")) cur.junk = false; // 스스로 지운 것
}
function onChange(e: Event): void {
  const el = numEl(e.target);
  if (!el) return;
  if (!isBad(el)) { cur = null; return; }
  e.stopImmediatePropagation();
  reject(el);
}
function onOut(e: Event): void { // 빈칸에 '+' 만 친 것처럼 value 가 그대로라 change 가 없는 때
  const el = numEl(e.target);
  if (!el) return;
  if (el.isConnected && isBad(el)) reject(el);
  if (cur?.el === el) cur = null;
}
function onKey(e: KeyboardEvent): void {
  press = null;
  const el = numEl(e.target);
  if (!el || e.key !== "Enter" || e.isComposing || !isBad(el)) return;
  e.preventDefault(); e.stopImmediatePropagation(); // Enter 로 창을 저장하거나 아래 칸으로 넘어가지 않게
  reject(el);
}
function onClick(e: MouseEvent): void {
  const bad = press?.bad;
  press = null;
  if (!bad || !(e.target instanceof Element) || !e.target.closest("button")) return;
  e.preventDefault(); e.stopImmediatePropagation(); // 되돌린 값으로 [저장]이 이어지지 않게. 알림을 보고 다시 누른다
}
function onPaste(e: ClipboardEvent): void { // 표의 여러 칸 붙여넣기가 먼저 받는다(그때는 defaultPrevented)
  const el = numEl(e.target);
  if (!el || e.defaultPrevented) return;
  const text = e.clipboardData?.getData("text") ?? "", n = readNum(text);
  if (n === text) return;
  e.preventDefault();
  if (n == null) { const t = text.trim(); toast(`${nameOf(el)}: 붙여넣은 글${t ? ` ‘${t.length > 20 ? `${t.slice(0, 20)}…` : t}’` : ""}을 숫자로 읽을 수 없어 넣지 않았습니다. 칸은 그대로입니다.`, "bad"); return; }
  document.execCommand("insertText", false, n); // 고른 자리에 넣고 input 도 일어나게(숫자 칸은 고른 자리를 읽을 수 없다)
}

export function watchNumbers(): void {
  window.addEventListener("beforeinput", onBefore, true);
  window.addEventListener("change", onChange, true);
  window.addEventListener("focusout", onOut, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("pointerdown", () => { press = { bad: false }; }, true);
  window.addEventListener("click", onClick, true);
  window.addEventListener("paste", onPaste);
}
