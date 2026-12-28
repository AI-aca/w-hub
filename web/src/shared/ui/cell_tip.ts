// 쓰는 칸 아래의 작은 알림: 내가 쓰는 동안 다른 분이 같은 칸을 바꿨을 때(shared/ui/drafts.ts). 쓰던 글은 그대로 두고 알리기만 한다.
//   몸(body)에 고정 자리(position:fixed) 띄움 하나를 두고 옮겨 쓴다(입력표는 굴러가는 상자라 안에 그리면 잘리고, 칸에 넣으면 줄 높이가 바뀐다). 누르는 것을 막지 않는다.
import { josa } from "../core/josa";
let tip: HTMLDivElement | null = null, at: Element | null = null;

function place(): void {
  if (!tip || !at) return;
  const r = at.getBoundingClientRect();
  // 칸이 표 머리 · 화면 밖으로 굴러가 보이지 않으면 알림도 감춘다(다시 보이면 같이 보임)
  const top = at.isConnected ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
  tip.hidden = !top || !(top === at || at.contains(top));
  if (tip.hidden) return;
  tip.style.top = `${Math.round(r.bottom + 4)}px`;
  tip.style.left = `${Math.round(Math.max(8, Math.min(r.left, document.documentElement.clientWidth - tip.offsetWidth - 8)))}px`;
}

/** el 칸 아래에 '다른 분이 바꿨습니다'를 띄운다(now = 지금 저장된 글). 칸을 벗어나면 저절로 사라진다 */
export function showTip(el: Element, now: string): void {
  if (!tip) {
    tip = Object.assign(document.createElement("div"), { className: "celltip", role: "status" });
    document.addEventListener("scroll", place, true);
    addEventListener("resize", place);
    addEventListener("hashchange", () => hideTip(at));
  }
  if (!tip.isConnected) document.body.append(tip);
  if (at !== el) { hideTip(at); at = el; el.addEventListener("blur", () => hideTip(el), { once: true }); }
  const t = now.trim(), s = t.length > 30 ? `${t.slice(0, 30)}…` : t;
  tip.textContent = `쓰는 동안 다른 분이 ${s ? `${josa(`"${s}"`, "으로")} 바꿨습니다` : "이 칸을 비웠습니다"}. 저장할 때 묻습니다.`;
  tip.hidden = false;
  queueMicrotask(place); // 줄을 다 그린 뒤의 자리로
}
/** 그 칸의 알림이면 거둔다 */
export function hideTip(el: Element | null | undefined): void {
  if (!at || el !== at) return;
  at = null;
  if (tip) tip.hidden = true;
}
