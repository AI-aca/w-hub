// 표의 점수 칸: 머리를 처음 누르면 높은 것부터(▼), 한 번 더 누르면 낮은 것부터(▲) — 공용 표(table.ts 의 high)와 손으로 그린 표(sort_th.ts)가 같아야 한다
import { expect, type Locator } from "@playwright/test";

/** root = 그 표가 든 자리, col = 머리 글의 앞부분. 서로 다른 점수가 둘은 있어야 뜻이 있는 시험이라 그것도 본다 */
export async function highFirst(root: Locator, col: string): Promise<void> {
  const heads = (await root.locator("thead th").allInnerTexts()).map((t) => t.trim()), i = heads.findIndex((t) => t.startsWith(col));
  expect(i, `'${col}' 칸이 있어야 함: ${heads.join(" / ")}`).toBeGreaterThanOrEqual(0);
  const th = root.locator("thead th").nth(i);
  const vals = async () => (await root.locator(`tbody tr td:nth-child(${i + 1})`).allInnerTexts()).map((t) => parseFloat(t)).filter((n) => !Number.isNaN(n));
  const high = (await vals()).sort((a, b) => b - a);
  expect(new Set(high).size, `'${col}' 칸에 서로 다른 점수가 둘은 있어야 함`).toBeGreaterThan(1);
  await th.click();
  await expect(th).toContainText("▼");
  expect(await vals(), `'${col}' 처음 누름 = 높은 것부터`).toEqual(high);
  await th.click();
  await expect(th).toContainText("▲");
  expect(await vals(), `'${col}' 한 번 더 = 낮은 것부터`).toEqual([...high].reverse());
}
