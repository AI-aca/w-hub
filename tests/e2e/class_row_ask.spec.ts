// 시간표에서 다른 분 칸이 든 줄을 지우거나 요일(날짜) · 시간을 바꾸기(원장님 결정 12-28): 막지 않고 한 번 알린 뒤 하게 둔다. 자료는 모두 지어낸 가상 자료.
//   물음에는 다른 분 칸이 몇 개 · 누구 칸인지. [취소]면 보내지 않고 고친 값이 창에 남음 · 관리 계정, 다른 분 칸이 없는 줄, 요일 · 시간이 그대로인 저장은 묻지 않음
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb, showPast } from "./fixtures";
import { countSent, secondWindow } from "./save_walk_kit";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ mode: "serial", timeout: 180_000 });
const S: J = {}, long = { timeout: 30_000 }, OWNER = "owner@test.kr", TEACHER = "rowask1@test.kr";
const shot = shooter("class_row_ask");
const url = (scr: string) => `/#/weiz/class/${S.term}/${scr}`;
const term = (p: Page) => apiCall(p.request, "classTerm", { term_id: S.term }, S.T, "weiz");
const slots = async (p: Page) => ((await term(p)).slots as J[]).map((x) => `${x.weekday} ${x.start_t}~${x.end_t} ${x.cells.length}`).sort();
const days = async (p: Page) => ((await term(p)).sessions as J[]).map((x) => `${x.on_date} ${x.start_t}~${x.end_t} ${x.cells.length}`).sort();
const asked = (p: Page) => p.getByRole("dialog", { name: "다른 분 칸이 든 줄입니다" });
const edit = (p: Page) => p.getByRole("dialog", { name: /^(시간대|회차) 고치기$/ });
const open = async (p: Page, at: string) => { await p.getByRole("button", { name: new RegExp(`${at}.* (날짜·)?시간 고치기$`) }).click(long); await expect(edit(p)).toBeVisible(); };
const save = (p: Page) => edit(p).getByRole("button", { name: "저장", exact: true }).click();

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  const rq = await rqNew.newContext();
  S.T = await token(rq, OWNER, "원장");
  const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.T, "weiz");
  await token(rq, TEACHER, "가상강사하나");
  await c("userSave", { email: TEACHER, name: "가상강사하나", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "editor" }] });
  await c("staffSave", { name: "가상강사하나", email: TEACHER });
  for (const name of ["가상강사둘", "가상강사셋"]) await c("staffSave", { name });
  await c("classSetup", { kind: "course", name: "가상 줄 과정" });
  const course_id = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id, name: "가상 줄 학기", starts_on: "2026-03-01", ends_on: "2027-02-28" });
  await c("classSetup", { kind: "subject", course_id, name: "가상대수", category: "수학" });
  for (const name of ["가반", "나반", "다반", "라반"]) await c("classSetup", { kind: "class", course_id, name });
  const m = await c("classMeta"), id = (k: string, n: string) => (m[k] as J[]).find((x) => x.name === n)!.id;
  S.term = m.terms[0].id;
  const cell = (cls: string, who: string) => ({ class_id: id("classes", cls), subject_id: m.subjects[0].id, staff_id: id("staff", who) });
  const four = [cell("가반", "가상강사하나"), cell("나반", "가상강사둘"), cell("다반", "가상강사둘"), cell("라반", "가상강사셋")], own = [cell("가반", "가상강사하나")];
  await c("slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: four });
  await c("slotSave", { term_id: S.term, weekday: 6, start_t: "14:00", end_t: "16:00", cells: own });
  await c("sessionSave", { term_id: S.term, on_date: "2027-01-09", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: four });
  await c("sessionSave", { term_id: S.term, on_date: "2027-01-10", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: own });
  await rq.dispose();
});

test("요일별 시간표: 다른 분 칸이 든 줄의 요일 · 시간을 바꾸면 몇 개 · 누구 칸인지 묻고, [취소]면 그대로 · [그래도 바꾸기]면 바뀜", async ({ browser }) => {
  const p = await secondWindow(browser, TEACHER, url("summary")), n = countSent(p, "slotSave");
  await open(p, "10:00~12:00");
  await edit(p).getByLabel("요일").selectOption({ label: "일요일" }); await edit(p).getByLabel("시작").fill("11:00");
  await save(p);
  await expect(asked(p)).toContainText("토요일 10:00~12:00 줄에 다른 분 칸 3개(가상강사둘 2개 · 가상강사셋 1개)가 들어 있습니다. 그 칸도 같이 일요일 11:00~12:00 줄로 옮겨집니다. 바꿀까요?");
  await shot(p, "1_요일틀_바꾸기");
  await asked(p).getByRole("button", { name: "취소" }).click();
  await expect(edit(p).getByLabel("시작"), "고친 값은 창에").toHaveValue("11:00");
  expect([n.n, await slots(p)], "취소면 보내지 않음").toEqual([0, ["6 10:00~12:00 4", "6 14:00~16:00 1"]]);
  await save(p); await asked(p).getByRole("button", { name: "그래도 바꾸기" }).click();
  await expect(edit(p)).toHaveCount(0);
  expect(await slots(p), "칸은 그대로 따라감").toEqual(["0 11:00~12:00 4", "6 14:00~16:00 1"]);
  // 그대로 [저장] · 내 칸만 든 줄은 묻지 않음
  await open(p, "11:00~12:00"); await save(p); await expect(edit(p)).toHaveCount(0);
  await open(p, "14:00~16:00"); await edit(p).getByLabel("끝").fill("17:00"); await save(p); await expect(edit(p)).toHaveCount(0);
  expect(await slots(p)).toEqual(["0 11:00~12:00 4", "6 14:00~17:00 1"]);
  await p.context().close();
});

test("날짜별 수업: 날짜 · 시간을 바꾸면 묻고, 메모만 고치면 묻지 않음", async ({ browser }) => {
  const p = await secondWindow(browser, TEACHER, url("detail")), n = countSent(p, "sessionSave");
  await showPast(p); // 앞 회차만 지난 날에는 그 줄이 숨은 채 열린다
  const row = () => p.locator("tr[data-ses]").filter({ hasText: "10:00~12:00" }).filter({ hasText: "가상강사셋" }).getByRole("button", { name: /날짜·시간 고치기$/ });
  await row().click(long); await edit(p).getByLabel("메모").fill("가상 메모"); await save(p); await expect(edit(p)).toHaveCount(0);
  expect(n.n, "메모만은 묻지 않고 저장").toBe(1);
  await row().click(long); await edit(p).getByLabel("날짜").fill("2027-01-16"); await save(p);
  await expect(asked(p)).toContainText("다른 분 칸 3개(가상강사둘 2개 · 가상강사셋 1개)가 들어 있습니다.");
  await shot(p, "2_회차_바꾸기");
  await asked(p).getByRole("button", { name: "취소" }).click();
  expect([n.n, await days(p)]).toEqual([1, ["2027-01-09 10:00~12:00 4", "2027-01-10 10:00~12:00 1"]]);
  await save(p); await asked(p).getByRole("button", { name: "그래도 바꾸기" }).click();
  await expect(edit(p)).toHaveCount(0);
  expect(await days(p)).toEqual(["2027-01-10 10:00~12:00 1", "2027-01-16 10:00~12:00 4"]);
  await p.context().close();
});

test("관리 계정은 바꿀 때 묻지 않음 → 선생님이 줄 · 회차를 삭제하면 몇 개 · 누구 칸인지 알리고 삭제됨", async ({ browser, page }) => {
  await openAs(page, OWNER, url("summary"), 60_000);
  await open(page, "11:00~12:00"); await edit(page).getByLabel("끝").fill("13:00"); await save(page);
  await expect(edit(page)).toHaveCount(0);
  expect(await slots(page)).toEqual(["0 11:00~13:00 4", "6 14:00~17:00 1"]);
  const p = await secondWindow(browser, TEACHER, url("summary"));
  await open(p, "11:00~13:00"); await edit(p).getByRole("button", { name: "삭제", exact: true }).click();
  const d = p.getByRole("dialog", { name: /^(시간대|회차) 삭제$/ });
  await expect(d).toContainText("줄과 반 칸 4개를 삭제할까요? 다른 분 칸 3개(가상강사둘 2개 · 가상강사셋 1개)가 들어 있습니다.");
  await shot(p, "3_요일틀_삭제");
  await d.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(edit(p)).toHaveCount(0);
  expect(await slots(p)).toEqual(["6 14:00~17:00 1"]);
  await p.evaluate((h) => { location.hash = h; }, url("detail").slice(2));
  await p.locator("tr[data-ses]").filter({ hasText: "가상강사셋" }).getByRole("button", { name: /날짜·시간 고치기$/ }).click(long);
  await edit(p).getByRole("button", { name: "삭제", exact: true }).click();
  await expect(d).toContainText("다른 분 칸 3개(가상강사둘 2개 · 가상강사셋 1개)가 들어 있습니다.");
  await d.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(edit(p)).toHaveCount(0);
  expect(await days(p)).toEqual(["2027-01-10 10:00~12:00 1"]);
  await p.context().close();
});
