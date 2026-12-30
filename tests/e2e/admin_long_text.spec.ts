// 관리 › 센터·학교·선생님: [이름만 넣고 바로 추가]에 40자를 넘긴 이름을 붙여넣어도 말없이 잘린 이름으로 추가되지 않는다(틀97). 두 작업공간. 자료는 모두 지어낸 가상 자료.
import { expect as base, test } from "@playwright/test";
import { openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = base.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const shot = shooter("admin_long"), LONG = "가상긴이름".repeat(10);
test.beforeAll(() => { test.setTimeout(120_000); resetDb(); });

for (const [ws, nm] of [["weiz", "A"], ["yonsei", "B"]]) test(`선생님 이름만으로 추가(작업공간 ${nm}): 50자를 붙여넣으면 다 남고 알림 · 추가되지 않음 → 줄이면 추가`, async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/${ws}/admin/org`, 60_000);
  const c = page.getByLabel("추가할 선생님 이름"), add = page.getByRole("button", { name: "이름만 넣고 바로 추가" }), rows = page.getByRole("table", { name: "선생님 목록" }).locator("tbody tr", { hasText: "가상긴이름" });
  await c.click(); await page.keyboard.insertText(LONG); await shot(page, `붙여넣음_${nm}`);
  expect.soft((await c.inputValue()).length, "붙여넣은 이름이 다 남음").toBe(50);
  const why = page.locator("form", { has: c }).getByTestId("kept-why"); // 칸 바로 아래 까닭 글(실전특강 · 학생 여러 명과 같은 모양)
  await expect.soft(why, "칸 아래 까닭").toHaveText("저장 안 됨 · 선생님 이름은 40자까지입니다(지금 50자). 쓴 글은 칸에 그대로 있습니다.", { timeout: 5_000 });
  await add.click(); await page.waitForTimeout(1_500); await shot(page, `추가누름_${nm}`);
  await expect.soft(page.locator("#toasts .toast.bad:not(.out)"), "빨간 알림은 하나만(붙여넣을 때 것과 누를 때 것이 겹치지 않음)").toHaveCount(1); await expect.soft(page.locator("#toasts .toast.bad:not(.out)")).toContainText("40자까지입니다(지금 50자)");
  await expect(rows, "잘린 이름으로 추가되지 않음").toHaveCount(0); await expect(c).toHaveValue(LONG);
  await c.click(); await page.keyboard.press("Control+a"); await page.keyboard.insertText("가상긴이름선생"); await expect(why, "줄이면 까닭 글도 없어짐").toHaveCount(0); await add.click();
  await expect(rows).toHaveCount(1); await expect(c).toHaveValue(""); await page.reload(); await expect(rows).toHaveCount(1);
});
