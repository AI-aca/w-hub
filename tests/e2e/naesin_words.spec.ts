// 내신 성적 낱말 묶음(총괄 결정 2026-12-29): 성적 입력 · 성적 통계 · 학교별 점수 변화 · 학생별 점수 변화 · 우수자 명단. 자료는 모두 가상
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
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/naesin_words/${n}.png` }); };

test("성적 입력 · 성적 통계 · 추이 둘 · 우수자 명단: 무엇을 센 수인지 · 시험별 표 · 앞 시험보다", async ({ page }) => {
  const q = `c=${S.cA}&y=${S.year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`;
  for (const [path, n] of [["input", "1_성적입력"], ["stats", "2_성적통계"], ["school", "3_학교별추이"], ["student", "4_학생별추이"], ["honor", "5_우수자명단"]]) {
    await go(page, `naesin/${path}?${q}`);
    await shot(page, n);
    if (path === "stats") { await prPhoto(page, 837, "naesin-stats"); await prPhoto(page, 837, "naesin-stats-390", 390); }
    await expect.soft(page.locator(".main"), n).not.toContainText(/통계에서 뺀 줄|점수 범위 분포|회차별|직전 대비|명단으로 홈페이지|실제 이름 확인|기록 많은 학교/);
  }
  const sc = page.getByLabel("학교", { exact: true });
  await go(page, `naesin/student?${q}`);
  await sc.selectOption({ index: 1 });
  await expect(page.locator(".main .loading")).toHaveCount(0);
  await shot(page, "6_학생별추이_학교");
  await expect.soft(page.locator(".main table.nr-st thead")).toContainText("앞 시험보다");
});
