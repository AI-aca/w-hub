// 일별 보고: 명부에 잇지 않은 줄을 연 사이 다른 분이 그 줄의 이름을 바꿈 → 앞 이름을 보고 쓴 값을 말없이 넣지 않고, 두 이름을 보이며 묻는다(목록 106번).
//   고치기 전: 묻지도 알리지도 않고 이름이 바뀐 줄에 들어갔다. 이름의 오타만 고친 것도 한 번 묻는다(가리지 못함). 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("daily_third_name");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const rq = await playwright.request.newContext(); S.owner = await token(rq, "owner@test.kr", "가상원장");
  await apiCall(rq, "dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, S.owner, WS); await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`));

const cell = (p: Page, n: number, f: string) => p.getByLabel(`${n}번째 줄 ${f}`, { exact: true });
const box = (p: Page) => p.locator("dialog[open]").filter({ has: p.getByTestId("daily-conflict") });
const put = async (d: string, name: string, v: J = {}): Promise<J> => (await call("dailyEntrySave", { day: d, values: { type: "new", course: "regular", amount: 100000, student_name: name, ...v } })).row;
const rows = async (d: string) => (await call("dailyDay", { day: d })).rows as J[];
const enter = async (p: Page, d: string) => { await openAs(p, "owner@test.kr", `/#/${WS}/daily/day?d=${d}`, 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };

test("1 앞 이름을 보고 쓴 기록: 두 이름을 보이며 묻고, [그대로 두기]면 들어가지 않음", async ({ page }) => {
  const D = "2026-03-03", r = await put(D, "가상옛이름"); await enter(page, D); await expect(cell(page, 1, "학생")).toHaveValue("가상옛이름", LOAD);
  await call("dailyEntrySave", { id: r.id, ver: r.ver, values: { student_name: "가상새이름", amount: 200000 } });
  await cell(page, 1, "기록").fill("가상옛이름 학생의 상담 글"); await cell(page, 1, "기록").press("Tab");
  await expect(box(page), "묻는 창").toBeVisible(LOAD); await expect(box(page)).toContainText("가상새이름"); await expect(box(page)).toContainText("보던 이름 가상옛이름"); await expect(box(page)).toContainText("가상옛이름 학생의 상담 글");
  await shot(page, "1_물음_1707"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "1_물음_1280");
  expect((await rows(D))[0].memo, "고르기 전에는 들어가지 않음").toBe("");
  await box(page).getByRole("button", { name: "그대로 두기" }).click(); await expect(cell(page, 1, "학생")).toHaveValue("가상새이름", LOAD); await expect(cell(page, 1, "기록")).toHaveValue("");
  const x = (await rows(D))[0]; expect([x.student_name, x.amount, x.memo]).toEqual(["가상새이름", 200000, ""]);
});

test("2 치는 사이 바뀐 이름이 표에 실려 옴 → 그래도 묻고, [내 값으로 바꾸기]면 친 기록만 들어가고 이름은 다른 분 것", async ({ page }) => {
  const D = "2026-03-04"; await put(D, "가상윗줄"); const r = await put(D, "가상옛둘"); await enter(page, D); await expect(cell(page, 2, "학생")).toHaveValue("가상옛둘", LOAD);
  const h = await holdAnswers(page, ["dailyEntrySave"]); await cell(page, 1, "기록").fill("가상 윗줄 기록"); await cell(page, 1, "기록").press("Tab"); await h.wait(1);
  await cell(page, 2, "기록").pressSequentially("가상 쓰던"); await call("dailyEntrySave", { id: r.id, ver: r.ver, values: { student_name: "가상새둘" } }); await h.free();
  await expect(cell(page, 2, "학생"), "바뀐 이름이 실려 옴").toHaveValue("가상새둘", LOAD); await page.keyboard.type(" 글"); await page.keyboard.press("Tab");
  await expect(box(page)).toBeVisible(LOAD); await expect(box(page)).toContainText("보던 이름 가상옛둘"); await box(page).getByRole("button", { name: "내 값으로 바꾸기" }).click();
  await expect.poll(async () => { const x = (await rows(D)).find((y) => y.id === r.id)!; return [x.student_name, x.memo]; }, LOAD).toEqual(["가상새둘", "가상 쓰던 글"]);
});

test("3 묻지 않아야 할 때: 바뀐 이름을 보고 씀 · 혼자 이름을 고치고 답이 오기 전에 기록을 씀", async ({ page }) => {
  const D = "2026-03-05", r = await put(D, "가상옛셋"); await call("dailyEntrySave", { id: r.id, ver: r.ver, values: { student_name: "가상새셋" } });
  await enter(page, D); await cell(page, 1, "기록").fill("가상 보고 씀"); await cell(page, 1, "기록").press("Tab"); await expect.poll(async () => (await rows(D))[0].memo, LOAD).toBe("가상 보고 씀");
  const h = await holdAnswers(page, ["dailyEntrySave"]); await cell(page, 1, "학생").fill("가상혼자셋"); await cell(page, 1, "학생").press("Tab"); await h.wait(1);
  await cell(page, 1, "기록").fill("가상 이어 씀"); await cell(page, 1, "기록").press("Tab"); await h.free();
  await expect.poll(async () => { const x = (await rows(D))[0]; return [x.student_name, x.memo]; }, LOAD).toEqual(["가상혼자셋", "가상 이어 씀"]);
  await expect(box(page)).toHaveCount(0); await quiet(page, "혼자일 때 · 보고 쓴 때는 묻지 않음");
});
