// 실전특강 낱말 · 표시 고침: 설정 › 과정·반 묶음(총괄 결정 2026-12-29). 자료는 모두 가상.
//   짧은 이름 · 과목 앞 그림 글자 한 말로 · + 무엇 추가 · 딸린 기록 칸 단위 · 위로 · 아래로 · 보고 있는 과정 · 목록에서 숨기면 어떻게 되는지 한 줄
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  S.term = (await call(request, owner, "classMeta", {}, S.wsA)).terms.find((t: J) => t.name === "가상 학기").id;
});
async function open(page: Page, w = 1707, h = 897): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${S.wsA}/class/${S.term}/setup`);
  await expect(page.getByRole("table", { name: "반 목록" }).locator("[data-use]").first()).toHaveText(/\d/);
}
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/setup_words/${n}.png` }); };
const card = (page: Page, h: string) => page.locator(".main .card", { has: page.getByRole("heading", { name: h, exact: true }) });
const dlg = (page: Page) => page.locator("dialog[open]");

test("과정·반: 추가 단추 이름 · 보고 있는 과정 · 딸린 기록 단위 · [위로]로 반 차례 바꾸기", async ({ page }) => {
  await open(page);
  await shot(page, "1_과정반_1707");
  for (const k of ["과정", "학기", "과목", "반"]) await expect(card(page, k).getByRole("button", { name: `+ ${k} 추가`, exact: true })).toBeVisible();
  await expect(page.getByRole("table", { name: "과정 목록" })).toContainText("보고 있는 과정");
  const t = page.getByRole("table", { name: "반 목록" });
  await expect(t.getByRole("columnheader", { name: "딸린 기록" })).toBeVisible();
  await expect(t.getByRole("columnheader", { name: "학생(명)" })).toBeVisible();
  await expect(t.getByRole("columnheader", { name: "위로", exact: true })).toBeVisible();
  await expect(t.getByRole("columnheader", { name: "아래로", exact: true })).toBeVisible();
  const names = () => t.locator("tbody tr td:first-child .kn").allInnerTexts();
  const was = await names();
  await t.getByRole("button", { name: `${was[1]} 위로` }).click();
  await expect.poll(names).toEqual([was[1], was[0]]);
  await expect(t.getByRole("button", { name: `${was[1]} 위로` })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll(".main .tbox")].map((b) => b.scrollWidth - b.clientWidth).filter((x) => x > 0))).toEqual([]);
});

test("창: 짧은 이름 · 과목 앞 그림 글자 · 숨기면 기록은 남는다는 한 줄", async ({ page }) => {
  await open(page, 1280, 800);
  await shot(page, "2_과정반_1280");
  await page.getByRole("button", { name: "가1반 고치기" }).click();
  await shot(page, "3_반창");
  await expect(dlg(page).getByLabel(/^짧은 이름/)).toBeVisible();
  await expect(dlg(page)).toContainText("끄면 고르기 목록에서만 안 보이고 기록은 남습니다.");
  await dlg(page).getByRole("button", { name: "취소" }).click();
  await page.getByRole("button", { name: "대수 고치기" }).click();
  await expect(dlg(page).getByLabel(/^과목 앞 그림 글자/)).toBeVisible();
  await expect(dlg(page)).not.toContainText("이모지");
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll(".main .tbox")].map((b) => b.scrollWidth - b.clientWidth).filter((x) => x > 0))).toEqual([]);
});
