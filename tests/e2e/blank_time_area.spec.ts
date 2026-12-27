// 시연 준비에서 찾은 틀린 곳 42 · 46 을 써 본 차례 그대로:
//   42 시험지 제한 시간을 비우면 말없이 0 이 되지 않고 적게 함 — 46 모의고사 영역 이름을 바꾸면 문항 표에도 바로 새 이름.
// 자료는 모두 지어낸 가상 자료(시험 DB).
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs as open, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ timeout: 180_000 });
const expect = base.configure({ timeout: 20_000 });
const db = testDb(), S: J = {}, OWNER = "owner@test.kr", shot = shooter("blank_time_area");
test.afterAll(() => db.end());
const openAs = async (page: Page, path: string) => { await page.setViewportSize({ width: 1707, height: 897 }); await open(page, OWNER, path, 90_000); };
const url = (scr: string) => `/#/${WS}/diag/${scr}?p=${S.p.pid}`;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  resetDb();
  S.T = await diagAccounts(request, "ff");
  S.p = await diagPaper(request, S.T.owner, "가상 네 영역 진단", 40); // 듣기 · 문법 · 독해 · 작문(어휘 문항 없음), 만점 10
});

test("42 시험지: 제한 시간을 비우면 저장하지 않고 적게 함 · 0 은 제한 없음 · 복사 창도 같음", async ({ page }) => {
  await openAs(page, url("papers"));
  const at = async () => (await db`select time_limit_min::int as t from bank.papers where id = ${S.p.pid}`)[0].t;
  const go = () => page.getByTestId("diag-papers").getByRole("button", { name: "가상 네 영역 진단 설정", exact: true }).click();
  await go();
  const d = page.getByRole("dialog", { name: "시험지 고치기" }), min = d.getByLabel("제한 시간(분)");
  await expect(min).toHaveValue("40");
  await min.fill("");
  await d.getByTestId("diag-paper-save").click();
  await page.waitForTimeout(800);
  await shot(page, "42_제한시간_비움");
  expect(await at(), "비운 채로는 저장되지 않음").toBe(40);
  await expect(d.getByRole("alert")).toContainText("제한 시간(분)을 적어 주세요. 시간을 제한하지 않으려면 0을 적습니다.");
  await min.fill("0");
  await d.getByTestId("diag-paper-save").click();
  await expect.poll(at).toBe(0);
  await expect(d).toHaveCount(0);
  await go(); await min.fill("50"); await d.getByTestId("diag-paper-save").click();
  await expect.poll(at).toBe(50);
  await expect(d).toHaveCount(0);
  await go(); await d.getByTestId("diag-paper-copy").click();
  const c = page.getByRole("dialog", { name: "시험지 복사" });
  await c.getByLabel("제한 시간(분)").fill("");
  await c.locator(".df .btn.pri").click();
  await expect(c.getByRole("alert")).toContainText("제한 시간(분)을 적어 주세요.");
  expect((await db`select count(*)::int as n from bank.papers where name like '가상 네 영역 진단%'`)[0].n).toBe(1);
  await c.getByLabel("제한 시간(분)").fill("30");
  await c.locator(".df .btn.pri").click();
  await expect.poll(async () => (await db`select time_limit_min::int as t from bank.papers where name = '가상 네 영역 진단 (복사본)'`)[0]?.t).toBe(30);
});

test("46 모의고사 설정: 영역 이름을 바꾸면 문항 표에도 바로 새 이름(새로 고침 없이) · 이어서 문항 영역 고르기도 저장", async ({ page, request }) => {
  await db`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`;
  const call = (a: string, b: J = {}) => apiCall(request, a, b, S.T.owner, "weiz");
  const id = (await call("mockCreate", { school_year: 2026, round: 1, title: "가상 영역 모의" })).id, g = await call("mockGet", { id });
  await call("mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2026, round: 1, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "", areas: { math: ["가상대수", "가상기하"], sci: ["가상물리"] },
    in_mock_total: true, cutoffs: g.cutoffs, items: { math: [{ no: "1", area: "가상대수", max: 10 }, { no: "2", area: "가상기하", max: 10 }], sci: [] } });
  await openAs(page, `/#/weiz/mock/${id}/settings`);
  const names = page.getByLabel("수학 영역", { exact: true }), one = page.getByLabel("수학 1번 영역", { exact: true });
  await expect(one).toHaveValue("가상대수");
  await names.fill("가상대수학, 가상기하"); await names.blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await page.waitForTimeout(1500);
  await shot(page, "46_영역이름");
  await expect(one).toHaveValue("가상대수학", { timeout: 1_000 });
  expect(await one.locator("option").allTextContents()).toEqual(["-", "가상대수학", "가상기하"]);
  await one.selectOption("가상기하");
  await expect.poll(async () => (await call("mockGet", { id })).items.math[0].area).toBe("가상기하");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await page.reload();
  await expect(one).toHaveValue("가상기하");
});
