// 날짜 칸(type=date) 지킴이: 사이트의 날짜 칸 모두에 한 번에 걸린다(main.ts 에서 한 번). 화면마다 고칠 것이 없다.
//   브라우저의 날짜 칸은 치는 도중에도 글자마다 change 를 보낸다(2027 을 치면 0002 → 0020 → 0202 → 2027). 화면은 그때마다 저장하거나 그날 자료를 불러
//   일일보고 날짜는 첫 글자에서 되돌아가 칠 수 없었고, 평가 명단은 0202년 것이 남았다. 그래서 글자로 치는 동안의 change 는 붙들었다가 칸을 떠나거나 Enter 를 누를 때 한 번만 보낸다.
//   달력에서 고르기 · 위아래 화살표 · 붙여넣기는 그 자리에서 바로 보낸다(값이 늘 다 찬 날짜다).
// 끝 날짜(max)가 없는 칸은 연도가 여섯 자리까지 들어가 20270109 를 이어 치면 월 · 일이 비었다 → 네 자리까지만 받게 한다.
// 앞뒤 제한(min · max)이 같은 해면 브라우저가 연도를 잠가 20270115 가 2월 15일이 된다 → 고치는 동안만 min 을 떼어 연도도 치게 하고, 앞 날짜는 여기서 되돌린다.
// 덜 채운 날짜 · 2000 ~ 2100년 밖(27 만 친 0027년)은 넣지 않고 있던 날짜로 되돌리고 알린다. 정말 비운 칸(셋 다 지움)은 그대로 지워진다. 서버도 같은 해만 받는다(lib/scope.ts yearOk).
import { nameOf } from "./numguard";
import { leavingPage, toast } from "./ui";

type El = HTMLInputElement;
/** 고치는 중인 칸: base = 고치기 전 날짜, typed = 글자로 쳤음, hold = 지금 치는 중(change 를 붙든다), held = 붙들어 둔 change 가 있음, mute = 덜 채운 동안의 input 을 붙들었음, back = 치는 동안 화면이 다시 그리며 넣으려던 날짜,
 *  said = 치는 동안 화면에 알린 날짜들(화면이 이것을 도로 넣는 것은 밖에서 온 값이 아니다) · run = 쉬지 않고 이어 친 숫자 수(여덟이면 연월일을 다 친 것) */
let cur: { el: El; base: string; typed: boolean; hold: boolean; held: boolean; mute: boolean; back?: string; said: Set<string>; run: number } | null = null;
/** 지금 누르는 중인 마우스: bad = 누르느라 떠난 칸을 되돌렸음 → 이어지는 단추 누름(저장)을 한 번 막는다(numguard.ts 와 같음) */
let press: { bad: boolean } | null = null;

/** 연도가 잠기지 않게 떼어 둔 min(칸을 떠날 때 도로 붙인다) · turn = 연도 칸부터 치게 커서를 다시 넣는 중(화면은 모르게) */
const mins = new WeakMap<El, string>();
let turn = false;

const dateEl = (t: EventTarget | null): El | null => (t instanceof HTMLInputElement && t.type === "date" && !t.disabled && !t.readOnly ? t : null);
const inYears = (v: string): boolean => v >= "2000-01-01" && v <= "2100-12-31";
const kept = (v: string): string => (v ? `있던 날짜(${v})는 그대로입니다.` : "칸은 비어 있던 그대로입니다.");
const track = (el: El) => (cur?.el === el ? cur : (cur = { el, base: el.value, typed: false, hold: false, held: false, mute: false, said: new Set(), run: 0 }));

/** 치는 동안 화면이 뒤에서 다시 그려져도(늦게 온 답 · 다른 칸의 저장) 치던 날짜를 옛 날짜로 덮지 않게 한다: 그때 넣으려던 값은 적어만 두고, 칸을 떠날 때 그 값을 '있던 날짜'로 본다 */
const VAL = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
function hold(c: NonNullable<typeof cur>): void {
  c.typed = c.hold = true;
  if (Object.hasOwn(c.el, "value")) return;
  Object.defineProperty(c.el, "value", { configurable: true, get: () => VAL.get!.call(c.el), set: (v: string) => { if (v !== VAL.get!.call(c.el) && !c.said.has(v)) c.back = v; } });
}
function free(c: NonNullable<typeof cur>): void {
  c.hold = false;
  delete (c.el as { value?: string }).value; // 이 칸에 얹은 것만 걷는다(원래 value 는 그대로)
  c.said.clear();
  if (c.back !== undefined) { c.base = c.back; c.back = undefined; }
}
/** 붙여넣은 글 → YYYY-MM-DD(2026-12-15 · 2026. 12. 15.(화) · 2026/12/15 · 20261215 · 2026년 12월 15일). 읽을 수 없거나 없는 날이면 null */
export function readDay(text: string): string | null {
  const m = /^(\d{4})(?:(\d{2})(\d{2})|\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*[.일]?)\s*(?:\(?[일월화수목금토](?:요일)?\)?)?$/.exec(text.normalize("NFKC").trim());
  if (!m) return null;
  const s = `${m[1]}-${(m[2] ?? m[4]).padStart(2, "0")}-${(m[3] ?? m[5]).padStart(2, "0")}`, d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && inYears(s) ? s : null;
}
/** 앞뒤 제한이 같은 해면 min 을 뗀다. 키보드로 들어왔으면 커서가 이미 월 칸에 가 있으므로 다시 넣어 연도 칸부터 */
function freeYear(el: El, byKey: boolean): void {
  if (!el.min || el.min.slice(0, 4) !== el.max.slice(0, 4)) return;
  mins.set(el, el.min);
  el.removeAttribute("min");
  if (byKey) { turn = true; el.blur(); el.focus(); turn = false; }
}
const early = (el: El): string => { const lo = mins.get(el); return lo && el.value && el.value < lo ? `${lo}보다 앞 날짜는 넣을 수 없습니다.` : ""; };
/** 있던 날짜로 되돌린다. 창의 칸은 @input 으로 값을 들고 있으므로 되돌린 값도 input 으로 알린다 */
function reject(el: El, base: string, why: string): void {
  if (press) press.bad = true;
  el.value = base;
  el.dispatchEvent(new InputEvent("input", { bubbles: true }));
  toast(`${nameOf(el, "날짜 칸")}: ${why} ${kept(base)}`, "bad");
}
/** 덜 채운 동안 붙들어 둔 input 을 지금 값(다 지워 빈 칸)으로 보낸다 */
function tell(el: El, c: { mute: boolean }): void {
  if (!c.mute) return;
  c.mute = false;
  el.dispatchEvent(new InputEvent("input", { bubbles: true }));
}
/** 치던 것을 끝냄(칸을 떠남 · Enter): 틀리면 되돌리고 true, 맞으면 붙들어 둔 change 를 한 번 보낸다 */
function done(el: El): boolean {
  const c = cur;
  if (c?.el !== el || !c.typed && !el.validity.badInput) return false; // 글자로 치지 않았어도 빈 칸에서 위아래 화살표로 일부만 넣고 떠나면 아래에서 되돌리고 알린다
  free(c); c.typed = false;
  const held = c.held, v = el.value;
  c.held = false;
  if (!el.validity.badInput) tell(el, c);
  if (el.validity.badInput) { reject(el, c.base, "연 · 월 · 일을 다 채우지 않아 넣지 않았습니다."); return true; }
  if (v && v !== c.base && !inYears(v)) { reject(el, c.base, `${Number(v.split("-")[0])}년은 넣을 수 없습니다. 연도를 네 자리로 넣으세요(2000 ~ 2100년).`); return true; }
  if (v !== c.base && early(el)) { reject(el, c.base, early(el)); return true; }
  const was = c.base;
  c.base = v;
  if (held && v !== was) el.dispatchEvent(new Event("change", { bubbles: true }));
  return false;
}

function onFocus(e: Event): void {
  if (turn) { e.stopImmediatePropagation(); return; }
  const el = dateEl(e.target);
  if (!el) return;
  if (!el.max) el.max = "9999-12-31";
  freeYear(el, !press);
  if (cur && cur.el !== el) { free(cur); cur = null; }
  track(el);
}
/** 해만 지운 순간의 값은 빈 글이다. 그것을 받은 창(학기 추가)은 칸을 빈 값으로 다시 그려 남은 월 · 일까지 지운다 → 덜 채운 동안은 알리지 않는다 */
function onInput(e: Event): void {
  const el = dateEl(e.target);
  if (!el || cur?.el !== el) return;
  cur.mute = cur.hold && el.validity.badInput;
  if (cur.mute) e.stopImmediatePropagation(); else if (cur.hold) cur.said.add(el.value);
}
function onChange(e: Event): void {
  const el = dateEl(e.target);
  if (!el || cur?.el !== el) return;
  if (cur.hold) { cur.held = true; e.stopImmediatePropagation(); return; }
  if (early(el)) { e.stopImmediatePropagation(); reject(el, cur.base, early(el)); return; }
  cur.base = el.value; cur.typed = cur.held = false; // 달력 · 화살표로 고른 값은 바로 감
}
function onBlur(e: Event): void {
  if (turn) { e.stopImmediatePropagation(); return; }
  const el = dateEl(e.target);
  if (!el || cur?.el !== el) return;
  if (el.isConnected) done(el);
  if (cur?.el === el) { free(cur); cur = null; }
  const lo = mins.get(el);
  if (lo) { el.min = lo; mins.delete(el); }
}
function onKey(e: KeyboardEvent): void {
  press = null;
  const el = dateEl(e.target);
  if (!el || e.isComposing) return;
  if (e.key === "Enter") {
    if (done(el)) { e.preventDefault(); e.stopImmediatePropagation(); } // 되돌린 날짜로 창이 저장되거나 아래 칸으로 넘어가지 않게
    return;
  }
  const c = track(el), full = c.run >= 8;
  c.run = /^\d$/.test(e.key) ? c.run + 1 : 0;
  // 다 친 뒤의 Tab 은 칸을 떠나지 않고 칸 안의 달력 그림으로 간다(브라우저가 그렇다) → 친 분께는 끝낸 것이므로 여기서 보낸다
  if (e.key === "Tab" && !e.shiftKey && full) { done(el); return; }
  if (/^\d$/.test(e.key) || e.key === "Backspace" || e.key === "Delete") hold(c);
  else if (c.typed && (e.key === "ArrowLeft" || e.key === "ArrowRight")) e.stopImmediatePropagation(); // 치는 동안의 좌우 화살표는 연 · 월 · 일 사이만(표가 옆 칸으로 옮기지 않게)
  else if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === " " || e.key === "F4") free(c); // 하나씩 올리고 내리기 · 달력 열기
}
/** 친 날짜를 아직 보내지 않은 채(커서가 칸 안) 새로 고치거나 창을 닫으면 브라우저가 묻게 한다 */
function onUnload(e: BeforeUnloadEvent): void {
  if (!cur?.typed || !cur.el.isConnected || (cur.el.value === cur.base && !cur.el.validity.badInput) || leavingPage()) return;
  e.preventDefault(); e.returnValue = "";
}
function onDown(e: Event): void {
  press = { bad: false };
  const el = dateEl(e.target);
  if (el && el !== document.activeElement) freeYear(el, false); // 커서가 들어가기 전에 떼어야 누른 구획에 그대로 들어간다
  if (cur) cur.run = 0;
  if (el && cur?.el === el) free(cur); // 달력 그림을 눌러 고르면 바로 가게. 다시 글자를 치면 또 붙든다
}
function onClick(e: MouseEvent): void {
  const bad = press?.bad;
  press = null;
  if (!bad || !(e.target instanceof Element) || !e.target.closest("button")) return;
  e.preventDefault(); e.stopImmediatePropagation(); // 되돌린 날짜로 [저장]이 이어지지 않게. 알림을 보고 다시 누른다
}
function onPaste(e: ClipboardEvent): void { // 표의 여러 칸 붙여넣기가 먼저 받는다(그때는 defaultPrevented)
  const el = dateEl(e.target);
  if (!el || e.defaultPrevented) return;
  e.preventDefault();
  const text = (e.clipboardData?.getData("text") ?? "").trim(), v = readDay(text);
  if (!v) { toast(`${nameOf(el, "날짜 칸")}: 붙여넣은 글${text ? ` ‘${text.length > 20 ? `${text.slice(0, 20)}…` : text}’` : ""}을 날짜로 읽을 수 없어 넣지 않았습니다. 2026-12-15 처럼 넣으세요.`, "bad"); return; }
  const c = track(el);
  free(c); c.typed = c.held = false;
  if (v === el.value) return;
  const lo = mins.get(el);
  if (lo && v < lo) { toast(`${nameOf(el, "날짜 칸")}: ${lo}보다 앞 날짜는 넣을 수 없습니다. ${kept(el.value)}`, "bad"); return; }
  el.value = v;
  el.dispatchEvent(new InputEvent("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export function watchDates(): void {
  window.addEventListener("focusin", onFocus, true);
  window.addEventListener("focus", (e) => { if (turn) e.stopImmediatePropagation(); }, true);
  window.addEventListener("focusout", (e) => { if (turn) e.stopImmediatePropagation(); }, true);
  window.addEventListener("input", onInput, true);
  window.addEventListener("change", onChange, true);
  window.addEventListener("blur", onBlur, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("pointerdown", onDown, true);
  window.addEventListener("click", onClick, true);
  window.addEventListener("paste", onPaste);
  window.addEventListener("beforeunload", onUnload);
}
