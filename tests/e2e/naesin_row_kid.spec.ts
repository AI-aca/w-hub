// 내신 › 성적 입력: 화면이 아직 모르는 사이(5초마다 확인해 받기 전) 다른 분이 줄의 학생을 바꿨을 때, 칸에 넣은 값이 바뀐 학생에게 말없이 들어가지 않는지를 서버 값으로 본다(할 일 144번).
//   점수는 그대로이고 학생만 바뀌므로 '고치기 전 값(from)' 만으로는 알 수 없다 → 화면이 보던 학생(kids)도 함께 보낸다. 자료는 모두 지어낸 것.
import { type Page, test } from "@playwright/test";
import type { J } from "./daily_kit";
import { API } from "./urls";
import { prPhoto } from "./pr_photo";
import { call, cellOf, expect, held, hold, idle, S, setup, type Walk, walk } from "./naesin_ways_kit";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async () => { test.setTimeout(180_000); await setup(); });
test.afterAll(() => S.rq?.dispose());
const E = "1-중간", kid = (page: Page) => page.getByRole("dialog", { name: /사이 학생이 바뀌었습니다/ });
const rowOf = async (w: Walk, n: string): Promise<J> => (await w.rows(E)).find((r) => r.name === n)!;
/** 다른 분이 줄의 학생을 바꿈 */
async function swap(w: Walk, from: string, to: string): Promise<void> {
  const r = await call("naesinCell", { id: (await call("naesinExamGet", w.key(E))).exam.id, attempt_id: (await rowOf(w, from)).id, field: "student_id", value: S.kids[to].id, from: S.kids[from].id });
  expect(r.conflict, "다른 분의 고침이 들어감").toBeFalsy();
}
/** 시험을 열고, 그 뒤 5초 확인은 답을 받지 못하게 한다(화면이 다른 분의 고침을 아직 모르는 때) */
async function open(page: Page): Promise<Walk> {
  const w = await walk({ [E]: { 가하나: 71, 가두리: 82 } }); await w.open(page, "input", E); await expect(cellOf(page, "가두리")).toBeVisible();
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action === "naesinRev") return; return r.fallback(); });
  return w;
}
const put = async (page: Page, v: string, what = "점수") => { const c = cellOf(page, "가두리", what); await c.fill(v); await c.press("Tab"); };

test("점수: 바뀐 학생에게 넣지 않고 묻는다. [넣지 않기]면 그 학생 점수 그대로, 화면도 서버 값", async ({ page }) => {
  const w = await open(page); await swap(w, "가두리", "가세나"); await put(page, "55");
  await expect(kid(page)).toContainText("가두리"); await expect(kid(page)).toContainText("가세나"); await expect(kid(page)).toContainText("55"); expect(await w.scores(E), "묻는 동안은 그대로").toEqual({ 가하나: 71, 가세나: 82 });
  for (const width of [1707, 1280] as const) await prPhoto(page, 9014, `ask-${width}`, width);
  await kid(page).getByRole("button", { name: "넣지 않기" }).click(); await idle(page);
  await expect(cellOf(page, "가세나")).toHaveValue("82"); expect(await w.scores(E)).toEqual({ 가하나: 71, 가세나: 82 });
});

test("점수: [넣기]를 누르면 바뀐 학생에게 한 번에 들어가고, 이어 고쳐도 묻지 않는다", async ({ page }) => {
  const w = await open(page); await swap(w, "가두리", "가세나"); await put(page, "55"); await kid(page).getByRole("button", { name: "넣기", exact: true }).click();
  await expect.poll(() => w.scores(E)).toEqual({ 가하나: 71, 가세나: 55 }); const c = cellOf(page, "가세나"); await expect(c).toHaveValue("55");
  await c.fill("56"); await c.press("Tab"); await expect.poll(() => w.scores(E)).toEqual({ 가하나: 71, 가세나: 56 }); await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("비고 · 상태: 친 글과 고른 값도 바뀐 학생에게 말없이 들어가지 않는다", async ({ page }) => {
  const w = await open(page); await swap(w, "가두리", "가세나"); await put(page, "가두리 글", "비고"); await expect(kid(page)).toContainText("비고");
  await kid(page).getByRole("button", { name: "넣지 않기" }).click(); await idle(page); expect((await rowOf(w, "가세나")).memo ?? "").toBe("");
  await swap(w, "가세나", "가두리"); const c = cellOf(page, "가세나", "상태"); await c.focus(); await c.selectOption("휴회"); await expect(kid(page)).toContainText("고른 값");
  await kid(page).getByRole("button", { name: "넣지 않기" }).click(); await idle(page); expect((await rowOf(w, "가두리")).status).toBe("정상"); await expect(cellOf(page, "가두리", "상태")).toHaveValue("정상");
});

// 두 칸부터 붙여넣기로 보낸다(한 칸은 평소 입력과 같은 길 — 위 시험)
test("붙여넣기: 학생이 바뀐 줄이 있으면 아무것도 넣지 않고 어느 줄인지 알린다", async ({ page }) => {
  const w = await open(page); await swap(w, "가두리", "가세나"); const c = cellOf(page, "가두리"); await c.focus();
  await c.evaluate((el) => { const d = new DataTransfer(); d.setData("text", "60\n61"); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); });
  const go = page.getByRole("button", { name: "계속", exact: true }); await expect(go.or(page.locator("#toasts")).first()).toBeVisible(); if (await go.isVisible()) await go.click();
  await expect(page.locator("#toasts")).toContainText("그사이 이 학생으로 바뀜"); expect(await w.scores(E)).toEqual({ 가하나: 71, 가세나: 82 });
});

test("내가 이름을 바꾸고 답이 오기 전에 점수까지 넣으면 묻지 않고 들어간다", async ({ page }) => {
  const w = await open(page), h = await hold(page, "naesinCell", (b) => b.field === "student_id");
  await page.getByLabel(/가두리 이름$/).fill("가세나"); await page.getByRole("option", { name: /^가세나/ }).first().click(); await held(h);
  await put(page, "55"); await expect.poll(() => w.scores(E)).toEqual({ 가하나: 71, 가세나: 55 }); h.go(); await idle(page);
  await expect(cellOf(page, "가세나")).toHaveValue("55"); await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("겹침 창이 떠 있는 사이 학생이 바뀐 것을 화면이 아직 모르면, [내 값으로 바꾸기]도 바뀐 학생에게 말없이 넣지 않는다", async ({ page }) => {
  const w = await open(page), id = (await call("naesinExamGet", w.key(E))).exam.id, r = await rowOf(w, "가두리");
  expect((await call("naesinCell", { id, attempt_id: r.id, field: "score", value: "60", from: 82 })).conflict).toBeFalsy(); await put(page, "55");
  const clash = page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" }); await expect(clash).toContainText("60"); await swap(w, "가두리", "가세나");
  await clash.getByRole("button", { name: /^내 값.*바꾸기$/ }).click(); await expect(kid(page)).toContainText("가세나"); expect(await w.scores(E)).toEqual({ 가하나: 71, 가세나: 60 });
  await kid(page).getByRole("button", { name: "넣지 않기" }).click(); await idle(page); expect(await w.scores(E)).toEqual({ 가하나: 71, 가세나: 60 });
});
