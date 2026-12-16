// 쪽 여백 칸(@page 안 @top-left · @bottom-*)을 읽지 않는 브라우저 흉내 — page.addInitScript 로 넣는다.
//   2026-12-17 로컬 확인: Firefox 159 · Safari(WebKit 26.6)는 그 규칙을 버리고 빈 @page 만 남긴다. 화면 코드(paper.ts marginBoxes)는
//   시험 쪽 규칙을 읽혀 여백 칸 규칙이 남는지로 가리므로, 읽을 때 여백 칸 규칙을 지워 같은 결과를 만든다.
export function noMarginBoxes(): void {
  const o = CSSStyleSheet.prototype.replaceSync;
  CSSStyleSheet.prototype.replaceSync = function (this: CSSStyleSheet, t: string) { o.call(this, t.replace(/@(top|bottom)-[a-z-]+\{[^{}]*\}/g, "")); };
}
