// 글자 수 한도 알림(틀117): 한도를 넘겨 붙여넣으면 빨간 칸과 알림, 한도 안으로 줄이는 순간 그 칸의 알림이 닫힌다. 넘긴 채면 저장해도 알림과 글이 남고, 다른 칸의 알림은 그대로.
//   지원·합격 설정 › 문자 추가 안내(두 작업공간) · 문자 머리말(작업공간 B)로 본다 — 고친 곳은 shared/ui/lenguard.ts 한 곳이라 data-max 칸 모두에 걸린다.
//   자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 len_toast/.
import { execFileSync } from "node:child_process";
import { expect as base, test, type Locator, type Page } from "@playwright/test";
import { openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = base.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const shot = shooter("len_toast"), long = (n: number) => "가상 안내 글 ".repeat(Math.ceil(n / 8)).slice(0, n - 1) + "끝";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const note = (page: Page) => page.getByRole("textbox", { name: "문자 추가 안내" });
const toasts = (page: Page, t: string | RegExp) => page.locator("#toasts .toast.bad:not(.out)").filter({ hasText: t });
/** 사람이 붙여넣는 길 */
async function put(page: Page, c: Locator, v: string): Promise<void> {
  await c.click(); await page.keyboard.press("Control+a"); await page.keyboard.press("Delete"); await page.keyboard.insertText(v);
}

test.beforeAll(() => { test.setTimeout(180_000); resetDb(); sql("update core.workspace_areas set ready = true where area = 'admission'"); });

for (const [ws, ko] of [["weiz", "A"], ["yonsei", "B"]] as const) {
  test(`문자 추가 안내(작업공간 ${ko}): 넘김 → 넘긴 채 저장하면 알림과 글이 남음 → 줄이면 알림이 닫히고 저장됨`, async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/${ws}/apply/settings`, 60_000);
    await put(page, note(page), long(1040));
    const t = toasts(page, "문자 추가 안내: 1,000자까지입니다(지금 1,040자)");
    await expect(t).toHaveCount(1); await expect(note(page)).toHaveAttribute("aria-invalid", "true");
    const save = page.getByLabel("문자 추가 안내").getByRole("button", { name: "저장", exact: true });
    await save.click();
    await expect(page.locator("main [role=alert]").filter({ hasText: /1,?000자까지/ }).first(), "서버가 받지 않음").toBeVisible();
    await expect(t, "넘긴 채면 알림이 남음").toHaveCount(1); await expect(note(page), "쓴 글 그대로").toHaveValue(long(1040));
    await shot(page, `1_넘긴채저장_${ko}`);
    await put(page, note(page), "가상 안내 글"); await page.waitForTimeout(400);
    await shot(page, `2_줄인직후_${ko}`);
    await expect.soft(t, "줄이는 순간 닫힘").toHaveCount(0); await expect(note(page)).not.toHaveAttribute("aria-invalid", "true");
    await save.click(); await expect(page.locator("main [role=status]").filter({ hasText: "저장했습니다." }).first()).toBeVisible();
    await shot(page, `3_저장뒤_${ko}`);
    await expect.soft(toasts(page, "자까지입니다"), "저장한 뒤에도 남지 않음").toHaveCount(0);
  });
}

test("두 칸을 함께 넘겼다가 하나만 줄이면 그 칸의 알림만 닫힘", async ({ page }) => {
  await openAs(page, "owner@test.kr", "/#/yonsei/apply/settings", 60_000);
  const head = page.getByLabel("문자 머리말", { exact: true }), max = Number(await head.getAttribute("data-max"));
  await put(page, note(page), long(1040)); await put(page, head, long(max + 5));
  const a = toasts(page, "문자 추가 안내: 1,000자까지"), b = toasts(page, `문자 머리말: ${max.toLocaleString()}자까지`);
  await expect(a).toHaveCount(1); await expect(b).toHaveCount(1);
  await shot(page, "4_두칸넘김");
  await put(page, head, "가상 머리말");
  await expect(b, "줄인 칸의 알림은 닫힘").toHaveCount(0); await expect(a, "다른 칸의 알림은 그대로").toHaveCount(1);
  await expect(note(page)).toHaveAttribute("aria-invalid", "true");
  await shot(page, "5_하나만줄임");
  await put(page, note(page), "가상 안내 글"); await expect(a).toHaveCount(0);
});

test("넘긴 채 누르고, 더 치고 또 눌러도 그 칸의 알림은 하나 · 줄이면 닫힘(선생님 이름만으로 추가)", async ({ page }) => {
  await openAs(page, "owner@test.kr", "/#/weiz/admin/org", 60_000);
  const c = page.getByLabel("추가할 선생님 이름"), add = page.getByRole("button", { name: "이름만으로 바로 추가" }), t = toasts(page, "추가할 선생님 이름: 40자까지입니다");
  await put(page, c, "가상긴이름".repeat(10)); await add.click();
  await expect(t).toHaveCount(1); await expect(t).toContainText("(지금 50자)");
  await page.keyboard.press("End"); await page.keyboard.insertText("더함"); await add.click();
  await expect(t, "글자 수가 달라져도 하나만").toHaveCount(1); await expect(t).toContainText("(지금 52자)");
  await put(page, c, "가상선생"); await expect(t, "줄이면 닫힘").toHaveCount(0);
});
