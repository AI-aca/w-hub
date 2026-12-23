// 빨간 알림(실패 알림)은 같은 화면에서는 [닫기]까지 남고, 다른 화면으로 옮기면 사라진다(총괄 결정 msg_126b8d505133 —
//   사이트 훑기 사진에서 내신 설정의 '과목 이름을 입력하세요.'가 모의고사 종합성적 화면까지 따라옴). shared/ui/ui.ts hashchange.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";

const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true`);
});

test("빨간 알림: 같은 화면에서는 남고 · 왼쪽 목록으로 다른 화면 · 위 띠로 다른 메뉴에 가면 사라짐 · 같은 화면 조건만 바뀌면 남음", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const bad = page.locator("#toasts > .toast.bad:not(.out)").filter({ hasText: "과목 이름을 입력하세요." });
  const raise = async () => {
    await page.goto("/#/weiz/naesin/qsettings");
    await expect(page.getByRole("button", { name: "+ 과목 추가" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("textbox", { name: "새 과목 이름" }).fill("");
    await page.getByRole("button", { name: "+ 과목 추가" }).click();
    await expect(bad).toHaveCount(1);
  };

  // 1) 같은 화면: 보통 알림이 사라질 시간(--toast-life)이 지나도 남음
  await raise();
  await page.waitForTimeout(4000);
  await expect(bad, "같은 화면에서는 [닫기]까지 남음").toHaveCount(1);
  // 2) 같은 화면의 조건(?…)만 바뀜: 남음
  await page.evaluate(() => { location.hash = `${location.hash.split("?")[0]}?t=1`; });
  await page.waitForTimeout(500);
  await expect(bad, "주소의 조건만 바뀌면 남음").toHaveCount(1);
  // 3) 왼쪽 목록으로 같은 메뉴의 다른 화면: 사라짐
  await page.locator(".side a[href*='/naesin/']").filter({ hasNotText: "내신 설정" }).first().click();
  await expect(bad, "왼쪽 목록으로 다른 화면에 가면 사라짐").toHaveCount(0);

  // 4) 위 띠로 다른 메뉴: 사라짐
  await raise();
  await page.locator(".top .menu a[href*='/mock']").first().click();
  await expect(bad, "위 띠로 다른 메뉴에 가면 사라짐").toHaveCount(0);

  // 5) [닫기]로 닫기는 그대로
  await raise();
  await bad.getByRole("button", { name: "알림 닫기" }).click();
  await expect(bad).toHaveCount(0);
});
