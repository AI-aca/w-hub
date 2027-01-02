// 답이 늦을 때의 나머지: 일일보고 비용 줄 고치기 · 삭제 · 되살리기, 학생수 기준값 넣기 · 고치기 · 보정 삭제, 일별 · 주별의 보기·인쇄 · 이미지 · 엑셀, 주간 기록 학기 전체 엑셀.
//   파일 · 종이는 보이는 날(주)의 것이고 방금 친 값이 빠지지 않아야 한다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type Download, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const WS = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("slow_filter_more");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let call: (a: string, b?: J) => Promise<J>, week: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, OWNER, "가상원장");
  await apiCall(rq, "dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, S.owner, WS);
  S.way = (await apiCall(rq, "dailySettingsGet", {}, S.owner, WS)).settings.expense_methods;
  const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
  await c("classSetup", { kind: "course", name: "가상 늦은과정" });
  const course = ((await c("classMeta")).courses as J[]).find((x) => x.name === "가상 늦은과정")!.id;
  await c("classSetup", { kind: "term", course_id: course, name: "가상 늦은학기", starts_on: "2026-10-01", ends_on: "2026-12-31" });
  await c("classSetup", { kind: "subject", course_id: course, name: "가상기하", category: "수학" }); await c("classSetup", { kind: "class", course_id: course, name: "가상가반" }); await c("staffSave", { name: "가상강사하나" });
  const m = await c("classMeta"), id = (a: string, n: string) => (m[a] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { term: id("terms", "가상 늦은학기"), sub: id("subjects", "가상기하"), cls: id("classes", "가상가반") });
  await c("rulesSave", { course_id: course, term_id: S.term, ...SHEET_RULES });
  const s = (await c("studentSave", { name: "가상가하나", school_name: "가상갑중" })).id;
  await c("rosterAdd", { course_id: course, student_ids: [s] }); await c("rosterSave", { course_id: course, student_id: s, field: "class_id", value: S.cls });
  await c("sessionSave", { term_id: S.term, on_date: "2026-10-10", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: S.cls, subject_id: S.sub, staff_id: id("staff", "가상강사하나") }] });
  S.wk = ((await c("classTerm", { term_id: S.term })).weeks as J[]).find((x) => x.category === "수학" && x.label === "1주차")!.id;
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, WS); week = (a, b = {}) => apiCall(request, a, b, S.owner, "weiz"); await page.setViewportSize({ width: 1707, height: 897 }); });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`));

const cell = (p: Page, n: number, f: string) => p.getByLabel(`${n}번째 줄 ${f}`, { exact: true }), cost = (p: Page, n: number, f: string) => p.getByLabel(`비용 ${n}번째 줄 ${f}`, { exact: true });
const type = async (x: ReturnType<typeof cell>, v: string) => { await x.fill(v); await x.press("Tab"); };
const saved = (p: Page) => expect(p.locator(".hsave .savest, .head .savest").first()).toHaveText("저장됨", LOAD);
const enter = async (p: Page, scr: string, d = "") => { await openAs(p, OWNER, `/#/${WS}/daily/${scr}${d ? `?d=${d}` : ""}`, 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
const yes = (p: Page, name: string, btn: string) => p.getByRole("dialog", { name }).getByRole("button", { name: btn, exact: true }).click();
const next = async (p: Page, what: string, d: string) => { await p.getByRole("button", { name: what, exact: true }).click(); await expect(p).toHaveURL(new RegExp(`d=${d}`), LOAD); };
const costs = async (d: string) => ((await call("dailyDay", { day: d })).expenses as J[]).map((r) => [r.amount, r.note]);
const head = (p: Page, n: string) => p.locator(".head").getByRole("button", { name: n, exact: true });
const text = async (d: Download) => (await readXlsx(new Uint8Array(readFileSync(await d.path())))).map((s) => s.rows.map((r) => r.join("|")).join("\n")).join("\n");
const put = async (d: string, n: string, v: J = {}) => void await call("dailyEntrySave", { day: d, values: { type: "new", course: "regular", amount: 100000, student_name: n, ...v } });

test("1 비용 줄: 고치는 · 지우는 · 되살리는 답을 붙든 채 다음 줄 · 다음 날로 → 제 줄 · 제 날에만", async ({ page }) => {
  const D1 = "2026-03-23", D2 = "2026-03-24";
  for (const [d, a, n] of [[D1, 1000, "가상 비용 하나"], [D1, 2000, "가상 비용 두리"], [D1, 3000, "가상 비용 세찬"], [D2, 9000, "가상 다음 날 비용"]] as [string, number, string][]) await call("dailyExpenseSave", { day: d, values: { method: S.way[0], amount: a, note: n } });
  await enter(page, "day", D1); await expect(cost(page, 3, "내용")).toHaveValue("가상 비용 세찬", LOAD);
  let h = await holdAnswers(page, ["dailyExpenseSave"]);
  await type(cost(page, 1, "금액"), "1100"); await type(cost(page, 1, "내용"), "가상 고침 하나"); await type(cost(page, 2, "금액"), "2200"); await h.wait(2);
  await next(page, "다음 날", D2); await h.free(); await expect(cost(page, 1, "내용")).toHaveValue("가상 다음 날 비용", LOAD); await type(cost(page, 1, "금액"), "9900"); await saved(page);
  await expect.poll(async () => [await costs(D1), await costs(D2)], LOAD).toEqual([[[1100, "가상 고침 하나"], [2200, "가상 비용 두리"], [3000, "가상 비용 세찬"]], [[9900, "가상 다음 날 비용"]]]);
  await next(page, "전날", D1); await expect(cost(page, 1, "내용")).toHaveValue("가상 고침 하나", LOAD);
  h = await holdAnswers(page, ["dailyExpenseDelete"]); await page.getByRole("button", { name: "비용 1번째 줄 삭제", exact: true }).click(); await page.locator("dialog[open]").getByRole("button", { name: "삭제", exact: true }).click(); await h.wait(1);
  await type(cost(page, 2, "내용"), "가상 고침 두리"); await cost(page, 3, "금액").fill("3300"); await h.free(); // 칸에 선 채 답이 온다
  await expect(cost(page, 3, "금액")).toHaveCount(0, LOAD); await page.keyboard.press("Tab"); await saved(page);
  await expect.poll(() => costs(D1), LOAD).toEqual([[2200, "가상 고침 두리"], [3300, "가상 비용 세찬"]]); await expect.soft(cost(page, 1, "내용")).toHaveValue("가상 고침 두리"); await expect.soft(cost(page, 2, "금액")).toHaveValue("3,300"); await shot(page, "1_삭제뒤");
  await page.getByRole("button", { name: "펼치기", exact: true }).last().click(); h = await holdAnswers(page, ["dailyExpenseRestore"]); await page.getByRole("button", { name: `비용 ${S.way[0]} 되살리기`, exact: true }).click(); await h.wait(1);
  await next(page, "다음 날", D2); await h.free(); await expect(cost(page, 1, "내용")).toHaveValue("가상 다음 날 비용", LOAD); await type(cost(page, 1, "내용"), "가상 다음 날 고침"); await saved(page); await expect.soft(cost(page, 2, "내용")).toHaveCount(0);
  await expect.poll(async () => [(await costs(D1)).sort(), await costs(D2)], LOAD).toEqual([[[1100, "가상 고침 하나"], [2200, "가상 고침 두리"], [3300, "가상 비용 세찬"]], [[9900, "가상 다음 날 고침"]]]);
  await quiet(page, "부딪힘 · 실패 글 없음");
});

test("2 학생수 기준값: 고치는 · 넣는 · 지우는 답을 붙든 채 다른 칸 · 다른 화면으로 → 모두 저장되고 친 값 그대로", async ({ page }) => {
  for (const [d, r] of [["2026-08-01", 120], ["2026-08-10", 130]] as [string, number][]) await call("dailyBaselineSave", { day: d, regular: r, special: 10, separate: 5, memo: "가상 보정" });
  await enter(page, "settings"); const box = (d: string, f: string) => page.getByLabel(new RegExp(`^${d} \\(.\\) 기준값 ${f}$`)), base = async () => ((await call("dailySettingsGet")).baselines as J[]).map((b) => [b.day.slice(5), b.regular, b.special, b.memo]);
  const turn = async () => { const d = page.getByRole("dialog", { name: "지난 날 학생수가 바뀝니다" }); await expect(d).toBeVisible({ timeout: 5_000 }); await d.getByRole("button", { name: "바꾸기", exact: true }).click(); };
  let h = await holdAnswers(page, ["dailyBaselineSave"]);
  await type(box("2026-08-01", "정규"), "121"); await turn(); await h.wait(1); await type(box("2026-08-01", "특강"), "11"); await turn(); await type(box("2026-08-10", "까닭"), "가상 새 까닭");
  await page.evaluate((u) => { location.hash = u; }, `#/${WS}/daily/day?d=2026-08-02`); await expect(page.locator(".loading")).toHaveCount(0, LOAD); await page.evaluate((u) => { location.hash = u; }, `#/${WS}/daily/settings`);
  await expect.soft(box("2026-08-10", "까닭"), "답이 오기 전에 돌아와도 친 글").toHaveValue("가상 새 까닭", LOAD); await h.free();
  await expect.poll(base, LOAD).toEqual([["03-01", 100, 10, "가상 시작"], ["08-01", 121, 11, "가상 보정"], ["08-10", 130, 10, "가상 새 까닭"]]);
  await expect.soft(box("2026-08-01", "정규")).toHaveValue("121"); await expect.soft(box("2026-08-01", "특강")).toHaveValue("11"); await shot(page, "2_기준값");
  h = await holdAnswers(page, ["dailyBaselineDelete"]); await page.getByRole("button", { name: /^2026-08-10 \(.\) 학생수 보정 삭제$/ }).click(); await yes(page, "학생수 보정 삭제", "삭제"); await h.wait(1);
  await type(box("2026-08-01", "까닭"), "가상 지우는 사이"); await h.free(); await expect.poll(base, LOAD).toEqual([["03-01", 100, 10, "가상 시작"], ["08-01", 121, 11, "가상 지우는 사이"]]); await expect.soft(page.getByTestId("daily-base-row")).toHaveCount(2); await expect.soft(box("2026-08-01", "까닭")).toHaveValue("가상 지우는 사이");
  h = await holdAnswers(page, ["dailyBaselineSave"]); await page.locator(".head .btn.pri").click(); const d = page.getByRole("dialog", { name: "학생수 보정 넣기" }); await d.getByLabel("날짜(그 날 끝)").fill("2026-08-20"); await expect(d.getByTestId("daily-base-now")).toContainText("정규", LOAD); await d.getByLabel("정규 학생수").fill("140"); await d.getByRole("button", { name: "넣기", exact: true }).dblclick(); await h.wait(1);
  await page.waitForTimeout(300); await shot(page, "2_넣는중"); await h.free(); await expect(d).toHaveCount(0, LOAD); await expect.poll(async () => (await base()).map((b) => [b[0], b[1]]), LOAD).toEqual([["03-01", 100], ["08-01", 121], ["08-20", 140]]);
  expect.soft(h.hit.length, "두 번 눌러도 한 번만 보냄").toBe(1);
  await quiet(page, "내 앞 저장을 다른 분의 값으로 보지 않음");
});

test("3 일별 보기·인쇄 · 이미지: 저장 답 · 다음 날 표가 늦은 채 누름 → 친 값이 든 보이는 날의 종이", async ({ page }) => {
  const D1 = "2026-04-06", D2 = "2026-04-07"; await put(D1, "가상사하나"); await put(D2, "가상오하나"); await put(D2, "가상오두리");
  const sheet = page.locator("dialog.pv .paper");
  await enter(page, "day", D1); let h = await holdAnswers(page, ["dailyEntrySave"]); await cell(page, 1, "유형").selectOption("special"); await h.wait(1); const live = await page.locator("#daily-count").innerText();
  await head(page, "보기·인쇄").click(); await expect(sheet).toHaveCount(1, LOAD); await expect.soft(sheet.first()).toContainText(D1); console.log("3 저장 답을 기다리는 동안 종이의 수 = 화면의 수:", (await sheet.first().innerText()).replace(/\s+/g, " ").includes(live.replace(/\s+/g, " ").slice(0, 40)));
  await page.keyboard.press("Escape"); await expect(page.locator("dialog.pv")).toHaveCount(0); await h.free(); await saved(page);
  const g = await holdAnswers(page, ["dailyDay"]); await next(page, "다음 날", D2); await g.wait(1);
  for (const n of ["보기·인쇄", "이미지로 저장"]) await expect.soft(head(page, n), `${n}: 표가 오기 전에는 앞날 것을 내지 않게 잠김`).toBeDisabled();
  await g.free(); await expect(cell(page, 2, "학생")).toHaveValue("가상오두리", LOAD); const [d] = await Promise.all([page.waitForEvent("download"), head(page, "이미지로 저장").click()]); expect.soft(d.suggestedFilename()).toContain(D2);
  await head(page, "보기·인쇄").click(); await expect(sheet.first()).toContainText(D2, LOAD); await shot(page, "3_종이");
});

test("4 주별 엑셀 · 이미지 · 인쇄: 다음 주 표가 늦은 채 누름 · 잇달아 옮김 → 보이는 주의 것", async ({ page }) => {
  await put("2026-04-14", "가상주하나"); await put("2026-04-21", "가상주두리"); await put("2026-04-22", "가상주세찬"); await put("2026-04-28", "가상주네모", { type: "pause" });
  await enter(page, "week", "2026-04-14"); const h = await holdAnswers(page, ["dailyWeek"]); await next(page, "다음 주", "2026-04-2[0-6]"); await h.wait(1);
  for (const n of ["엑셀로 내보내기", "보기·인쇄", "이미지로 저장"]) await expect.soft(head(page, n), `${n}: 표가 오기 전에는 잠김`).toBeDisabled();
  await next(page, "다음 주", "2026-0(4-2[7-9]|4-30|5-0[1-3])"); await h.wait(2); await next(page, "지난주", "2026-04-2[0-6]"); await h.free(); await expect(head(page, "엑셀로 내보내기")).toBeEnabled(LOAD); await page.waitForTimeout(800);
  const [x] = await Promise.all([page.waitForEvent("download"), head(page, "엑셀로 내보내기").click()]), [i] = await Promise.all([page.waitForEvent("download"), head(page, "이미지로 저장").click()]);
  expect.soft([x.suggestedFilename(), i.suggestedFilename().slice(0, 16)]).toEqual(["주별 보고_2026-04-20.xlsx", "주별 보고_2026-04-20"]); expect.soft(await text(x)).toContain("2026-04-20 ~ 2026-04-26");
  const r = (await call("dailyWeek", { day: "2026-04-21" })).report; expect.soft(await text(x), "그 주의 신규 수").toContain(`정규|${r.prev.regular}|2|0|2|${r.cur.regular}`); await head(page, "보기·인쇄").click(); await expect(page.locator("dialog.pv .paper").first()).toContainText("2026-04-20", LOAD); await shot(page, "4_종이");
});

test("5 주간 기록 학기 전체 엑셀: 친 값이 아직 가는 중일 때 내보냄 → 파일에 그 값이 들어 있음", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/class/${S.term}/week/now/${S.cls}/${S.sub}/${S.wk}`, 45_000); await expect(page.locator(".loading")).toHaveCount(0, LOAD); await listen(page);
  const h = await holdAnswers(page, ["recordSave"], true), x = page.getByLabel("가상가하나 테스트", { exact: true }); await expect(x).toBeVisible(LOAD); await x.fill("87.5"); await x.press("Tab"); await h.wait(1);
  await page.evaluate((u) => { location.hash = u; }, `#/weiz/class/${S.term}/week/fill/0/0/all`); const b = page.getByRole("button", { name: "학기 기록 전체 엑셀로 내보내기" }); await expect(b).toBeVisible(LOAD);
  const dl = page.waitForEvent("download", { timeout: 40_000 }); await b.click(); await page.waitForTimeout(1500); await shot(page, "5_누른뒤"); await h.free();
  const d = await dl; expect.soft(await text(d), "방금 친 값이 파일에 있음").toMatch(/가상가하나.*87\.5/);
  await expect.poll(async () => (await week("weekSheet", { term_id: S.term, class_id: S.cls, subject_id: S.sub, week_id: S.wk })).rows[0].test, LOAD).toBe(87.5);
});
