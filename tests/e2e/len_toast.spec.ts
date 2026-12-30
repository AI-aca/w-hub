// 글자 수 한도 알림(틀117): 한도를 넘겨 붙여넣으면 빨간 칸과 알림, 한도 안으로 줄이는 순간 그 칸의 알림이 닫힌다. 넘긴 채면 저장해도 알림과 글이 남고, 다른 칸의 알림은 그대로.
//   지원·합격 설정 › 문자 추가 안내(두 작업공간) · 문자 머리말(작업공간 B)로 본다 — 고친 곳은 shared/ui/lenguard.ts 한 곳이라 data-max 칸 모두에 걸린다.
//   자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 len_toast/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = base.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const shot = shooter("len_toast"), long = (n: number) => "가상 안내 글 ".repeat(Math.ceil(n / 8)).slice(0, n - 1) + "끝";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const note = (page: Page) => page.getByRole("textbox", { name: "학생에게 보낼 문자 글" });
const toasts = (page: Page, t: string | RegExp) => page.locator("#toasts .toast.bad:not(.out)").filter({ hasText: t });
/** 사람이 붙여넣는 길 */
async function put(page: Page, c: Locator, v: string): Promise<void> {
  await c.click(); await page.keyboard.press("Control+a"); await page.keyboard.press("Delete"); await page.keyboard.insertText(v);
}

const STU: Record<string, string> = {};
test.beforeAll(async () => {
  test.setTimeout(180_000); resetDb(); sql("update core.workspace_areas set ready = true where area = 'admission'");
  const rq = await rqNew.newContext(), tk = await token(rq, "owner@test.kr", "원장"), cs = (await apiCall(rq, "me", {}, tk, "weiz")).centers as J[];
  for (const ws of ["weiz", "yonsei"]) STU[ws] = (await apiCall(rq, "studentSave", { name: "가상한도", center_id: cs.find((c) => c.workspace_id === ws)!.id, school_name: "가상중" }, tk, ws)).id;
  await rq.dispose();
});

for (const [ws, ko] of [["weiz", "A"], ["yonsei", "B"]] as const) {
  test(`학생에게 보낼 문자 글(작업공간 ${ko}): 넘김 → 넘긴 채 저장하면 알림과 글이 남음 → 줄이면 알림이 닫히고 저장됨`, async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/${ws}/apply/settings`, 60_000);
    await put(page, note(page), long(1040));
    const t = toasts(page, "학생에게 보낼 문자 글: 1,000자까지입니다(지금 1,040자)");
    await expect(t).toHaveCount(1); await expect(note(page)).toHaveAttribute("aria-invalid", "true");
    const save = page.getByLabel("학생에게 보낼 문자 글").getByRole("button", { name: "저장", exact: true });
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
  const head = page.getByLabel("문자 첫 줄", { exact: true }), max = Number(await head.getAttribute("data-max"));
  await put(page, note(page), long(1040)); await put(page, head, long(max + 5));
  const a = toasts(page, "학생에게 보낼 문자 글: 1,000자까지"), b = toasts(page, `문자 첫 줄: ${max.toLocaleString()}자까지`);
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
  const c = page.getByLabel("추가할 선생님 이름"), add = page.getByRole("button", { name: "이름만 넣고 바로 추가" }), t = toasts(page, "추가할 선생님 이름: 40자까지입니다");
  await put(page, c, "가상긴이름".repeat(10)); await add.click();
  await expect(t).toHaveCount(1); await expect(t).toContainText("(지금 50자)");
  await page.keyboard.press("End"); await page.keyboard.insertText("더함"); await add.click();
  await expect(t, "글자 수가 달라져도 하나만").toHaveCount(1); await expect(t).toContainText("(지금 52자)");
  await put(page, c, "가상선생"); await expect(t, "줄이면 닫힘").toHaveCount(0);
});

// 창 안의 칸: 알림은 창 위쪽 오류 줄(.dlg-err)에 나온다. 1초 안에 잇달아 난 글은 한 줄에 하나씩 같이, 더 늦으면 뒤의 것만 보인다
for (const [ws, ko] of [["weiz", "A"], ["yonsei", "B"]] as const) {
  test(`창 안의 칸(학생 정보 고치기, 작업공간 ${ko}): 두 칸을 함께 넘겼다가 하나만 줄이면 그 칸의 알림만 닫힘 · 넘긴 채 다른 칸으로 옮겨도 빨간 칸과 글이 남음`, async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/${ws}/students/${STU[ws]}`, 60_000);
    await page.getByRole("button", { name: "정보 고치기" }).click();
    const d = page.getByRole("dialog", { name: "학생 정보 고치기" }), err = d.locator(".dlg-err"), at = (n: string) => d.locator(`[name="${n}"]`);
    /** 여러 칸을 한순간에 채운다(PC 가 느려도 1초를 넘기지 않게) */
    const fill = (v: Record<string, string>) => d.evaluate((el, o) => { for (const [k, x] of Object.entries(o)) { const c = el.querySelector<HTMLInputElement>(`[name="${k}"]`)!; c.value = x; c.dispatchEvent(new Event("input", { bubbles: true })); } }, v);
    await expect(at("name")).toHaveValue("가상한도");
    // 함께 넘김 → 두 줄 → 이름만 줄임
    await fill({ memo: long(2050), name: long(45) });
    await expect(err).toContainText("메모: 2,000자까지입니다(지금 2,050자)"); await expect(err).toContainText("이름: 40자까지입니다(지금 45자)");
    await shot(page, `6_창_두칸넘김_${ko}`);
    await fill({ name: "가상한도" });
    const now = await err.innerText(); await shot(page, `7_창_이름만줄임_${ko}`);
    expect.soft(now, "줄인 칸의 알림은 닫힘").not.toContain("이름: 40자까지"); expect.soft(now, "아직 넘긴 칸의 알림은 남음").toContain("메모: 2,000자까지");
    await expect(at("name")).not.toHaveAttribute("aria-invalid", "true"); await expect(at("memo")).toHaveAttribute("aria-invalid", "true");
    // 뒤에 난 글이 앞 글을 덮은 뒤 뒤 칸을 줄임 → 아직 넘긴 앞 칸의 까닭이 다시 보임
    await page.waitForTimeout(1_200); await put(page, at("school_name"), long(45));
    await expect(err).toContainText("학교: 40자까지");
    await fill({ school_name: "가상중" });
    const back = await err.innerText(); expect.soft(back).not.toContain("학교: 40자까지"); expect.soft(back, "남은 칸의 까닭이 다시 보임").toContain("메모: 2,000자까지");
    // 넘긴 채 다른 칸으로: 쓴 글과 빨간 칸은 그대로, 돌아와 줄이면 둘 다 풀리고 저장됨
    await put(page, at("student_phone"), "010-0000-2222");
    await expect(at("memo")).toHaveValue(long(2050)); await expect(at("memo")).toHaveAttribute("aria-invalid", "true");
    await put(page, at("memo"), "가상 메모"); await expect.soft(err, "줄이면 닫힘").toBeHidden({ timeout: 1_500 }); await expect(at("memo")).not.toHaveAttribute("aria-invalid", "true");
    await shot(page, `8_창_모두줄임_${ko}`);
    await d.getByRole("button", { name: "저장", exact: true }).click(); await expect(d).toHaveCount(0);
    await expect(toasts(page, "자까지입니다")).toHaveCount(0);
  });
}

test("화면의 칸을 넘긴 채 다른 칸으로 옮겨 써도 알림 · 빨간 칸 · 글이 남고, 돌아와 줄이면 닫힘", async ({ page }) => {
  await openAs(page, "owner@test.kr", "/#/yonsei/apply/settings", 60_000);
  const head = page.getByLabel("문자 첫 줄", { exact: true }), t = toasts(page, "학생에게 보낼 문자 글: 1,000자까지입니다(지금 1,040자)");
  await put(page, note(page), long(1040)); await expect(t).toHaveCount(1);
  await put(page, head, "가상 머리말"); await page.waitForTimeout(3_500); // 보통 알림이 사라지는 시간보다 길게
  await expect(t).toHaveCount(1); await expect(note(page)).toHaveValue(long(1040)); await expect(note(page)).toHaveAttribute("aria-invalid", "true");
  await put(page, note(page), "가상 안내 글"); await expect(t).toHaveCount(0); await expect(note(page)).not.toHaveAttribute("aria-invalid", "true");
});
