// 일일보고를 열어 둔 채 다른 메뉴에 다녀오면 그 보고를 새로 받는다(목록 124번): 그사이 다른 분이 넣은 줄이 안 보여 같은 줄을 또 넣던 것.
//   쓰던 줄과 고른 날짜는 그대로 남고, 머무는 동안에는 더 받지 않는다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers, listen, quiet } from "./slow_kit";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("daily_come_back");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const rq = await playwright.request.newContext(); S.owner = await token(rq, OWNER, "가상원장"); await apiCall(rq, "dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, S.owner, WS); await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`));
/** 다른 분이 그날에 새 줄을 넣음 */
const put = async (d: string, name: string, amount = 100000) => { await call("dailyEntrySave", { day: d, values: { type: "new", course: "regular", amount, student_name: name } }); };
const names = async (d: string): Promise<string[]> => ((await call("dailyDay", { day: d })).rows as J[]).map((r) => r.student_name);
const cell = (p: Page, n: number, f: string) => p.getByLabel(`${n}번째 줄 ${f}`, { exact: true });
const shown = (p: Page) => p.locator("[data-testid=daily-rows-card] input[aria-label$='번째 줄 학생']").evaluateAll((a) => a.map((x) => (x as HTMLInputElement).value));
const open = async (p: Page, s: string, d: string) => { await openAs(p, OWNER, `/#/${WS}/daily/${s}?d=${d}`, 45_000); await listen(p); };
const menu = (p: Page, name: string) => p.locator("nav.menu").getByRole("link", { name, exact: true }).click();
const away = async (p: Page) => { await menu(p, "홈"); await expect(p).toHaveURL(new RegExp(`#/${WS}/?(home.*)?$`), LOAD); await expect(p.locator(".daily-date")).toHaveCount(0); };
const back = async (p: Page, d: string) => { await expect(p.getByLabel("날짜", { exact: true }), "고른 날짜는 그대로").toHaveValue(d, LOAD); await expect(p.locator(".loading")).toHaveCount(0, LOAD); };
/** 그 동작을 부른 수 */
const count = (p: Page, a: string) => { const c = { n: 0 }; p.on("request", (r) => { if (r.url().startsWith(API) && (r.postDataJSON?.() as J | null)?.action === a) c.n++; }); return c; };

test("1 일별: 홈에 다녀온 사이 다른 분이 줄을 넣음 → 돌아오면 그 줄이 보여 같은 줄을 또 넣지 않음", async ({ page }) => {
  const D = "2026-03-03"; await put(D, "가상먼저"); await open(page, "day", D); await expect.poll(() => shown(page), LOAD).toEqual(["가상먼저"]);
  await away(page); await put(D, "가상겹침", 230000); await menu(page, "일일보고"); await back(page, D); await page.waitForTimeout(2000);
  const rows = await shown(page); await shot(page, "1_돌아온_일별");
  if (!rows.includes("가상겹침")) { // 안 보이면 선생님이 하시는 대로 그 줄을 넣는다
    await page.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click(); await cell(page, 2, "유형").selectOption({ label: "정규" }); await cell(page, 2, "학생").fill("가상겹침"); await cell(page, 2, "학생").press("Tab"); await cell(page, 2, "수강료").fill("230000"); await cell(page, 2, "수강료").press("Tab"); await page.waitForTimeout(2000); await shot(page, "1_또_넣음");
  }
  expect.soft(rows, "돌아온 화면의 줄").toEqual(["가상먼저", "가상겹침"]); expect(await names(D), "들어간 줄").toEqual(["가상먼저", "가상겹침"]); await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "1_돌아온_일별_1280");
});

test("2 일별: 쓰다 만 줄을 두고 다녀옴(뒤로 가기) → 쓰던 글 · 고른 날짜는 그대로, 다른 분의 줄도 보임 · 이어서 쓰면 한 줄로 들어감", async ({ page }) => {
  const A = "2026-03-09", D = "2026-03-10"; await open(page, "day", A); await page.getByRole("button", { name: "다음 날", exact: true }).click(); await back(page, D);
  await page.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click(); await cell(page, 1, "학생").fill("가상쓰던이"); await cell(page, 1, "학생").press("Tab"); await cell(page, 1, "기록").fill("가상 쓰던 글"); await cell(page, 1, "기록").press("Tab");
  await away(page); await put(D, "가상다른분"); await page.goBack(); await back(page, D); await expect.poll(async () => [...await shown(page)].sort(), { message: "다른 분의 줄과 쓰던 줄", ...LOAD }).toEqual(["가상다른분", "가상쓰던이"]);
  await expect.soft(cell(page, 2, "기록"), "쓰던 글").toHaveValue("가상 쓰던 글"); await shot(page, "2_쓰던_줄"); await cell(page, 2, "유형").selectOption({ label: "정규" }); await expect.poll(async () => (await names(D)).sort(), LOAD).toEqual(["가상다른분", "가상쓰던이"]); await quiet(page, "혼자 쓰는 글에 부딪힘 없음");
});

for (const [s, D, ko] of [["week", "2026-04-07", "주별"], ["month", "2026-05-06", "월별"]] as const) {
  test(`3 ${ko}: 홈에 다녀온 사이 다른 분이 줄을 넣음 → 돌아오면 새 수강료`, async ({ page }) => {
    const fee = async () => Number(((await call(s === "week" ? "dailyWeek" : "dailyMonth", { day: D })).report as J).feeIn.total).toLocaleString();
    await put(D, `가상${ko}`, 110000); await open(page, s, D); await expect(page.locator(".content")).toContainText(await fee(), LOAD);
    await away(page); await put(D, `가상${ko}둘`, 345000); const now = await fee(); await page.goBack(); await expect(page).toHaveURL(new RegExp(`/daily/${s}`), LOAD); await expect(page.locator(".content"), "새 수강료 합").toContainText(now, LOAD); await shot(page, `3_돌아온_${ko}`);
  });
}

test("4 머무는 동안에는 더 받지 않음 · 늦게 온 새 보고가 그사이 친 글을 지우지 않음", async ({ page }) => {
  const D = "2026-06-02"; await put(D, "가상유월"); await open(page, "day", D); await expect.poll(() => shown(page), LOAD).toEqual(["가상유월"]); await away(page); const c = count(page, "dailyDay"), h = await holdAnswers(page, ["dailyDay"]);
  await menu(page, "일일보고"); await h.wait(1); await cell(page, 1, "기록").fill("가상 돌아와 친 글"); await h.free(); await page.waitForTimeout(2000); await expect.soft(cell(page, 1, "기록"), "치던 글").toHaveValue("가상 돌아와 친 글"); expect.soft(c.n, "돌아와서 한 번만 받음").toBe(1);
  await cell(page, 1, "기록").press("Tab"); await expect.poll(async () => ((await call("dailyDay", { day: D })).rows as J[])[0].memo, LOAD).toBe("가상 돌아와 친 글"); await quiet(page, "혼자 쓰는 글에 부딪힘 없음");
});
