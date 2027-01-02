// 실전특강 › 진도: 보던 과목 · 반을 다른 분이 삭제하거나 끈 뒤 다시 들어오면, 말없이 첫 과목 · 반으로 넘어가지 않고 보던 표를 잠근 채 알리는지(할 일 143번).
//   전에는 첫 과목의 표로 바뀌어 이어서 친 진도가 다른 과목에 들어갔다. 자료는 모두 지어낸 것.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "default", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", LOAD = { timeout: 30_000 }, S: J = {}, shot = shooter("class_plan_gone");
const day = (n: number) => new Date(Date.now() + 9 * 3600_000 + n * 864e5).toISOString().slice(0, 10);
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext(), c = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
  S.owner = await token(rq, OWNER, "가상원장");
  await c("classSetup", { kind: "course", name: "가상 과정" });
  const course = S.course = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id: course, name: "가상 학기", starts_on: day(-30), ends_on: day(20) });
  for (const name of ["가상가반", "가상나반", "가상다반"]) await c("classSetup", { kind: "class", course_id: course, name });
  for (const name of ["가상대수", "가상기하", "가상확률"]) await c("classSetup", { kind: "subject", course_id: course, name, category: "수학" });
  const m = await c("classMeta"), by = (L: J[]) => Object.fromEntries(L.map((x) => [x.name, x.id]));
  Object.assign(S, { term: m.terms[0].id, cls: by(m.classes), sub: by(m.subjects) });
  S.week = ((await c("weekSave", { term_id: S.term, category: "수학", label: "1주" })).weeks as J[])[0].id;
  for (const [s, k, v] of [["가상대수", "가상가반", "첫 과목 글"], ["가상기하", "가상가반", "기하 글"], ["가상확률", "가상다반", "다반 글"]]) await c("currSave", { week_id: S.week, subject_id: S.sub[s], class_id: S.cls[k], field: "content", value: v, from: "" });
  await rq.dispose();
});
test.beforeEach(({ request }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, "weiz"); });

const gone = (p: Page) => p.getByTestId("pick-gone"), cell = (p: Page, col: string) => p.getByRole("table", { name: "수학 진도 표" }).getByLabel(`1주 ${col}`, { exact: true });
const locked = (p: Page, col: string) => cell(p, col).evaluate((el) => !!el.closest("[inert]"));
const away = async (p: Page, other: () => Promise<unknown>) => { await p.locator("header.top").getByRole("link", { name: "홈", exact: true }).click(); await expect(p.locator("main .home")).toBeVisible(LOAD); await other(); await p.goBack(); };
const curr = async (s: string, k: string) => ((await call("classTerm", { term_id: S.term })).curriculum as J[]).find((x) => x.subject_id === S.sub[s] && x.class_id === S.cls[k])?.content ?? "";
const type = async (p: Page, col: string, t: string) => { const b = (await cell(p, col).boundingBox())!; await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await p.keyboard.type(t); await p.keyboard.press("Tab"); };

test("과목별 보기: 보던 과목이 꺼지면 첫 과목으로 넘어가지 않고 잠근 채 알리며, 다시 고르면 이어서 쓴다", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/class/${S.term}/math`, 45_000);
  const pick = page.getByLabel("보기 과목"); await pick.selectOption({ label: "가상기하" }); await expect(cell(page, "가상가반")).toHaveValue("기하 글", LOAD);
  await away(page, () => call("classSetup", { kind: "subject", course_id: S.course, id: S.sub["가상기하"], remove: true }));
  await expect(gone(page)).toHaveText("보던 과목(가상기하)이 삭제되었거나 꺼졌습니다. 다시 골라 주세요.", LOAD);
  await expect(pick, "첫 과목을 고른 것처럼 보이지 않음").toHaveValue(""); await expect(cell(page, "가상가반"), "보던 표 그대로").toHaveValue("기하 글"); expect(await locked(page, "가상가반")).toBe(true);
  await expect(page.getByRole("button", { name: "+ 주차 추가" })).toHaveCount(0);
  await type(page, "가상가반", "이어서 친 글"); expect(await curr("가상대수", "가상가반"), "첫 과목의 글 그대로").toBe("첫 과목 글"); expect(await curr("가상기하", "가상가반")).toBe("기하 글");
  await shot(page, "1_진도_꺼진과목_1707"); await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "1_진도_꺼진과목_1280"); await page.setViewportSize({ width: 1707, height: 897 });
  await pick.selectOption({ label: "가상대수" }); await expect(gone(page)).toHaveCount(0); await expect(cell(page, "가상가반")).toHaveValue("첫 과목 글"); expect(await locked(page, "가상가반")).toBe(false);
});

test("반별 보기: 보던 반이 꺼지면 첫 반으로 넘어가지 않고, 수학/과학을 바꿔도 알림이 남는다", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/class/${S.term}/math`, 45_000);
  await page.getByRole("combobox", { name: "보기", exact: true }).selectOption("class"); const pick = page.getByLabel("보기 반"); await pick.selectOption({ label: "가상다반" }); await expect(cell(page, "가상확률")).toHaveValue("다반 글", LOAD);
  await away(page, () => call("classSetup", { kind: "class", course_id: S.course, id: S.cls["가상다반"], remove: true }));
  const say = "보던 반(가상다반)이 삭제되었거나 꺼졌습니다. 다시 골라 주세요."; await expect(gone(page)).toHaveText(say, LOAD); await expect(pick).toHaveValue(""); await expect(cell(page, "가상확률")).toHaveValue("다반 글");
  await type(page, "가상확률", "이어서 친 글"); expect(await curr("가상확률", "가상가반"), "첫 반의 글 그대로").toBe("");
  await page.getByLabel("수학/과학").selectOption("과학"); await expect(gone(page)).toHaveText(say); await page.getByLabel("수학/과학").selectOption("수학");
  await pick.selectOption({ label: "가상가반" }); await expect(gone(page)).toHaveCount(0); expect(await locked(page, "가상확률")).toBe(false);
});
