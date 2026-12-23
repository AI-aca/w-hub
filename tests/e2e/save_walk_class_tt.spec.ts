// 저장 걷기 — 실전특강 시간표: 시간대 추가·고치기·삭제(slotSave · slotDelete) · 반 칸(slotCellSave) · 회차 추가(sessionSave).
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창(늦은 쪽은 덮지 않고 안내) · 서버 오류·끊김 때 거짓 '저장했습니다' 없음 + 쓴 것 남음
//   · 서버는 넣었는데 답이 끊긴 뒤 다시 눌러도 두 번 들어가지 않음.
//   이미 다른 시험이 보는 것: [저장] 두 번 = 요청 하나 · 저장 중 닫기 물음(class — saveChecks) · 주차 일괄 생성 다시 누름(class_moves 등).
//   자료는 모두 지어낸 가상 자료.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { failAction, lastToast, lostReply, noFalseSaved, secondWindow, sent } from "./save_walk_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const S: J = {};
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const term = async (rq: APIRequestContext) => await call(rq, "classTerm", { term_id: S.term });
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const url = (scr: string) => `/#/weiz/class/${S.term}/${scr}`;

test("준비: 가상 과정·학기·과목 둘·반 하나 · 토 10:00 시간대(API)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 시간표 걷기" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 시간표 걷기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상시간반" });
  for (const name of ["가상대수", "가상기하"]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name, category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.A = m.classes[0].id;
  [S.alg, S.geo] = ["가상대수", "가상기하"].map((n) => (m.subjects as J[]).find((x) => x.name === n).id);
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [] });
});

test("시간대 추가: 서버 오류·끊김이면 창과 쓴 시각이 남고 '저장했습니다' 없음 → 답이 끊긴 뒤 다시 눌러도 시간대 하나 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("summary"));
  await page.getByRole("button", { name: "+ 시간대 추가" }).click();
  const d = dlg(page, "시간대 추가");
  await d.getByLabel("요일").selectOption({ label: "일요일" });
  await d.getByLabel("시작").fill("14:00");
  await d.getByLabel("끝").fill("16:00");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "slotSave", how);
    await d.getByRole("button", { name: "저장" }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /^저장했습니다/);
    await expect(d, `${how}: 창 남음`).toBeVisible();
    await expect(d.getByLabel("시작"), `${how}: 쓴 시각 남음`).toHaveValue("14:00");
    f.off();
  }
  expect((await term(request)).slots.filter((s: J) => s.weekday === 0)).toHaveLength(0);
  const lost = await lostReply(page, "slotSave");
  await d.getByRole("button", { name: "저장" }).click();
  await expect.poll(() => lost.n, { timeout: 30_000 }).toBe(1);
  await noFalseSaved(page, /^저장했습니다/);
  await expect(d.getByRole("button", { name: "저장" })).toBeEnabled({ timeout: 15_000 });
  await sent(page, "slotSave", () => d.getByRole("button", { name: "저장" }).click());
  await expect(d).toHaveCount(0);
  expect((await term(request)).slots.filter((s: J) => s.weekday === 0), "다시 눌러도 하나").toHaveLength(1);
  await page.reload();
  await expect(page.locator("table.tt tbody"), "새로 고쳐도 그대로").toContainText("일요일 14:00~16:00", { timeout: 15_000 });
});

test("시간대 고치기: 두 창 — 늦게 저장한 창은 덮지 않고 안내 · 창과 쓴 값은 남음 · 그 창에서 다시 눌러도 덮지 않음", async ({ page, browser, request }) => {
  // 늦은 창은 처음 연 판(ver)을 그대로 들고 있어 다시 눌러도 계속 '먼저 고쳤습니다'(창을 닫고 다시 열어야 저장됨). 덮어쓰지는 않음 — 어떻게 할지는 보고서 판단 표
  await openAs(page, "owner@test.kr", url("summary"));
  const b = await secondWindow(browser, "owner@test.kr", url("summary"));
  const edit = (p: Page) => p.getByRole("button", { name: /^토요일 10:00~12:00.* 시간대 고치기$/ });
  await edit(page).click();
  await edit(b).click();
  await dlg(page, "시간대 고치기").getByLabel("끝").fill("12:30");
  await sent(page, "slotSave", () => dlg(page, "시간대 고치기").getByRole("button", { name: "저장" }).click());
  await expect(lastToast(page)).toContainText("저장했습니다");
  const db = dlg(b, "시간대 고치기");
  await db.getByLabel("시작").fill("09:30");
  for (const n of [1, 2]) {
    await sent(b, "slotSave", () => db.getByRole("button", { name: "저장" }).click());
    await expect(b.locator("#toasts .toast.bad").last(), `늦은 창 ${n}번째: 안내`).toContainText("먼저 고쳤습니다");
    await noFalseSaved(b, /^저장했습니다/);
    await expect(db.getByLabel("시작"), `늦은 창 ${n}번째: 쓴 값 남음`).toHaveValue("09:30");
    const s = (await term(request)).slots.find((x: J) => x.weekday === 6);
    expect([s.start_t, s.end_t], `${n}번째: 서버 = 먼저 저장한 값`).toEqual(["10:00", "12:30"]);
  }
  await b.context().close();
});

test("반 칸: 서버 오류·끊김이면 창과 고른 과목이 남음 · 두 창 — 늦은 창은 '다른 분이 먼저 바꿨습니다'로 묻고 [그대로 두기]면 먼저 것", async ({ page, browser, request }) => {
  await openAs(page, "owner@test.kr", url("summary"));
  const b = await secondWindow(browser, "owner@test.kr", url("summary"));
  const cellBtn = (p: Page) => p.getByRole("button", { name: "토 10:00 가상시간반 칸 고치기" });
  await cellBtn(page).click();
  await cellBtn(b).click();
  const d = page.locator("dialog[open]").last(), db = b.locator("dialog[open]").last();
  await d.getByLabel("과목").selectOption({ label: "가상대수" });
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "slotCellSave", how);
    await d.getByRole("button", { name: "저장" }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /저장했습니다/);
    await expect(d, `${how}: 창 남음`).toBeVisible();
    await expect(d.getByLabel("과목"), `${how}: 고른 과목 남음`).toHaveValue(String(S.alg));
    f.off();
  }
  await sent(page, "slotCellSave", () => d.getByRole("button", { name: "저장" }).click());
  await expect(page.locator("table.tt tbody")).toContainText("가상대수");
  await db.getByLabel("과목").selectOption({ label: "가상기하" });
  await db.getByRole("button", { name: "저장" }).click();
  const ask = b.getByTestId("class-conflict");
  await expect(ask, "늦은 창: 묻기").toBeVisible();
  await b.getByRole("button", { name: "그대로 두기" }).click();
  const c = (await term(request)).slots.find((x: J) => x.weekday === 6).cells.find((x: J) => x.class_id === S.A);
  expect(c.subject_id, "서버 = 먼저 것").toBe(S.alg);
  await page.reload();
  await expect(page.locator("table.tt tbody"), "새로 고쳐도 그대로").toContainText("가상대수", { timeout: 15_000 });
  await b.context().close();
});

test("시간대 삭제: 서버 오류·끊김이면 그대로 · 거짓 '삭제했습니다' 없음 → 삭제 · 새로 고쳐도 없음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("summary"));
  const edit = page.getByRole("button", { name: /^일요일 14:00~16:00.* 시간대 고치기$/ });
  await edit.click();
  const d = dlg(page, "시간대 고치기");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "slotDelete", how);
    await d.getByRole("button", { name: "삭제" }).click();
    await page.getByRole("dialog", { name: "시간대 삭제" }).getByRole("button", { name: "삭제" }).click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /^삭제했습니다/);
    await expect(d, `${how}: 창 남음`).toBeVisible();
    f.off();
  }
  expect((await term(request)).slots.filter((s: J) => s.weekday === 0)).toHaveLength(1);
  await d.getByRole("button", { name: "삭제" }).click();
  await sent(page, "slotDelete", () => page.getByRole("dialog", { name: "시간대 삭제" }).getByRole("button", { name: "삭제" }).click());
  await expect(lastToast(page)).toContainText("삭제했습니다");
  await page.reload();
  await expect(page.locator("table.tt tbody")).toContainText("토요일", { timeout: 15_000 });
  await expect(page.locator("table.tt tbody"), "새로 고쳐도 없음").not.toContainText("일요일 14:00");
});

test("회차 추가(날짜별 회차): 답이 끊긴 뒤 다시 눌러도 회차 하나 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("detail"));
  await page.getByRole("button", { name: "+ 회차 추가" }).click();
  const d = dlg(page, "회차 추가");
  await d.getByLabel("날짜").fill("2026-04-04");
  await d.getByLabel("주차").fill("가상 5주차");
  await d.getByLabel("시작").fill("10:00");
  await d.getByLabel("끝").fill("12:00");
  const lost = await lostReply(page, "sessionSave");
  await d.getByRole("button", { name: "저장" }).click();
  await expect.poll(() => lost.n, { timeout: 30_000 }).toBe(1);
  await noFalseSaved(page, /^저장했습니다/);
  await expect(d.getByRole("button", { name: "저장" })).toBeEnabled({ timeout: 15_000 });
  await sent(page, "sessionSave", () => d.getByRole("button", { name: "저장" }).click());
  await expect(d).toHaveCount(0);
  expect((await term(request)).sessions.filter((s: J) => s.on_date === "2026-04-04"), "회차 하나").toHaveLength(1);
  await page.reload();
  await expect(page.locator("table.tt tbody"), "새로 고쳐도 그대로").toContainText("가상 5주차", { timeout: 15_000 });
});
