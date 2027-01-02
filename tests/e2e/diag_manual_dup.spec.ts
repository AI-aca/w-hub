// 온라인 진단 › 점수 직접 넣기: 이 시험지에 이름 · 응시일 · 총점이 같은 기록이 이미 있으면 한 번 묻는다(목록 90번). 막지는 않는다 — 이름이 같은 다른 학생일 수 있다.
//   자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { heard, holdAnswers, listen } from "./slow_kit";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("diag_manual_dup"), DAY = "2026-03-02";
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "md"); S.p = await diagPaper(rq, S.T.owner, "가상 겹친시험", 40);
  for (const grade of ["중2", "중3"]) await apiCall(rq, "diagClassesSave", { grade, stamp: "0", rows: [{ name: `가상${grade}A반`, is_below: false }] }, S.T.owner, WS); // 등록 학급이 있어야 학년이 고르기 칸
  for (const [i, n] of ["가상하나", "가상두리", "가상세찬", "가상네모"].entries()) await apiCall(rq, "diagManualSave", { paper_id: S.p.pid, client_key: `e2e${Date.now()}md${i}`, values: { taker_name: n, grade: "중2", class_name: "", test_date: DAY, mode: "sections", items: {}, sections: { Reading: 1 } } }, S.T.owner, WS);
  await rq.dispose();
});
let count: (n: string) => Promise<number>;
test.beforeEach(async ({ request, page }) => { await page.setViewportSize({ width: 1707, height: 897 }); count = async (n) => ((await apiCall(request, "diagAttempts", { paper_id: S.p.pid }, S.T.owner, WS)).rows as J[]).filter((r) => r.taker_name === n).length; });
const enter = async (p: Page) => { await openAs(p, "md-dm@test.kr", `/#/${WS}/diag/manual?p=${S.p.pid}`, 45_000); await expect(p.getByTestId("diag-man-list")).toContainText("가상하나", LOAD); await listen(p); await p.getByTestId("diag-man-sections").click(); };
const nm = (p: Page) => p.getByTestId("diag-man-name"), pt = (p: Page) => p.getByLabel("독해 점수", { exact: true }), go = (p: Page) => p.getByTestId("diag-man-save");
/** 학년 중3: 이 시험지의 대상 학년(중2)과 달라 한 번 묻는다. 넣은 뒤에는 중3 이 남아 있어 묻지 않는다 */
const third = async (p: Page) => { const g = p.locator("select[data-testid=diag-man-grade]"); await expect(g).toHaveValue(/중[23]/, LOAD); if (await g.inputValue() === "중3") return; await g.selectOption("중3"); await p.getByRole("dialog", { name: "학년 바꾸기" }).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect(g).toHaveValue("중3"); };
const fill = async (p: Page, n: string, s = "1", day = DAY) => { await nm(p).fill(n); await third(p); await p.locator('.diag input[type="date"]').fill(day); await pt(p).fill(s); };
const asked = (p: Page) => p.getByRole("dialog", { name: "같은 기록이 이미 있습니다" });
const both = async (p: Page, name: string) => { for (const [width, height] of [[1280, 800], [1707, 897]]) { await p.setViewportSize({ width, height }); await shot(p, `${name}_${width}`); } };

test("1 같은 기록을 또 넣음 → 이미 있는 기록을 보이며 물음 · [취소]면 넣지 않고 쓴 값이 남음 · [하나 더 넣기]면 들어감", async ({ page }) => {
  await enter(page); await fill(page, "가상하나"); await go(page).click();
  await expect(asked(page)).toContainText("이름 · 응시일 · 총점이 같은 기록이 이미 있습니다", LOAD); await expect.soft(asked(page)).toContainText(/가상하나 · 중2 · 학급 없음 · \d{4}-\d\d-\d\d \(.\) \d\d:\d\d에 넣음/);
  await both(page, "1_묻는_창"); await asked(page).getByRole("button", { name: "취소" }).click(); await expect(asked(page)).toHaveCount(0);
  await expect.soft(nm(page)).toHaveValue("가상하나"); await expect.soft(pt(page)).toHaveValue("1"); expect.soft([await count("가상하나"), (await heard(page)).filter((t) => t.includes("넣었습니다"))]).toEqual([1, []]);
  await go(page).click(); await asked(page).getByRole("button", { name: "하나 더 넣기" }).click();
  await expect.poll(async () => (await heard(page)).some((t) => t.includes("넣었습니다.")), LOAD).toBe(true); await expect.soft(nm(page), "넣은 뒤 칸을 비움").toHaveValue(""); expect.soft(await count("가상하나")).toBe(2);
});

test("2 점수나 응시일이 다르면 묻지 않음 · 고치기에서도 묻지 않음", async ({ page }) => {
  await enter(page);
  for (const [s, d] of [["2", DAY], ["1", "2026-03-09"]]) { const was = await count("가상두리"); await fill(page, "가상두리", s, d); await go(page).click(); await expect.poll(() => count("가상두리"), LOAD).toBe(was + 1); await expect(nm(page)).toHaveValue("", LOAD); await expect.soft(asked(page)).toHaveCount(0); }
  await page.getByTestId("diag-man-list").locator("tr", { hasText: "가상두리" }).filter({ hasText: "03-09" }).getByRole("button", { name: "고치기" }).click(); await expect(nm(page)).toHaveValue("가상두리", LOAD);
  await page.locator('.diag input[type="date"]').fill(DAY); await go(page).click(); await expect(nm(page)).toHaveValue("", LOAD); await expect.soft(asked(page)).toHaveCount(0);
});

test("3 [하나 더 넣기]의 답만 끊김 → 다시 [넣기]를 눌러도 또 묻지 않고 하나만 더 들어 있음", async ({ page }) => {
  await enter(page); await fill(page, "가상세찬"); let cut = 0;
  await page.route(`${API}**`, async (r) => { const b = r.request().postDataJSON?.() as J | null; if (b?.action !== "diagManualSave" || b.dup_ok !== true || cut) return r.fallback(); cut++; await r.fetch(); await r.abort("internetdisconnected"); });
  await go(page).click(); await asked(page).getByRole("button", { name: "하나 더 넣기" }).click();
  await expect.poll(() => count("가상세찬"), LOAD).toBe(2); await expect(go(page)).toBeEnabled(LOAD);
  if (await nm(page).inputValue()) { await go(page).click(); await expect(nm(page)).toHaveValue("", LOAD); }
  expect(cut).toBe(1); await expect.soft(asked(page)).toHaveCount(0); expect.soft(await count("가상세찬")).toBe(2);
});

test("4 묻는 답을 기다리는 사이 다음 학생을 침 → 물음은 보낸 학생 · 들어간 뒤에도 친 것이 남음", async ({ page }) => {
  await enter(page); await fill(page, "가상네모"); const h = await holdAnswers(page, ["diagManualSave"]);
  await go(page).click(); await h.wait(1); await nm(page).fill("가상다음"); await h.free();
  await expect(asked(page)).toContainText("가상네모", LOAD); await asked(page).getByRole("button", { name: "하나 더 넣기" }).click();
  await expect.poll(() => count("가상네모"), LOAD).toBe(2); await expect.soft(nm(page)).toHaveValue("가상다음", LOAD); expect.soft(await count("가상다음")).toBe(0);
});
