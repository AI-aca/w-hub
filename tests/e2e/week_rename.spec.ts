// 진도 · 날짜별 수업에서 주차 이름을 고쳐도 점수와 진도 글이 그 주에 붙어 있는지 실제로 눌러 본다(틀21 · 22). 자료는 모두 가상.
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb, showPast } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
const c = (page: Page, action: string, body: J = {}) => call(page.request, S.owner, action, body, S.wsA);

test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const q = (action: string, body: J = {}) => call(request, owner, action, body, S.wsA);
  const m = await q("classMeta");
  S.course = m.courses[0].id;
  S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.past = m.terms.find((t: J) => t.name === "가상 지난 학기2");
  [S.c1, S.c2] = m.classes.map((k: J) => k.id); S.alg = m.subjects.find((x: J) => x.name === "대수").id;
});

async function open(page: Page, path: string, email = OWNER.email): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/${S.wsA}/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible();
}
const shot = async (page: Page, n: string) => {
  for (const w of [1280, 1707]) {
    await page.setViewportSize({ width: w, height: 897 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/shots/week_rename/${n}_${w}.png` });
  }
};
const dlg = (page: Page) => page.locator("dialog[open]").last();

test("21 진도에서 주차 이름을 고침: 그 주 회차가 따라가 주간 기록에 점수가 그대로 보임", async ({ page }) => {
  await open(page, `class/${S.term}/math`);
  await page.getByRole("button", { name: "2주 이름 바꾸기 · 삭제", exact: true }).click();
  await dlg(page).getByLabel("주차 이름").fill("2주 보강");
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("button", { name: "2주 보강 이름 바꾸기 · 삭제", exact: true })).toBeVisible();
  const w = (await c(page, "classTerm", { term_id: S.term })).weeks.find((x: J) => x.label === "2주 보강" && x.category === "수학");
  await page.goto(`/#/${S.wsA}/class/${S.term}/week/now/${S.c1}/${S.alg}/${w.id}`);
  await page.reload();
  await expect(page.locator(".head .cond").getByLabel("주", { exact: true })).toContainText("2주 보강");
  await page.waitForTimeout(1500);
  await shot(page, "21_주간기록");
  await expect(page.getByLabel("가상학생11 출결", { exact: true })).toBeVisible();
  await expect(page.getByTestId("no-week")).toHaveCount(0);
  await expect(page.locator("main").getByText("90", { exact: true }).or(page.locator('main input:visible').filter({ hasNot: page.locator("zz") }).first())).toBeVisible();
  const t = await c(page, "classTerm", { term_id: S.term });
  expect(t.sessions.filter((x: J) => x.week_label === "2주")).toHaveLength(0);
  expect(t.sessions.filter((x: J) => x.week_label === "2주 보강")).toHaveLength(2);
});

test("22 날짜별 수업에서 주차 이름을 고침(같이 바꾸기): 빈 주차가 안 생기고 진도 글이 그대로 붙어 있음", async ({ page }) => {
  const t0 = await c(page, "classTerm", { term_id: S.term });
  const w3 = t0.weeks.find((x: J) => x.label === "3주" && x.category === "수학"), s3 = t0.sessions.filter((x: J) => x.week_label === "3주")[0];
  await c(page, "planSave", { term_id: S.term, week_id: w3.id, class_id: S.c1, subject_id: S.alg, text: "가상 진도 글", from: "" });
  await open(page, `class/${S.term}/detail`);
  await showPast(page);
  await page.getByRole("button", { name: new RegExp(`^${s3.on_date} .*날짜·시간 고치기$`) }).click();
  await dlg(page).getByLabel("주차").fill("3주 특별");
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  await page.getByRole("button", { name: "1개도 같이 바꾸기" }).click();
  await expect(page.locator(".toast").last()).toContainText("저장했습니다");
  await page.goto(`/#/${S.wsA}/class/${S.term}/math`);
  await page.reload();
  await expect(page.getByRole("button", { name: "3주 특별 이름 바꾸기 · 삭제", exact: true })).toBeVisible();
  await shot(page, "22_진도");
  await expect(page.getByRole("button", { name: "3주 이름 바꾸기 · 삭제", exact: true })).toHaveCount(0);
  await expect(page.locator("tr", { has: page.getByRole("button", { name: "3주 특별 이름 바꾸기 · 삭제", exact: true }) }).getByLabel(/가1반/).first()).toHaveValue("가상 진도 글");
  await page.goto(`/#/${S.wsA}/class/${S.term}/week`);
  const opts = page.locator(".head .cond").getByLabel("주", { exact: true }).locator("option");
  await expect(opts.filter({ hasText: "3주" }).first()).toBeAttached();
  await shot(page, "22_주간기록");
  await expect(opts.filter({ hasText: "3주" })).toHaveCount(1);
  // 이름을 되돌려도 빈 주차가 안 남고 진도 글이 그대로
  await page.goto(`/#/${S.wsA}/class/${S.term}/detail`);
  await showPast(page);
  await page.getByRole("button", { name: new RegExp(`^${s3.on_date} .*날짜·시간 고치기$`) }).click();
  await dlg(page).getByLabel("주차").fill("3주");
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  await page.getByRole("button", { name: "1개도 같이 바꾸기" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.goto(`/#/${S.wsA}/class/${S.term}/math`);
  await page.reload();
  await expect(page.getByRole("button", { name: "3주 이름 바꾸기 · 삭제", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "3주 특별 이름 바꾸기 · 삭제", exact: true })).toHaveCount(0);
  await expect(page.locator("tr", { has: page.getByRole("button", { name: "3주 이름 바꾸기 · 삭제", exact: true }) }).getByLabel(/가1반/).first()).toHaveValue("가상 진도 글");
  await shot(page, "22_되돌린뒤_진도");
  const left = (await c(page, "classTerm", { term_id: S.term })).weeks.filter((x: J) => x.label.startsWith("3주")).map((x: J) => [x.label, x.category]).sort();
  expect(left).toEqual([["3주", "수학"]]);
});
