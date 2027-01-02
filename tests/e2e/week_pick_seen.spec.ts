// 주간 기록의 고르기 칸(출결 · 과제)을 펼쳐 둔 사이 다른 분이 그 칸을 바꿈(틀361): 내 앞 칸의 저장이 끝나 표를 새로 받으면 화면 값은 다른 분의 새 값이 된다.
//   그때 고른 값으로 말없이 덮지 않고 두 값을 보여 고르게 해야 한다. 고치기 전: 묻지 않고 덮었다. 자료는 모두 지어낸 가상 자료.
//   앞 칸을 고르고 곧바로 다음 칸을 마우스로 펼치는 차례 그대로 밟는다(다음 칸을 누름 → 앞 칸을 떠남 → 다음 칸이 펼쳐짐).
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 180_000 });
const S: J = { kid: {} }, LOAD = { timeout: 30_000 };
const A = ["가상가하나", "가상나두리", "가상다세찬"];
const shot = shooter("week_pick_seen");
let call: (a: string, b?: J) => Promise<J>;

test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, "owner@test.kr", "가상원장");
  const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
  await c("staffSave", { name: "가상강사하나" });
  await c("classSetup", { kind: "course", name: "가상 고르기과정" });
  S.course = ((await c("classMeta")).courses as J[]).find((x) => x.name === "가상 고르기과정")!.id;
  await c("classSetup", { kind: "term", course_id: S.course, name: "가상 고르기학기", starts_on: "2026-10-01", ends_on: "2026-12-31" });
  await c("classSetup", { kind: "subject", course_id: S.course, name: "가상기하", category: "수학" });
  await c("classSetup", { kind: "class", course_id: S.course, name: "가상가반" });
  const m = await c("classMeta"), id = (a: string, n: string) => (m[a] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { term: id("terms", "가상 고르기학기"), geo: id("subjects", "가상기하"), A: id("classes", "가상가반") });
  await c("rulesSave", { course_id: S.course, term_id: S.term, ...SHEET_RULES });
  for (const n of A) {
    const s = (await c("studentSave", { name: n, school_name: "가상갑중" })).id;
    S.kid[n] = s;
    await c("rosterAdd", { course_id: S.course, student_ids: [s] });
    await c("rosterSave", { course_id: S.course, student_id: s, field: "class_id", value: S.A });
  }
  for (const w of [1, 2, 3, 4, 5]) {
    await c("sessionSave", { term_id: S.term, on_date: `2026-10-${String(3 + 7 * (w - 1)).padStart(2, "0")}`, start_t: "10:00", end_t: "12:00", week_label: `${w}주차`, cells: [{ class_id: S.A, subject_id: S.geo, staff_id: id("staff", "가상강사하나") }] });
  }
  const t = await c("classTerm", { term_id: S.term });
  S.w = [1, 2, 3, 4, 5].map((i) => (t.weeks as J[]).find((x) => x.category === "수학" && x.label === `${i}주차`)!.id);
  S.s = [1, 2, 3, 4, 5].map((i) => (t.sessions as J[]).find((x) => x.on_date === `2026-10-${String(3 + 7 * (i - 1)).padStart(2, "0")}`)!.id);
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, "weiz"); await page.setViewportSize({ width: 1707, height: 897 }); });

const cell = (p: Page, n: string, l: string) => p.getByLabel(`${n} ${l}`, { exact: true });
const box = (p: Page) => p.locator("dialog[open]").filter({ has: p.getByTestId("weekly-conflict") });
const enter = async (p: Page, path: string) => { await openAs(p, "owner@test.kr", `/#/weiz/class/${S.term}/week/${path}`, 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
/** 그 주 이 학생의 한 칸(DB 값) */
const val = async (w: number, n: string, f: string) =>
  ((await call("weekSheet", { term_id: S.term, class_id: S.A, subject_id: S.geo, week_id: S.w[w - 1] })).rows as J[]).find((r) => r.student.id === S.kid[n])?.[f] ?? null;
/** 다른 분이 그 칸을 바꿈 */
const other = async (w: number, n: string, f: string, v: string) => await call("recordSave", { session_id: S.s[w - 1], class_id: S.A, student_id: S.kid[n], field: f, value: v, from: await val(w, n, f) });

/** 첫 학생 칸을 고름(저장 답은 붙듦) → 둘째 학생 칸을 펼침 → 그사이 다른 분이 둘째 학생 칸을 바꿈 → 답이 와 표를 새로 받음(화면 값 = 다른 분 값) → 고름 */
async function across(p: Page, l: string, f: string, w: number, v: { first: string; theirs: string; mine: string }): Promise<void> {
  const h = await holdAnswers(p, ["recordSave"]), x = cell(p, A[1], l);
  await expect(x).toBeVisible(LOAD);
  await cell(p, A[0], l).focus(); await cell(p, A[0], l).selectOption(v.first); await h.wait(1);
  await x.click();
  await other(w, A[1], f, v.theirs); await h.free();
  await expect(x, "다른 분의 새 값이 화면에 실려 옴").toHaveValue(v.theirs, LOAD);
  await x.selectOption(v.mine);
}
/** 두 값을 묻고, 고르기 전에는 다른 분 값 그대로 */
async function asked(p: Page, f: string, w: number, v: { theirs: string; mine: string }, pic: string): Promise<void> {
  await expect(box(p), "덮지 않고 묻는다").toBeVisible(LOAD);
  await expect(box(p)).toContainText(`다른 분이 넣은 값: ${v.theirs}`); await expect(box(p)).toContainText(`내가 넣은 값: ${v.mine}`);
  await shot(p, pic); if (pic.startsWith("1_")) { await p.setViewportSize({ width: 1280, height: 720 }); await shot(p, `${pic}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); }
  expect(await val(w, A[1], f), "고르기 전에는 다른 분 값 그대로").toBe(v.theirs);
}

test("1 한 주씩 · 출결: 펼쳐 둔 사이 다른 분이 결석으로 바꿈 → 지각을 고르면 두 값을 묻고, [그대로 두기]면 결석", async ({ page }) => {
  const v = { first: "지각", theirs: "결석", mine: "지각" };
  await enter(page, `now/${S.A}/${S.geo}/${S.w[0]}`);
  await across(page, "출결", "att", 1, v); await asked(page, "att", 1, v, "1_출결");
  await box(page).getByRole("button", { name: "그대로 두기" }).click();
  await expect(cell(page, A[1], "출결")).toHaveValue("결석", LOAD);
  expect([await val(1, A[0], "att"), await val(1, A[1], "att")]).toEqual(["지각", "결석"]);
});

test("2 한 주씩 · 과제: 다른 분이 A 로 바꿈 → C 를 고르면 묻고, [내 값으로 바꾸기]면 C", async ({ page }) => {
  const v = { first: "A", theirs: "A", mine: "C" };
  await enter(page, `now/${S.A}/${S.geo}/${S.w[1]}`);
  await across(page, "과제", "hw", 2, v); await asked(page, "hw", 2, v, "2_과제");
  await box(page).getByRole("button", { name: "내 값" }).click();
  await expect.poll(() => val(2, A[1], "hw"), LOAD).toBe("C"); await expect(cell(page, A[1], "과제")).toHaveValue("C");
});

test("3 한 항목씩 · 출결: 펼쳐 둔 사이 다른 분이 결석으로 바꿈 → 지각을 고르면 묻는다", async ({ page }) => {
  const v = { first: "지각", theirs: "결석", mine: "지각" };
  await enter(page, `item/${S.A}/${S.geo}/att`);
  await across(page, "3주차 출결", "att", 3, v); await asked(page, "att", 3, v, "3_항목별_출결");
  await box(page).getByRole("button", { name: "그대로 두기" }).click();
  await expect.poll(() => val(3, A[1], "att"), LOAD).toBe("결석");
});

test("4 묻지 않아야 할 때: 다른 분 값을 본 뒤에 펼쳐 고름 · 내가 막 고른 칸의 답이 오기 전에 다시 펼쳐 이어서 고침", async ({ page }) => {
  const x = cell(page, A[1], "출결"), y = cell(page, A[2], "출결");
  await enter(page, `now/${S.A}/${S.geo}/${S.w[3]}`);
  const h = await holdAnswers(page, ["recordSave"]);
  await cell(page, A[0], "출결").focus(); await cell(page, A[0], "출결").selectOption("지각"); await h.wait(1);
  await other(4, A[1], "att", "결석"); await h.free(); await expect(x).toHaveValue("결석", LOAD);
  await x.click(); await x.selectOption("지각");
  await expect.poll(() => val(4, A[1], "att"), LOAD).toBe("지각");
  const g = await holdAnswers(page, ["recordSave"]);
  await y.click(); await y.selectOption("지각"); await g.wait(1);
  await page.keyboard.press("Escape"); await y.click(); await g.free(); // 답이 오기 전에 다시 펼침
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await y.selectOption("결석");
  await expect.poll(() => val(4, A[2], "att"), LOAD).toBe("결석");
  await expect(box(page)).toHaveCount(0); await quiet(page, "혼자 이어 고친 것 · 보고 고친 것은 묻지 않음");
});

test("5 글쇠로 펼침: F4 로 펼쳐 둔 사이 다른 분이 바꿈 → 고르면 묻는다", async ({ page }) => {
  const v = { theirs: "결석", mine: "지각" }, x = cell(page, A[1], "출결");
  await enter(page, `now/${S.A}/${S.geo}/${S.w[4]}`);
  const h = await holdAnswers(page, ["recordSave"]);
  await cell(page, A[0], "출결").focus(); await cell(page, A[0], "출결").selectOption("지각"); await h.wait(1);
  await x.focus(); await page.keyboard.press("F4");
  await other(5, A[1], "att", v.theirs); await h.free(); await expect(x).toHaveValue(v.theirs, LOAD);
  await x.selectOption(v.mine); await asked(page, "att", 5, v, "5_글쇠");
  await box(page).getByRole("button", { name: "그대로 두기" }).click();
});
