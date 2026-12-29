// 옆으로 밀어도 이름 칸이 표 상자 왼쪽 끝에 남는지(모의고사 결과 표 셋이 같이 씀): 끝까지 밀고 끝까지 내린 채로 잰다.
import { expect, type Locator, type Page } from "@playwright/test";

/** 표가 그 폭에서 저절로 넘치지 않으면 상자를 좁혀(표 폭의 절반) 옆으로 밀리게 한 뒤 본다. shot = 사진 이름(밀기 전 모습 · 민 모습) */
export async function namePinned(page: Page, box: Locator, what: string, widths: number[], shot: string): Promise<void> {
  // 표 폭 맞춤(table_fit.ts)이 지금 상자 폭으로 끝난 뒤에 잰다 — 창 폭을 바꾼 바로 뒤에는 앞 폭의 여백 · 옆 굴림이 남아 있다
  const fitted = () => expect.poll(() => box.evaluate((b) => (b as HTMLElement).dataset.fitW === String(b.clientWidth)), { message: `${what}: 표 폭 맞춤이 끝남`, timeout: 15_000 }).toBe(true);
  for (const w of widths) {
    await box.evaluate((b) => { const e = b as HTMLElement; e.style.removeProperty("max-width"); e.style.removeProperty("overflow"); }); // 앞 폭에서 좁힌 것을 지움
    await page.setViewportSize({ width: w, height: 897 });
    await expect(page.locator(".loading, main.main[aria-busy=true], .net-bar")).toHaveCount(0, { timeout: 30_000 });
    await page.waitForTimeout(500);
    await fitted();
    await page.screenshot({ path: `test-results/shots/${shot}_${w}_처음.png` });
    const spare = () => box.evaluate((b) => b.scrollWidth - b.clientWidth), natural = (await spare()) > 40;
    // 상자를 좁히면 표도 그 폭에 다시 맞춰 줄므로(table_fit.ts) 밀 것이 생길 때까지 더 좁힌다
    if (!natural) for (const part of [0.5, 0.35, 0.25]) {
      await box.evaluate((b, k) => { const e = b as HTMLElement; e.style.overflowX = "auto"; e.style.maxWidth = ""; e.style.maxWidth = `${Math.round(e.clientWidth * k)}px`; }, part);
      await page.waitForTimeout(700);
      await fitted();
      if ((await spare()) > 40) break;
    }
    await box.evaluate((b) => { b.scrollLeft = b.scrollWidth; b.scrollTop = b.scrollHeight; });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/shots/${shot}_${w}_밀고내림.png` });
    const m = await box.evaluate((b) => {
      const B = b.getBoundingClientRect(), L = B.left + b.clientLeft, T = B.top + b.clientTop, t = b.querySelector("table")!;
      const th = [...t.tHead!.rows[0].cells].find((x) => x.innerText.trim() === "이름")!, i = th.cellIndex;
      /** 그 칸의 귀 안쪽(상자의 둥근 모서리를 피해 8px)과 가운데에 실제로 보이는 것이 그 칸인가. */
      const top = (c: Element) => { const r = c.getBoundingClientRect(); return [[r.left + 8, r.top + 8], [r.right - 8, r.top + 8], [r.left + r.width / 2, r.top + r.height / 2], [r.left + 8, r.bottom - 8]].every(([x, y]) => c.contains(document.elementFromPoint(x, y))); };
      const head = th.getBoundingClientRect(), foot = T + b.clientHeight, view = innerHeight, headEnd = Math.max(...[...t.tHead!.rows].flatMap((r) => [...r.cells]).map((x) => x.getBoundingClientRect().bottom)); // 붙어 있는 것은 칸이라 칸마다 잼(머리 아래 만점 · 평균 줄까지)
      const row = [...t.tBodies[0].rows].filter((r) => { const q = r.getBoundingClientRect(); return q.top >= Math.max(head.bottom, headEnd) && q.bottom <= Math.min(foot, view); }).map((r) => r.cells[i]);
      return { gap: [th, ...row].filter((c) => c.getBoundingClientRect().left - L > -0.5).length, moved: b.scrollLeft, head: Math.round(head.left - L), headTop: Math.round(head.top - T), headSeen: top(th), rows: row.length, off: row.map((c) => Math.round(c.getBoundingClientRect().left - L)).filter((x) => Math.abs(x) > 1), hid: row.filter((c) => !top(c)).map((c) => c.innerText.trim()), clear: row.filter((c) => { const g = getComputedStyle(c).backgroundColor; return g === "transparent" || /, 0(\.\d+)?\)$/.test(g); }).length };
    });
    console.log("이름 칸", what, w, natural ? "저절로 넘침" : "상자를 좁힘", JSON.stringify(m));
    expect(m.moved, `${what} ${w}: 옆으로 밀림`).toBeGreaterThan(40);
    expect(m.rows, `${what} ${w}: 보이는 줄`).toBeGreaterThan(0);
    expect.soft(Math.abs(m.head), `${what} ${w}: '이름' 머리가 왼쪽 끝`).toBeLessThanOrEqual(1);
    expect.soft(m.gap, `${what} ${w}: 왼쪽 끝에 밑의 글이 비칠 틈이 있는 칸`).toBe(0);
    expect.soft(m.headSeen, `${what} ${w}: '이름' 머리가 덮이지 않음`).toBe(true);
    expect.soft(m.off, `${what} ${w}: 이름 칸이 왼쪽 끝`).toEqual([]);
    expect.soft(m.hid, `${what} ${w}: 덮인 이름`).toEqual([]);
    expect.soft(m.clear, `${what} ${w}: 밑의 글이 비치는 이름 칸`).toBe(0);
    await box.evaluate((b) => { (b as HTMLElement).style.maxWidth = ""; (b as HTMLElement).style.overflowX = ""; b.scrollLeft = 0; b.scrollTop = 0; });
  }
  // 휴대폰 폭은 사진으로만 본다
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(700);
  await box.evaluate((b) => { b.scrollIntoView({ block: "start" }); b.scrollLeft = 200; });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `test-results/shots/${shot}_390_민모습.png` });
}
