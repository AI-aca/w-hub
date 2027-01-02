// 내신 › 성적 통계 · 학교별 · 학생별 · 우수자 명단: 보는 사이 다른 분이 점수를 넣거나 고친 뒤, 다른 메뉴나 옆 화면에 다녀오면 새 점수로 보이는지(할 일 125번 ②).
//   전에는 [성적 입력]을 거쳐야만 새로 받아, 옛 점수가 아무 표시 없이 남았다. 고른 학교 · 시험 · 학생 · 기준은 그대로 남는다. 자료는 모두 지어낸 것.
import { type Page, test } from "@playwright/test";
import { type J } from "./daily_kit";
import { call, expect, grade, hash, idle, S, school, setup, type Walk, walk } from "./naesin_ways_kit";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async () => { test.setTimeout(180_000); await setup(); });
test.afterAll(() => S.rq?.dispose());
const E = "1-중간", box = (page: Page) => page.locator("main.main .content").first();
const seed = () => walk({ [E]: { 가하나: 80, 가두리: 70, 나하나: 60, 다하나: 95 } });
/** 다른 분이 점수를 고침 */
async function edit(w: Walk, n: string, value: string, from: number): Promise<void> {
  const g = await call("naesinExamGet", w.key(E)), r = (g.rows as J[]).find((x) => x.name === n)!;
  expect((await call("naesinCell", { id: g.exam.id, attempt_id: r.id, field: "score", value, from })).ok).toBe(true);
}
const side = (page: Page, name: string) => page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name, exact: true }).click();
/** 학생 메뉴에 갔다가 뒤로 가기로 그 화면에 돌아온다 */
async function away(page: Page, name: string): Promise<void> {
  const nav = page.getByRole("navigation", { name: "내신 화면" }); await hash(page, "#/weiz/students"); await expect(nav).toHaveCount(0); await idle(page);
  await page.goBack(); await expect(nav).toBeVisible(); await expect(page.locator("main.main h1, main.main h2").filter({ hasText: name }).first()).toBeVisible(); await idle(page);
}

test("성적 통계: 다른 메뉴에 다녀오면 다른 분이 고친 점수로 다시 세고, 고른 학교 · 학년은 그대로다", async ({ page }) => {
  const w = await seed(); await w.open(page, "stats", E); await school(page, "가상길중"); await grade(page, "1"); await idle(page);
  await expect(box(page), "80 · 70 의 평균").toContainText("75"); await edit(w, "가두리", "90", 70);
  await away(page, "성적 통계"); await expect(box(page), "80 · 90 의 평균").toContainText("85");
  await expect(page.getByLabel("학교", { exact: true })).toHaveValue(String(S.sch["가상길중"])); await expect(page.getByLabel("학년", { exact: true })).toHaveValue("1");
});

test("성적 통계 → 우수자 명단: 그사이 90점이 넘은 학생이 명단에 있다", async ({ page }) => {
  const w = await seed(); await w.open(page, "stats", E); await idle(page); await expect(box(page)).toContainText("95");
  await edit(w, "나하나", "98", 60); await side(page, "우수자 명단"); await idle(page);
  await expect(page.getByRole("table", { name: "우수자 명단" }).locator("tbody tr")).toHaveCount(2); await expect(page.getByRole("table", { name: "우수자 명단" })).toContainText("98");
});

test("우수자 명단: 다른 메뉴에 다녀오면 새 명단이고, [만점만]과 거른 학교는 그대로다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 100, 가두리: 70, 다하나: 100 } }); await w.open(page, "honor", E); await page.getByRole("button", { name: "만점만" }).click();
  await page.getByRole("table", { name: "학교별 우수자 수" }).getByRole("row", { name: /가상길중/ }).click();
  const list = page.getByRole("table", { name: "우수자 명단" }).locator("tbody tr"); await expect(list).toHaveCount(1);
  await edit(w, "가두리", "100", 70); await away(page, "우수자 명단");
  await expect(list, "가상길중 만점 둘").toHaveCount(2); await expect(page.getByRole("button", { name: "만점만" })).toHaveAttribute("aria-pressed", "true"); await expect(page.getByText("가상길중만 · 2명")).toBeVisible();
});

test("학교별 → 학생별 점수 변화: 그사이 고친 점수가 학생 표에 보인다", async ({ page }) => {
  const w = await seed(); await w.open(page, "school", E); await school(page, "가상길중"); await idle(page); await expect(box(page)).toContainText("70");
  await edit(w, "가두리", "73", 70); await side(page, "학생별 점수 변화"); await idle(page);
  await expect(box(page).getByRole("row", { name: /가두리/ })).toContainText("73"); await expect(page.getByLabel("학교", { exact: true })).toHaveValue(String(S.sch["가상길중"]));
});

test("학생별 점수 변화: 고른 학생을 둔 채 다른 메뉴에 다녀오면 그 학생이 그대로이고 점수는 새것이다", async ({ page }) => {
  const w = await seed(); await w.open(page, "student", E); await idle(page); const pick = page.getByRole("combobox", { name: "학생", exact: true });
  const v = await pick.locator("option", { hasText: "가두리" }).getAttribute("value"); await pick.selectOption(v!); await expect(box(page).getByRole("cell", { name: "70", exact: true })).toBeVisible();
  await edit(w, "가두리", "64", 70); await away(page, "학생별 점수 변화");
  await expect(pick).toHaveValue(v!); await expect(box(page).getByRole("cell", { name: "64", exact: true })).toBeVisible(); await expect(box(page).getByRole("cell", { name: "70", exact: true })).toHaveCount(0);
});

test("같은 화면에서 학교 · 학년 · 시험을 고르는 동안은 새로 받지 않는다(기다리는 표시 없이 바로)", async ({ page }) => {
  let n = 0; page.on("request", (r) => { if ((r.postData() ?? "").includes('"naesinQuery"')) n++; });
  const w = await walk({ "1-중간": { 가하나: 80, 나하나: 60 }, "1-기말": { 가하나: 85, 나하나: 65 } }); await w.open(page, "stats", "1-중간"); await idle(page); const was = n; expect(was).toBeGreaterThan(0);
  await school(page, "가상길중"); await grade(page, "2"); await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: /1학기 기말/ }).click(); await expect(box(page)).toContainText("65"); expect(n).toBe(was);
});
