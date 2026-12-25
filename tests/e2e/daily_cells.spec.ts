// 일일보고 › 두 사람이 같은 줄을 함께 고침(창 둘): 다른 칸이면 창 없이 둘 다 남고, 같은 칸이면 전처럼 충돌 창이 뜬다.
//   보는 것: 그날 줄·비용 줄의 다른 칸 · 같은 칸(내 값으로 / 그대로 두기) · 저장이 오가는 사이 고친 칸 · 끊겨 보관한 칸 · 함께 정해지는 칸(진단으로 바뀐 줄의 금액).
//   같은 순간 여럿의 저장은 서버 시험(tests/server/daily_race_test.ts)이 본다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { conflictLook } from "./conflict_kit";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { secondWindow, sent } from "./save_walk_kit";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 90_000 });
test.beforeAll(resetDb);
const shot = shooter("daily_cells");
const WS = "yonsei", ME = "owner@test.kr";
const S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}): Promise<J> => apiCall(rq, action, body, S.owner, WS);
const url = (d: string) => `/#/${WS}/daily/day?d=${d}`;
const cell = (p: Page, f: string) => p.getByLabel(`1번째 줄 ${f}`, { exact: true });
const xcell = (p: Page, f: string) => p.getByLabel(`비용 1번째 줄 ${f}`, { exact: true });
const box = (p: Page) => p.locator("dialog[open]").filter({ has: p.getByTestId("daily-conflict") });
const put = async (p: Page, l: ReturnType<typeof cell>, v: string, action = "dailyEntrySave") => { await l.fill(v); await sent(p, action, () => l.press("Tab")); };
const saved = (p: Page) => expect(p.locator(".savest.ok")).toHaveText("저장됨");
/** 그날 첫 줄 하나(서버 값) */
const row = async (rq: APIRequestContext, d: string) => { const r = (await call(rq, "dailyDay", { day: d })).rows[0]; return [r.type, r.school_name, r.amount, r.memo]; };
/** 줄 하나 있는 날을 두 창으로 연다 */
async function two(page: Page, browser: Browser, rq: APIRequestContext, d: string): Promise<Page> {
  await call(rq, "dailyEntrySave", { day: d, values: { type: "new", course: "regular", student_name: "가상두사람", amount: 300000 } });
  await openAs(page, ME, url(d));
  const b = await secondWindow(browser, ME, url(d));
  for (const p of [page, b]) await expect(cell(p, "학생")).toHaveValue("가상두사람", { timeout: 15_000 });
  return b;
}

test("준비: 일일보고 켜기 · 시작 기준값", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  S.owner = await token(request, ME, "원장");
  await call(request, "dailyBaselineSave", { day: "2026-04-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" });
});

test("같은 줄의 다른 칸: 창 없이 둘 다 남고 '저장됨' · 나중에 저장한 창에는 상대가 고친 칸도 보임", async ({ page, browser, request }) => {
  const d = "2026-04-06", b = await two(page, browser, request, d);
  await put(b, cell(b, "수강료"), "310000");
  await saved(b);
  await put(page, cell(page, "기록"), "가상 내 기록");
  await saved(page);
  await expect(box(page)).toHaveCount(0);
  await expect(cell(page, "수강료"), "상대가 고친 칸이 보임").toHaveValue("310,000");
  expect(await row(request, d)).toEqual(["new", "", 310000, "가상 내 기록"]);
  // 같은 순간에: b 는 아직 옛 화면이다
  await cell(page, "학교").fill("가상중");
  await cell(b, "수강료").fill("320000");
  await Promise.all([sent(page, "dailyEntrySave", () => cell(page, "학교").press("Tab")), sent(b, "dailyEntrySave", () => cell(b, "수강료").press("Tab"))]);
  await saved(page); await saved(b);
  for (const p of [page, b]) await expect(box(p)).toHaveCount(0);
  expect(await row(request, d)).toEqual(["new", "가상중", 320000, "가상 내 기록"]);
  await b.context().close();
});

test("비용 줄도 같음: 다른 칸은 둘 다 남고, 같은 칸은 창", async ({ page, browser, request }) => {
  const d = "2026-04-07";
  await call(request, "dailyExpenseSave", { day: d, values: { method: "법인카드", amount: 11000, note: "" } });
  const get = async () => { const x = (await call(request, "dailyDay", { day: d })).expenses[0]; return [x.amount, x.note]; };
  await openAs(page, ME, url(d));
  const b = await secondWindow(browser, ME, url(d));
  for (const p of [page, b]) await expect(xcell(p, "금액")).toHaveValue("11,000", { timeout: 15_000 });
  await put(b, xcell(b, "금액"), "12000", "dailyExpenseSave");
  await put(page, xcell(page, "내용"), "가상 비품", "dailyExpenseSave");
  await saved(page);
  await expect(box(page)).toHaveCount(0);
  expect(await get()).toEqual([12000, "가상 비품"]);
  await put(b, xcell(b, "내용"), "가상 다른 비품", "dailyExpenseSave"); // b 가 보던 내용은 빈칸
  await expect(box(b)).toContainText("가상 비품");
  expect(await get(), "창이 뜬 동안 덮지 않음").toEqual([12000, "가상 비품"]);
  await box(b).getByRole("button", { name: "그대로 두기" }).click();
  await expect(xcell(b, "내용")).toHaveValue("가상 비품");
  await b.context().close();
});

test("같은 칸: 전처럼 창 → 그대로 두기 / 내 값으로 바꾸기", async ({ page, browser, request }) => {
  const d = "2026-04-08", b = await two(page, browser, request, d);
  await put(b, cell(b, "기록"), "가상 다른 분 기록");
  await put(page, cell(page, "기록"), "가상 내 기록");
  await expect(box(page)).toContainText("가상 다른 분 기록");
  await expect(box(page)).toContainText("가상 내 기록");
  await conflictLook(page, box(page));
  await shot(page, "같은칸_창");
  expect((await row(request, d))[3], "창이 뜬 동안 덮지 않음").toBe("가상 다른 분 기록");
  await box(page).getByRole("button", { name: "그대로 두기" }).click();
  await expect(cell(page, "기록")).toHaveValue("가상 다른 분 기록");
  await put(b, cell(b, "기록"), "가상 다른 분 둘째");
  await put(page, cell(page, "기록"), "가상 내 둘째");
  await box(page).getByRole("button", { name: "내 값으로 바꾸기" }).click();
  await expect.poll(async () => (await row(request, d))[3]).toBe("가상 내 둘째");
  await b.context().close();
});

test("저장이 오가는 사이 고친 칸: 앞 저장의 답에 상대 값이 실려 와도 말없이 덮지 않고 창", async ({ page, browser, request }) => {
  const d = "2026-04-09", b = await two(page, browser, request, d);
  await put(b, cell(b, "기록"), "가상 다른 분 기록");
  let go = () => {}, n = 0;
  const gate = new Promise<void>((ok) => { go = ok; });
  await page.route(API, async (r) => { if (r.request().postDataJSON()?.action === "dailyEntrySave" && !n++) await gate; return r.continue(); });
  await cell(page, "수강료").fill("310000");
  await cell(page, "수강료").press("Tab");
  await expect.poll(() => n).toBe(1);
  await cell(page, "기록").fill("가상 내 기록"); // 상대의 기록을 아직 못 본 채로
  await cell(page, "기록").press("Tab");
  go();
  await expect(box(page)).toContainText("가상 다른 분 기록");
  expect(await row(request, d), "금액은 들어가고 기록은 덮지 않음").toEqual(["new", "", 310000, "가상 다른 분 기록"]);
  await box(page).getByRole("button", { name: "그대로 두기" }).click();
  await page.unroute(API);
  await b.context().close();
});

test("쓰는 중인 칸: 다른 칸 저장의 답으로 상대 값이 실려 와도, 쓰기 시작할 때 보던 값으로 견줘 창", async ({ page, browser, request }) => {
  const d = "2026-04-14", b = await two(page, browser, request, d);
  await put(b, cell(b, "기록"), "가상 다른 분 기록");
  let go = () => {}, n = 0;
  const gate = new Promise<void>((ok) => { go = ok; });
  await page.route(API, async (r) => { if (r.request().postDataJSON()?.action === "dailyEntrySave" && !n++) await gate; return r.continue(); });
  await cell(page, "수강료").fill("310000");
  await cell(page, "수강료").press("Tab");
  await expect.poll(() => n).toBe(1);
  await cell(page, "기록").fill("가상 쓰는 중"); // 아직 칸을 나가지 않음
  go();
  await saved(page); // 앞 저장이 끝나 상대의 기록이 화면 자료에 들어온 뒤
  await expect(cell(page, "기록"), "쓰던 글은 그대로").toHaveValue("가상 쓰는 중");
  await cell(page, "기록").press("Tab");
  await expect(box(page)).toContainText("가상 다른 분 기록");
  expect(await row(request, d)).toEqual(["new", "", 310000, "가상 다른 분 기록"]);
  await box(page).getByRole("button", { name: "그대로 두기" }).click();
  await page.unroute(API);
  await b.context().close();
});

test("끊겨 보관한 칸: 연결되면 다른 칸은 그냥 들어가고, 그사이 상대가 고친 같은 칸은 창", async ({ page, browser, request }) => {
  const d = "2026-04-10", b = await two(page, browser, request, d);
  let down = true;
  await page.route(API, (r) => (down && r.request().postDataJSON()?.action === "dailyEntrySave" ? r.abort() : r.continue()));
  await cell(page, "기록").fill("가상 내 기록");
  await cell(page, "기록").press("Tab");
  await expect(page.locator(".savest.bad")).toHaveText("저장 안 됨");
  await put(b, cell(b, "학교"), "가상중");
  down = false;
  await expect.poll(() => row(request, d), { timeout: 20_000 }).toEqual(["new", "가상중", 300000, "가상 내 기록"]);
  await saved(page);
  await expect(box(page)).toHaveCount(0);
  down = true;
  await cell(page, "기록").fill("가상 내 둘째");
  await cell(page, "기록").press("Tab");
  await expect(page.locator(".savest.bad")).toHaveText("저장 안 됨");
  const r = (await call(request, "dailyDay", { day: d })).rows[0];
  await call(request, "dailyEntrySave", { id: r.id, ver: r.ver, values: { memo: "가상 다른 분 둘째" } });
  down = false;
  await expect(box(page)).toContainText("가상 다른 분 둘째", { timeout: 20_000 });
  expect((await row(request, d))[3]).toBe("가상 다른 분 둘째");
  await box(page).getByRole("button", { name: "그대로 두기" }).click();
  await page.unroute(API);
  await b.context().close();
});

test("함께 정해지는 칸: 상대가 진단으로 바꾼 줄의 금액은 창으로 묻고, 창에 상대가 바꾼 구분이 보임", async ({ page, browser, request }) => {
  const d = "2026-04-13", b = await two(page, browser, request, d);
  await sent(b, "dailyEntrySave", async () => { await cell(b, "구분").selectOption("diag"); });
  await saved(b);
  const now = await row(request, d);
  await put(page, cell(page, "수강료"), "310000");
  await expect(box(page)).toContainText("진단");
  expect(await row(request, d)).toEqual(now);
  await shot(page, "함께정해지는칸_창");
  await box(page).getByRole("button", { name: "그대로 두기" }).click();
  await expect(cell(page, "구분")).toHaveValue("diag");
  await b.context().close();
});
