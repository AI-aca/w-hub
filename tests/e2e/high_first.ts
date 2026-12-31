// 표의 점수 칸: 머리를 처음 누르면 높은 것부터(▼), 한 번 더 누르면 낮은 것부터(▲) — 공용 표(table.ts 의 high)와 손으로 그린 표(sort_th.ts)가 같아야 한다.
//   점수가 없는 줄은 어느 쪽이든 맨 아래, 0점은 점수로 친다(blankLast)
import { expect, type Locator } from "@playwright/test";

/** root = 그 표가 든 자리, col = 머리 글의 앞부분, seen = 처음 누른 모습일 때 할 일(사진). 서로 다른 점수가 둘은 있어야 뜻이 있는 시험이라 그것도 본다. 처음 누른 차례의 점수(없으면 null)를 돌려준다 */
export async function highFirst(root: Locator, col: string, seen?: () => Promise<void>): Promise<(number | null)[]> {
  const heads = (await root.locator("thead th").allInnerTexts()).map((t) => t.trim()), i = heads.findIndex((t) => t.startsWith(col));
  expect(i, `'${col}' 칸이 있어야 함: ${heads.join(" / ")}`).toBeGreaterThanOrEqual(0);
  const th = root.locator("thead th").nth(i);
  const vals = async () => (await root.locator(`tbody tr td:nth-child(${i + 1})`).allInnerTexts()).map((t) => parseFloat(t.replace("−", "-"))).map((n) => (Number.isNaN(n) ? null : n));
  const all = await vals(), high = all.filter((n) => n != null).sort((a, b) => b - a), none = all.filter((n) => n == null);
  expect(new Set(high).size, `'${col}' 칸에 서로 다른 점수가 둘은 있어야 함`).toBeGreaterThan(1);
  await th.click();
  await expect(th).toContainText("▼");
  expect(await vals(), `'${col}' 처음 누름 = 높은 것부터, 점수 없는 줄은 아래`).toEqual([...high, ...none]);
  await seen?.();
  await th.click();
  await expect(th).toContainText("▲");
  expect(await vals(), `'${col}' 한 번 더 = 낮은 것부터, 점수 없는 줄은 아래`).toEqual([...high.reverse(), ...none]);
  return [...high.reverse(), ...none];
}
