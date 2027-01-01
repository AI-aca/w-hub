// 앞 학기에만 맡은 선생님 · 회차 삭제(총괄 결정 12-31). 자료는 모두 지어낸 가상 자료.
//   회차 삭제: 복습 점수가 붙은 회차는 막고 까닭을 알림(점수가 본 날을 잃지 않게) · 값을 모두 비운 회차는 삭제됨
//   앞 학기에만 맡은 선생님: 이 학기 시간표 · 주간 기록을 고칠 수 없고 까닭 한 줄이 보임 · 자기 학기는 그대로 · 어느 학기에도 칸이 없는 입력 계정은 제한 없음
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { SHEET_RULES } from "./sheet_rules";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const PR = 1015, S: J = {}, long = { timeout: 30_000 }, OLD = "prev1@test.kr", FREE = "prev2@test.kr";
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const url = (term: number, scr: string) => `/#/weiz/class/${term}/${scr}`;
const why = (p: Page) => p.getByTestId("none-here");
const days = async (rq: APIRequestContext) => ((await call(rq, "classTerm", { term_id: S.t1 })).sessions as J[]).map((s) => s.on_date);

test("준비: 학기 둘(앞 = 가상강사하나 · 뒤 = 가상강사둘) · 학생 · 복습 점수 · 비운 기록", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const mem = ["class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "editor" }));
  for (const [email, name] of [[OLD, "가상강사하나"], [FREE, "가상편집자"]]) {
    await token(request, email, name);
    await call(request, "userSave", { email, name, status: "approved", memberships: mem });
  }
  await call(request, "staffSave", { name: "가상강사하나", email: OLD });
  await call(request, "staffSave", { name: "가상강사둘" });
  await call(request, "classSetup", { kind: "course", name: "가상 앞뒤 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES });
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 앞 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 뒤 학기", starts_on: "2026-07-01", ends_on: "2026-12-31" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가반" });
  const m = await call(request, "classMeta"), id = (a: string, n: string) => (m[a] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { t1: id("terms", "가상 앞 학기"), t2: id("terms", "가상 뒤 학기"), sub: m.subjects[0].id, ga: id("classes", "가반") });
  const cell = (n: string) => [{ class_id: S.ga, subject_id: S.sub, staff_id: id("staff", n) }];
  const at = { start_t: "10:00", end_t: "12:00" };
  await call(request, "sessionSave", { term_id: S.t1, on_date: "2026-03-07", week_label: "1주차", ...at, cells: cell("가상강사하나") });
  await call(request, "sessionSave", { term_id: S.t1, on_date: "2026-03-14", week_label: "2주차", ...at, cells: cell("가상강사하나") });
  const t = await call(request, "sessionSave", { term_id: S.t1, on_date: "2026-03-21", week_label: "3주차", ...at, cells: cell("가상강사하나") });
  const [s1, s2] = t.sessions as J[];
  await call(request, "slotSave", { term_id: S.t2, weekday: 6, ...at, cells: cell("가상강사둘") });
  await call(request, "sessionSave", { term_id: S.t2, on_date: "2026-07-04", week_label: "1주차", ...at, cells: cell("가상강사둘") });
  for (const [i, n] of ["가상학생하나", "가상학생둘", "가상학생셋"].entries()) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.ga });
    if (i < 2) await call(request, "reviewSave", { term_id: S.t1, subject_id: S.sub, student_id: s.id, no: 1, session_id: s1.id, score: 80 + i });
    for (const v of ["출석", null]) await call(request, "recordSave", { session_id: s2.id, class_id: S.ga, student_id: s.id, field: "att", value: v }); // 넣었다가 비움
  }
});

test("회차 삭제: 복습 점수가 붙은 회차는 삭제되지 않고 까닭이 보임 · 값을 모두 비운 회차는 삭제됨", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url(S.t1, "detail"), 60_000);
  const open = async (label: string) => {
    await page.getByRole("button", { name: `${label} 날짜·시간 고치기` }).click(long);
    await page.getByRole("dialog", { name: "회차 고치기" }).getByRole("button", { name: "삭제", exact: true }).click(long);
    return page.getByRole("dialog", { name: "회차 삭제" });
  };
  const all = page.getByRole("button", { name: /날짜·시간 고치기$/ });
  await expect(all).toHaveCount(3, long);
  const label = async (i: number) => (await all.nth(i).getAttribute("aria-label"))!.replace(/ 날짜·시간 고치기$/, "");
  const L1 = await label(0), L2 = await label(1);
  let ask = await open(L1);
  await expect(ask).toContainText("성적(복습 테스트 포함)이 들어간 회차는 삭제되지 않습니다", long);
  await ask.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(page.getByText("성적(복습 테스트 포함)이 입력된 회차는 삭제할 수 없습니다. 성적을 먼저 비우세요. 이 회차에 복습 테스트 점수가 들어 있습니다(가상대수 1회 2명). 주간 기록의 복습 테스트에서 그 점수를 비우세요.").first()).toBeVisible(long);
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `session-delete-review-${w}`, w);
  expect(await days(request)).toEqual(["2026-03-07", "2026-03-14", "2026-03-21"]);
  await page.getByRole("dialog", { name: "회차 고치기" }).getByRole("button", { name: "취소", exact: true }).click();
  ask = await open(L2);
  await ask.getByRole("button", { name: "삭제", exact: true }).click();
  await expect.poll(() => days(request), "값을 모두 비운 회차").toEqual(["2026-03-07", "2026-03-21"]);
  const g = await call(request, "weekItemGrid", { term_id: S.t1, class_id: S.ga, subject_id: S.sub, item: "review" });
  expect((g.rows as J[]).map((r) => r.values[0]).filter((v) => v != null).sort(), "점수는 남음").toEqual([80, 81]);
});

test("앞 학기에만 맡은 선생님: 뒤 학기 시간표 · 주간 기록은 보기만 하고 까닭이 보임 · 자기 학기는 고침 · 어느 학기에도 칸이 없는 입력 계정은 뒤 학기도 고침", async ({ page, browser, request }) => {
  await openAs(page, OLD, url(S.t2, "summary"), 60_000);
  const goto = async (p: Page, u: string) => { await p.evaluate((h) => { location.hash = h; }, u.slice(2)); };
  await expect(why(page)).toHaveText("이 학기 시간표에 맡은 칸이 없어 시간표를 고칠 수 없습니다. 실전특강 관리 선생님께 요청하세요.", long);
  await expect(page.locator("table.tt")).toContainText("가상강사둘");
  for (const n of [/시간대 추가/, /칸 고치기$/, / 시간 고치기$/, /여러 주 수업 한꺼번에 만들기/]) await expect(page.getByRole("button", { name: n })).toHaveCount(0);
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `prev-teacher-timetable-${w}`, w);
  await goto(page, url(S.t2, "detail"));
  await expect(page.locator("table.tt")).toContainText("2026-07-04", long);
  await expect(why(page)).toBeVisible();
  for (const n of [/회차 추가/, /휴강 추가/, /칸 고치기$/, /날짜·시간 고치기$/]) await expect(page.getByRole("button", { name: n })).toHaveCount(0);
  await goto(page, url(S.t2, `week/item/${S.ga}/${S.sub}/review`));
  const box = page.getByLabel("가상학생하나 복습 1회 점수");
  await expect(box).toBeDisabled(long);
  await expect(why(page)).toHaveText("이 학기 시간표에 맡은 칸이 없어 주간 기록을 고칠 수 없습니다. 실전특강 관리 선생님께 요청하세요.");
  await expect(page.getByText("쓰는 대로 저장됩니다"), "고칠 수 없는 화면").toHaveCount(0);
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `prev-teacher-week-${w}`, w);
  // 자기 학기
  await goto(page, url(S.t1, `week/item/${S.ga}/${S.sub}/review`));
  await expect(box).toBeEnabled(long);
  await expect(why(page)).toHaveCount(0);
  await expect(page.getByText("쓰는 대로 저장됩니다")).toBeVisible();
  await box.fill("77"); await box.press("Tab");
  await expect.poll(async () => ((await call(request, "weekItemGrid", { term_id: S.t1, class_id: S.ga, subject_id: S.sub, item: "review" })).rows as J[]).find((r) => r.student.name === "가상학생하나")!.values[0], long).toBe(77);
  // 수업을 맡지 않는 입력 계정
  const ctx = await browser.newContext({ viewport: { width: 1707, height: 897 } }), p2 = await ctx.newPage();
  await openAs(p2, FREE, url(S.t2, "summary"), 60_000);
  await expect(p2.getByRole("button", { name: /시간대 추가/ })).toBeEnabled(long);
  await expect(why(p2)).toHaveCount(0);
  await ctx.close();
});
