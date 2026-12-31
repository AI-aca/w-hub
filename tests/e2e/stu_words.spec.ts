// 학생 메뉴 낱말 묶음(총괄 결정 2026-12-29): 학생 목록 · 등록 창 · 학생 화면 탭. 자료는 모두 가상. 앞 묶음은 wise_words.spec.ts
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
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/stu_words/${n}.png` }); };

test("학생 목록 · 등록 창: 자료 없는 학생 · 모두 이 센터로 · 입시 명단에 넣기", async ({ page }) => {
  await go(page, "students");
  const cond = page.locator(".head"), year = cond.getByLabel("연도", { exact: true });
  await year.selectOption("all");
  await shot(page, "1_학생목록");
  await expect.soft(page.getByTestId("stu-what")).toHaveText(/^학생 \d+명$/);
  await expect.soft(year.locator("option[value=none]")).toHaveText(/^아직 자료 없음 · \d+명$/);
  await expect.soft(cond.getByLabel("학생 검색")).toHaveAttribute("placeholder", "이름 · 학교로 검색");
  await page.getByRole("button", { name: "+ 학생 등록" }).first().click();
  const d = page.locator("dialog[open]");
  await expect(d).toBeVisible();
  await expect.soft(d.getByRole("tab")).toHaveText(["한 명", "여러 명"]);
  await d.getByRole("tab", { name: "여러 명" }).click();
  const all = d.getByLabel(/^(모두 이 센터로|기본 센터)$/);
  await expect(all).toBeVisible();
  await all.selectOption({ index: 2 });
  const cen = await all.locator("option:checked").textContent();
  await shot(page, "2_여러_명_등록");
  await expect.soft(d.getByLabel("1번째 줄 센터").locator("option").first()).toHaveText(`위와 같음(${cen})`);
  await expect.soft(d).not.toContainText("기본 센터");
  // 셋째 탭은 입시 메뉴에서 연 창에만 있다
  await page.goto("about:blank");
  await go(page, "apply");
  await page.getByRole("button", { name: "+ 학생 등록" }).first().click();
  await expect.soft(d.getByRole("tab")).toHaveText(["한 명", "여러 명", "입시 명단에 넣기"]);
  await d.getByRole("tab", { name: "입시 명단에 넣기" }).click();
  await shot(page, "3_입시_명단에_넣기");
});

test("학생 화면 탭: 줄임말 · 무엇의 평균인지 · 성취도와 등급은 따로", async ({ page }) => {
  await go(page, `students/${S.ids[5]}`);
  await shot(page, "4_학생정보");
  await expect.soft(page.locator(".main")).not.toContainText(/자동 연결|자동으로 붙습니다|학생·반편성으로/);
  await expect.soft(page.locator(".head .tabs")).not.toContainText(/대상 아님|최종 (합|불)(?!격)/);
  for (const [tab, n] of [["mock", "5_모의고사"], ["naesin", "6_내신"], ["class", "7_실전특강"]]) {
    await go(page, `students/${S.ids[5]}/${tab}`);
    await shot(page, n);
    if (tab === "naesin") await prPhoto(page, 837, "student-naesin");
    await expect.soft(page.locator(".main"), tab).not.toContainText(/성취도·등급|기록한 시험|약한 과목|반 · 휴회/);
  }
  await go(page, `students/${S.ids[5]}/mock`);
  await expect.soft(page.getByTestId("stu-mock").getByRole("columnheader", { name: "환산 석차" })).toBeVisible();
});
