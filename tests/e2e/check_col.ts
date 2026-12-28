// 생기부 진단 목록(두 작업공간): 점수 칸에는 점수만, 표시(주의 · 확인 필요)는 '확인' 칸에. 표가 카드 밖으로 넘치지 않는지도 본다.
import { expect, type Locator, type Page } from "@playwright/test";

export async function checkCol(page: Page, tr: Locator, score: string | RegExp, chip: string): Promise<void> {
  const heads = (await page.locator(".content table.t thead th").allInnerTexts()).map((x) => x.replace(/[▲▼\s]+$/u, "").trim());
  const p = heads.findIndex((h) => (typeof score === "string" ? h === score : score.test(h))), c = heads.indexOf("확인");
  expect.soft(p, `점수 칸이 있음: ${heads.join(" · ")}`).toBeGreaterThanOrEqual(0);
  expect.soft(c, "'확인' 칸이 점수 바로 뒤에 있음").toBe(p + 1);
  await expect.soft(tr.locator("td").nth(p).locator(".chip"), "점수 칸에는 점수만").toHaveCount(0);
  if (c >= 0) await expect.soft(tr.locator("td").nth(c)).toHaveText(chip);
  expect.soft(await page.locator(".content .tbox").first().evaluate((e) => e.scrollWidth - e.clientWidth), "표가 넘치지 않음").toBeLessThanOrEqual(1);
}
