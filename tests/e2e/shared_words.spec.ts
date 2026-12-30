// 실전특강 낱말 · 표시 고침: 여러 화면에 함께 나오는 것(총괄 결정 2026-12-29). 자료는 모두 가상.
//   [바뀐 내역]은 어느 화면이든 단추 줄 맨 왼쪽 · 달력의 [+ 일정 추가]는 주 단추 · 바뀐 내역 옆 창의 칸 이름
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
  const s = (await call(request, owner, "reportSets", { term_id: S.term }, S.wsA)).sets[0];
  S.rep = `report/${s.classes[0].id}/${s.no}`; // [바뀐 내역]은 리포트를 연 화면에 있음
});
const go = async (page: Page, path: string) => {
  await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
  await expect(page.locator(".head .title").first()).toBeVisible();
  await expect(page.locator(".main .loading")).toHaveCount(0);
};
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/shared_words/${n}.png` }); };

test("[바뀐 내역]은 단추 줄 맨 왼쪽 · [+ 일정 추가]는 주 단추 · 옆 창의 칸 이름", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  const bad: string[] = [];
  for (const [path, name] of [["week", "주간기록"], ["dash", "평가"], [S.rep, "리포트"], ["detail", "시간표"], ["math", "진도"], ["roster", "반편성"], ["setup", "과정반"]]) {
    await go(page, path);
    const btn = page.locator(".head").getByRole("button", { name: "바뀐 내역", exact: true });
    await expect(btn).toBeVisible();
    await shot(page, `1_${name}`);
    // 같은 줄(높이가 겹침)의 머리 단추 가운데 가장 왼쪽
    if (!(await btn.evaluate((e) => { const r = e.getBoundingClientRect(); return [...e.parentElement!.querySelectorAll("button, a.btn")].every((x) => { const q = x.getBoundingClientRect(); return !q.width || q.bottom <= r.top || q.top >= r.bottom || q.left >= r.left; }); }))) bad.push(name);
  }
  expect(bad, "[바뀐 내역] 왼쪽에 다른 단추가 있는 화면").toEqual([]);
  await page.locator(".head").getByRole("button", { name: "바뀐 내역", exact: true }).click();
  await expect(page.getByRole("table", { name: "바뀐 내역" }).locator("thead th")).toContainText(["시각", "누가", "한 일", "무엇을", "고친 칸", "바꾸기 전 → 바꾼 뒤"]);
  await shot(page, "2_바뀐내역");
  await go(page, "calendar");
  await shot(page, "3_달력");
  await expect(page.getByRole("button", { name: "+ 일정 추가", exact: true })).toHaveClass(/\bpri\b/);
});
