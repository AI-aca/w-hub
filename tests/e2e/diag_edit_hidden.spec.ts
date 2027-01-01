// 온라인 진단 › 응시 기록을 학년이나 해로 거른 채 [고치기]로 그 조건에서 벗어나게 고침(틀316 · 목록 91번): 줄이 말없이 사라지지 않고 왜 안 보이는지 알림에 적히며,
//   그 학년 · 그 해의 마지막 기록이었어도 거름 칸에 고른 값이 그대로 보인다. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { heard, listen } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("diag_edit_hidden");
/** [이름, 학년, 응시일] — 중1 과 2024년은 한 명뿐 */
const KIDS = [["가상하나", "중2", "2026-03-02"], ["가상두리", "중2", "2026-03-03"], ["가상세찬", "중3", "2025-03-02"], ["가상네모", "중3", "2025-03-03"], ["가상홀로", "중1", "2024-03-02"]] as const;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "eh"); S.p = await diagPaper(rq, S.T.owner, "가상 거른시험", 40);
  for (const grade of ["중1", "중2", "중3"]) await apiCall(rq, "diagClassesSave", { grade, stamp: "0", rows: [{ name: `가상${grade}A반`, is_below: false }] }, S.T.owner, WS); // 등록 학급이 있어야 학년이 고르기 칸
  for (const [i, [taker_name, grade, test_date]] of KIDS.entries()) await apiCall(rq, "diagManualSave", { paper_id: S.p.pid, client_key: `e2e${Date.now()}eh${i}`, values: { taker_name, grade, class_name: "", test_date, mode: "sections", items: {}, sections: { Reading: 1 } } }, S.T.owner, WS);
  await rq.dispose();
});
const list = (p: Page) => p.getByTestId("diag-attempts"), line = (p: Page, n: string) => list(p).locator("tbody tr", { hasText: n });
const year = (p: Page) => p.getByTestId("diag-att-year"), grade = (p: Page) => p.getByTestId("diag-att-grade");
const picked = (x: ReturnType<typeof year>) => x.evaluate((e) => (e as HTMLSelectElement).selectedOptions[0]?.text ?? "(빈칸)");
const both = async (p: Page, name: string) => { for (const [width, height] of [[1280, 800], [1707, 897]]) { await p.setViewportSize({ width, height }); await shot(p, `${name}_${width}`); } };
const enter = async (p: Page) => { await p.setViewportSize({ width: 1707, height: 897 }); await openAs(p, "eh-de@test.kr", `/#/${WS}/diag/attempts?p=${S.p.pid}`, 45_000); await expect(line(p, "가상홀로")).toBeVisible(LOAD); await listen(p); };
/** 그 학생의 [고치기] 창에서 한 칸을 고쳐 저장 → 그때 뜬 알림 */
const edit = async (p: Page, n: string, fix: (d: ReturnType<Page["getByRole"]>) => Promise<unknown>) => {
  const was = (await heard(p)).length, d = p.getByRole("dialog", { name: "응시 기록 고치기", exact: true });
  await line(p, n).getByRole("button", { name: `${n} 고치기` }).click(); await fix(d); await d.getByTestId("diag-att-save").click(); await expect(d).toHaveCount(0, LOAD);
  return (await heard(p)).slice(was).at(-1); // 알림 상자가 바뀔 때마다 모으므로 떠 있던 것이 또 모인다 — 마지막 것
};

test("1 학년으로 거른 채 학년을 고침 → 줄이 안 보이는 까닭을 알림 · 거름에 맞게 남으면 알리지 않음", async ({ page }) => {
  await enter(page); await grade(page).selectOption("중2"); await expect(line(page, "가상")).toHaveCount(2);
  expect.soft(await edit(page, "가상두리", (d) => d.getByTestId("diag-att-name").fill("가상두리새")), "그대로 보이는 줄").toBe("저장했습니다.");
  expect.soft(await edit(page, "가상하나", (d) => d.getByTestId("diag-att-grade-in").selectOption("중3"))).toBe("저장했습니다. 지금은 중2만 보고 있어 표에 없습니다.");
  await both(page, "1_학년을_고친_뒤"); await expect(line(page, "가상하나")).toHaveCount(0);
  await grade(page).selectOption(""); await expect(line(page, "가상하나")).toContainText("중3");
});

test("2 해로 거른 채 응시일을 고침 · 학년과 해를 함께 거른 채 둘 다 고침", async ({ page }) => {
  await enter(page); await year(page).selectOption("2025");
  expect.soft(await edit(page, "가상세찬", (d) => d.locator('input[type="date"]').fill("2026-04-01"))).toBe("저장했습니다. 지금은 2025년만 보고 있어 표에 없습니다.");
  await grade(page).selectOption("중3");
  expect.soft(await edit(page, "가상네모", async (d) => { await d.locator('input[type="date"]').fill("2026-04-02"); await d.getByTestId("diag-att-grade-in").selectOption("중2"); })).toBe("저장했습니다. 지금은 2025년 · 중3만 보고 있어 표에 없습니다.");
});

test("3 그 학년 · 그 해의 마지막 기록을 고침 → 거름 칸에 고른 값이 그대로 보이고, 모두로 바꾸면 다시 보임", async ({ page }) => {
  await enter(page); await year(page).selectOption("2024"); await grade(page).selectOption("중1"); await expect(line(page, "가상")).toHaveCount(1);
  await edit(page, "가상홀로", async (d) => { await d.locator('input[type="date"]').fill("2026-04-03"); await d.getByTestId("diag-att-grade-in").selectOption("중2"); });
  expect.soft([await picked(year(page)), await picked(grade(page))], "고른 거름").toEqual(["2024년", "중1"]);
  await both(page, "3_마지막_기록을_고친_뒤"); await expect(list(page)).toContainText("고른 연도·학년에 맞는 기록이 없습니다.");
  await year(page).selectOption(""); await grade(page).selectOption(""); await expect(line(page, "가상홀로")).toContainText("중2");
});
