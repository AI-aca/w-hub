// 다른 메뉴에 다녀오면 그사이 다른 분이 바꾼 것이 보인다(목록 126번): 일일보고 설정 · 온라인 진단의 시험지 고르는 칸 · AI 지시문 표 · 주간 기록의 주 고르는 칸.
//   보이던 것을 둔 채 뒤에서 새로 받으므로 쓰던 글 · 고른 것은 그대로이고, 창이 열려 있는 동안에는 바뀌지 않는다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { diagAccounts, diagPaper } from "./diag_kit";
import { resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 180_000 });
const B = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("menu_back_fresh");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
/** 다른 분이 함 */
let call: (a: string, b?: J, ws?: string) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${B}'`);
  const rq = await playwright.request.newContext(); S.owner = await token(rq, OWNER, "가상원장"); await diagAccounts(rq, "mb"); S.p = await diagPaper(rq, S.owner, "가상 고른시험지", 40);
  await apiCall(rq, "dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, S.owner, B);
  const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz"); await c("staffSave", { name: "가상강사하나" }); await c("classSetup", { kind: "course", name: "가상 돌아온과정" });
  S.course = ((await c("classMeta")).courses as J[]).find((x) => x.name === "가상 돌아온과정")!.id;
  await c("classSetup", { kind: "term", course_id: S.course, name: "가상 돌아온학기", starts_on: "2026-10-01", ends_on: "2026-12-31" }); await c("classSetup", { kind: "subject", course_id: S.course, name: "가상기하", category: "수학" }); await c("classSetup", { kind: "class", course_id: S.course, name: "가상가반" });
  const m = await c("classMeta"), id = (a: string, n: string) => (m[a] as J[]).find((x) => x.name === n)!.id; Object.assign(S, { term: id("terms", "가상 돌아온학기"), geo: id("subjects", "가상기하"), A: id("classes", "가상가반") });
  await c("rulesSave", { course_id: S.course, term_id: S.term, ...SHEET_RULES }); S.kid = (await c("studentSave", { name: "가상가하나", school_name: "가상갑중" })).id; await c("rosterAdd", { course_id: S.course, student_ids: [S.kid] }); await c("rosterSave", { course_id: S.course, student_id: S.kid, field: "class_id", value: S.A });
  for (const w of [1, 2, 3]) await c("sessionSave", { term_id: S.term, on_date: `2026-10-${String(3 + 7 * (w - 1)).padStart(2, "0")}`, start_t: "10:00", end_t: "12:00", week_label: `${w}주차`, cells: [{ class_id: S.A, subject_id: S.geo, staff_id: id("staff", "가상강사하나") }] });
  const t = await c("classTerm", { term_id: S.term }); S.w1 = (t.weeks as J[]).find((x) => x.category === "수학" && x.label === "1주차")!.id; S.s3 = (t.sessions as J[]).find((x) => x.on_date === "2026-10-17")!.id; await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}, ws = B) => apiCall(request, a, b, S.owner, ws); await page.setViewportSize({ width: 1707, height: 897 }); });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${B}'`));
const open = async (p: Page, path: string) => { await openAs(p, OWNER, `/#/${path}`, 45_000); await listen(p); };
/** 두 너비 사진 */
const both = async (p: Page, name: string) => { await shot(p, name); await p.setViewportSize({ width: 1280, height: 720 }); await shot(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
/** 홈에 다녀옴: 나간 사이 mid 를 하고 뒤로 가기로 돌아온다 */
const trip = async (p: Page, mid: () => Promise<unknown>) => { const at = await p.evaluate(() => location.hash); await p.locator("nav.menu").getByRole("link", { name: "홈", exact: true }).click(); await expect(p.locator("nav.menu a.on").filter({ hasText: "홈" })).toHaveCount(1, LOAD); await mid(); await p.goBack(); await expect.poll(() => p.evaluate(() => location.hash), LOAD).toBe(at); };
const base = (day: string, memo: string) => call("dailyBaselineSave", { day, regular: 90, special: 9, separate: 4, memo });

test("1 일일보고 설정: 다녀온 사이 다른 분이 넣은 기준값 · 비용 구분이 보임 · 돌아와 치던 글은 그대로 · 창이 열려 있으면 닫은 뒤에", async ({ page }) => {
  const rows = page.getByTestId("daily-base-row"), help = page.getByLabel("유형 안내 글", { exact: true }); await open(page, `${B}/daily/settings`); await expect(rows).toHaveCount(1, LOAD);
  const h = await holdAnswers(page, ["dailySettingsGet"]); await trip(page, async () => { await base("2026-04-01", "가상 다른 분 보정"); await call("dailySettingsSave", { ver: (await call("dailySettingsGet")).settings.ver, expense_methods: ["가상 법인카드", "가상 새구분"] }); });
  await expect(rows, "받는 동안은 보이던 것 그대로").toHaveCount(1, LOAD); await h.wait(1); await help.click(); await help.pressSequentially("가상 치던 안내"); await h.free(); await expect(rows, "다른 분이 넣은 기준값").toHaveCount(2, LOAD);
  await expect.soft(page.locator(".daily-meth input").nth(1), "다른 분이 넣은 비용 구분").toHaveValue("가상 새구분"); await expect.soft(help, "치던 글").toHaveValue("가상 치던 안내"); await shot(page, "1_설정"); await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "1_설정_1280"); await page.setViewportSize({ width: 1707, height: 897 }); await help.press("Tab"); await expect.poll(async () => (await call("dailySettingsGet")).settings.type_help, LOAD).toBe("가상 치던 안내");
  const g = await holdAnswers(page, ["dailySettingsGet"]); await trip(page, () => base("2026-05-01", "가상 둘째 보정")); await g.wait(1); await page.getByRole("button", { name: "+ 학생수 보정" }).click(); await expect(page.locator("dialog[open]")).toHaveCount(1); await g.free(); await page.waitForTimeout(1500); await expect.soft(rows, "창이 열려 있는 동안은 그대로").toHaveCount(2);
  await page.keyboard.press("Escape"); await expect(page.locator("dialog[open]")).toHaveCount(0); await expect(rows, "창을 닫은 뒤 새 것").toHaveCount(3, LOAD); await quiet(page, "혼자 쓰는 글에 부딪힘 없음");
});

test("2 온라인 진단 시험지 고르는 칸: 다녀온 사이 만든 시험지가 보임 · 고른 시험지와 치던 이름은 그대로 · 고른 것을 다른 분이 지워도 풀리지 않음", async ({ page, request }) => {
  const pick = page.getByTestId("diag-paper-pick"), list = () => pick.locator("option").allInnerTexts(), name = page.getByTestId("diag-man-name"); await open(page, `${B}/diag/manual?p=${S.p.pid}`); await expect(pick).toHaveValue(String(S.p.pid), LOAD); expect.soft((await list()).join("|")).not.toContain("가상 새시험지");
  const h = await holdAnswers(page, ["bankPapers"]); await trip(page, () => diagPaper(request, S.owner, "가상 새시험지", 30)); await h.wait(1); await name.fill("가상쓰던이"); await h.free(); await expect.poll(async () => (await list()).join("|"), { message: "다른 분이 만든 시험지", ...LOAD }).toContain("가상 새시험지");
  await expect.soft(pick, "고른 시험지").toHaveValue(String(S.p.pid)); await expect.soft(name, "치던 이름").toHaveValue("가상쓰던이"); await both(page, "2_시험지_고르는_칸");
  await name.fill(""); // 쓰던 것이 있으면 나갈 때 묻는다(전부터 그런 동작)
  await trip(page, async () => { const p = ((await call("bankPapers")).rows as J[]).find((x) => x.id === S.p.pid)!; await call("bankPaperDelete", { id: p.id, ver: p.ver }); }); await page.waitForTimeout(2000); await expect.soft(pick, "지운 시험지라도 고른 것이 풀리지 않음").toHaveValue(String(S.p.pid));
});

test("3 온라인 진단 설정의 AI 지시문 표: 다녀온 사이 다른 분이 저장한 버전이 보임", async ({ page }) => {
  await open(page, `${B}/diag/settings?t=ai`); const row = page.getByRole("row", { name: /공통 지침/ }); await expect(row).toBeVisible(LOAD); const was = await row.innerText(); await trip(page, () => call("diagPromptSave", { key: "common", content: "가상 공통 지침 글", base: 0 }));
  await expect.poll(() => row.innerText(), { message: "새 버전", ...LOAD }).not.toBe(was); await expect.soft(row).toContainText("가상원장"); await both(page, "3_지시문_표");
});

test("4 주간 기록의 주 고르는 칸: 다녀온 사이 다른 분이 처음 넣은 주에 '기록 있음' · 보던 주는 그대로", async ({ page }) => {
  const at = `weiz/class/${S.term}/week/now/${S.A}/${S.geo}/${S.w1}`, week = page.getByLabel("주", { exact: true }), third = () => week.locator("option", { hasText: "3주차" }).innerText(); await open(page, at); await expect(week).toHaveValue(String(S.w1), LOAD); expect.soft(await third()).not.toContain("기록 있음");
  await trip(page, () => call("recordSave", { session_id: S.s3, class_id: S.A, student_id: S.kid, field: "att", value: "출석", from: null }, "weiz")); await expect.poll(third, { message: "3주차", ...LOAD }).toContain("기록 있음"); await expect.soft(week, "보던 주").toHaveValue(String(S.w1)); await both(page, "4_주_고르는_칸");
});
