// 작업공간 A 홈 · 학생 · 내신 · 모의고사 낱말 첫 묶음(총괄 결정 2026-12-29): 틀리게 누르거나 틀리게 읽던 이름. 자료는 모두 가상.
//   보관 → 명단에서 빼기 · 고르기 '전체 n' 둘 → 모든 연도 · 모든 구분 · 백분위 → 상위 % · 합의 이름은 총점 하나 · 일괄 → 모두 받기 · 엑셀 올리기 → 모두 바꾸기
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
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/wise_words/${n}.png` }); };

test("학생: 고르기 이름 · [명단에서 빼기] → 명단에서 뺌 → [명단에 다시 넣기]", async ({ page }) => {
  await go(page, "students");
  const cond = page.locator(".head");
  await cond.getByLabel("연도", { exact: true }).selectOption("all");
  await expect(page.locator(".main .loading")).toHaveCount(0);
  await shot(page, "1_학생목록");
  await expect.soft(cond.getByLabel("연도", { exact: true }).locator("option:checked")).toHaveText(/^모든 연도 · \d+명$/);
  await expect.soft(cond.getByLabel("구분", { exact: true }).locator("option:checked")).toHaveText(/^모든 구분 · \d+명$/);
  await go(page, `students/${S.ids[5]}`);
  await shot(page, "2_학생화면");
  await prPhoto(page, 834, "student");
  const out = page.locator(".head").getByRole("button", { name: /^(명단에서 빼기|보관)$/ });
  await expect.soft(out).toHaveText("명단에서 빼기");
  await out.click();
  const d = page.getByTestId("stu-archive");
  await expect(d).toBeVisible();
  await shot(page, "3_빼기창");
  await expect.soft(d).toContainText("명단에서 뺄까요?");
  await expect.soft(d).toContainText("[명단에 다시 넣기]로 되돌릴 수 있습니다");
  await page.locator("dialog[open]").getByRole("button", { name: /^(명단에서 빼기|보관)$/ }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await shot(page, "4_뺀뒤");
  await expect.soft(page.locator(".head")).toContainText("명단에서 뺌");
  await expect.soft(page.locator(".head").getByRole("button", { name: "명단에 다시 넣기", exact: true })).toBeVisible();
  await go(page, "students");
  await page.getByLabel(/학생도 보기$/).check();
  await expect(page.locator(".main .loading")).toHaveCount(0);
  await shot(page, "5_뺀학생도보기");
  await expect.soft(page.locator(".main table thead")).toContainText("상태");
  await expect.soft(page.locator(".main table tbody")).toContainText("명단에 있음");
  await expect.soft(page.locator(".main")).not.toContainText(/보관|재원/);
});

test("모의고사: 상위 % · 총점 · 모두 받기", async ({ page }) => {
  for (const [path, name] of [["total", "종합성적"], ["rank", "순위별정리"], ["input", "성적입력"], ["report", "성적표목록"], ["trend", "성적추이"]]) {
    await go(page, `mock/${S.mock}/${path}`);
    await shot(page, `6_${name}`);
    if (path === "total") await prPhoto(page, 834, "mock-total");
    await expect.soft(page.locator(".main"), name).not.toContainText(/(?<!상위 %\()백분위|총계|종합 점수|총점\(종합\)|일괄/);
  }
  await go(page, `mock/${S.mock}/report`);
  await expect.soft(page.getByRole("button", { name: "모두 PDF로 받기", exact: true })).toBeVisible();
  await expect.soft(page.getByRole("button", { name: "모두 이미지로 받기", exact: true })).toBeVisible();
  await page.locator(".mk-rp-list button.pv-open").first().click();
  const paper = page.locator("dialog.pv .mrp").first();
  await expect(paper).toBeVisible();
  await shot(page, "7_성적표종이");
  await expect.soft(page.locator("dialog.pv")).not.toContainText(/백분위|종합 점수/);
});

test("내신 문항 입력: [엑셀로 넣기] · 있던 문항이 모두 바뀐다는 설명", async ({ page }) => {
  await go(page, `naesin/qinput?c=${S.cA}&y=${S.year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=1&g=2&e=${encodeURIComponent("1-중간")}`);
  await shot(page, "8_문항입력");
  await prPhoto(page, 834, "naesin-items");
  await expect.soft(page.locator(".head").getByText("엑셀로 넣기", { exact: true })).toBeVisible();
  await expect.soft(page.locator(".head [title*='모두 바뀝니다']").first()).toBeVisible(); // 단추는 짧게, 있던 문항이 모두 바뀐다는 말은 설명 글에
});
