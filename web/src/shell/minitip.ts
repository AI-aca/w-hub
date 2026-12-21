// 접은 왼쪽 목록의 이름 띄우기(항목 117 총괄 결정 msg_4cb28463b030 · 판정 102516 3): 접으면 아이콘만 남으므로 마우스를 올리거나 키보드로 옮겨 오면
//   그 줄(·펼치기 단추)의 이름(aria-label — 펼친 모습의 글자와 같음)을 아이콘 오른쪽에 띄운다. 목록 칸(.s2)이 굴러가는 상자라 그 안에 그리면 잘리므로
//   몸(body)에 고정 자리(position:fixed) 띄움 하나를 두고 옮겨 쓴다. 접은 목록 밖에는 쓰지 않는다.
const SEL = "aside.side.mini :is(a.item.nav, button.tog)[aria-label]";
let tip: HTMLDivElement | null = null;

function show(el: Element): void {
  tip ??= Object.assign(document.createElement("div"), { className: "minitip", role: "tooltip" });
  if (!tip.isConnected) document.body.append(tip);
  const r = el.getBoundingClientRect();
  tip.textContent = el.getAttribute("aria-label") ?? "";
  tip.style.left = `${Math.round(r.right + 8)}px`;
  tip.style.top = `${Math.round(r.top + r.height / 2)}px`;
  tip.hidden = false;
}
const hide = (): void => { if (tip) tip.hidden = true; };

export function watchMiniTip(): void {
  const on = (e: Event) => { const el = (e.target as Element | null)?.closest?.(SEL); if (el) show(el); else hide(); };
  document.addEventListener("pointerover", on);
  document.addEventListener("focusin", on);
  document.addEventListener("focusout", hide);
  document.addEventListener("pointerdown", hide);
  document.addEventListener("scroll", hide, true);
  addEventListener("hashchange", hide);
}
