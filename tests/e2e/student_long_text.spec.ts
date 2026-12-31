// 학생 영역의 긴 글: 한도를 넘긴 글이 칸이나 서버에서 말없이 잘리지 않는다(긴 글 칸 훑기 둘째).
//   학생 정보 고치기 창(이름 40 · 학교 40 · 연락처 30 · 메모 2,000) · 한 명 등록 · 여러 명 등록(엑셀 붙여넣기). 넘치면 칸에 다 남고 몇 자까지인지 알리고, 줄이면 저장 · 새로 고쳐도 그대로.
//   글은 사람이 붙여넣는 길(insertText)로 넣는다 — fill 로는 칸의 길이 제한이 하는 일을 못 볼 수 있다. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 student_long/.
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {};
const shot = shooter("student_long");
const long = (n: number) => `${"가상긴글".repeat(n / 4 + 1).slice(0, n - 2)}끝!`;
const get = async (p: Page, ws = "weiz") => (await apiCall(p.request, "studentGet", { id: S[ws] }, S.T, ws)).student as J;
/** 칸을 비우고 한 번에 붙여넣기 */
async function put(p: Page, c: Locator, v: string): Promise<void> {
  await c.click(); await p.keyboard.press("Control+a"); await p.keyboard.press("Delete"); await p.keyboard.insertText(v);
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  const rq = await rqNew.newContext();
  S.T = await token(rq, OWNER, "원장");
  const cs = (await apiCall(rq, "me", {}, S.T, "weiz")).centers as J[];
  for (const ws of ["weiz", "yonsei"]) {
    const c = cs.find((x) => x.workspace_id === ws)!; S[`c_${ws}`] = c;
    S[ws] = (await apiCall(rq, "studentSave", { name: "가상긴이", center_id: c.id, school_name: "가상중", memo: "처음 메모", student_phone: "010-0000-1111" }, S.T, ws)).id;
  }
  await rq.dispose();
});

for (const ws of ["weiz", "yonsei"]) test(`학생 정보 고치기(작업공간 ${ws === "weiz" ? "A" : "B"}): 메모 · 학교 · 연락처 · 이름을 한도보다 길게 붙여넣으면 다 남고 알림 → 줄이면 저장`, async ({ page }) => {
  const nm = ws === "weiz" ? "A" : "B";
  await openAs(page, OWNER, `/#/${ws}/students/${S[ws]}`, 60_000);
  await page.getByRole("button", { name: "정보 고치기" }).click();
  const d = page.getByRole("dialog", { name: "학생 정보 고치기" }), save = d.getByRole("button", { name: "저장", exact: true });
  for (const [name, max, ko] of [["memo", 2000, "메모"], ["school_name", 40, "학교"], ["parent_phone", 30, "학부모 연락처"], ["name", 40, "이름"]] as const) {
    const c = d.locator(`[name="${name}"]`), was = await c.inputValue();
    await put(page, c, long(max + 50));
    await shot(page, `정보_${ko}_${nm}`);
    expect.soft((await c.inputValue()).length, `${ko}: 붙여넣은 글이 칸에 다 남음`).toBe(max + 50);
    await expect.soft(d.locator(".dlg-err"), `${ko}: 몇 자까지인지`).toContainText(`${ko}: ${max.toLocaleString()}자까지입니다(지금 ${(max + 50).toLocaleString()}자)`, { timeout: 5_000 });
    await expect.soft(c).toHaveAttribute("aria-invalid", "true", { timeout: 5_000 });
    if ((await c.inputValue()).length > max) {
      const sent = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"studentSave"')); // 서버까지 가서 거절된다
      await save.click(); expect((await sent).status()).toBe(400); await expect(d.locator(".dlg-err")).toContainText(`${max.toLocaleString()}자까지`); await expect(c, "거절돼도 쓴 글이 남음").toHaveValue(long(max + 50));
      expect(((await get(page, ws))[name] ?? "") as string, "서버는 그대로").toBe(was);
    }
    await put(page, c, was);
    await expect(c).not.toHaveAttribute("aria-invalid", "true");
  }
  const memo = d.locator('[name="memo"]');
  await put(page, memo, long(2000)); await save.click(); await expect(d).toHaveCount(0);
  expect((await get(page, ws)).memo).toBe(long(2000));
  await page.reload(); await page.getByRole("button", { name: "정보 고치기" }).click(); await expect(memo).toHaveValue(long(2000));
});

test("여러 명 등록: 엑셀에서 붙여넣은 긴 학교 이름 · 이름을 잘라 등록하지 않고 그 줄에 까닭 · 줄이면 등록", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/students/new", 60_000);
  const reg = page.getByRole("dialog", { name: "학생 등록" }), go = reg.locator(".df").getByRole("button", { name: "등록", exact: true });
  await reg.getByRole("tab", { name: "여러 명" }).click();
  await reg.getByLabel("모두 이 센터로").selectOption({ label: S.c_weiz.name });
  const name1 = reg.getByLabel("1번째 줄 이름", { exact: true });
  await name1.focus();
  await page.evaluate((t) => { const dt = new DataTransfer(); dt.setData("text/plain", t); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, `가상긴학교\t${long(60)}\n가상보통\t가상중\n${long(45)}\t가상중`);
  await expect(reg.getByLabel("1번째 줄 학교", { exact: true })).toHaveValue(long(60));
  // [등록]을 누르기 전에 바로: 빨간 칸 · 줄 아래 까닭 · 알림(720 검수)
  await shot(page, "여러명_붙여넣은직후");
  const bad = async () => page.evaluate(() => [...document.querySelectorAll('dialog[open] [aria-invalid="true"]')].map((e) => e.getAttribute("aria-label")));
  expect.soft(await bad(), "넘긴 칸만 빨강").toEqual(["1번째 줄 학교", "3번째 줄 이름"]);
  await expect.soft(reg.getByText("학교는 40자까지입니다(지금 60자). 줄여야 등록됩니다.")).toBeVisible({ timeout: 3_000 });
  await expect.soft(reg.getByText("이름은 40자까지입니다(지금 45자). 줄여야 등록됩니다.")).toBeVisible({ timeout: 3_000 });
  await expect.soft(page.locator("#toasts, dialog[open]").filter({ hasText: "40자를 넘긴 칸이 2개 있습니다" }).first()).toBeVisible({ timeout: 3_000 });
  await put(page, reg.getByLabel("3번째 줄 이름", { exact: true }), "가상줄인"); expect.soft(await bad(), "줄이면 풀림").toEqual(["1번째 줄 학교"]);
  await put(page, reg.getByLabel("3번째 줄 이름", { exact: true }), long(45));
  await reg.getByRole("button", { name: "2번째 줄 삭제" }).click(); expect.soft(await bad(), "줄을 지우면 빨간 칸도 그 글을 따라감").toEqual(["1번째 줄 학교", "2번째 줄 이름"]);
  await put(page, reg.getByLabel("2번째 줄 이름", { exact: true }), "가상보통");
  await go.click();
  const names = async () => ((await apiCall(page.request, "studentList", {}, S.T, "weiz")).rows as J[]);
  await expect.poll(async () => (await names()).some((r) => r.name === "가상보통")).toBe(true);
  await page.waitForTimeout(800); await shot(page, "여러명_학교");
  expect.soft((await names()).find((r) => r.name === "가상긴학교")?.school_name ?? null, "잘린 학교로 등록되지 않음").toBeNull();
  await expect(reg).toContainText("학교는 40자까지입니다(지금 60자)");
  await put(page, reg.getByLabel("1번째 줄 학교", { exact: true }), "가상긴중"); await go.click();
  await expect.poll(async () => (await names()).find((r) => r.name === "가상긴학교")?.school_name).toBe("가상긴중");
});

test("한 명 등록: 메모 · 연락처를 한도보다 길게 붙여넣으면 다 남고, 거절돼도 쓴 글이 남음", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/students/new", 60_000);
  const reg = page.getByRole("dialog", { name: "학생 등록" }), go = reg.locator(".df").getByRole("button", { name: "등록", exact: true });
  await reg.getByRole("tab", { name: "한 명" }).click();
  await reg.getByLabel(/이름/).first().fill("가상한명");
  const memo = reg.getByLabel("메모", { exact: true });
  if (!await memo.isVisible()) await reg.locator("summary").first().click();
  await put(page, memo, long(2050)); await shot(page, "한명_메모");
  await expect(memo).toHaveValue(long(2050));
  await go.click(); await expect(reg).toContainText("메모는 2,000자까지입니다(지금 2,050자)"); await expect(memo).toHaveValue(long(2050));
  await put(page, memo, "줄인 메모"); await go.click();
  await expect.poll(async () => ((await apiCall(page.request, "studentList", {}, S.T, "weiz")).rows as J[]).some((r) => r.name === "가상한명")).toBe(true);
});
