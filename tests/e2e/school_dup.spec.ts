// 관리 › 센터·학교·선생님: 센터를 정하지 않은 채 같은 이름 학교를 두 번 넣으면 둘 다 저장되던 것(고칠 것 틀60, 12-28). 두 작업공간. 자료는 모두 가상.
import { expect as base, request as rqNew, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = base.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", shot = shooter("school_dup");
test.beforeAll(() => { test.setTimeout(180_000); resetDb(); });

for (const [ws, nm] of [["weiz", "A"], ["yonsei", "B"]]) test(`같은 이름 학교를 두 번(작업공간 ${nm}): 둘째는 창에 까닭이 보이고 저장되지 않음 · 센터를 고르면 들어감`, async ({ page }) => {
  await openAs(page, OWNER, `/#/${ws}/admin/org`, 90_000);
  const list = page.getByRole("table", { name: "학교 목록" }), card = page.locator(".card", { has: page.getByRole("heading", { name: "학교", exact: true }) }), d = page.getByRole("dialog", { name: "학교 추가" });
  const rows = list.locator("tbody tr", { hasText: "가상겹침중" });
  const add = async () => { await card.getByRole("button", { name: "+ 추가" }).click(); await d.getByLabel("이름 (40자까지)").fill("가상겹침중"); await d.getByLabel("학교급").selectOption("중"); };
  await add(); await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0); await expect(rows).toHaveCount(1);
  await add(); await d.getByRole("button", { name: "저장", exact: true }).click();
  await page.waitForTimeout(1500);
  await shot(page, `둘째_${nm}`);
  await expect(d).toContainText("센터를 정하지 않은 학교 가운데 같은 이름의 학교가 이미 있습니다");
  await expect(d.getByLabel("이름 (40자까지)"), "쓴 것이 남음").toHaveValue("가상겹침중");
  await expect(rows).toHaveCount(1);
  // 다른 학교면 센터를 골라 그대로 저장
  const c = d.locator("label.fld", { has: page.getByText("센터", { exact: true }) }).locator("select");
  await c.selectOption({ index: 1 }); await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0); await expect(rows).toHaveCount(2);
  const rq = await rqNew.newContext(), n = ((await apiCall(rq, "orgList", {}, await token(rq, OWNER, "원장"), ws)).schools as J[]).filter((x) => x.name === "가상겹침중");
  expect(n.map((x) => x.center_id != null).sort()).toEqual([false, true]);
  await page.reload(); await expect(rows).toHaveCount(2);
});
