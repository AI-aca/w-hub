// 가로로 더 있음 표시(항목 117 2절 표 28) 시험 도움: 표 상자의 끝 흐림이 쌓임 층을 만들지 않는지(site_more · naesin_input 이 같이 씀)
import type { Locator } from "@playwright/test";

/** 표 상자가 쌓임 층을 만드는 속성(상자 안에서 뜨는 것을 가두고 자름)을 쓰는지 — 빈 배열이어야 함 · strip = 오른쪽 끝 흐림 띠(::after)가 있는지 */
export const tableBoxLayer = (box: Locator) => box.evaluate((el) => {
  const s = getComputedStyle(el), a = getComputedStyle(el, "::after");
  const on = [s.maskImage !== "none" && "mask", s.webkitMaskImage !== "none" && "webkit-mask", s.isolation === "isolate" && "isolation", s.transform !== "none" && "transform",
    s.filter !== "none" && "filter", s.opacity !== "1" && "opacity", s.contain !== "none" && "contain", s.zIndex !== "auto" && "z-index", s.willChange !== "auto" && "will-change"].filter(Boolean);
  return { on, strip: a.content !== "none" && a.content !== "normal" && a.pointerEvents === "none" };
});
