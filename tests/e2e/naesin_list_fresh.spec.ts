// 내신 성적: 보는 사이 다른 분이 과목 · 학교를 더하거나 빈 점수를 채운 뒤, 다른 메뉴에 다녀오면 조건 줄의 목록과 빈 줄 띠가 새것인지(할 일 126번).
//   전에는 저장을 하거나 새로 고칠 때까지 옛 목록이 남았다. 고른 과목 · 학교 · 시험은 그대로이고, 새로 받는 동안에도 보던 목록이 남는다. 자료는 모두 지어낸 것.
import { type Page, test } from "@playwright/test";
import { type J } from "./daily_kit";
import { call, expect, hash, held, hold, idle, S, school, setup, sql, walk } from "./naesin_ways_kit";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async () => { test.setTimeout(180_000); await setup(); });
test.afterAll(() => S.rq?.dispose());
const E = "1-중간", nav = (page: Page) => page.getByRole("navigation", { name: "내신 화면" });
const pick = (page: Page, name: string) => page.locator(".cond").getByRole("combobox", { name, exact: true });
const names = async (page: Page, name: string) => (await pick(page, name).locator("option").allInnerTexts()).map((t) => t.trim());
/** 학생 메뉴에 갔다가 뒤로 가기로 돌아온다 */
async function away(page: Page): Promise<void> {
  await hash(page, "#/weiz/students"); await expect(nav(page)).toHaveCount(0); await idle(page); await page.goBack(); await expect(nav(page)).toBeVisible();
}

test("다른 분이 만든 과목: 다른 메뉴에 다녀오면 과목 목록에 있고, 고른 과목은 그대로다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 80 } }); await w.open(page, "stats", E); await expect(pick(page, "과목")).toHaveValue(w.subject); await idle(page);
  await call("naesinSubjectSave", { center_id: S.cid, name: "새과목하나", layout: "basic", sort: 900 }); await away(page);
  await expect.poll(() => names(page, "과목")).toContain("새과목하나"); await expect(pick(page, "과목")).toHaveValue(w.subject);
  await pick(page, "과목").selectOption("새과목하나"); await expect(pick(page, "과목")).toHaveValue("새과목하나");
});

test("다른 분이 더한 학교: 다른 메뉴에 다녀오면 학교 목록에 있고, 고른 학교는 그대로다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 80 } }); await w.open(page, "input", E); await school(page, "가상길중"); await idle(page);
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상새중', '중')`); await away(page);
  await expect.poll(async () => (await names(page, "학교")).some((t) => t.startsWith("가상새중"))).toBe(true); await expect(pick(page, "학교")).toHaveValue(String(S.sch["가상길중"]));
});

test("새로 받는 동안에도 보던 목록과 표가 그대로 있다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 80 } }); await w.open(page, "input", E); await idle(page); const was = await names(page, "과목");
  const h = await hold(page, "naesinPick"); await away(page); await held(h);
  expect(await names(page, "과목")).toEqual(was); await expect(page.getByLabel(/가하나 점수$/)).toHaveValue("80"); h.go(); await idle(page); expect(await names(page, "과목")).toEqual(was);
});

test("빈 줄만 보기: 다른 분이 채운 수가 다른 메뉴에 다녀오면 띠에서 빠지고, 보기는 그대로다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: null, 가두리: null, 가세나: 90 }, "1-기말": { 나하나: null } }), bar = page.getByTestId("naesin-blank");
  await w.open(page, "input", E, { b: "all" }); await expect(bar).toContainText("전체 학생 3명 · 3과목"); await expect(bar).toContainText("이 밖에 1개 시험에 빈 줄이 있습니다");
  const g = await call("naesinExamGet", w.key("1-기말")), r = (g.rows as J[])[0]; await call("naesinCell", { id: g.exam.id, attempt_id: r.id, field: "score", value: "77", from: null });
  await away(page); await expect(bar).toContainText("전체 학생 2명 · 2과목"); await expect(bar).not.toContainText("이 밖에"); await expect(bar).toContainText("이 시험 2명");
});

test("내신 화면 안에서 옮겨 다니는 동안은 목록을 새로 받지 않는다", async ({ page }) => {
  const w = await walk({ [E]: { 가하나: 80 } }); await w.open(page, "stats", E); await idle(page); let n = 0;
  page.on("request", (q) => { if ((q.postData() ?? "").includes('"naesinPick"')) n++; });
  for (const name of ["우수자 명단", "학교별 점수 변화", "성적 통계"]) { await nav(page).getByRole("link", { name, exact: true }).click(); await expect(page.locator("main.main h1, main.main h2").filter({ hasText: name }).first()).toBeVisible(); await idle(page); }
  expect(n).toBe(0);
});
