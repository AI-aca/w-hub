// 점수 · 기록이 든 수업의 과목, 그런 과목의 구분을 바꿀 때 한 번 묻기(총괄 결정 12-31): 묻는 글의 학생 수와 과목 이름 · 취소하면 그대로 · 바꾸면 바뀐 내역 한 줄. 자료는 모두 지어낸 것.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const S: J = {}, long = { timeout: 45_000 };
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const shot = shooter("class_subject_ask");
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const dlg = (page: Page) => page.locator("dialog[open]").last();
const field = (page: Page, name: string) => dlg(page).locator("label.fld", { hasText: name }).locator("select, input").first();
const both = async (page: Page, no: string) => { for (const w of [1707, 1280]) { await page.setViewportSize({ width: w, height: 897 }); await shot(page, `${no}_${w}`); } };
const log = async (rq: APIRequestContext) => ((await call(rq, "classLog", { course_id: S.course })).rows as J[]).length;
const cellOf = async (rq: APIRequestContext) => ((await call(rq, "classTerm", { term_id: S.term })).sessions as J[])[0]!.cells[0];

test("준비: 과정 · 학기 · 과목 둘 · 점수가 든 회차 하나(학생 둘)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 과목 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "1차", starts_on: day(-20), ends_on: day(20) });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상갑반" });
  for (const n of ["가상대수", "가상기하"]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name: n, category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id; [S.alg, S.geo] = ["가상대수", "가상기하"].map((n) => (m.subjects as J[]).find((x) => x.name === n)!.id);
  const t = await call(request, "sessionSave", { term_id: S.term, on_date: day(0), start_t: "18:00", end_t: "20:00", week_label: "1주차", cells: [{ class_id: S.cls, subject_id: S.alg, staff_id: null, note: "" }] });
  for (const [i, n] of ["가상과목가", "가상과목나"].entries()) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, field: "class_id", value: S.cls });
    await call(request, "recordSave", { session_id: t.sessions[0].id, class_id: S.cls, student_id: s.id, field: "test", value: 80 + i });
  }
});

test("날짜별 수업: 과목을 바꾸면 물음 → 취소면 과목 · 메모 모두 그대로이고 창이 남음 → 바꾸면 저장 · 바뀐 내역 한 줄", async ({ page, request }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/detail`, 45_000);
  const cell = page.getByRole("button", { name: /18:00 가상갑반 칸 고치기$/ });
  await cell.click(long);
  const n = await log(request);
  await field(page, "과목").selectOption({ label: "가상기하" });
  await field(page, "메모").fill("가상 메모");
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(dlg(page)).toContainText("이 수업에 학생 2명의 점수 · 기록이 있습니다. 과목을 바꾸면 이 점수 · 기록이 모두 가상기하로 옮겨 갑니다.");
  await both(page, "1_수업_과목_묻기");
  await dlg(page).getByRole("button", { name: "취소", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(1); // 고치던 창은 남는다
  await expect(field(page, "메모")).toHaveValue("가상 메모");
  await expect(dlg(page).getByRole("button", { name: "저장", exact: true })).toBeEnabled();
  expect([(await cellOf(request)).subject_id, (await cellOf(request)).note, await log(request)], "취소하면 아무것도 바뀌지 않음").toEqual([S.alg, "", n]);
  await expect(page.locator(".toast.bad, .netbar")).toHaveCount(0);
  await field(page, "메모").fill("");
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  await dlg(page).getByRole("button", { name: "과목 바꾸기", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(cell).toContainText("가상기하");
  expect([(await cellOf(request)).subject_id, await log(request)]).toEqual([S.geo, n + 1]);
  await both(page, "2_바꾼_뒤");
});

test("설정: 점수가 든 과목의 구분을 바꾸면 물음 → 취소면 이름까지 그대로 → 바꾸면 저장", async ({ page, request }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/setup`, 45_000);
  const sub = async () => ((await call(request, "classMeta")).subjects as J[]).find((x) => x.id === S.geo)!, n = await log(request);
  await page.getByRole("button", { name: "가상기하 고치기" }).click(long);
  await field(page, "이름").fill("가상기하새");
  await field(page, "구분").selectOption("과학");
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(dlg(page)).toContainText("가상기하에 학생 2명의 점수 · 기록이 있습니다. 구분을 바꾸면 수학이 아니라 과학으로 셈해 총점과 석차가 달라질 수 있습니다.");
  await both(page, "3_구분_묻기");
  await dlg(page).getByRole("button", { name: "취소", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  expect([(await sub()).name, (await sub()).category, await log(request)], "취소하면 이름도 바뀌지 않음").toEqual(["가상기하", "수학", n]);
  await field(page, "이름").fill("가상기하");
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  await dlg(page).getByRole("button", { name: "구분 바꾸기", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect([(await sub()).category, await log(request)]).toEqual(["과학", n + 1]);
});

test("설정: 구분을 '기타'로 고르면 총점에 들어가지 않는다는 한 줄 · 수학 · 과학이면 없음", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/setup`, 45_000);
  await page.getByRole("button", { name: "가상기하 고치기" }).click(long);
  const note = dlg(page).getByTestId("etc-note");
  await expect(field(page, "구분")).toBeVisible();
  await expect(note).toHaveCount(0);
  await field(page, "구분").selectOption("기타");
  await expect(note).toHaveText("구분이 ‘기타’인 과목은 과목 점수만 보이고 총점에는 들어가지 않습니다.");
  await both(page, "4_구분_기타");
  await field(page, "구분").selectOption("수학");
  await expect(note).toHaveCount(0);
});
