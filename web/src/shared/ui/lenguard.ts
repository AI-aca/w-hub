// 글자 수 한도 알림: data-max="2000" 을 적은 글 칸 모두에 한 번에 걸린다(main.ts 에서 한 번).
//   브라우저의 maxlength 는 붙여넣은 글의 뒷부분을 말없이 잘라 버린다(메모 2,050자를 붙이면 2,000자만 남고 알림이 없다) — 그래서 maxlength 대신 data-max 를 쓴다.
//   넘친 글도 칸에 다 남기고, 빨간 칸으로 만들고, 몇 자까지인지 알린다. 줄이면 빨간 칸도, 그 칸의 알림도 저절로 풀린다(틀117). 막는 것은 서버다(자르지 않고 거절) — 서버가 거절하는 칸에만 쓴다.
import { nameOf } from "./numguard";
import { bandSaid, toast } from "./ui";

type Box = HTMLInputElement | HTMLTextAreaElement;
/** 한도를 넘긴 칸 → 그 칸 때문에 띄운 알림 글("" = 부른 쪽이 따로 알림) */
const over = new Map<Box, string>();
/** 한도 안으로 줄임: 빨간 칸을 풀고 그 칸의 알림을 접는다. 같은 글로 알린 다른 칸이 아직 넘겨 있으면 알림은 둔다 */
function fits(el: Box): void {
  const said = over.get(el);
  if (said === undefined) return;
  over.delete(el);
  el.removeAttribute("aria-invalid");
  for (const x of over.keys()) if (!x.isConnected) over.delete(x); // 화면에서 사라진 칸
  if (said && ![...over.values()].includes(said)) bandSaid(said);
  // 창의 오류 줄은 뒤에 난 글이 앞 글을 덮는다: 같은 창에 아직 넘긴 칸이 있으면 그 까닭을 다시 보인다(빨간 칸만 남고 까닭이 안 보이지 않게)
  const dlg = said ? el.closest("dialog") : null;
  if (dlg) for (const [x, s] of [...over]) if (s && x.closest("dialog") === dlg) tell(x, Number(x.dataset.max), [...x.value.trim()].length);
}
/** 알리고, 그 글을 그 칸의 것으로 적어 둔다. 넘긴 채 더 쳐서 글자 수가 달라졌으면 앞 알림은 접는다(한 칸에 하나) */
function tell(el: Box, max: number, n: number): void {
  const said = `${nameOf(el, "이 칸")}: ${max.toLocaleString()}자까지입니다(지금 ${n.toLocaleString()}자). 쓴 글은 그대로 있습니다. 줄여야 저장됩니다.`, was = over.get(el);
  over.set(el, said);
  if (was && was !== said && ![...over.values()].includes(was)) bandSaid(was);
  toast(said, "bad");
}
/** 저장 단추에서: 넘긴 칸이면 보내지 않고 칠 때와 같은 알림을 다시 띄운다(같은 글이라 하나만 보인다 — 서버의 거절 글이 겹쳐 뜨던 것). 돌려줌 = 넘겼는지 */
export function stillLong(el: Box | null): boolean {
  const max = Number(el?.dataset.max), n = el ? [...el.value.trim()].length : 0;
  if (!el || !(n > max)) return false;
  tell(el, max, n); el.focus();
  return true;
}
function check(e: Event): void {
  const el = e.target;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || !el.dataset.max) return;
  const max = Number(el.dataset.max), n = [...el.value.trim()].length; // 서버와 같은 셈(앞뒤 빈칸을 뺀 글자 수, lib/util.ts strIn)
  if (n > max) {
    if (over.has(el)) return; // 넘긴 채 이어 치는 동안 알림을 되풀이하지 않음
    el.setAttribute("aria-invalid", "true");
    tell(el, max, n);
  } else fits(el);
}
/** 붙여넣기처럼 코드가 칸을 채운 뒤(input 이 오지 않음): root 안의 칸을 다시 재서 넘긴 칸만 빨갛게. 알림은 부른 쪽이 하나로 모아 띄운다. 줄을 지워 칸이 다른 줄의 것이 됐을 때도 부른다 */
export function markLong(root: ParentNode | null | undefined): void {
  root?.querySelectorAll<Box>("input[data-max], textarea[data-max]").forEach((el) => {
    if ([...el.value.trim()].length > Number(el.dataset.max)) { over.set(el, over.get(el) ?? ""); el.setAttribute("aria-invalid", "true"); }
    else fits(el);
  });
}
export function watchLengths(): void { document.addEventListener("input", check, true); }
