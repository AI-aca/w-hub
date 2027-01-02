// 일별 보고의 고르기 칸(구분 · 유형 · 학년 · 비용 구분)을 펼쳐 둔 사이 다른 분이 그 칸을 바꿈(틀362): 내 앞 칸의 저장이 끝나 그날 표를 새로 받으면 화면 값은 다른 분의 새 값이 된다.
//   그때 고른 값으로 말없이 덮지 않고 두 값을 보여 고르게 해야 한다(구분이 말없이 덮이면 그날 학생수가 달라진다). 고치기 전: 묻지 않고 덮었다. 자료는 모두 지어낸 가상 자료.
//   앞 칸을 고르고 곧바로 다음 칸을 마우스로 펼치는 차례 그대로 밟는다(다음 칸을 누름 → 앞 칸을 떠남 → 다음 칸이 펼쳐짐).
import { execFileSync } from "node:child_process";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, repCounts, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = shooter("daily_pick_seen");
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, OWNER, "가상원장");
  await apiCall(rq, "dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, S.owner, WS);
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`));

const cell = (p: Page, n: number, f: string) => p.getByLabel(`${n}번째 줄 ${f}`, { exact: true });
const cost = (p: Page, n: number, f: string) => p.getByLabel(`비용 ${n}번째 줄 ${f}`, { exact: true });
const put = async (d: string, name: string, v: J = {}): Promise<J> => (await call("dailyEntrySave", { day: d, values: { type: "new", course: "regular", amount: 100000, student_name: name, ...v } })).row;
const day = async (d: string) => await call("dailyDay", { day: d });
const row = async (d: string, name: string): Promise<J> => ((await day(d)).rows as J[]).find((r) => r.student_name === name)!;
/** 다른 분이 그 줄을 고침(지금 판으로) */
const other = async (d: string, name: string, values: J) => { const r = await row(d, name), x = await call("dailyEntrySave", { id: r.id, ver: r.ver, values }); expect(x.conflict, "다른 분의 고침이 들어감").toBeUndefined(); };
const enter = async (p: Page, d: string) => { await openAs(p, OWNER, `/#/${WS}/daily/day?d=${d}`, 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
const box = (p: Page) => p.locator("dialog[open]").filter({ has: p.getByTestId("daily-conflict") });
const saved = (p: Page) => expect(p.locator(".savest.ok")).toHaveText("저장됨", LOAD);
const keep = (p: Page) => box(p).getByRole("button", { name: "그대로 두기" }).click();

/** 첫 줄 학년을 고름(저장 답은 붙듦) → x 칸을 펼침 → 그사이 다른 분이 그 칸을 바꿈 → 답이 와 표를 새로 받음(화면 값 = 다른 분 값) → 고름 */
async function across(p: Page, x: Locator, change: () => Promise<unknown>, theirs: string, mine: string): Promise<void> {
  const h = await holdAnswers(p, ["dailyEntrySave"]);
  await cell(p, 1, "학년").focus(); await cell(p, 1, "학년").selectOption("2"); await h.wait(1);
  await x.click();
  await change(); await h.free();
  await expect(x, "다른 분의 새 값이 화면에 실려 옴").toHaveValue(theirs, LOAD);
  await x.selectOption(mine);
}

test("1 구분: 펼쳐 둔 사이 다른 분이 퇴원으로 바꿈 → 재등록을 고르면 두 값을 묻고, [그대로 두기]면 퇴원 · 학생수도 그대로", async ({ page }) => {
  const D = "2026-03-03"; await put(D, "가상구분하나"); await put(D, "가상구분둘"); await enter(page, D);
  await across(page, cell(page, 2, "구분"), () => other(D, "가상구분둘", { type: "quit" }), "quit", "re");
  await expect(box(page), "덮지 않고 묻는다").toBeVisible(LOAD); await expect(box(page)).toContainText("퇴원"); await expect(box(page)).toContainText("재등록"); await shot(page, "1_구분");
  await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "1_구분_1280"); await page.setViewportSize({ width: 1707, height: 897 });
  expect((await row(D, "가상구분둘")).type, "고르기 전에는 다른 분 값 그대로").toBe("quit");
  await keep(page); await expect(cell(page, 2, "구분")).toHaveValue("quit", LOAD);
  expect((await row(D, "가상구분둘")).type).toBe("quit");
  expect((await repCounts(page, "당일 학생수"))[0], "정규 = 100 + 신규 1 − 퇴원 1").toBe(100);
});

test("2 유형: 다른 분이 별도로 바꿈 → 특강을 고르면 묻고, [내 값으로 바꾸기]면 특강", async ({ page }) => {
  const D = "2026-03-04"; await put(D, "가상유형하나"); await put(D, "가상유형둘"); await enter(page, D);
  await across(page, cell(page, 2, "유형"), () => other(D, "가상유형둘", { course: "separate" }), "separate", "special");
  await expect(box(page)).toBeVisible(LOAD); await expect(box(page)).toContainText("별도"); await expect(box(page)).toContainText("특강"); await shot(page, "2_유형");
  await box(page).getByRole("button", { name: "내 값으로 바꾸기" }).click();
  await expect.poll(async () => (await row(D, "가상유형둘")).course, LOAD).toBe("special");
});

test("3 학년: 다른 분이 3학년으로 바꿈 → 1학년을 고르면 묻는다", async ({ page }) => {
  const D = "2026-03-05"; await put(D, "가상학년하나"); await put(D, "가상학년둘"); await enter(page, D);
  await across(page, cell(page, 2, "학년"), () => other(D, "가상학년둘", { grade: 3 }), "3", "1");
  await expect(box(page)).toBeVisible(LOAD); await shot(page, "3_학년"); await keep(page);
  await page.waitForTimeout(1000); expect((await row(D, "가상학년둘")).grade).toBe(3);
});

test("4 비용 구분: 다른 분이 바꿈 → 고르면 묻는다", async ({ page }) => {
  const D = "2026-03-06"; await put(D, "가상비용하나");
  const methods = async (l: string[]) => { const s = (await call("dailySettingsGet")).settings; await call("dailySettingsSave", { ver: s.ver, expense_methods: l }); return s.expense_methods as string[]; };
  const way = ["가상 법인카드", "가상 계좌이체", "가상 현금"], was = await methods(way); // 처음에는 구분이 하나뿐
  await call("dailyExpenseSave", { day: D, values: { method: way[0], amount: 5000, note: "가상 비품" } }); await enter(page, D);
  const change = async () => { const x = ((await day(D)).expenses as J[])[0]; await call("dailyExpenseSave", { id: x.id, ver: x.ver, values: { method: way[1] } }); };
  await across(page, cost(page, 1, "구분"), change, way[1], way[2]);
  await expect(box(page)).toBeVisible(LOAD); await expect(box(page)).toContainText(way[1]); await expect(box(page)).toContainText(way[2]); await shot(page, "4_비용"); await keep(page);
  await page.waitForTimeout(1000); expect(((await day(D)).expenses as J[])[0].method).toBe(way[1]); await methods(was); // 뒤 시험을 위해 되돌림
});

test("5 묻지 않아야 할 때: 다른 분 값을 본 뒤에 펼쳐 고름 · 혼자 구분 → 유형 → 학년을 답이 오기 전에 잇달아 고르고 다시 고침", async ({ page }) => {
  const D = "2026-03-09"; await put(D, "가상혼자하나"); await put(D, "가상혼자둘"); await enter(page, D);
  const h = await holdAnswers(page, ["dailyEntrySave"]);
  await cell(page, 1, "학년").focus(); await cell(page, 1, "학년").selectOption("2"); await h.wait(1);
  await other(D, "가상혼자둘", { type: "quit" }); await h.free(); await expect(cell(page, 2, "구분")).toHaveValue("quit", LOAD);
  await cell(page, 2, "구분").click(); await cell(page, 2, "구분").selectOption("re"); await saved(page);
  await expect.poll(async () => (await row(D, "가상혼자둘")).type, LOAD).toBe("re");
  const g = await holdAnswers(page, ["dailyEntrySave"]);
  await cell(page, 2, "구분").click(); await cell(page, 2, "구분").selectOption("diag"); await g.wait(1); // 진단: 유형 · 금액이 함께 바뀜
  await cell(page, 2, "학년").click(); await cell(page, 2, "학년").selectOption("3");
  await cell(page, 2, "구분").click(); await g.free(); await saved(page);
  await cell(page, 2, "구분").selectOption("new"); await cell(page, 2, "유형").click(); await cell(page, 2, "유형").selectOption("special"); await saved(page);
  await expect.poll(async () => { const r = await row(D, "가상혼자둘"); return [r.type, r.course, r.grade]; }, LOAD).toEqual(["new", "special", 3]);
  await expect(box(page)).toHaveCount(0); await quiet(page, "혼자 이어 고친 것 · 보고 고친 것은 묻지 않음");
});
