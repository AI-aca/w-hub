// PR 에서 볼 사진 한 장(docs/화면_기준.md 'PR 사진'): test-results/shots/pr/<PR 번호>/<영문 이름>.png. 크기를 1707x897(또는 1280x800)로 두고 찍은 뒤 되돌린다.
//   공개 저장소라 누구나 받는다 — 시험 DB 씨앗의 작업공간 · 센터 이름은 찍는 동안만 '작업공간 A' · '센터 1' 로 바꾸고 바로 되돌린다(DB 는 그대로).
import type { Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";

const OWNER = "owner@test.kr", KEEP = /가상|시험용/;
const HIGH: Record<number, number> = { 1707: 897, 1280: 800, 390: 844 };

/** 가릴 이름 → 바꿔 보일 글(긴 이름부터) */
async function names(page: Page): Promise<[string, string][]> {
  const me = await apiCall(page.request, "me", {}, await token(page.request, OWNER, "원장"), "weiz");
  const ws = (me.workspaces as J[]).map((w, i): [string, string] => [String(w.name), `작업공간 ${"AB"[i] ?? i + 1}`]);
  const cen = (me.centers as J[]).map((c, i): [string, string] => [String(c.name), `센터 ${i + 1}`]);
  return [...ws, ...cen].filter(([n]) => n.length > 1 && !KEEP.test(n)).sort((a, b) => b[0].length - a[0].length);
}
export async function prPhoto(page: Page, pr: number, name: string, width: 1707 | 1280 | 390 = 1707): Promise<void> {
  const was = page.viewportSize()!, list = await names(page);
  await page.setViewportSize({ width, height: HIGH[width] });
  await page.waitForTimeout(500);
  await page.evaluate((l) => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), back: [Text, string, string][] = [];
    for (let x = w.nextNode() as Text | null; x; x = w.nextNode() as Text | null) {
      const old = x.data;
      let now = old;
      for (const [a, b] of l) now = now.split(a).join(b);
      if (now !== old) { x.data = now; back.push([x, old, now]); }
    }
    (window as unknown as { __prBack: () => void }).__prBack = () => { for (const [x, old, now] of back) if (x.data === now) x.data = old; };
  }, list);
  await page.screenshot({ path: `${process.env.SHOTS_DIR ?? "test-results/shots"}/pr/${pr}/${name}.png` });
  await page.evaluate(() => (window as unknown as { __prBack: () => void }).__prBack());
  await page.setViewportSize(was);
}
