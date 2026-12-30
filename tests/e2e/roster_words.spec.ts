// 실전특강 낱말 · 표시 고침: 학생·반편성 묶음(총괄 결정 2026-12-29).
//   탭 한 줄(지금 반 · 담임 · 새 학기 반) · 옮길 후보 · 합계 · 학생 담임 · 넣는 칸은 비워 둠 · 담임 고르기 칸 · 만점 · 임시 저장/새 학기에 넣기. 자료는 모두 가상.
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
  const m = await call(request, owner, "classMeta", {}, S.wsA);
  S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.cls = m.classes[0].id; S.sub = m.subjects.find((x: J) => x.name === "대수").id;
});
async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await go(page, path);
}
const go = async (page: Page, path: string) => {
  await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible();
  await expect(page.locator(".main .loading")).toHaveCount(0);
};
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/roster_words/${n}.png` }); };
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const TABS = ["지금 반", "담임", "새 학기 반"];

test("지금 반: 탭 한 줄 · 반편성 시험 평균 · 옮길 후보 · 합계 · 학생 담임 · 아직 안 넣은 칸은 빈칸", async ({ page }) => {
  await open(page, "roster");
  const t = page.getByRole("table", { name: "학생·반편성 표" });
  await expect(t).toBeVisible();
  await shot(page, "1_지금반");
  await expect(page.locator(".head .cond").getByRole("tab")).toHaveText(TABS);
  const heads = (await t.locator("thead tr").last().locator("th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim());
  for (const h of ["합계", "학생 담임", "반 옮기기·쉬기"]) expect.soft(heads, h).toContain(h);
  await expect(page.locator(".kpis")).toContainText("반편성 시험 평균");
  await expect(page.locator(".main")).not.toContainText(/유급|승급/);
  expect(await t.locator('input[placeholder="-"]').count()).toBe(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "2_지금반_1280");
  expect(await wide(page)).toBeLessThanOrEqual(0);
});

test("담임: 선생님은 고르기 칸으로 · 표 위에 만점 · [담임 차례로 나눠 주기]", async ({ page }) => {
  await open(page, "roster");
  await page.getByRole("tab", { name: "담임", exact: true }).click();
  await expect(page).toHaveURL(/\/roster\/homeroom$/);
  const pick = page.getByLabel("담임 고르기", { exact: true });
  await expect(pick.locator("option").first()).toHaveText(/^전체 · 학생 \d+명$/);
  await expect(page.getByRole("button", { name: "담임 차례로 나눠 주기" })).toBeVisible();
  await expect(page.getByTestId("hr-full")).toHaveText("시험마다 200점, 합계 400점 만점입니다.");
  await expect(page.getByRole("table", { name: "담임 학생 목록" }).locator("thead")).not.toContainText("점)");
  await shot(page, "3_담임");
  await expect(page.locator(".main")).not.toContainText("돌려 맡");
});

test("새 학기 반: 탭 · [임시 저장] → [새 학기에 넣기]", async ({ page, request }) => {
  const course = (await call(request, S.owner, "classMeta", {}, S.wsA)).terms.find((t: J) => t.id === S.term).course_id;
  await call(request, S.owner, "classSetup", { kind: "term", course_id: course, name: "가상 다음 학기", starts_on: "2027-09-01", ends_on: "2027-12-31" }, S.wsA);
  await open(page, "roster/next");
  await expect(page.locator(".head .cond").getByRole("tab", { name: "새 학기 반" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "임시 저장", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "새 학기에 넣기" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "새 학기 반" })).toBeVisible();
  await shot(page, "4_새학기반");
});
