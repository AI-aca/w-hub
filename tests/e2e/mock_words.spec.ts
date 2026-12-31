// 모의고사 메뉴 낱말 묶음(총괄 결정 2026-12-29): 성적 입력 · 시험 목록 · 종합성적 · 순위별 정리. 자료는 모두 가상. 두 시험 화면은 mock_pair_cut.spec.ts
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
test.beforeEach(async ({ page }) => {
  test.setTimeout(300_000);
  page.setDefaultTimeout(45_000);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
});
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  S.year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
});
const go = async (page: Page, path: string) => {
  await page.goto(`/#/${S.wsA}/${path}`);
  await expect(page.locator(".head .title").first()).toBeVisible();
  await expect(page.locator(".main .loading")).toHaveCount(0);
};
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/mock_words/${n}.png` }); };

test("성적 입력 · 시험 목록 · 되돌리기 창", async ({ page }) => {
  await go(page, `mock/${S.mock}/input`);
  await shot(page, "1_성적입력");
  await expect.soft(page.locator(".head")).toContainText("시험 본 날");
  const back = page.locator(".head").getByRole("button", { name: /^점수 (한꺼번에 )?되돌리기$/ });
  await expect.soft(back).toHaveText("점수 한꺼번에 되돌리기");
  await back.click();
  const d = page.locator("dialog[open]");
  await expect(d).toBeVisible();
  await expect(d.locator(".loading")).toHaveCount(0);
  await shot(page, "2_되돌리기창");
  await expect.soft(d).not.toContainText(/이때로|시점/);
  await d.getByRole("button", { name: "닫기" }).last().click();
  await go(page, `mock/${S.mock}/manage`);
  await shot(page, "3_시험목록");
  await expect.soft(page.getByRole("button", { name: "점수 엑셀 받기" }).first()).toBeVisible();
  await expect.soft(page.locator(".main")).not.toContainText(/입력 양식|성적입력 툴/);
});

test("종합성적 · 순위별 정리 · 성적 추이: 환산 총점 하나 · 석차 매길 점수", async ({ page }) => {
  for (const [path, n] of [["total", "4_종합성적"], ["rank", "5_순위별정리"], ["trend", "6_성적추이"]]) {
    await go(page, `mock/${S.mock}/${path}`);
    await shot(page, n);
    if (path === "rank") await prPhoto(page, 837, "mock-rank");
    await expect.soft(page.locator(".main"), n).not.toContainText(/환산 점수|기준 석차|센터별 비교/);
  }
  await go(page, `mock/${S.mock}/rank`);
  await expect.soft(page.getByLabel("석차 매길 점수", { exact: true })).toBeVisible();
  await expect.soft(page.locator(".head").getByRole("link", { name: "센터 평균 보러 가기" })).toBeVisible();
});
