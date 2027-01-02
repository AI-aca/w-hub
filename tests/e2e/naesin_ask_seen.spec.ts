// 내신 › 성적 입력의 겹침 창("다른 분이 먼저 바꿨습니다")이 떠 있는 사이 다른 분이 그 칸이나 그 줄의 학생을 또 바꾼다(화면은 5초마다 확인해 받는다 — 시험에서는 0.7초로 줄인다).
//   창에 보이지 않은 새 값을 [내 값으로 바꾸기]가 묻지 않고 덮지 않는지를 서버 값으로 본다(틀368). 자료는 모두 지어낸 것.
import { type Page, test } from "@playwright/test";
import { type J } from "./daily_kit";
import { call, cellOf, expect, idle, S, setup, type Walk, walk } from "./naesin_ways_kit";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async () => { test.setTimeout(180_000); await setup(); });
test.afterAll(() => S.rq?.dispose());
const E = "1-중간", clash = (page: Page) => page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" }), kid = (page: Page) => page.getByRole("dialog", { name: /사이 학생이 바뀌었습니다/ });
const mine = (page: Page) => clash(page).getByRole("button", { name: /^내 값.*바꾸기$/ }).click();
const rowOf = async (w: Walk, n: string): Promise<J> => (await w.rows(E)).find((r) => r.name === n)!;
/** 다른 분의 칸 고침 */
const edit = async (w: Walk, n: string, field: string, value: unknown, from: unknown) => { const r = await call("naesinCell", { id: (await call("naesinExamGet", w.key(E))).exam.id, attempt_id: (await rowOf(w, n)).id, field, value, from }); expect(r.conflict, "다른 분의 고침이 들어감").toBeFalsy(); };
/** 가두리 줄 하나인 시험을 연다. seen = 화면이 자료를 새로 받은 수 */
async function open(page: Page): Promise<{ w: Walk; seen: () => Promise<void> }> {
  await page.addInitScript(() => { const t = window.setTimeout.bind(window); (window as unknown as J).setTimeout = (f: () => void, ms?: number, ...a: unknown[]) => t(f, ms === 5_000 ? 700 : ms, ...a); });
  let n = 0; page.on("response", (r) => { if ((r.request().postData() ?? "").includes('"naesinChanged"')) n++; });
  const w = await walk({ [E]: { 가두리: 82 } }); await w.open(page, "input", E); await expect(cellOf(page, "가두리")).toBeVisible();
  return { w, seen: async () => { const was = n; await expect.poll(() => n, "창 뒤의 화면이 새 값을 받음").toBeGreaterThan(was); await page.waitForTimeout(300); } };
}
const score = async (w: Walk) => (await w.scores(E)).가두리;

test("점수: 창이 떠 있는 사이 또 바뀌면 [내 값으로 바꾸기]가 새 값을 보이며 다시 묻고, 그 창에서 고르면 들어간다", async ({ page }) => {
  const { w, seen } = await open(page), c = cellOf(page, "가두리"); await c.fill("55"); await edit(w, "가두리", "score", "60", 82); await c.blur();
  await expect(clash(page)).toContainText("60"); const got = seen(); await edit(w, "가두리", "score", "70", 60); await got; await mine(page);
  await expect(clash(page), "새 값으로 다시 묻는다").toContainText("70"); expect(await score(w), "묻는 동안은 그대로").toBe(70);
  await mine(page); await expect.poll(() => score(w)).toBe(55); await expect(clash(page)).toHaveCount(0); await idle(page); await expect(c).toHaveValue("55");
});

test("점수: 창이 떠 있는 사이 다른 분이 칸을 비워도 다시 묻고, [그대로 두기]면 빈칸 그대로다", async ({ page }) => {
  const { w, seen } = await open(page), c = cellOf(page, "가두리"); await c.fill("55"); await edit(w, "가두리", "score", "0", 82); await c.blur();
  await expect(clash(page)).toContainText("다른 분이 넣은 값: 0"); const got = seen(); await edit(w, "가두리", "score", "", 0); await got; await mine(page);
  await expect(clash(page)).toContainText("빈칸"); await clash(page).getByRole("button", { name: /그대로 두기/ }).click(); await idle(page); await expect(c).toHaveValue(""); expect(await score(w)).toBeNull();
});

test("상태 · 비고: 창이 떠 있는 사이 또 바뀌면 다시 묻는다", async ({ page }) => {
  const { w, seen } = await open(page), c = cellOf(page, "가두리", "상태"), m = cellOf(page, "가두리", "비고");
  await m.fill("내 글"); await edit(w, "가두리", "memo", "다른 글", ""); await m.blur(); await expect(clash(page)).toContainText("다른 글"); let got = seen(); await edit(w, "가두리", "memo", "또 쓴 글", "다른 글"); await got; await mine(page);
  await expect(clash(page)).toContainText("또 쓴 글"); expect((await rowOf(w, "가두리")).memo).toBe("또 쓴 글"); await mine(page); await expect.poll(async () => (await rowOf(w, "가두리")).memo).toBe("내 글"); await idle(page);
  await c.focus(); await c.dispatchEvent("mousedown"); got = seen(); await edit(w, "가두리", "status", "휴회", "정상"); await got; await c.selectOption("미응시"); await expect(clash(page)).toContainText("휴회");
  got = seen(); await edit(w, "가두리", "status", "기타", "휴회"); await got; await mine(page); await expect(clash(page)).toContainText("기타"); expect((await rowOf(w, "가두리")).status).toBe("기타");
  await clash(page).getByRole("button", { name: /그대로 두기/ }).click(); await idle(page); await expect(c).toHaveValue("기타");
});

test("창이 떠 있는 사이 다른 분이 그 줄의 학생을 바꾸면, 내 점수가 바뀐 학생에게 말없이 들어가지 않는다", async ({ page }) => {
  const { w, seen } = await open(page), c = cellOf(page, "가두리"); await c.fill("55"); await edit(w, "가두리", "score", "60", 82); await c.blur(); await expect(clash(page)).toContainText("60");
  const got = seen(); await edit(w, "가두리", "student_id", S.kids.가세나.id, S.kids.가두리.id); await got; await mine(page);
  await expect(kid(page)).toContainText("가두리"); await expect(kid(page)).toContainText("가세나"); expect((await w.scores(E)).가세나).toBe(60);
  await kid(page).getByRole("button", { name: "넣지 않기" }).click(); await idle(page); expect((await w.scores(E)).가세나).toBe(60); await expect(cellOf(page, "가세나")).toHaveValue("60");
});

test("창이 떠 있는 사이 아무도 바꾸지 않으면 [내 값으로 바꾸기] 한 번으로 들어가고, 이어 고쳐도 묻지 않는다", async ({ page }) => {
  const { w } = await open(page), c = cellOf(page, "가두리"); await c.fill("55"); await edit(w, "가두리", "score", "0", 82); await c.blur(); await expect(clash(page)).toContainText("다른 분이 넣은 값: 0");
  await mine(page); await expect.poll(() => score(w)).toBe(55); await c.fill("56"); await c.blur(); await expect.poll(() => score(w)).toBe(56); await page.waitForTimeout(1000); await expect(page.getByRole("dialog")).toHaveCount(0);
});
