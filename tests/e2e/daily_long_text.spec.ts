// 일일보고 설정 · AI 지시문 창의 긴 글: 한도를 넘긴 글을 칸이 말없이 자르지 않는다(긴 글 칸 훑기 둘째 — 틀104 · 틀105).
//   기준값 까닭(표 · 넣기 창 200자) · 비용 구분(있는 줄 · 새 줄 20자) · 유형 안내 글(1,000자) · 지시문 고친 까닭(200자)
//   — 넘치면 다 남고 알림, 칸을 떠나거나 다른 화면에 다녀와도 남고 머리가 '저장 안 됨'(누르면 그 칸), 서버에는 앞 글 그대로, 줄이면 저장.
//   글은 사람이 붙여넣는 길(insertText)로. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 daily_long/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs as open, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", WS = "yonsei", S: J = {}, SET = `/#/${WS}/daily/settings`;
const db = testDb(), shot = shooter("daily_long");
test.afterAll(() => db.end());
const long = (n: number) => `${"가상긴글".repeat(n / 4 + 1).slice(0, n - 2)}끝!`;
const openAs = (page: Page, path: string) => open(page, OWNER, path, 45_000);
const state = (page: Page) => page.locator(".head .savest");
async function put(p: Page, c: Locator, v: string): Promise<void> {
  await c.click(); await p.keyboard.press("Control+a"); await p.keyboard.press("Delete"); await p.keyboard.insertText(v);
}
/** 넘치게 붙여넣기 → 다 남고 몇 자까지인지 */
async function over(p: Page, c: Locator, max: number, name: string): Promise<void> {
  await put(p, c, long(max + 5));
  await shot(p, name);
  expect.soft((await c.inputValue()).length, `${name}: 붙여넣은 글이 다 남음`).toBe(max + 5);
  await expect.soft(p.locator("#toasts, dialog[open] .dlg-err").filter({ hasText: `${max.toLocaleString()}자까지입니다(지금 ${(max + 5).toLocaleString()}자)` }).first(), `${name}: 알림`).toBeVisible({ timeout: 5_000 });
}
/** 칸 바로 아래 까닭 글(실전특강 · 학생 여러 명과 같은 모양): 표의 칸은 그 줄 바로 밑 줄, 그 밖은 칸 곁 */
const whyOf = (c: Locator) => c.locator("xpath=self::*[ancestor::td]/ancestor::tr[1]/following-sibling::tr[1] | self::*[not(ancestor::td)]/..").getByTestId("kept-why");
/** 옆 칸에 겹치지 않고 칸 아래에 있는지 */
async function below(c: Locator, why: Locator, name: string): Promise<void> {
  if (!await why.count()) return; // 없으면 앞 확인이 이미 짐
  const a = (await c.boundingBox())!, b = (await why.boundingBox())!;
  expect.soft(b.y, `${name}: 까닭이 칸보다 아래`).toBeGreaterThanOrEqual(a.y + a.height - 1);
}
const settings = (): Promise<J> => apiCall(S.rq, "dailySettingsGet", {}, S.T, WS);

test.beforeAll(async () => {
  test.setTimeout(120_000);
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area in ('daily', 'scores_diag')"], { stdio: "inherit" });
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  await apiCall(S.rq, "dailyBaselineSave", { day: "2026-02-27", regular: 100, special: 10, separate: 5, memo: "처음 까닭" }, S.T, WS);
});
test.afterAll(() => S.rq?.dispose());

/** 표의 칸 하나: 넘치게 → 칸을 떠나도 · 다른 화면에 다녀와도 남음 → '저장 안 됨'을 누르면 그 칸 → 줄이면 저장 */
async function cell(page: Page, c: Locator, max: number, name: string, now: () => Promise<string>, was: string, less: string): Promise<void> {
  await over(page, c, max, name);
  await c.blur();
  await expect.soft(state(page), `${name}: 머리에 저장 안 됨`).toContainText("저장 안 됨", { timeout: 5_000 });
  expect.soft((await c.inputValue()).length, `${name}: 칸을 떠나도 남음`).toBe(max + 5);
  const why = whyOf(c);
  await expect.soft(why, `${name}: 칸 아래 까닭`).toHaveText(`저장 안 됨 · ${max.toLocaleString()}자까지입니다(지금 ${(max + 5).toLocaleString()}자). 쓴 글은 칸에 그대로 있습니다.`, { timeout: 5_000 });
  await below(c, why, name);
  await shot(page, `${name}_떠난뒤`);
  expect.soft(await now(), `${name}: 잘린 글이 저장되지 않음`).toBe(was);
  await page.locator(".side").getByRole("link", { name: "월별 보고" }).click();
  await expect(page.locator("h1.title")).toHaveText("월별 보고");
  await page.locator(".side").getByRole("link", { name: "일일보고 설정" }).click();
  await expect(c).toBeVisible();
  expect.soft((await c.inputValue()).length, `${name}: 다른 화면에 다녀와도 남음`).toBe(max + 5);
  await expect.soft(c, `${name}: 다녀와도 빨간 칸`).toHaveAttribute("aria-invalid", "true", { timeout: 3_000 });
  if (await state(page).filter({ hasText: "저장 안 됨" }).count()) { await state(page).click(); await expect(c, "누르면 그 칸으로").toBeFocused(); }
  await put(page, c, less); await c.blur();
  await expect.poll(now, `${name}: 줄이면 저장`).toBe(less);
  await expect(why, `${name}: 줄이면 까닭 글도 없어짐`).toHaveCount(0);
  await expect(state(page)).toHaveText("저장됨");
}

test("틀104 기준값 까닭 200자(표)", async ({ page }) => {
  await openAs(page, SET);
  await cell(page, page.getByLabel(/기준값 까닭$/), 200, "1_기준값까닭", async () => (await settings()).baselines[0].memo, "처음 까닭", long(200));
});

test("틀104 비용 구분 20자 · 유형 안내 글 1,000자", async ({ page }) => {
  await openAs(page, SET);
  const first = (await settings()).settings.expense_methods[0];
  await cell(page, page.getByLabel("비용 구분 1", { exact: true }), 20, "2_비용구분", async () => (await settings()).settings.expense_methods[0], first, long(20));
  await cell(page, page.getByLabel("유형 안내 글"), 1000, "3_유형안내", async () => (await settings()).settings.type_help, "", long(1000));
});

test("틀104 새 비용 구분: 넘치면 새 줄에 글이 남고(다른 화면에 다녀와도), 줄이면 들어감", async ({ page }) => {
  await openAs(page, SET);
  const list = async () => (await settings()).settings.expense_methods as string[], was = await list();
  await page.getByRole("button", { name: "+ 구분 추가" }).click();
  const c = page.getByLabel("새 비용 구분");
  await over(page, c, 20, "4_새비용구분");
  await c.blur();
  await expect.soft(state(page)).toContainText("저장 안 됨", { timeout: 5_000 });
  expect.soft(await list(), "잘린 이름으로 들어가지 않음").toEqual(was);
  await expect.soft(whyOf(c), "칸 아래 까닭").toContainText("20자까지입니다(지금 25자)", { timeout: 5_000 });
  await below(c, whyOf(c), "새 비용 구분"); await shot(page, "4_새비용구분_떠난뒤");
  await page.locator(".side").getByRole("link", { name: "월별 보고" }).click();
  await page.locator(".side").getByRole("link", { name: "일일보고 설정" }).click();
  await expect(c).toHaveValue(long(25));
  await put(page, c, "가상 새 구분"); await c.blur();
  await expect.poll(list).toEqual([...was, "가상 새 구분"]);
  await expect(c).toHaveCount(0);
  await expect(state(page)).toHaveText("저장됨");
});

test("틀104 학생수 보정 넣기 창의 까닭 200자: 거절돼도 창과 글이 남음", async ({ page }) => {
  await openAs(page, SET);
  await page.getByRole("button", { name: "+ 학생수 보정" }).click();
  const d = page.getByRole("dialog", { name: "학생수 보정 넣기" }), c = d.getByLabel("까닭(고른 것)"), go = d.getByRole("button", { name: "넣기" });
  await d.getByLabel("학생수 보정 날짜(그 날 끝)", { exact: true }).fill("2026-03-09");
  await expect(d.getByTestId("daily-base-now")).toContainText("지금 센 이 날 끝 학생수");
  await put(page, c, long(205)); expect((await c.inputValue()).length, "붙여넣은 글이 다 남음").toBe(205);
  await expect.soft(d.getByTestId("kept-why"), "칸 아래 까닭").toContainText("까닭은 200자까지입니다(지금 205자)", { timeout: 5_000 });
  const band = d.locator(".dlg-err");
  await go.click(); await expect(c, "그 칸으로").toBeFocused();
  await expect.soft(band, "까닭만 넘겼으면 칸 아래 글만(위 띠에 같은 말을 또 하지 않음)").toBeHidden(); await expect.soft(page.locator("#toasts .toast.bad:not(.out)")).toHaveCount(0);
  await shot(page, "5_보정창까닭");
  const reg = d.getByLabel("정규 학생수"), was = await reg.inputValue();
  await reg.fill(""); await go.click();
  await expect.soft(band, "칸이 여럿 틀리면 띠").toHaveText("넣지 않았습니다. 고칠 칸이 여럿입니다: 학생수 · 까닭", { timeout: 5_000 }); await shot(page, "5_보정창_여럿");
  await reg.fill(was);
  const n = async () => (await settings()).baselines.length;
  expect.soft(await n(), "잘린 까닭으로 들어가지 않음").toBe(1);
  if (await d.count()) { await expect(c).toHaveValue(long(205)); await put(page, c, "줄인 까닭"); await expect(d.getByTestId("kept-why")).toHaveCount(0); await go.click(); await expect(d).toHaveCount(0); expect((await settings()).baselines.at(-1).memo).toBe("줄인 까닭"); }
});

test("틀105 AI 지시문의 고친 까닭 200자: 넘치면 남고 서버가 거절, 줄이면 저장", async ({ page }) => {
  await openAs(page, `/#/${WS}/diag/settings?t=ai`);
  await page.getByRole("button", { name: "공통 지침 고치기" }).click();
  const d = page.getByRole("dialog", { name: "AI 지시문 · 공통 지침" }), c = d.getByLabel("고친 까닭(선택)"), save = d.getByTestId("ai-prompt-save");
  await put(page, d.getByTestId("ai-prompt-text"), "가상 지침 글");
  await over(page, c, 200, "6_지시문까닭");
  await save.click();
  await expect.soft(d.getByText(/고친 까닭은 200자까지/).first(), "서버도 거절").toBeVisible({ timeout: 5_000 });
  const notes = async () => (await db`select note from ai.prompts where workspace_id = ${WS} and area = 'diag' and key = 'common'`).map((r) => r.note);
  if (await d.count()) { expect(await notes()).toEqual([]); await expect(c).toHaveValue(long(205)); await put(page, c, long(200)); await save.click(); await expect(d).toHaveCount(0); }
  expect(await notes()).toEqual([long(200)]);
});
