// 내신 정할 것 넷(총괄 결정 01-01) 화면 시험: ① 새 학년도에 시험만 만들어 두면 성적 화면 · 홈 카드가 성적 줄이 있는 지난 해로 열림 · 첫 줄이 들어가면 새 해
//   ② 앞 학년도에 새 줄을 넣으려 하면 화면을 여는 동안 한 번 알림(고치기에는 없음 · 막지 않음) ③ 같은 학생이 다른 학년으로 이미 있으면 묻기(취소 · 따로 넣기 · 그 줄 고치기),
//   두 줄인 학생은 학생 × 시험 표에 두 줄 다 보임 ④ 명단에서 뺀 학생의 빈 줄은 홈 셈과 '점수 안 넣은 줄만' 보기에서 빠지고 모든 줄 보기에는 남음. 가상 자료만.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", LOAD = { timeout: 30_000 }, NY = naesinYear, LY = NY - 1, T: J = {}, ST: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type Rq = Parameters<typeof apiCall>[0];
const call = (rq: Rq, a: string, b: J = {}) => apiCall(rq, a, b, T.o, "weiz");
const exam = async (rq: Rq, year: number, period: string) => (await call(rq, "naesinExamEnsure", { center_id: T.c, school_year: year, semester: 1, period, subject: "수학" })).id as number;
const rowsIn = async (rq: Rq, id: number, name: string) => ((await call(rq, "naesinExamGet", { id })).rows as J[]).filter((r) => r.name === name).map((r) => [r.grade_at, r.score]).sort();
const yearSel = (p: Page) => p.locator(".cond").getByLabel("학년도", { exact: true });
const inputUrl = (year: number, period = "중간", more = "") => `/#/weiz/naesin/input?c=${T.c}&y=${year}&s=${encodeURIComponent("수학")}&e=1-${encodeURIComponent(period)}${more}`;
const score = (p: Page, grade: string, n: string) => p.getByLabel(`가상넷중 ${grade} ${n} 점수`, { exact: true });
const past = (p: Page) => p.getByText(`지금 고른 것은 ${LY}학년도이고, 오늘의 학년도는 ${NY}학년도입니다`);
/** 새 줄 하나를 더해 학년 · 점수 · 이름을 넣는다(이름을 고르면 저장됨) */
async function addNew(p: Page, grade: string, name: string, sc: string) {
  await p.getByRole("button", { name: "+ 줄 추가" }).click();
  await p.getByRole("menuitem", { name: "1줄", exact: true }).click();
  const row = p.locator("tr[data-new]").last();
  await row.getByLabel("새 줄 학교").selectOption({ label: "가상넷중" });
  await row.getByLabel("새 줄 학년").selectOption(grade);
  await row.getByLabel("새 줄 점수").fill(sc);
  await row.getByLabel("새 줄 이름").fill(name);
  await p.getByRole("option", { name: new RegExp(`^${name}`) }).first().click();
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  resetDb();
  T.o = await token(request, OWNER, "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_naesin', 'analysis')`);
  T.c = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${T.c}, '가상넷중', '중')`);
  await call(request, "naesinSubjectSave", { center_id: T.c, name: "수학", layout: "basic" });
  T.s = ((await call(request, "naesinPick", { area: "scores_naesin" })).schools as J[]).find((s) => s.name === "가상넷중")!.id;
  T.ly = await exam(request, LY, "중간");
  for (const [n, sc] of [["가상넷하나", 91], ["가상넷둘", 78], ["가상넷셋", ""]]) {
    ST[n as string] = (await call(request, "naesinStudentAdd", { center_id: T.c, school_year: LY, school_id: T.s, grade_at: "중1", name: n })).student.id;
    await call(request, "naesinRowAdd", { id: T.ly, school_id: T.s, grade_at: "중1", student_id: ST[n as string], score: sc });
  }
  T.ny = await exam(request, NY, "중간"); // 새 학년도에는 시험만 있음
});

test("① 새 학년도에 시험만 있으면 홈 카드와 성적 화면이 지난 해로 열리고, 첫 성적이 들어가면 새 해", async ({ page, request }) => {
  await openAs(page, OWNER, "/#/weiz/home", 90_000);
  const card = page.locator(".hm-prog [data-key=naesin]");
  await expect(card).toContainText(`${LY}학년도 · 점수 안 넣은 학생 1명 · 1과목`, LOAD);
  await prPhoto(page, 0, "naesin-year-home", 1707); await prPhoto(page, 0, "naesin-year-home-1280", 1280);
  await page.goto("/#/weiz/naesin/input");
  await expect(yearSel(page)).toHaveValue(String(LY), LOAD);
  await expect(score(page, "중1", "가상넷하나")).toHaveValue("91");
  await expect(yearSel(page).locator("option", { hasText: `${NY}학년도` }), "새 해는 고르는 칸에 있음").toHaveCount(1);
  await page.goto("/#/weiz/naesin/qlist");
  await expect(yearSel(page), "기출도 시험만 만든 해로 열리지 않음").toHaveValue(String(LY), LOAD);
  await call(request, "naesinRowAdd", { id: T.ny, school_id: T.s, grade_at: "중2", student_id: ST.가상넷하나, score: 88 });
  await page.goto("/#/weiz/home"); await page.reload();
  await expect(card).toContainText(`${NY}학년도`, LOAD);
  await page.goto("/#/weiz/naesin/input");
  await expect(yearSel(page)).toHaveValue(String(NY), LOAD);
  await expect(score(page, "중2", "가상넷하나")).toHaveValue("88");
});

test("② 앞 학년도에 새 줄: 화면을 여는 동안 한 번 알림 · 있는 줄 고치기와 오늘의 학년도에는 없음 · 막지 않음", async ({ page, request }) => {
  await openAs(page, OWNER, inputUrl(LY), 90_000);
  await expect(score(page, "중1", "가상넷둘")).toHaveValue("78", LOAD);
  await score(page, "중1", "가상넷둘").fill("79"); await score(page, "중1", "가상넷둘").blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await expect(past(page), "고치기에는 알리지 않음").toHaveCount(0);
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "1줄", exact: true }).click();
  await expect(past(page)).toBeVisible();
  await prPhoto(page, 0, "naesin-past-year", 1707); await prPhoto(page, 0, "naesin-past-year-1280", 1280);
  await page.locator(".toast", { has: past(page) }).getByRole("button").first().click();
  await expect(past(page)).toHaveCount(0);
  await page.getByLabel("새 줄 점수").fill("66");
  await expect(past(page), "같은 화면에서는 한 번만").toHaveCount(0);
  await page.getByLabel("새 줄 삭제").click();
  // 화면을 떠났다 오면 다시 한 번, 넣기는 그대로 됨
  await page.goto("/#/weiz/home"); await page.goto(inputUrl(LY));
  await addNew(page, "1", "가상넷셋", "55");
  await expect(past(page)).toBeVisible();
  await expect(page.getByRole("dialog"), "같은 학년이면 전처럼 합치기").toContainText("이미 입력된 학생입니다");
  await page.getByRole("button", { name: "이 줄로 합치기" }).click();
  await expect.poll(() => rowsIn(request, T.ly, "가상넷셋")).toEqual([["중1", 55]]);
  await page.goto(inputUrl(NY)); await page.reload();
  await expect(score(page, "중2", "가상넷하나")).toHaveValue("88", LOAD);
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "1줄", exact: true }).click();
  await expect(page.locator("tr[data-new]")).toHaveCount(1);
  await expect(page.getByText("오늘의 학년도는"), "오늘의 학년도에는 알리지 않음").toHaveCount(0);
});

test("③ 다른 학년으로 이미 있는 학생: 취소 → 안 들어감 · 따로 넣기 → 표에 두 줄 · 그 줄 고치기 → 한 줄", async ({ page, request }) => {
  test.setTimeout(120_000);
  await openAs(page, OWNER, inputUrl(NY), 90_000);
  await expect(score(page, "중2", "가상넷하나")).toHaveValue("88", LOAD);
  await addNew(page, "3", "가상넷하나", "70");
  const dlg = page.getByRole("dialog");
  await expect(dlg).toContainText("이 시험에 다른 학년으로 이미 있는 학생입니다", LOAD);
  await expect(dlg).toContainText("가상넷중 중2로 이미 있습니다(점수 88)");
  await expect(dlg).toContainText("지금 넣는 줄은 가상넷중 중3(점수 70)입니다");
  await prPhoto(page, 0, "naesin-other-grade", 1707); await prPhoto(page, 0, "naesin-other-grade-1280", 1280);
  await dlg.getByRole("button", { name: "취소", exact: true }).click();
  await expect(page.locator(".hsave .savest")).toHaveText("저장 안 됨");
  expect(await rowsIn(request, T.ny, "가상넷하나"), "취소하면 안 들어감").toEqual([["중2", 88]]);
  await page.getByRole("button", { name: "다시", exact: true }).click();
  await dlg.getByRole("button", { name: "따로 넣기" }).click();
  await expect.poll(() => rowsIn(request, T.ny, "가상넷하나")).toEqual([["중2", 88], ["중3", 70]]);
  await expect(page.locator("tr[data-new]")).toHaveCount(0);
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  // 학생 × 시험 표: 두 줄 다 보임
  await page.goto(`/#/weiz/naesin/student?c=${T.c}&y=${NY}&s=${encodeURIComponent("수학")}&sc=${T.s}`);
  const tb = page.locator("main table", { hasText: "가상넷하나" }).first();
  await expect(tb).toContainText("중3으로 넣은 줄", LOAD);
  const cells = (await tb.locator("tbody tr", { hasText: "가상넷하나" }).allInnerTexts()).join(" ");
  expect([cells.includes("88"), cells.includes("70"), cells.includes("91")], cells).toEqual([true, true, true]);
  await prPhoto(page, 0, "naesin-two-rows", 1707); await prPhoto(page, 0, "naesin-two-rows-1280", 1280);
  // 그 줄 고치기: 학년과 적은 점수가 그 줄로
  await call(request, "naesinRowAdd", { id: T.ny, school_id: T.s, grade_at: "중1", student_id: ST.가상넷둘 });
  await page.goto(inputUrl(NY)); await page.reload();
  await expect(score(page, "중1", "가상넷둘")).toBeVisible(LOAD);
  await addNew(page, "2", "가상넷둘", "83");
  await dlg.getByRole("button", { name: "그 줄 고치기" }).click();
  await expect(score(page, "중2", "가상넷둘")).toHaveValue("83", LOAD);
  await expect.poll(() => rowsIn(request, T.ny, "가상넷둘")).toEqual([["중2", 83]]);
  await expect(page.locator("tr[data-new]")).toHaveCount(0);
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
});

test("④ 명단에서 뺀 학생의 빈 줄: 홈 셈과 '점수 안 넣은 줄만' 보기에서 빠지고 모든 줄 보기에는 남음", async ({ page, request }) => {
  const id = await exam(request, NY, "기말");
  for (const n of ["가상넷하나", "가상넷둘", "가상넷셋"]) await call(request, "naesinRowAdd", { id, school_id: T.s, grade_at: "중2", student_id: ST[n] });
  await openAs(page, OWNER, "/#/weiz/home", 90_000);
  const card = page.locator(".hm-prog [data-key=naesin]");
  await expect(card).toContainText("점수 안 넣은 학생 3명 · 3과목", LOAD);
  await call(request, "studentArchive", { id: ST.가상넷셋 });
  await page.reload();
  await expect(card).toContainText("점수 안 넣은 학생 2명 · 2과목", LOAD);
  await prPhoto(page, 0, "naesin-left-home", 1707); await prPhoto(page, 0, "naesin-left-home-1280", 1280);
  await card.click();
  await expect(page.getByTestId("naesin-blank")).toContainText("이 시험 2명", LOAD);
  await expect(score(page, "중2", "가상넷셋")).toHaveCount(0);
  await page.getByRole("link", { name: "모든 줄 보기" }).click();
  await expect(score(page, "중2", "가상넷셋"), "줄은 그대로").toBeVisible(LOAD);
});
