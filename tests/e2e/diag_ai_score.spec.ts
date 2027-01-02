// 온라인 진단 › 채점: AI 가 매긴 문항의 점수를 내가 치는 사이 다른 분이 고침. 선생님이 고친 뒤에도 서버의 'AI 가 매김' 표시는 남으므로, 그 표시만 보고 방금 AI 가 채운 것으로 여기면 그분 점수가 말없이 덮인다.
//   빈 점수를 AI 가 막 채운 것이면 전처럼 내가 친 점수를 남긴다. AI 는 부르지 않는다(표시만 DB 에 넣음). 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "default", timeout: 90_000 });
test.use({ actionTimeout: 20_000 });
const S: J = { ids: {} }, LOAD = { timeout: 30_000 }, shot = shooter("diag_ai_score"), db = testDb();
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "as"); S.p = await diagPaper(rq, S.T.owner, "가상 AI 점수", 40);
  for (const n of ["가상매김", "가상빈칸", "가상손매김", "가상채운뒤"]) S.ids[n] = await diagTake(rq, S.T.de, S.p.pid, n, { [S.p.q[0]]: "2", [S.p.q[1]]: "1", [S.p.q[2]]: "가상 답", [S.p.q[3]]: "가상 작문 답" }, ""); await rq.dispose();
});
test.afterAll(() => db.end());
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

const four = async (n: string) => { const g = await call("diagGradeGet", { attempt_id: S.ids[n] }); return { ver: g.attempt.ver as number, it: (g.items as J[]).find((i) => i.question_id === S.p.q[3])! }; };
/** 가짜 AI 채점: 점수와 표시를 넣고 판을 올린다(서버의 AI 채점이 하는 것과 같은 칸) */
const aiPut = async (n: string, score: number) => { const { it } = await four(n); await db`update assess.item_scores set score = ${score}, ai_graded = true, ai_failed = false, updated_by = 'ai' where attempt_id = ${S.ids[n]} and item_id = ${it.item_id}`; await db`update assess.attempts set ver = ver + 1 where id = ${S.ids[n]}`; };
const open = async (p: Page, n: string) => { await openAs(p, "owner@test.kr", `/#/${WS}/diag/grading?p=${S.p.pid}`); await p.getByTestId("diag-grading").locator("tr", { hasText: n }).getByRole("button", { name: /채점/ }).first().click(LOAD); const d = p.getByRole("dialog", { name: "채점" }); await expect(d).toContainText(n, LOAD); return d; };

test("AI 가 매긴 점수를 내가 고치는 사이 다른 분이 먼저 고침: 그분 점수가 보이고 내 점수는 아래 글로 · 다시 저장해도 덮지 않음", async ({ page }) => {
  const n = "가상매김"; await aiPut(n, 1); const d = await open(page, n), cell = page.getByTestId("diag-score-4"); await expect(cell).toHaveValue("1"); await cell.fill("2");
  const o = await four(n); await call("diagGradeSave", { attempt_id: S.ids[n], ver: o.ver, scores: { [o.it.item_id]: 3.5 } });
  await page.getByTestId("diag-grade-save").click(); await expect(d).toContainText("그사이 다른 분이 이 채점을 고쳤습니다", LOAD);
  await expect(cell, "다른 분이 매긴 점수").toHaveValue("3.5"); await expect(page.getByTestId("diag-mine-4")).toHaveText("내가 친 2점은 저장되지 않음");
  await shot(page, "1_그분점수"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "1_그분점수_1280");
  await expect(page.getByTestId("diag-grade-save"), "보낼 내 점수가 남지 않음").toBeDisabled();
  await page.getByTestId("diag-score-3").fill("1"); await page.getByTestId("diag-grade-save").click(); await expect(d).toContainText("저장했습니다", LOAD); expect((await four(n)).it.score, "다른 문항을 넣고 다시 저장해도 그분 점수").toBe(3.5);
});

test("빈 점수를 내가 치는 사이 AI 가 채움: 내가 친 점수가 칸에 남고, 다시 저장하면 내 점수", async ({ page }) => {
  const n = "가상빈칸"; expect((await four(n)).it.score, "AI 를 부르지 않아 빈 점수").toBeNull(); const d = await open(page, n), cell = page.getByTestId("diag-score-4"); await expect(cell).toHaveValue(""); await cell.fill("2"); await aiPut(n, 1);
  await page.getByTestId("diag-grade-save").click(); await expect(d).toContainText("내가 친 점수는 칸에 남겨 두었습니다", LOAD); await expect(cell).toHaveValue("2"); await expect(page.getByTestId("diag-mine-4")).toHaveCount(0);
  await page.getByTestId("diag-grade-save").click(); await expect(d).toContainText("저장했습니다", LOAD); expect((await four(n)).it.score).toBe(2);
});

test("빈 점수를 내가 치는 사이 AI 가 채우고 다른 분이 또 고침: 그분 점수가 보이고 내 점수는 아래 글로 · 다시 저장해도 덮지 않음", async ({ page }) => {
  const n = "가상채운뒤", d = await open(page, n), cell = page.getByTestId("diag-score-4"); await expect(cell).toHaveValue(""); await cell.fill("2"); await aiPut(n, 1);
  const o = await four(n); await call("diagGradeSave", { attempt_id: S.ids[n], ver: o.ver, scores: { [o.it.item_id]: 3.5 } });
  await page.getByTestId("diag-grade-save").click(); await expect(d).toContainText("그사이 다른 분이 이 채점을 고쳤습니다", LOAD);
  await expect(cell, "다른 분이 매긴 점수").toHaveValue("3.5"); await expect(page.getByTestId("diag-mine-4")).toHaveText("내가 친 2점은 저장되지 않음");
  await shot(page, "2_채운뒤_그분점수"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "2_채운뒤_그분점수_1280");
  await expect(page.getByTestId("diag-grade-save"), "보낼 내 점수가 남지 않음").toBeDisabled(); expect((await four(n)).it.score).toBe(3.5);
});

test("AI 가 매기지 않은 문항: 전처럼 다른 분이 고친 점수가 보이고 내 점수는 아래 글로 · 나만 고친 문항은 칸에 남음", async ({ page }) => {
  const n = "가상손매김", d = await open(page, n); await page.getByTestId("diag-score-4").fill("2"); await page.getByTestId("diag-score-2").fill("0.5");
  const o = await four(n); await call("diagGradeSave", { attempt_id: S.ids[n], ver: o.ver, scores: { [o.it.item_id]: 3 } });
  await page.getByTestId("diag-grade-save").click(); await expect(d).toContainText("내가 친 점수는 칸에 남겨 두었습니다", LOAD);
  await expect(page.getByTestId("diag-score-4")).toHaveValue("3"); await expect(page.getByTestId("diag-mine-4")).toHaveText("내가 친 2점은 저장되지 않음"); await expect(page.getByTestId("diag-score-2")).toHaveValue("0.5");
  await page.getByTestId("diag-grade-save").click(); await expect(d).toContainText("저장했습니다", LOAD); expect((await four(n)).it.score).toBe(3);
});
