// 저장한 그림 · PDF 의 글이 화면과 같은 자리에서 꺾이는지 잰다.
//   저장은 화면에 그린 조각을 SVG 그림으로 옮겨 찍는다(shared/core/pdf.ts pageImage · shared/ui/image_save.ts). 그 SVG 를 가로채 새 탭에 그대로 열면 그림 안의 글자 자리를 잴 수 있다.
//   그림은 화면의 <html lang="ko"> 를 물려받지 않으므로, 그림 틀에 lang 이 없으면 한글 글꼴이 다른 너비의 빈칸을 써서 줄이 다르게 꺾인다.
import { expect, type Page } from "@playwright/test";

/** 보이는 한 줄: 글 · 너비(px) */
type Line = [string, number];
interface Saved { svg: string; live: Line[] }

/** root 안 글의 보이는 줄마다 [글, 너비]. 브라우저 안에서 돈다 */
const linesIn = (root: Element): Line[] => {
  const out: Line[] = [], doc = root.ownerDocument, walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT), r = doc.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const s = n.textContent ?? "";
    if (!s.trim() || n.parentElement?.localName === "style") continue;
    let text = "", top = NaN, left = 0, right = 0;
    const push = () => { if (text.trim()) out.push([text.trim(), right - left]); text = ""; };
    for (let i = 0; i < s.length; i++) {
      r.setStart(n, i); r.setEnd(n, i + 1);
      const b = r.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      if (!(Math.abs(b.top - top) < b.height / 2)) { push(); top = b.top; left = b.left; }
      text += s[i]; right = b.right;
    }
    push();
  }
  return out;
};

/** 화면을 열기 전에 부른다: 저장할 때마다 그 순간의 화면 줄과 그림(SVG)을 모은다 */
export async function watchSaved(page: Page): Promise<void> {
  await page.addInitScript(`(() => {
    const lines = ${linesIn.toString()}, got = (window.__saved = []), ser = XMLSerializer.prototype.serializeToString;
    let live = [];
    XMLSerializer.prototype.serializeToString = function (el) { live = el.isConnected && el.localName !== "style" ? lines(el) : []; return ser.call(this, el); };
    const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src"), head = "data:image/svg+xml;charset=utf-8,";
    Object.defineProperty(HTMLImageElement.prototype, "src", { ...d, set(v) {
      if (String(v).startsWith(head) && String(v).includes("foreignObject")) got.push({ svg: decodeURIComponent(String(v).slice(head.length)), live });
      d.set.call(this, v);
    } });
  })()`);
}
/** 모은 것을 꺼내고 비운다 */
export const takeSaved = (page: Page): Promise<Saved[]> => page.evaluate(() => (window as unknown as { __saved: Saved[] }).__saved.splice(0));
export const linesOf = (page: Page, sel: string): Promise<Line[]> => page.locator(sel).first().evaluate(linesIn);

/** 그림(SVG)을 새 탭에 그대로 열어 잰 줄 */
export async function linesInSvg(page: Page, svg: string): Promise<Line[]> {
  const tab = await page.context().newPage(), url = "http://saved.test/a.svg";
  try {
    await tab.route(url, (r) => r.fulfill({ contentType: "image/svg+xml; charset=utf-8", body: svg }));
    await tab.goto(url);
    await tab.evaluate(async () => { await Promise.all([...document.fonts].map((f) => f.load())); await document.fonts.ready; });
    return await tab.locator("foreignObject > *").evaluate(linesIn);
  } finally { await tab.close(); }
}
/** 저장한 것마다 그림 안의 줄 = 저장할 때 화면의 줄(글 · 차례가 같고 너비는 1px 안) */
export async function sameLines(page: Page, saved: Saved[], what: string): Promise<void> {
  for (const [i, s] of saved.entries()) {
    const inn = await linesInSvg(page, s.svg);
    expect(s.live.length, `${what} ${i + 1}: 화면 줄 수`).toBeGreaterThan(5);
    expect(inn.map((x) => x[0]), `${what} ${i + 1}: 그림의 줄 = 화면의 줄`).toEqual(s.live.map((x) => x[0]));
    expect(inn.map((x, k) => [x[0], Math.round(x[1] - s.live[k][1])]).filter((x) => Math.abs(Number(x[1])) > 1), `${what} ${i + 1}: 너비가 1px 넘게 다른 줄`).toEqual([]);
  }
}
