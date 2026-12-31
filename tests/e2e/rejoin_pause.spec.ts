// 휴회 → 그만둠 → 다시 수강한 학생이 모든 화면에서 수강 중인지 실제로 눌러 본다(틀20). 자료는 모두 가상.
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
const c = (page: Page, action: string, body: J = {}) => call(page.request, S.owner, action, body, S.wsA);
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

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
    await page.screenshot({ path: `test-results/shots/rejoin_pause/${n}_${w}.png` });
  }
};
const dlg = (page: Page) => page.locator("dialog[open]").last();

test("20 휴회 → 그만둠 → 다시 수강: 반편성 · 주간 기록 · 합친 석차 모두 수강 중", async ({ page }) => {
  const N = "가상학생13";
  await open(page, `class/${S.term}/roster`);
  // 휴회 넣기(오늘부터, 복귀 날 없음)
  await page.getByRole("button", { name: `반 옮기기·쉬기: ${N}` }).click();
  await dlg(page).getByRole("tab", { name: /휴회/ }).click();
  await dlg(page).getByLabel("휴회 시작 날").fill(today);
  await dlg(page).getByRole("button", { name: "휴회 넣기" }).click();
  await expect(dlg(page).getByTestId("move-now-status")).toContainText("휴회 중");
  await dlg(page).locator(".df").getByRole("button", { name: "닫기" }).click();
  await page.getByRole("button", { name: `${N} 그만둠` }).click();
  await dlg(page).getByRole("button", { name: "그만둠", exact: true }).click();
  const back = page.getByRole("button", { name: `${N} 다시 수강` }), left = page.getByLabel("그만둔 학생도 보기");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  if (!await left.isChecked()) await left.check();
  await back.click();
  if (await page.locator("dialog[open]").count()) await dlg(page).getByRole("button", { name: "다시 수강" }).click();
  await expect(page.getByRole("button", { name: `${N} 그만둠` })).toBeVisible();
  const row = page.locator("tr", { has: page.getByRole("button", { name: `${N} 그만둠` }) });
  await expect(row.locator("[data-st]")).toHaveText("수강 중");
  await shot(page, "20_1_반편성");
  // 다음 수업 주(5주)의 주간 기록: 칸이 열려 있어야 함
  const w = (await c(page, "classTerm", { term_id: S.term })).weeks.find((x: J) => x.label === "5주" && x.category === "수학");
  await page.goto(`/#/${S.wsA}/class/${S.term}/week/now/${S.c1}/${S.alg}/${w.id}`);
  await page.reload();
  const att = page.getByLabel(`${N} 출결`, { exact: true });
  await expect(att).toBeVisible();
  await shot(page, "20_2_주간기록");
  await expect.soft(att).toBeEnabled();
  await expect.soft(page.locator("main tr", { hasText: N })).not.toContainText("휴회");
  await page.goto(`/#/${S.wsA}/class/${S.term}/rank/${S.c1}`);
  const r2 = page.locator("main tr", { hasText: N });
  await expect(r2).toBeVisible();
  await shot(page, "20_3_합친석차");
  await expect(r2).toContainText("수강 중");
  await expect(r2).not.toContainText("휴회");
});
