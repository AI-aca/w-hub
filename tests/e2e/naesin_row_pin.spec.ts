// 내신 성적 입력: 학교 · 학년을 바꾼 답이 오는 참에 그 줄의 점수를 치고 있으면, 치던 글이 잘리지 않고 그대로 저장된다. 커서가 줄을 떠나면 그 줄은 표에서 빠지거나 제 차례로 옮겨 간다.
import { test, type Page } from "@playwright/test";
import { cellOf, expect, grade, held, hold, idle, rowGrade, S, setup, walk, type Walk } from "./naesin_ways_kit";

test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async () => { test.setTimeout(180_000); await setup(); });
test.afterAll(() => S.rq?.dispose());

const A = "1-중간", ALL = { 가하나: 11, 가두리: 12, 가세나: 13, 나하나: 14, 다하나: 15 };
/** 표에 보이는 학생 차례 */
const order = (page: Page) => page.getByLabel(/ 점수$/).evaluateAll((es) => es.map((e) => e.getAttribute("aria-label")!.split(" ").at(-2)!));
const at = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label")?.split(" ").slice(-2).join(" ") ?? "");
/** 바꾼 답을 붙잡고 그 줄의 점수에 첫 글자를 친 뒤 답을 놓는다. 서버의 그 줄이 바뀐 값으로 그려질 때까지 기다리고 나머지를 친다 */
async function typeOver(page: Page, who: string, change: () => Promise<void>, rest = "5"): Promise<void> {
  const h = await hold(page, "naesinCell"); await change(); await held(h);
  await cellOf(page, who).click(); await page.keyboard.press("Control+A"); await page.keyboard.type("5");
  const back = page.waitForResponse((r) => (r.request().postDataJSON() as { action?: string } | null)?.action === "naesinCell"); h.go(); await (await back).finished();
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))); // 답을 그린 뒤
  await page.keyboard.type(rest);
}
const want = async (w: Walk, who: string, v = 55) => { await expect.poll(() => w.scores(A), `${who} 의 점수`).toEqual({ ...ALL, [who]: v }); };
const moveSchool = async (page: Page, who: string, n: string) => { const c = cellOf(page, who, "학교"); await c.focus(); await c.selectOption(String(S.sch[n])); };

test("학년으로 거른 채 학년을 바꾸고 점수를 치는 참에 답이 와도 친 값이 그대로 저장되고, Enter 로 다음 줄에 가면 그 줄은 표에서 빠진다", async ({ page }) => {
  const w = await walk({ [A]: ALL }); await w.open(page, "input", A); await grade(page, "1"); const was = await order(page), who = was[0], next = was[1];
  await typeOver(page, who, () => rowGrade(page, who, "3"));
  await expect(cellOf(page, who), "치는 동안 줄이 제자리에 있음").toHaveValue("55"); expect(await order(page)).toEqual(was);
  await page.keyboard.press("Enter"); await expect(cellOf(page, who), "떠난 줄은 빠짐").toHaveCount(0); expect(await at(page), "커서는 다음 줄").toBe(`${next} 점수`);
  await idle(page); await want(w, who); expect((await w.rows(A)).find((r) => r.name === who)!.grade_at).toBe("중3");
  await page.keyboard.press("Control+A"); await page.keyboard.type("66"); await page.keyboard.press("Enter"); // 이어서 친 점수는 다음 학생의 것
  await expect.poll(() => w.scores(A)).toEqual({ ...ALL, [who]: 55, [next]: 66 });
});

test("같은 길에서 아래 화살표로 떠나도, 같은 줄의 비고까지 쓰고 다른 줄을 눌러 떠나도 친 값이 그대로이고 그때 빠진다", async ({ page }) => {
  const w = await walk({ [A]: ALL }); await w.open(page, "input", A); await grade(page, "1"); const was = await order(page);
  await typeOver(page, was[0], () => rowGrade(page, was[0], "3")); await page.keyboard.press("ArrowDown");
  await expect(cellOf(page, was[0])).toHaveCount(0); expect(await at(page)).toBe(`${was[1]} 점수`); await idle(page); await want(w, was[0]);
  await typeOver(page, was[1], () => rowGrade(page, was[1], "3"), "7");
  await cellOf(page, was[1], "비고").click(); await page.keyboard.type("가상 메모"); await expect(cellOf(page, was[1]), "같은 줄 안에서는 그대로").toHaveValue("57");
  await cellOf(page, was[2]).click(); await expect(cellOf(page, was[1])).toHaveCount(0); expect(await at(page), "누른 칸에 커서").toBe(`${was[2]} 점수`); await idle(page);
  await expect.poll(async () => (await w.rows(A)).filter((r) => r.name === was[1]).map((r) => [Number(r.score), r.memo, r.grade_at])).toEqual([[57, "가상 메모", "중3"]]);
});

test("거르지 않은 채 학년을 바꾸고 점수를 치는 참에 답이 와도 그대로 저장되고, 떠나면 그 줄이 제 차례로 옮겨 간다", async ({ page }) => {
  const w = await walk({ [A]: ALL }); await w.open(page, "input", A); const was = await order(page), who = was[0];
  await typeOver(page, who, () => rowGrade(page, who, "3")); expect(await order(page)).toEqual(was);
  await page.keyboard.press("Enter"); await expect.poll(() => order(page), "중3 은 중학교의 맨 아래").toEqual([was[1], was[2], was[3], who, was[4]]);
  expect(await at(page)).toBe(`${was[1]} 점수`); await idle(page); await want(w, who);
});

test("거르지 않은 채 학교를 바꿔 중학교 표에서 고등학교 표로 갈 줄도, 치는 동안은 제자리이고 떠나면 옮겨 간다", async ({ page }) => {
  const w = await walk({ [A]: ALL }); await w.open(page, "input", A); const was = await order(page), who = was[0];
  await typeOver(page, who, () => moveSchool(page, who, "가상길고")); expect(await order(page)).toEqual(was); await expect(page.getByRole("table", { name: "내신 성적 중학교" }).getByLabel(new RegExp(`${who} 점수$`))).toHaveCount(1);
  await page.keyboard.press("Enter"); await expect(page.getByRole("table", { name: "내신 성적 고등학교" }).getByLabel(new RegExp(`${who} 점수$`))).toHaveCount(1);
  expect(await at(page)).toBe(`${was[1]} 점수`); await idle(page); await want(w, who);
});
