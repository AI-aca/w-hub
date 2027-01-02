// 내신 › 성적 입력을 열어 둔 사이 다른 분이 학생 명부에서 이름 · 학교를 고침: 열어 둔 표가 새 이름으로 바뀌고, 치던 점수 · 커서는 그대로(할 일 128번).
//   전에는 5초 확인이 시험의 변경 번호만 봐서 그 화면을 떠날 때까지 옛 이름으로 보였다. 자료는 모두 지어낸 것.
import { type Page, test } from "@playwright/test";
import { type J } from "./daily_kit";
import { call, cellOf, expect, idle, S, setup, type Walk, walk } from "./naesin_ways_kit";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async () => { test.setTimeout(180_000); await setup(); });
test.afterAll(() => S.rq?.dispose());
const E = "1-중간", SOON = { timeout: 15_000 };
/** 다른 분이 학생 화면에서 고침 */
const rename = async (n: string, v: J) => { const s = (await call("studentGet", { id: S.kids[n].id })).student as J; expect((await call("studentSave", { ...s, ...v })).ok).toBe(true); };
/** 5초 확인이 한 번 돌 때까지 */
const ticked = (page: Page) => page.waitForResponse((r) => (r.request().postData() ?? "").includes('"naesinRev"'), SOON);
const open = async (page: Page, val: Record<string, number | null>): Promise<Walk> => { const w = await walk({ [E]: val }); await w.open(page, "input", E); await idle(page); await ticked(page); return w; };

test("다른 칸에 점수를 치는 중에 이름이 바뀌면 표가 새 이름이 되고, 치던 글과 커서 · 점수는 그대로이며 '다른 분이 입력한 내용'이라고 하지 않는다", async ({ page }) => {
  const w = await open(page, { 가하나: 80, 가두리: 70 }), c = cellOf(page, "가두리"); await c.click(); await c.fill("9."); // 덜 친 글이라 머문 채 저장되지 않는다
  await rename("가하나", { name: "가바뀜" }); await expect(cellOf(page, "가바뀜")).toHaveValue("80", SOON); await expect(cellOf(page, "가하나")).toHaveCount(0);
  await expect(c).toHaveValue("9."); await expect(c).toBeFocused(); await expect(page.getByText("다른 분이 입력한 내용을 반영했습니다")).toHaveCount(0);
  await c.fill("91"); await c.blur(); await idle(page); expect(await w.scores(E)).toEqual({ 가바뀜: 80, 가두리: 91 }); await rename("가하나", { name: "가하나" });
});

test("이름을 바꿔 같은 이름이 둘이 되면 두 줄에 구별 글이 붙고, 되돌리면 없어진다", async ({ page }) => {
  await open(page, { 나하나: 60, 나두리: 95 }); const two = page.getByLabel(/나하나 \([12]\) 점수$/); await expect(two).toHaveCount(0);
  await rename("나두리", { name: "나하나", name_no: 2 }); await expect(two, "같은 학교의 같은 이름 둘").toHaveCount(2, SOON);
  await rename("나두리", { name: "나두리", name_no: 0 }); await expect(cellOf(page, "나두리")).toHaveValue("95", SOON); await expect(two).toHaveCount(0);
});

test("아무도 명부를 고치지 않으면 5초 확인이 줄을 새로 받지 않고, 내가 줄의 점수를 고쳐도 되풀이해 받지 않는다", async ({ page }) => {
  let n = 0; page.on("request", (r) => { if ((r.postData() ?? "").includes('"naesinChanged"')) n++; });
  const w = await open(page, { 가세나: 50 }), c = cellOf(page, "가세나"); await c.fill("55"); await c.blur(); await expect.poll(async () => (await w.scores(E)).가세나).toBe(55);
  await ticked(page); await ticked(page); await page.waitForTimeout(300); expect(n).toBe(0);
});
