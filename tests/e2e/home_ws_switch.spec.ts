// 홈: 센터를 고른 채 위 띠에서 다른 작업공간으로 가면 그 작업공간 홈이 열린다(앞 작업공간의 센터 번호로 읽어 '없는 센터입니다'가 나오던 것 2027-01-01). 자료는 모두 가상
import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { call, type J, OWNER, seedBase } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/home_ws_switch`;

test("센터를 고른 채 작업공간을 오감: 두 홈이 다 열리고 수는 그 작업공간의 것 · 고른 센터는 비워짐", async ({ page, request }) => {
  const { owner, me } = await seedBase(request), [A, B] = (me.workspaces as J[]).map((w) => w.id as string);
  const cs = (ws: string) => (me.centers as J[]).filter((c) => c.workspace_id === ws), [a1, a2] = cs(A), [b1] = cs(B);
  for (const [ws, c, names] of [[A, a1, ["가상하나", "가상둘"]], [A, a2, ["가상셋"]], [B, b1, ["가상넷", "가상다섯", "가상여섯", "가상일곱"]]] as [string, J, string[]][]) for (const name of names) await call(request, owner, "studentSave", { name, center_id: c.id, school_name: "가상중" }, ws);
  await prepare(page); await page.goto("/"); await loginAs(page, OWNER.email, OWNER.name); await page.goto(`/#/${A}/home`);
  const n = page.locator(".roster .pg-v b"), pick = page.getByRole("combobox", { name: "센터", exact: true }), tab = (i: number) => page.locator(".top").getByRole("tab").nth(i);
  await expect(n).toHaveText("3");
  await pick.selectOption(String(a2.id));
  await expect(n).toHaveText("1");
  await tab(1).click();
  await expect(page).toHaveURL(new RegExp(`#/${B}/home`));
  await expect(n).toHaveText("4");
  await expect(page.locator(".home-none[role=alert]")).toHaveCount(0);
  mkdirSync(OUT, { recursive: true });
  for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/바꾼_뒤_${w}.png` }); }
  await tab(0).click();
  await expect(n).toHaveText("3");
  await expect(pick).toHaveValue("");
});
