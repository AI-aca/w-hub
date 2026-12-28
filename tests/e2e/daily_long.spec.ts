// 일일보고 › 한도를 넘은 글(틀85): 그 칸만 저장하지 않고 쓴 글을 남기며, 같이 고친 다른 칸은 저장된다. 자료는 모두 지어낸 가상 자료.
//   전에는 서버가 줄 전체를 거절해 쓴 글도, 같이 고친 학교·학급도 옛 값으로 돌아갔다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { secondWindow, sent } from "./save_walk_kit";
import { API, WEB } from "./urls";

test.describe.configure({ mode: "serial", timeout: 90_000 });
test.beforeAll(resetDb);
const shot = shooter("daily_long");
const WS = "yonsei", ME = "owner@test.kr", LOAD = { timeout: 15_000 };
const S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}): Promise<J> => apiCall(rq, action, body, S.owner, WS);
const url = (d: string) => `/#/${WS}/daily/day?d=${d}`;
const cell = (p: Page, f: string) => p.getByLabel(`1번째 줄 ${f}`, { exact: true });
const xcell = (p: Page, f: string) => p.getByLabel(`비용 1번째 줄 ${f}`, { exact: true });
const type = async (l: ReturnType<typeof cell>, v: string) => { await l.fill(v); await l.press("Tab"); };
const wait = (p: Page) => p.getByTestId("daily-wait");
const bad = (p: Page) => p.locator(".savest.bad");
const day = async (rq: APIRequestContext, d: string) => await call(rq, "dailyDay", { day: d });
const row = async (rq: APIRequestContext, d: string): Promise<J> => (await day(rq, d)).rows[0];
const txt = (n: number, head = "가상 긴 글 ") => head + "가".repeat(n - head.length);
const seed = (rq: APIRequestContext, d: string, more: J = {}) => call(rq, "dailyEntrySave", { day: d, values: { type: "new", course: "regular", student_name: "가상긴글", school_name: "가상옛중", class_name: "가상옛반", amount: 300000, ...more } });

test("준비: 일일보고 켜기 · 시작 기준값", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  S.owner = await token(request, ME, "원장");
  await call(request, "dailyBaselineSave", { day: "2026-04-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" });
});

test("저장된 줄: 학교 · 학급을 고치고 바로 기록을 길게 쓰면 학교 · 학급은 저장되고 쓴 글은 칸에 남음 → 줄이면 저장", async ({ page, request }) => {
  const d = "2026-04-06", long = txt(312);
  await seed(request, d);
  await openAs(page, ME, url(d));
  await expect(cell(page, "학급")).toHaveValue("가상옛반", LOAD);
  // 학교 저장의 답이 늦는 사이에 학급과 기록까지 쓴다
  let hold = true;
  await page.route(API, async (r) => { if (hold && (r.request().postData() ?? "").includes('"action":"dailyEntrySave"')) { hold = false; await new Promise((x) => setTimeout(x, 2000)); } await r.continue(); });
  await type(cell(page, "학교"), "가상새중");
  await type(cell(page, "학급"), "가상새반");
  await type(cell(page, "기록"), long);
  await page.waitForTimeout(6000);
  await shot(page, "1_기록이_길_때");
  await expect(cell(page, "기록"), "쓴 글이 남음").toHaveValue(long);
  await expect(cell(page, "기록")).toHaveAttribute("aria-invalid", "true");
  await expect(cell(page, "학교")).toHaveValue("가상새중");
  await expect(cell(page, "학급")).toHaveValue("가상새반");
  await expect(wait(page)).toHaveText("1번째 줄의 기록은 300자까지입니다(지금 312자). 이 칸만 저장하지 않고 쓴 글을 남겨 두었습니다. 줄이면 저장됩니다.");
  await expect(bad(page)).toBeVisible();
  await expect.poll(async () => { const r = await row(request, d); return [r.school_name, r.class_name, r.memo]; }, LOAD).toEqual(["가상새중", "가상새반", ""]);
  // 남은 글이 있어도 다른 칸은 이어서 저장된다
  await sent(page, "dailyEntrySave", () => type(cell(page, "수강료"), "310000"));
  await expect.poll(async () => (await row(request, d)).amount).toBe(310000);
  await expect(cell(page, "기록")).toHaveValue(long);
  // 날짜를 옮기려 하면 묻고, 갔다 와도 남아 있음
  await page.getByLabel("날짜", { exact: true }).fill("2026-04-07");
  await page.getByLabel("날짜", { exact: true }).press("Tab");
  const ask = page.getByRole("dialog", { name: "저장 안 된 줄" });
  await ask.getByRole("button", { name: "옮기기" }).click();
  await expect(page.getByTestId("daily-wait-other")).toBeVisible(LOAD);
  await page.getByTestId("daily-wait-other").getByRole("button").click();
  await expect(cell(page, "기록"), "갔다 와도 남음").toHaveValue(long, LOAD);
  // 꼭 300자는 저장
  await sent(page, "dailyEntrySave", () => type(cell(page, "기록"), long.slice(0, 300)));
  await expect(page.locator(".savest.ok")).toHaveText("저장됨", LOAD);
  await expect(wait(page)).toHaveCount(0);
  const r = await row(request, d);
  expect([r.school_name, r.class_name, r.amount, r.memo]).toEqual(["가상새중", "가상새반", 310000, long.slice(0, 300)]);
  await page.reload();
  await expect(cell(page, "기록")).toHaveValue(long.slice(0, 300), LOAD);
});

test("다른 글 칸과 금액도 같음: 한도까지는 저장 · 한 글자 넘으면 남기고 까닭 · 화면의 한도 = 서버의 한도", async ({ page, request }) => {
  const d = "2026-04-08";
  await seed(request, d);
  await call(request, "dailyExpenseSave", { day: d, values: { method: "법인카드", amount: 11000, note: "가상 옛 내용" } });
  await openAs(page, ME, url(d));
  await expect(cell(page, "학급")).toHaveValue("가상옛반", LOAD);
  const get = async (f: string, exp: boolean) => { const x = await day(request, d); return (exp ? x.expenses[0] : x.rows[0])[f]; };
  const raw = async (action: string, id: number, ver: number, values: J) => (await request.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: WS, id, ver, values } })).status();
  for (const [ko, f, max, exp, msg] of [
    ["학교", "school_name", 40, false, "학교는 40자까지입니다(지금 41자)"], ["학급", "class_name", 60, false, "학급은 60자까지입니다(지금 61자)"],
    ["학생", "student_name", 40, false, "학생 이름은 40자까지입니다(지금 41자)"], ["내용", "note", 200, true, "내용은 200자까지입니다(지금 201자)"],
  ] as [string, string, number, boolean, string][]) {
    const l = exp ? xcell(page, ko) : cell(page, ko), act = exp ? "dailyExpenseSave" : "dailyEntrySave", w = page.getByTestId(exp ? "daily-wait-x" : "daily-wait");
    await type(l, txt(max + 1));
    await expect(w, ko).toContainText(msg);
    await expect(l, `${ko}: 쓴 글이 남음`).toHaveValue(txt(max + 1));
    const cur = exp ? (await day(request, d)).expenses[0] : await row(request, d);
    expect(await raw(act, cur.id, cur.ver, { [f]: txt(max + 1) }), `${ko}: 서버도 여기서 거절`).toBe(400);
    await sent(page, act, () => type(l, txt(max)));
    await expect(w).toHaveCount(0, LOAD);
    await expect.poll(() => get(f, exp), { message: `${ko}: 한도까지는 저장` }).toBe(txt(max));
  }
  for (const [ko, exp, max] of [["수강료", false, 10_000_000], ["금액", true, 100_000_000]] as [string, boolean, number][]) {
    const l = exp ? xcell(page, ko) : cell(page, ko), act = exp ? "dailyExpenseSave" : "dailyEntrySave", w = page.getByTestId(exp ? "daily-wait-x" : "daily-wait");
    await type(l, String(max + 1));
    await expect(w).toContainText(`금액은 ${max.toLocaleString()}원까지입니다`);
    // 금액이 넘은 줄은 줄 전체가 기다린다: 같이 고친 칸도 남아 있다가 함께 저장
    if (!exp) { await type(cell(page, "기록"), "가상 같이 쓴 기록"); await expect(cell(page, "기록")).toHaveValue("가상 같이 쓴 기록"); }
    else { await shot(page, "2_비용_금액이_클_때"); }
    await sent(page, act, () => type(l, String(max)));
    await expect.poll(() => get("amount", exp)).toBe(max);
  }
  expect((await row(request, d)).memo).toBe("가상 같이 쓴 기록");
});

test("새 줄: 기록이 길면 나머지로 줄이 들어가고(한 줄만) 긴 글은 남음", async ({ page, request }) => {
  const d = "2026-04-09", long = txt(305);
  await openAs(page, ME, url(d));
  await page.getByRole("button", { name: "+ 그날 줄" }).first().click(LOAD);
  await type(cell(page, "기록"), long);
  await expect(wait(page)).toContainText("기록은 300자까지입니다(지금 305자)");
  await cell(page, "학생").fill("가상새줄"); await cell(page, "학생").press("Tab");
  await sent(page, "dailyEntrySave", async () => { await cell(page, "유형").selectOption("regular"); });
  await expect.poll(async () => (await day(request, d)).rows.map((r: J) => [r.student_name, r.memo])).toEqual([["가상새줄", ""]]);
  await expect(cell(page, "기록")).toHaveValue(long);
  await sent(page, "dailyEntrySave", () => type(cell(page, "기록"), "가상 줄인 기록"));
  await expect.poll(async () => (await day(request, d)).rows.map((r: J) => [r.student_name, r.memo])).toEqual([["가상새줄", "가상 줄인 기록"]]);
});

test("긴 글이 남은 채 다른 칸이 부딪히면 그 칸만 묻고, 다른 분 값을 골라도 긴 글은 남음", async ({ page, browser, request }) => {
  const d = "2026-04-10", long = txt(301);
  await seed(request, d);
  await openAs(page, ME, url(d));
  const b = await secondWindow(browser, ME, url(d));
  for (const p of [page, b]) await expect(cell(p, "학교")).toHaveValue("가상옛중", LOAD);
  await sent(b, "dailyEntrySave", () => type(cell(b, "학교"), "가상남중"));
  await type(cell(page, "기록"), long);
  await sent(page, "dailyEntrySave", () => type(cell(page, "학교"), "가상내중"));
  const box = page.locator("dialog[open]").filter({ has: page.getByTestId("daily-conflict") });
  await expect(box).toContainText("가상남중", LOAD);
  await expect(box, "보내지 않은 긴 글은 묻지 않음").not.toContainText("가상 긴 글");
  await box.getByRole("button", { name: "그대로 두기" }).click();
  await expect(cell(page, "학교")).toHaveValue("가상남중");
  await expect(cell(page, "기록")).toHaveValue(long);
  await sent(page, "dailyEntrySave", () => type(cell(page, "기록"), "가상 줄인 기록"));
  await expect.poll(async () => { const r = await row(request, d); return [r.school_name, r.memo]; }).toEqual(["가상남중", "가상 줄인 기록"]);
  await b.context().close();
});

test("끝: 시험 DB 일일보고 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`);
});
