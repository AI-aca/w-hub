// 틀69: 앞 화면의 저장이 끝나기 전에 다음 화면을 열어도, 저장이 끝나면 새로 고치지 않아도 방금 넣은 값으로 바뀐다.
//   길 넷(넷째는 내신 성적 입력 → 홈, 틀74): 문항 입력 → 문항 리포트 · 문항 입력 → 출제 통계 · 모의고사 성적 입력 → 학생 한 명의 모의고사 탭. 저장 요청만 서버에 3초 늦게 보낸다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { shot, shotNames } from "./save_walk_kit";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ mode: "serial", timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {}, YEAR = 2026, NAME = "늦음가";
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
/** 이 동작의 요청을 놓아 줄 때까지 붙잡는다(저장이 아직 서버에 닿지 않음). 돌려주는 것 = 놓아 주기 */
async function hold(page: Page, action: string): Promise<() => void> {
  let go = () => {};
  const gate = new Promise<void>((ok) => { go = ok; });
  await page.route(API, async (r) => {
    if (!(r.request().postData() ?? "").includes(`"action":"${action}"`)) return r.fallback();
    await gate; await r.continue();
  });
  return go;
}
const goto = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h; }, hash);
const qs = () => `c=${S.cid}&y=${YEAR}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.school}&g=2&e=${encodeURIComponent("1-중간")}`;
async function openInput(page: Page): Promise<void> {
  await openAs(page, "owner@test.kr", `/#/weiz/naesin/qinput?${qs()}`, 60_000);
  await expect(page.locator('[data-gr="1"][data-f="content"]')).toHaveValue("가상 문항 2"); // 1번은 앞 시험이 고친다
}

test("준비: 가상 학교 · 학생 · 모의고사 · 기출 문항", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('students', 'scores_naesin', 'scores_mock', 'analysis')`);
  shotNames();
  S.owner = await token(request, "owner@test.kr", "원장");
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '늦음중', '중')`);
  S.school = ((await call(request, "naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "늦음중")!.id;
  S.stu = (await call(request, "studentSave", { name: NAME, center_id: S.cid, school_name: "늦음중", entry_year: YEAR - 1 })).id;
  S.mock = (await call(request, "mockCreate", { school_year: 2051, round: 1, title: "가상 늦음 1차" })).id;
  const area = (await call(request, "mockGet", { id: S.mock })).exam.areas.math[0];
  S.item = (await call(request, "mockItemAdd", { id: S.mock, subject: "math", items: [{ no: "1", area, max: 50 }], client_key: "sa-items" })).items[0].id;
  await call(request, "mockTakerAdd", { id: S.mock, student_ids: [S.stu] });
  const t = (await call(request, "mockGet", { id: S.mock })).takers[0];
  await call(request, "mockCell", { id: S.mock, attempt_id: t.id, item_id: S.item, value: 28, from: null });
  S.paper = (await call(request, "anaEnsure", { school_id: S.school, school_year: YEAR, subject: "수학", grade: 2, semester: 1, period: "중간" })).id;
  await call(request, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하"] });
  for (const n of [1, 2]) await call(request, "anaRowAdd", { id: S.paper, values: { no: String(n), content: `가상 문항 ${n}`, difficulty: "하" }, client_key: `sa-${n}` });
});

test("문항 입력 → 문항 리포트: 저장이 늦게 끝나도 새 문항 내용으로 바뀜", async ({ page }) => {
  await openInput(page);
  const go = await hold(page, "anaCell"), c = page.locator('[data-gr="0"][data-f="content"]');
  await c.fill("고친 늦은 문항"); await c.press("Tab");
  await goto(page, `#/weiz/naesin/qreport?${qs()}`);
  const main = page.locator("main.main");
  await expect(main, "저장 전에는 옛 문항").toContainText("가상 문항 1");
  go();
  await expect(page.locator(".loading")).toHaveCount(0);
  await page.waitForTimeout(2_500); // 저장과 다시 읽기가 끝날 틈
  await shot(page, "sa_1_report");
  await expect(main).toContainText("고친 늦은 문항");
  await expect(main).not.toContainText("가상 문항 1");
});

test("문항 입력 → 출제 통계: 저장이 늦게 끝나도 새 난이도로 셈", async ({ page }) => {
  await openInput(page);
  const go = await hold(page, "anaCell");
  await page.getByLabel("1번째 줄 난이도").selectOption("상");
  await page.getByLabel("1번째 줄 난이도").press("Tab");
  await goto(page, `#/weiz/naesin/qstats?${qs()}`);
  const chart = page.locator("main.main .an-chart", { hasText: "난이도" }).first();
  await expect(chart).toContainText("100");
  go();
  await page.waitForTimeout(2_500);
  await shot(page, "sa_2_stats");
  await expect(chart, "상 1 · 하 1").toContainText("50");
  await expect(chart).not.toContainText("100");
});

test("모의고사 성적 입력 → 학생 한 명의 모의고사 탭: 저장이 늦게 끝나도 새 점수와 탭 줄", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/mock/${S.mock}/input`, 60_000);
  const go = await hold(page, "mockCell"), c = page.getByLabel(new RegExp(`^${NAME}\\S* 수학 1번$`));
  await c.fill("32"); await c.press("Tab");
  await goto(page, `#/weiz/students/${S.stu}/mock`);
  const line = page.getByTestId("stu-mock").locator("tbody tr");
  await expect(line).toContainText("28.0");
  go();
  await page.waitForTimeout(2_500);
  await shot(page, "sa_3_student");
  await expect(line).toContainText("32.0");
  await expect(page.getByRole("tab", { name: /모의고사/ })).not.toContainText("28");
});

test("내신 성적 입력 → 홈: 저장이 늦게 끝나도 진행 판의 점수 입력 줄 수가 바뀜(틀74)", async ({ page, request }) => {
  const school = ((await call(request, "naesinPick", { area: "scores_naesin" })).schools as J[])[0], cid = school.center_id as number;
  const id = (await call(request, "naesinExamEnsure", { center_id: cid, school_year: YEAR, semester: 2, period: "기말", subject: "수학" })).id;
  const st = (await call(request, "naesinStudentAdd", { center_id: cid, school_year: YEAR, school_id: school.id, grade_at: `${school.level}2`, name: "늦음나" })).student.id;
  await call(request, "naesinRowAdd", { id, school_id: school.id, grade_at: `${school.level}2`, student_id: st, score: "" });
  await openAs(page, "owner@test.kr", `/#/weiz/naesin?c=${cid}&y=${YEAR}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("2-기말")}`, 60_000);
  const go = await hold(page, "naesinCell"), c = page.getByLabel(/늦음나 점수$/);
  await c.fill("77"); await c.press("Tab");
  await goto(page, "#/weiz/home");
  const main = page.locator("main.main");
  await expect(main, "저장 전에는 0줄").toContainText(/내신 점수 입력\s*0\s*\/\s*1과목/);
  go();
  await expect(main, "저장이 끝나면 새로 고치지 않아도 1줄").toContainText(/내신 점수 입력\s*1\s*\/\s*1과목/);
  await shot(page, "sa_4_home");
});

test("끝: 켠 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('students', 'scores_naesin', 'scores_mock', 'analysis')`);
});
