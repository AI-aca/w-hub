// 관리 › 관리 설정 'AI 기능별 모델'(총괄 결정 12-27): 기능마다 지금 차례 · 이전 사이트 차례가 나란히, 저장 · 다시 열어도 그대로 · 목록에 없는 이름은 묻고 저장 ·
//   이전 사이트 값으로 채우기는 칸만 · 온도 빼기 · 그 차례로 실제 기능(자소서 도움받기와 같은 부르기 길)이 도는지는 서버 시험이 본다. 가짜 AI(tests/local/fake_ai.ts)만 부른다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";

const expect = baseExpect.configure({ timeout: 20_000 }); // 첫 불러오기가 느린 컴퓨터
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png`, fullPage: true });
const db = testDb();
const val = async (k: string) => JSON.stringify((await db`select value from core.settings where key = ${k}`)[0]?.value ?? null);
let ws = "";
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  ws = (await seedBase(request)).me.workspaces[0].id;
  sql(`insert into core.settings (key, value) values ('gemini_key', '"secret-fake-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb);
       insert into core.audit_log (email, action, detail) values ('', 'AI 호출', '{"feat":"score","model":"test-model","ok":true,"moved":false,"limit":0,"busy":0}'),
         ('', 'AI 호출', '{"feat":"score","model":"","ok":false,"moved":false,"limit":2,"busy":0}'), ('', 'AI 호출', '{"feat":"iq","model":"fake-fast","ok":true,"moved":true,"limit":0,"busy":1}')`);
});
test.afterAll(async () => { await db.end(); });
async function open(page: Page, w: number) {
  await page.setViewportSize({ width: w, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${ws}/admin/settings`);
  const card = page.locator('[aria-label="AI 기능별 모델"]').first();
  await expect(card.getByRole("textbox").first()).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  return card;
}
const KEY = "gemini_models_essay_help";
const HELP = "입시 · 함께 자소서 AI 의견 받기 모델 차례";

test("AI 기능별 모델: 나란히 보기 · 저장 · 목록에 없는 이름은 묻기 · 이전 사이트 값 채우기 · 비우기", async ({ page }) => {
  test.setTimeout(180_000);
  const sent: string[] = [];
  page.on("response", async (r) => { if (r.url().includes("/api")) sent.push(await r.text().catch(() => "")); });
  const card = await open(page, 1707);
  await expect(card.getByTestId("ai-common")).toHaveText("test-model");
  await expect(card.getByRole("textbox")).toHaveCount(20);
  await expect(card.getByText("오늘 목록에 없음").first()).toBeVisible();
  await expect(card.getByText("미리 보기 판").first()).toBeVisible();
  await expect(card.getByText("실패 1 · 한도 2")).toBeVisible();
  await expect(card.getByText("붐빔 1 · 다음 모델로 1")).toBeVisible();
  await expect(card.getByRole("button", { name: "저장", exact: true })).toBeDisabled();
  await card.getByRole("heading", { name: "AI 기능별 모델" }).evaluate((h) => h.scrollIntoView({ block: "start" }));
  await expect(card.getByRole("columnheader", { name: /지금 모델/ })).toBeInViewport();
  await shot(page, "ai-models-1707");

  const box = card.getByRole("textbox", { name: HELP });
  await box.fill("fake-fast, fake-lite");
  await card.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByText("AI 모델을 저장했습니다(1개 기능)")).toBeVisible();
  expect(await val(KEY)).toContain("fake-lite");
  await page.reload();
  await expect(box).toHaveValue("fake-fast, fake-lite");
  await box.scrollIntoViewIfNeeded();
  await shot(page, "ai-models-saved-reloaded");

  // 목록에 없는 이름: 묻고, 취소하면 저장하지 않고 고친 글은 남는다
  await box.fill("fake-fast, no-such-model");
  await card.getByRole("button", { name: "저장", exact: true }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toContainText("no-such-model");
  // 뜨는 움직임이 끝나면 창은 불투명하다(뒤 표 글자가 비치지 않음)
  const solid = await dlg.evaluate(async (d) => { await Promise.all(d.getAnimations().map((a) => a.finished)); const c = getComputedStyle(d); return { opacity: c.opacity, bg: c.backgroundColor }; });
  expect(solid.opacity).toBe("1");
  expect(solid.bg).toMatch(/^rgb\(/);
  await shot(page, "ai-models-ask");
  await dlg.getByRole("button", { name: "취소" }).click();
  await expect(box).toHaveValue("fake-fast, no-such-model");
  expect(await val(KEY)).toContain("fake-lite");
  await card.getByRole("button", { name: "저장", exact: true }).click();
  await dlg.getByRole("button", { name: "그대로 저장" }).click();
  await expect(page.getByText("AI 모델을 저장했습니다(1개 기능)").first()).toBeVisible();
  await expect.poll(() => val(KEY)).toContain("no-such-model");

  // 이전 사이트 값으로 채우기는 칸만 바꾼다(되돌리기로 원래대로)
  await card.getByRole("button", { name: "이전 사이트 값으로 채우기" }).click();
  await expect(box).toHaveValue("gemini-3.7-flash, gemini-3.6-flash");
  await expect(card.getByText("개 기능을 고쳤습니다. 저장해야 바뀝니다.")).toBeVisible();
  await shot(page, "ai-models-filled");
  await card.getByRole("heading", { name: "AI 기능별 모델" }).evaluate((h) => h.scrollIntoView({ block: "start" }));
  await shot(page, "ai-models-filled-top");
  await card.getByRole("button", { name: "고친 것 되돌리기" }).click();
  await expect(box).toHaveValue("fake-fast, no-such-model");

  // 비우면 공통 모델 · 온도 빼기
  await box.fill("");
  await card.getByRole("checkbox", { name: "입시 · 함께 자소서 AI 의견 받기 온도 보내지 않기" }).check();
  await card.getByRole("button", { name: "저장", exact: true }).click();
  await expect.poll(() => val(KEY)).toMatch(/"no_temp":true/);
  expect(await val(KEY)).toMatch(/"models":\[\]/);
  expect(sent.join("")).not.toContain("secret-fake-key");
});

test("AI 기능별 모델: 1280 에서도 칸이 잘리지 않음", async ({ page }) => {
  test.setTimeout(120_000);
  const card = await open(page, 1280);
  await shot(page, "ai-models-1280");
  const over = await card.locator(".aim-tbl").evaluate((e) => e.scrollWidth - e.clientWidth);
  expect(over, "표가 카드 밖으로 넘치지 않음").toBeLessThanOrEqual(1);
});
