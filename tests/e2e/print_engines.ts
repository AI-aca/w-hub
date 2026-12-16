// 쪽 여백 칸(@page 안 @top-left · @bottom-*)을 읽지 않는 브라우저 흉내 — page.addInitScript 로 넣는다.
//   2026-12-17 로컬 확인: Firefox 159 · Safari(WebKit 26.6)는 그 규칙을 버리고 빈 @page 만 남긴다. 화면 코드(paper.ts marginBoxes)는
//   시험 쪽 규칙을 읽혀 여백 칸 규칙이 남는지로 가리므로, 읽을 때 여백 칸 규칙을 지워 같은 결과를 만든다.
export function noMarginBoxes(): void {
  const o = CSSStyleSheet.prototype.replaceSync;
  CSSStyleSheet.prototype.replaceSync = function (this: CSSStyleSheet, t: string) { o.call(this, t.replace(/@(top|bottom)-[a-z-]+\{[^{}]*\}/g, "")); };
}

type Pg = import("@playwright/test").Page;
/** 학생 링크 [인쇄·PDF]: 공용 종이 틀(흐르는 종이) 한 장 — 로고 자리 없음 · 'W-HUB' 글자 없음 · 머리 작업공간 자리 = 꼬리 오른쪽(센터 이름 또는 빈칸) · 누구 것 줄에 이름.
 *  인쇄 창은 열지 않고(window.print 바꿔 둠) 종이만 본 뒤 인쇄 끝(afterprint)으로 지운다. 돌려준 것 = 종이 locator 로 더 볼 것을 넘기는 콜백 */
export async function stuPaper(page: Pg, btn: import("@playwright/test").Locator, title: string, who: string, more: (p: import("@playwright/test").Locator) => Promise<void>): Promise<string> {
  const { expect } = await import("@playwright/test");
  await page.evaluate(() => { const w = window as unknown as { __pt: string[] }; w.__pt = []; window.print = () => { w.__pt.push(document.title); }; });
  await btn.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: string[] }).__pt.length)).toBe(1);
  const pp = page.locator("#paper-print .paper.flow");
  await expect(pp).toHaveCount(1);
  await expect(pp.locator(".paper-title")).toHaveText(title);
  await expect(pp.locator(".paper-info")).toContainText(who);
  await expect(pp.locator(".paper-logo, .paper-mark"), "로고 자리째 뺌(빈 네모 · 글자 W 없음)").toHaveCount(0);
  await expect(pp, "'W-HUB' 글자 없음(학생은 모르는 이름)").not.toContainText("W-HUB");
  const org = (await pp.locator(".paper-org").allTextContents()).join("");
  await expect(pp.locator(".paper-f span").last(), "꼬리 오른쪽 = 머리 작업공간 자리(센터 이름 또는 빈칸)").toHaveText(org);
  await expect(pp.locator(".paper-f span").first()).toContainText("만든 날");
  await more(pp);
  const t = await page.evaluate(() => (window as unknown as { __pt: string[] }).__pt[0]);
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#paper-print")).toHaveCount(0);
  return t;
}
