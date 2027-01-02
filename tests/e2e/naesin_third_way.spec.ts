// 내신 › 성적 입력: 내가 칸에 치는 사이 다른 창이 줄을 넣거나 · 빼거나 · 고친다(화면은 5초마다 확인해 받는다 — 시험에서는 0.7초로 줄인다).
//   이어 친 점수가 옆 학생에게 들어가지 않는지 · 잘리지 않는지 · 말없이 덮지 않는지 · 알림이 뜨는지를 서버 값으로 본다. 자료는 모두 지어낸 것.
import { type Page, test } from "@playwright/test";
import type { J } from "./daily_kit";
import { API } from "./urls";
import { call, cellOf, expect, held, hold, S, setup, type Walk, walk } from "./naesin_ways_kit";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async () => { test.setTimeout(180_000); await setup(); });
test.afterAll(() => S.rq?.dispose());
const E = "1-중간";
/** 화면을 연다. 5초 확인을 0.7초로 */
async function open(page: Page, w: Walk, who = "가하나"): Promise<void> {
  await page.addInitScript(() => { const t = window.setTimeout.bind(window); (window as unknown as J).setTimeout = (f: () => void, ms?: number, ...a: unknown[]) => t(f, ms === 5_000 ? 700 : ms, ...a); });
  await w.open(page, "input", E); await expect(cellOf(page, who)).toBeVisible();
}
const rowOf = async (w: Walk, n: string): Promise<J> => (await w.rows(E)).find((r) => r.name === n)!;
const exam = async (w: Walk): Promise<number> => (await call("naesinExamGet", w.key(E))).exam.id;
/** 다른 분의 칸 고침 */
const edit = async (w: Walk, n: string, field: string, value: unknown, from: unknown): Promise<J> => call("naesinCell", { id: await exam(w), attempt_id: (await rowOf(w, n)).id, field, value, from });
const gone = async (w: Walk, n: string): Promise<J> => call("naesinRowDelete", { id: await exam(w), attempt_id: (await rowOf(w, n)).id });
/** 커서를 칸에 두고 그 자리에서 친다 */
async function begin(page: Page, who: string, text: string, what = "점수"): Promise<void> { await cellOf(page, who, what).focus(); await page.keyboard.press("Control+A"); await page.keyboard.type(text); }

test("1. 점수를 치는 사이 다른 분이 윗줄에 학생을 넣고 아랫줄을 빼도, 이어 친 점수는 그 학생에게만 들어간다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 가세나: 73, 나하나: 74 } }); await open(page, w);
  await begin(page, "가세나", "5"); await w.seed(E, { 가두리: 82 }); await gone(w, "가하나"); await expect(cellOf(page, "가두리")).toBeVisible(); await expect(cellOf(page, "가하나")).toHaveCount(0);
  await page.keyboard.type("5"); await page.keyboard.press("Tab");
  await expect.poll(() => w.scores(E)).toEqual({ 가두리: 82, 가세나: 55, 나하나: 74 });
});

test("2. 고등학생만 있는 시험에서 점수를 치는 사이 다른 분이 중학생을 넣어 표가 둘로 나뉘어도, 이어 친 점수가 잘리지 않는다", async ({ page }) => {
  const w = await walk({ [E]: { 다하나: 93 } }); await open(page, w, "다하나");
  await begin(page, "다하나", "5"); await w.seed(E, { 가하나: 71 }); await expect(cellOf(page, "가하나")).toBeVisible();
  await page.keyboard.type("5"); await page.keyboard.press("Tab");
  await expect.poll(() => w.scores(E)).toEqual({ 가하나: 71, 다하나: 55 });
});

test("3. 중학생 · 고등학생이 같이 있는 시험에서 점수를 치는 사이 다른 분이 하나뿐인 중학생을 빼 표가 하나가 돼도, 이어 친 점수가 잘리지 않는다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 다하나: 93 } }); await open(page, w);
  await begin(page, "다하나", "5"); await gone(w, "가하나"); await expect(cellOf(page, "가하나")).toHaveCount(0);
  await page.keyboard.type("5"); await page.keyboard.press("Tab");
  await expect.poll(() => w.scores(E)).toEqual({ 다하나: 55 });
});

for (const [what, text, more] of [["점수", "5", "5"], ["비고", "앞글", " 뒷글"]]) test(`4. ${what} 칸을 치는 사이 다른 분이 그 줄을 지우면, 이어 친 글이 옆 줄에 들어가지 않고 지워졌다고 알린다`, async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 가두리: 82, 가세나: 73 } }); await open(page, w);
  await begin(page, "가두리", text, what); await gone(w, "가두리"); await expect(cellOf(page, "가두리")).toHaveCount(0);
  await page.keyboard.type(more); await page.keyboard.press("Tab"); await expect(page.locator("#toasts")).toContainText("가두리"); await page.waitForTimeout(1000);
  expect(await w.scores(E)).toEqual({ 가하나: 71, 가세나: 73 }); expect((await w.rows(E)).map((r) => r.memo).join("")).toBe("");
});

test("5. 점수를 치는 사이 다른 분이 그 줄의 이름을 다른 학생으로 바꾸면, 친 점수가 바뀐 학생에게 말없이 들어가지 않는다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 가두리: 82 } }); await open(page, w);
  await begin(page, "가두리", "5"); await edit(w, "가두리", "student_id", S.kids.가세나.id, S.kids.가두리.id); await expect(cellOf(page, "가세나")).toBeVisible();
  await page.keyboard.type("5"); await page.keyboard.press("Tab"); await page.waitForTimeout(1500);
  expect(await w.scores(E), "내가 55 를 친 학생은 가두리").not.toMatchObject({ 가세나: 55 });
  const dlg = page.getByRole("dialog", { name: "치는 사이 학생이 바뀌었습니다" }); await expect(dlg).toContainText("가두리"); await dlg.getByRole("button", { name: "넣지 않기" }).click();
  await expect(cellOf(page, "가세나")).toHaveValue("82"); await begin(page, "가세나", "66"); await page.keyboard.press("Tab"); await expect.poll(() => w.scores(E)).toEqual({ 가하나: 71, 가세나: 66 });
});

test("5-1. 내가 줄의 이름을 다른 학생으로 바꾸고 그 답이 오기 전에 점수를 치면, 묻지 않고 바꾼 학생에게 들어간다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 가두리: 82 } }); await open(page, w); const h = await hold(page, "naesinCell", (b) => b.field === "student_id");
  await page.getByLabel(/가두리 이름$/).fill("가세나"); await page.getByRole("option", { name: /^가세나/ }).first().click(); await held(h);
  await begin(page, "가두리", "5"); h.go(); await expect(cellOf(page, "가세나")).toBeVisible(); await page.keyboard.type("5"); await page.keyboard.press("Tab");
  await expect.poll(() => w.scores(E)).toEqual({ 가하나: 71, 가세나: 55 }); await expect(page.getByRole("dialog", { name: "치는 사이 학생이 바뀌었습니다" })).toHaveCount(0);
});

test("5-2. 점수를 치다 멈춰 그때까지 친 글이 저장된 뒤 다른 분이 이름을 바꾸면, 이어 친 점수도 바뀐 학생에게 말없이 들어가지 않는다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 가두리: 82 } }); await open(page, w);
  await begin(page, "가두리", "5"); await expect.poll(() => w.scores(E)).toEqual({ 가하나: 71, 가두리: 5 });
  await edit(w, "가두리", "student_id", S.kids.가세나.id, S.kids.가두리.id); await expect(cellOf(page, "가세나")).toBeVisible();
  await page.keyboard.type("5"); await page.keyboard.press("Tab"); await page.waitForTimeout(1500);
  expect(await w.scores(E), "내가 55 를 친 학생은 가두리").toEqual({ 가하나: 71, 가세나: 5 });
  await page.getByRole("dialog", { name: "치는 사이 학생이 바뀌었습니다" }).getByRole("button", { name: "넣지 않기" }).click(); await expect(cellOf(page, "가세나")).toHaveValue("5");
});

test("5-3. 점수를 치는 사이 다른 분이 바꾼 이름이 뒤 차례라 줄이 아래로 옮겨져도, 친 점수가 바뀐 학생에게 말없이 들어가지 않는다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 가두리: 82 } }); await open(page, w);
  await begin(page, "가두리", "5"); await edit(w, "가두리", "student_id", S.kids.나하나.id, S.kids.가두리.id); await expect(cellOf(page, "나하나")).toBeVisible();
  await page.keyboard.type("5"); await page.keyboard.press("Tab"); await page.waitForTimeout(1500);
  expect(await w.scores(E), "내가 55 를 친 학생은 가두리").not.toMatchObject({ 나하나: 55 });
  const dlg = page.getByRole("dialog", { name: "치는 사이 학생이 바뀌었습니다" }); await expect(dlg).toContainText("나하나"); await dlg.getByRole("button", { name: "넣지 않기" }).click();
});

test("6. [삭제]를 묻는 사이 다른 분이 그 줄에 점수와 비고를 넣으면, 지우지 않고 바뀐 것을 보이며 다시 묻는다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 가두리: null } }); await open(page, w);
  await page.getByRole("button", { name: /가두리 줄 삭제$/ }).click(); const dlg = page.getByRole("dialog", { name: "줄 삭제" }); await expect(dlg).toBeVisible();
  await edit(w, "가두리", "score", "88", null); await edit(w, "가두리", "memo", "다른 분이 쓴 글", "");
  await dlg.getByRole("button", { name: "삭제", exact: true }).click(); await page.waitForTimeout(1500);
  expect(await w.scores(E)).toEqual({ 가하나: 71, 가두리: 88 }); await expect(dlg).toContainText("점수 88 · 비고 ‘다른 분이 쓴 글’");
  await dlg.getByRole("button", { name: "삭제", exact: true }).click(); await expect.poll(() => w.scores(E)).toEqual({ 가하나: 71 });
});

test("7. 같은 칸을 치는 사이 다른 분이 그 칸을 고쳐 화면에 실려 와도, 묻지 않고 덮지 않는다(점수 · 비고 · 붙여넣기)", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 가두리: 82 } }), keep = page.getByRole("button", { name: /그대로 두기$/ }); await open(page, w);
  await begin(page, "가하나", "5"); await edit(w, "가하나", "score", "99", 71); await page.waitForTimeout(1000); await page.keyboard.type("5"); await page.keyboard.press("Tab");
  await expect(keep).toBeVisible(); await keep.click(); expect(await w.scores(E)).toMatchObject({ 가하나: 99 }); await expect(cellOf(page, "가하나")).toHaveValue("99");
  await begin(page, "가두리", "내 글", "비고"); await edit(w, "가두리", "memo", "다른 분 글", ""); await page.waitForTimeout(2000); await page.keyboard.press("Tab");
  await expect(keep).toBeVisible(); await keep.click(); expect((await rowOf(w, "가두리")).memo).toBe("다른 분 글");
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action === "naesinRev") return; return r.fallback(); }); // 화면이 다른 분의 고침을 아직 모르는 때
  await edit(w, "가두리", "score", "77", 82); await cellOf(page, "가두리").focus();
  await cellOf(page, "가두리").evaluate((el) => { const d = new DataTransfer(); d.setData("text", "60\n99"); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); });
  await page.getByRole("button", { name: "계속", exact: true }).click(); await expect(page.locator("#toasts")).toContainText("다른 분"); expect(await w.scores(E)).toEqual({ 가하나: 99, 가두리: 77 });
});

test("8. 저장하지 않은 새 줄을 쓰는 사이 다른 분이 줄을 넣어도, 이어 친 글은 그 새 줄에 들어간다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71 } }); await open(page, w);
  await page.getByRole("button", { name: "+ 줄 추가" }).click(); await page.getByRole("menuitem", { name: "1줄", exact: true }).click();
  const memo = page.getByLabel("새 줄 비고"); await memo.focus(); await page.keyboard.type("앞글"); await w.seed(E, { 가두리: 82, 다하나: 90 }); await expect(cellOf(page, "다하나")).toBeVisible();
  await page.keyboard.type(" 뒷글"); await expect(memo).toHaveValue("앞글 뒷글"); expect((await w.rows(E)).map((r) => r.memo).join("")).toBe("");
});

test("9. 거른 채 점수를 치는 사이 다른 분이 그 줄의 학년을 바꿔 거르기 밖으로 나가도, 이어 친 점수가 잘리지 않는다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 71, 가두리: 82 } }); await open(page, w); await page.getByLabel("학년", { exact: true }).selectOption("1");
  await begin(page, "가두리", "5"); await edit(w, "가두리", "grade_at", "중2", "중1"); await page.waitForTimeout(1000);
  await page.keyboard.type("5"); await page.keyboard.press("Tab"); await expect.poll(() => w.scores(E)).toEqual({ 가하나: 71, 가두리: 55 });
});
