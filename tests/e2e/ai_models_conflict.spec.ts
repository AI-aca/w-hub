// 관리 › 설정 › AI 기능별 모델: 두 창에서 함께 고칠 때(틀72). 먼저 저장한 창이 있어도 내가 친 칸은 남고, 겹친 기능만 줄에 알려 고르게 한다. 자료는 모두 가상.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { asksBeforeLeave, leavesQuietly } from "./leave_kit";
import { testDb } from "./test_db";

const expect = baseExpect.configure({ timeout: 20_000 });
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/ai_models_conflict/${name}.png` });
const db = testDb();
const saved = async () => Object.fromEntries((await db`select key, value from core.settings where key like 'gemini_models_%'`).map((r) => [r.key.replace("gemini_models_", ""), JSON.stringify(r.value)]));
let ws = "";
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  ws = (await seedBase(request)).me.workspaces[0].id;
  sql(`insert into core.settings (key, value) values ('gemini_key', '"secret-fake-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
});
test.afterAll(() => db.end());

/** 겹침을 알리는 것은 알림 하나뿐 — 실패 띠는 0.3초 뒤에 나므로 그 뒤에 본다 */
async function oneAlert(page: Page) {
  await page.waitForTimeout(900);
  await expect.soft(page.locator("#net"), "화면 위 띠에 옛 서버 글이 없음").not.toContainText("다시 불러온 뒤 고쳐 주세요", { timeout: 1000 });
  await expect.soft(page.locator("#toasts .toast.bad:not(.out)"), "빨간 알림은 하나").toHaveCount(1, { timeout: 1000 });
}
/** 다시 저장이 되면 앞의 빨간 알림은 남지 않는다 */
const noAlert = (page: Page) => expect.soft(page.locator("#toasts .toast.bad:not(.out)"), "다시 저장된 뒤 빨간 알림이 없음").toHaveCount(0, { timeout: 2000 });

async function open(page: Page) {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${ws}/admin/settings`);
  const card = page.locator('[aria-label="AI 기능별 모델"]').first(), box = card.getByRole("textbox", { name: / 모델 차례$/ });
  await expect(box.first()).toBeVisible();
  return { card, box: (i: number) => box.nth(i), pdf: card.getByRole("textbox", { name: /생기부 PDF 글자 바꾸기 모델 차례/ }).first(), save: card.getByRole("button", { name: "저장", exact: true }) };
}

test("둘째 창이 먼저 저장: 첫째가 친 세 칸은 남고 겹친 기능만 알림 · [그 값 쓰기] · 다시 저장하면 안 겹친 것까지 저장", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const p2 = await (await browser.newContext()).newPage();
  const a = await open(page), b = await open(p2);
  await b.pdf.fill("fake-lite");
  await b.save.click();
  await expect(p2.locator("#toasts")).toContainText("AI 모델을 저장했습니다(1개 기능)");
  // 겹친 것 하나 · 안 겹친 것 둘
  await a.box(1).fill("fake-fast");
  await a.box(2).fill("fake-fast, fake-lite");
  await a.pdf.fill("fake-fast");
  const typed = async () => [await a.box(1).inputValue(), await a.box(2).inputValue(), await a.pdf.inputValue()];
  expect(await typed(), "세 칸은 서로 다른 기능").toEqual(["fake-fast", "fake-fast, fake-lite", "fake-fast"]);
  await a.pdf.scrollIntoViewIfNeeded();
  await shot(page, "72_1_저장_앞");
  const before = await saved();
  await a.save.click();
  await expect(page.locator("#toasts")).toContainText("그사이 다른 창에서");
  await expect(a.save).toHaveText("저장");
  await oneAlert(page);
  await a.pdf.scrollIntoViewIfNeeded();
  await shot(page, "72_2_겹침_알림");
  await page.setViewportSize({ width: 1280, height: 897 });
  await a.pdf.scrollIntoViewIfNeeded();
  await shot(page, "72_2_겹침_알림_1280");
  expect.soft(await a.card.locator(".aim-tbl").evaluate((e) => e.scrollWidth - e.clientWidth), "1280 에서도 표가 카드 밖으로 넘치지 않음").toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1707, height: 897 });
  expect(await typed(), "친 값은 그대로").toEqual(["fake-fast", "fake-fast, fake-lite", "fake-fast"]);
  expect(await saved(), "아직 아무것도 저장하지 않음").toEqual(before);
  const hit = a.card.locator(".aim-hit");
  await expect(hit).toHaveCount(1);
  await expect(hit).toContainText("그사이 바뀐 값: fake-lite");
  // 그 값 쓰기 → 겹친 칸만 저쪽 값, 나머지 둘은 남아 저장됨
  await hit.getByRole("button", { name: "그 값 쓰기" }).click();
  await expect(a.pdf).toHaveValue("fake-lite");
  await expect(hit).toHaveCount(0);
  await a.save.click();
  await expect(page.locator("#toasts")).toContainText("AI 모델을 저장했습니다(2개 기능)");
  await noAlert(page);
  await a.pdf.scrollIntoViewIfNeeded();
  await shot(page, "72_3_다시_저장한_뒤");
  await page.setViewportSize({ width: 1280, height: 897 });
  await a.pdf.scrollIntoViewIfNeeded();
  await shot(page, "72_3_다시_저장한_뒤_1280");
  await page.setViewportSize({ width: 1707, height: 897 });
  // 이번에는 내 값으로: 둘째가 또 저장 → 첫째가 알림을 보고 그대로 다시 저장
  await b.pdf.fill("fake-lite, fake-fast");
  await b.save.click();
  await expect(p2.locator("#toasts")).toContainText("AI 모델을 저장했습니다(1개 기능)");
  await expect(b.save).toBeDisabled();
  await a.pdf.fill("fake-fast");
  await a.save.click();
  await expect(hit).toContainText("그사이 바뀐 값: fake-lite → fake-fast");
  await oneAlert(page);
  await a.save.click();
  await expect(hit).toHaveCount(0);
  await expect(a.save).toBeDisabled();
  await expect(a.pdf).toHaveValue("fake-fast");
  await noAlert(page);
  expect((await saved()).pdf).toContain("fake-fast");
  expect((await saved()).pdf).not.toContain("fake-lite");
  await p2.context().close();
});

test("서로 다른 칸을 고침: 둘째 창이 온도만 바꿔도 첫째가 친 모델은 남고, 다시 저장해도 둘째의 온도는 그대로", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const p2 = await (await browser.newContext()).newPage();
  const a = await open(page), b = await open(p2);
  const temp = (c: typeof a) => c.card.getByRole("checkbox", { name: /면접 예상질문 온도 보내지 않기/ }), iq = a.card.getByRole("textbox", { name: /면접 예상질문 모델 차례/ });
  await iq.fill("fake-lite, fake-fast");
  await temp(b).check();
  await b.save.click();
  await expect(p2.locator("#toasts")).toContainText("AI 모델을 저장했습니다(1개 기능)");
  await p2.context().close();
  await a.save.click();
  await expect(page.locator("#toasts")).toContainText("그사이 다른 창에서");
  await expect(iq, "친 모델은 그대로").toHaveValue("fake-lite, fake-fast");
  await expect(temp(a), "안 건드린 온도는 둘째 창 값").toBeChecked();
  await expect(a.card.locator(".aim-hit"), "같은 칸이 아니라 고를 것이 없음").toHaveCount(0);
  await oneAlert(page);
  for (const w of [1280, 1707]) {
    await page.setViewportSize({ width: w, height: 897 });
    expect(await a.card.locator(".aim-tbl").evaluate((e) => e.scrollWidth - e.clientWidth), "표가 카드 밖으로 넘치지 않음").toBeLessThanOrEqual(1);
    await iq.scrollIntoViewIfNeeded();
    await shot(page, `72_4_온도만_겹침_${w}`);
  }
  await a.save.click();
  await expect(page.locator("#toasts")).toContainText("AI 모델을 저장했습니다(1개 기능)");
  await noAlert(page);
  await expect.poll(async () => JSON.parse((await saved()).iq)).toEqual({ models: ["fake-lite", "fake-fast"], no_temp: true });
});

test("고친 모델을 두고 옮김 · 로그아웃 · 새로 고침은 먼저 물음 · 저장한 뒤에는 묻지 않음", async ({ page }) => {
  test.setTimeout(120_000);
  const a = await open(page);
  await a.box(3).fill("fake-fast, fake-lite");
  await asksBeforeLeave(page, { msg: "저장하지 않은 AI 모델이 있습니다.", away: `#/${ws}/home`, kept: () => expect(a.box(3)).toHaveValue("fake-fast, fake-lite") });
  await a.save.click();
  await expect(page.locator("#toasts")).toContainText("AI 모델을 저장했습니다(1개 기능)");
  await expect(a.save).toHaveText("저장");
  await leavesQuietly(page, `#/${ws}/home`);
});
