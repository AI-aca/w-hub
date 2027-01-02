// 관리 › 관리 설정 › AI 기능별 모델: 다른 메뉴에 다녀오면 그사이 다른 원장이 바꾼 모델이 보이는가(걷기 01-02). 새로 고치지 않아도 들어올 때마다 새로 받는다. 자료는 모두 가상.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { OWNER, seedBase, sql } from "./click_audit_seed";
import { shooter } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { holdAnswers } from "./slow_kit";
import { API } from "./urls";

const expect = baseExpect.configure({ timeout: 20_000 }), shot = shooter("ai_models_fresh");
let ws = "";
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  ws = (await seedBase(request)).me.workspaces[0].id;
  sql(`insert into core.settings (key, value) values ('gemini_key', '"secret-fake-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
});
const go = (p: Page, sub: string) => p.evaluate((u) => { location.hash = u; }, `#/${ws}/admin/${sub}`);
async function open(page: Page) {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${ws}/admin/settings`);
  const card = page.locator('[aria-label="AI 기능별 모델"]').first();
  const box = card.getByRole("textbox", { name: / 모델 차례$/ }).first();
  await expect(box).toBeVisible();
  return { card, box, save: card.locator(".aim-act .btn.pri") };
}
const away = async (p: Page) => { await go(p, "users"); await expect(p.locator("main h1")).toHaveText("계정·권한"); };

test("다른 메뉴에 다녀오면 그사이 다른 원장이 바꾼 모델이 보임 · 받는 동안 앞 표 그대로 · 못 받으면 앞 표를 두고 알림", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const p2 = await (await browser.newContext()).newPage();
  const a = await open(page), b = await open(p2);
  const change = async (v: string) => { await b.box.fill(v); await b.save.click(); await expect(b.save).toBeDisabled(); await expect(b.save).toHaveText("저장"); await expect(b.box).toHaveValue(v); };

  await away(page);
  await change("fake-lite");
  const h = await holdAnswers(page, ["aiModels"]);
  await go(page, "settings");
  await h.wait(1);
  await expect(a.box, "받는 동안 앞 표").toBeVisible();
  await expect(a.box, "곧 바뀔 칸에 치지 않게 잠금").toBeDisabled();
  await expect(a.save, "저장하는 중이라고 하지 않음").toHaveText("저장");
  await h.free();
  await expect(a.box).toHaveValue("fake-lite");
  await expect(a.box).toBeEnabled();
  await a.box.scrollIntoViewIfNeeded();
  await shot(page, "다시들어옴_1707");
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, "다시들어옴_1280");
  await page.setViewportSize({ width: 1707, height: 897 });

  // 새로 받지 못하면: 앞 표를 두고 알리고, 다음에 들어올 때 다시 받는다
  await away(page);
  await change("fake-fast");
  let cut = 0;
  await page.route(`${API}**`, (r) => { const d = r.request().postDataJSON?.() as { action?: string } | null; if (d?.action !== "aiModels") return r.fallback(); cut++; return r.fulfill({ status: 400, json: { error: "가상 실패", code: "bad" } }); });
  await go(page, "settings");
  await expect(page.locator("#toasts")).toContainText("가상 실패");
  expect(cut).toBe(1);
  await expect(a.box, "앞 표 그대로").toHaveValue("fake-lite");
  await page.unroute(`${API}**`);
  await away(page);
  await go(page, "settings");
  await expect(a.box).toHaveValue("fake-fast");

  // 들어온 뒤에는 그대로 머무는 동안 다시 받지 않는다(치던 것을 덮지 않음)
  await expect(a.box).toBeEnabled();
  await a.box.fill("fake-fast, fake-lite");
  await page.waitForTimeout(800);
  await expect(a.box).toHaveValue("fake-fast, fake-lite");
  // 쓰던 글이 있는 채 나가려다 머무르면 그대로(새로 받지 않음)
  await go(page, "users");
  const ask = page.locator("dialog[open]").last();
  await expect(ask).toContainText("저장하지 않은 AI 모델이 있습니다");
  await ask.getByRole("button", { name: "머무르기", exact: true }).click();
  await page.waitForTimeout(800);
  await expect(a.box).toHaveValue("fake-fast, fake-lite");
  await a.save.click();
  await expect(page.locator("#toasts")).toContainText("AI 모델을 저장했습니다(1개 기능)");
  await p2.context().close();
});

test("머리를 눌러 줄 차례가 바뀌어도 쓰던 칸은 그 기능의 칸 그대로(줄 열쇠): 치던 글 · 커서가 다른 기능으로 옮겨 가지 않음", async ({ page }) => {
  const { card, box } = await open(page), name = (await box.getAttribute("aria-label"))!, head = card.locator("thead th").filter({ hasText: /^기능/ });
  await box.fill("fake-typed");
  await box.evaluate((el) => { (window as unknown as { was: Element }).was = el; });
  const names = () => card.getByRole("textbox", { name: / 모델 차례$/ }).evaluateAll((L) => L.map((x) => x.getAttribute("aria-label")));
  const first = await names(), now = () => page.evaluate(() => { const el = (window as unknown as { was: HTMLInputElement }).was; return { name: el.getAttribute("aria-label"), value: el.value, on: el.isConnected }; });
  for (let i = 0; i < 2; i++) { // 오름 · 내림 차례
    await head.click();
    await expect.poll(async () => (await names()).indexOf(name), "줄이 옮겨 감").not.toBe(first.indexOf(name));
    expect(await now()).toEqual({ name, value: "fake-typed", on: true });
  }
  await card.getByRole("button", { name: "고친 것 되돌리기" }).click();
});
