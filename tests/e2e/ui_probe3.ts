// 화면 점수표 측정 셋째 묶음(항목 117 — 총괄 msg_b2348ac9fcb9 '재는 도구에 넣을 줄 9가지'). ui_probe.ts 가 400줄에 닿아 나눔.
//   page.evaluate(uiProbe3) 로 페이지 안에서 돈다 — 바깥 이름을 쓰지 않는다. 점수 계산은 tools/ui-score-calc.mjs(규칙바꾼기록 §23).
//   모으는 것: 세로 글자 잘림(4) · 위 띠 링크 자리(8) · (ui_probe.ts 에서 옮김) 보는 사람에 맞지 않는 말 · 찍은 화면에 남은 올림 · 초점 꼴.
//   창: 열린 창(dialog[open]) 안도 잰다(1) — 닫힌 창 안만 뺀다.
export interface Probe3Out { [k: string]: unknown }

export function uiProbe3(): Probe3Out {
  const vis = (el: Element) => (el as HTMLElement).checkVisibility?.({ visibilityProperty: true }) && el.getClientRects().length > 0;
  const cs = (el: Element) => getComputedStyle(el);
  const words = (el: Element) => ((el as HTMLElement).innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim();
  const sel = (el: Element) => {
    let s = el.tagName.toLowerCase();
    const cls = [...el.classList].slice(0, 3);
    if (cls.length) s += `.${cls.join(".")}`;
    const p = el.parentElement, t = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 24);
    return `${p ? `${p.tagName.toLowerCase()}${p.classList[0] ? `.${p.classList[0]}` : ""} > ` : ""}${s}${t ? ` "${t}"` : ""}`;
  };
  const inDialog = (el: Element) => { const d = el.closest("dialog"); return !!d && !(d as HTMLDialogElement).open; }; // 닫힌 창 안만 뺌
  const own = (el: Element) => [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent || "").trim());

  // 세로 글자 잘림(4): 세로로 숨김(hidden · clip) 또는 줄 수 자름(line-clamp)인데 글이 상자보다 길다(굴려 볼 수 없는 것만)
  const clipV: unknown[] = [];
  for (const el of document.querySelectorAll("body *")) {
    if (inDialog(el) || !vis(el) || !own(el)) continue;
    const s = cs(el), he = el as HTMLElement;
    const clamp = (s as CSSStyleDeclaration & { webkitLineClamp?: string }).webkitLineClamp;
    const clipY = ["hidden", "clip"].includes(s.overflowY) || (!!clamp && clamp !== "none");
    if (clipY && he.scrollHeight > he.clientHeight + 1 && !["auto", "scroll"].includes(s.overflowY)) clipV.push({ sel: sel(el), sh: he.scrollHeight, ch: he.clientHeight, what: "세로" });
  }
  // 위 띠 링크 자리(8): 글자 · 왼쪽 · 오른쪽 끝(관리 앞 빈 칸 판정은 그 너비 기준이 정해진 뒤 — 지금은 값만 남김)
  const topLinks = [...document.querySelectorAll("header.top a, header.top button")].filter(vis).map((e) => { const r = e.getBoundingClientRect(); return { t: words(e), l: Math.round(r.left), r: Math.round(r.right) }; });
  // 보는 사람에 맞지 않는 말(G, 총괄 12-19 (10)): 화면 글에서 원장님이 할 일을 남 얘기처럼 적은 말("원장님이 …에 넣으면"). "원장님께 말씀해 주세요"(누구에게 말할지)는 맞는 말이라 뺌
  const whoWords = [...document.querySelectorAll("header.top *, aside.side *, main *, dialog[open] *")].filter((el) => vis(el) && !inDialog(el) && [...el.childNodes].some((n) => n.nodeType === 3 && /원장님이\s/.test(n.textContent || "")))
    .map((el) => ({ sel: sel(el), text: words(el) }));
  // 찍은 화면에 마우스 올림 · 초점 꼴이 남았나(총괄 12-19 (6))
  const PRESS = "a[href], button, select, input, tr, [role=button], [role=tab]";
  const hov = [...document.querySelectorAll(":hover")].pop(), hoverLeft = hov && hov.closest(PRESS) && hov.closest("main, aside.side, header.top, dialog[open]") ? sel(hov.closest(PRESS)!) : "";
  const fe = document.activeElement, focusLeft = fe && fe !== document.body && fe.matches(":focus-visible") ? sel(fe) : "";
  const aside = document.querySelector("aside.side"), sideShown = !!aside && !!vis(aside); // 왼쪽 목록이 보이는가(칸 못 찾음과 목록 없음을 가름 — 6)
  return { clipV, topLinks, whoWords, hoverLeft, focusLeft, sideShown };
}
