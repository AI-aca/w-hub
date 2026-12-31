// 실전특강: 결석 · 지각은 수업마다 셈(한 주에 같은 과목 수업이 둘) · '날짜 모르는 지난 기록'(날짜 없는 지난 횟수) 넣기(원장님 12-28). 자료는 모두 지어낸 가상 자료.
//   한 주 두 수업을 둘 다 결석 → 출결 90 · 학생 상세에서 횟수 넣기 → 새로 고쳐도 그대로 · 점수가 다시 셈됨 · 틀린 값은 저장 안 함 · 빠르게 이어 치기 · 두 사람이 같은 칸 → 묻기 · 서버 오류면 쓴 값 남음
//   · 보기 권한은 글만 · 항목별 · 리포트에 따로 밝힘 · 바뀐 내역.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { failAction } from "./save_walk_kit";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(resetDb);
const S: J = {}, NAME = "가상횟수일", long = { timeout: 45_000 };
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const shot = shooter("class_carried");
const cell = (p: Page, ko: string, sub = "가상대수") => p.getByLabel(`${NAME} ${sub} 날짜 모르는 지난 ${ko}`, { exact: true });
const comp = async (rq: APIRequestContext) => ((await call(rq, "evalClass", { term_id: S.term, class_id: S.cls })).rows as J[]).find((r) => r.student_id === S.stu)!.comp[S.sub];
const put = async (p: Page, ko: string, v: string) => { await cell(p, ko).fill(v); await cell(p, ko).press("Tab"); };
const open = (page: Page, who = "owner@test.kr") => openAs(page, who, `/#/weiz/class/${S.term}/dash/${S.cls}/${S.stu}`, 45_000);
const box = (p: Page) => p.getByRole("dialog").getByTestId("carried");

test("준비: 가상 과정 · 한 주 두 수업 · 학생 둘 · 모의고사 세 회 · 보기 계정", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 횟수 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 횟수", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상횟수반" });
  for (const n of ["가상대수", "가상기하"]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name: n, category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id; S.sub = (m.subjects as J[]).find((s) => s.name === "가상대수")!.id;
  const ids: string[] = [];
  for (const n of [NAME, "가상횟수이"]) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    ids.push(s.id);
  }
  S.stu = ids[0];
  for (const [i, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date: d, mathMax: 40, sciMax: 30,
    rows: [{ student_id: ids[0], m: 30, s: 20 }, { student_id: ids[1], m: 28, s: 18 }] });
  // 한 주(1주차)에 대수 두 번: 둘 다 결석
  for (const d of ["2026-03-04", "2026-03-06"]) {
    const t = await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: "18:00", end_t: "20:00", week_label: "1주차", cells: [{ class_id: S.cls, subject_id: S.sub, staff_id: null, note: "" }] });
    const sid = (t.sessions as J[]).find((x) => x.on_date === d)!.id;
    await call(request, "recordSave", { session_id: sid, class_id: S.cls, student_id: S.stu, field: "att", value: "결석" });
  }
  await seedReport((a, b) => call(request, a, b), S.term);
  await token(request, "seer@test.kr", "보는샘");
  await call(request, "userSave", { email: "seer@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "viewer" }, { workspace_id: "weiz", area: "scores_weekly", role: "viewer" }] });
  expect((await comp(request)).attendance, "한 주 두 수업을 둘 다 결석 = 두 번").toBe(90);
});

test("넣기: 새로 고쳐도 그대로 · 점수가 다시 셈됨 · 이어 치기 · 틀린 값 · 서버 오류", async ({ page, request }) => {
  await open(page);
  const d = page.getByRole("dialog");
  await expect(d.getByRole("heading", { name: /^날짜 모르는 지난 기록/ })).toBeVisible(long);
  await box(page).locator("summary").click();
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, "1_넣기_전");
  // 저장이 끝나기 전에 다음 칸을 이어 친다
  await put(page, "결석", "2"); await put(page, "지각", "1"); await put(page, "교재 미지참", "1"); await put(page, "태도 지적", "3");
  await expect.poll(async () => (await comp(request)).car, long).toEqual({ abs: 2, late: 1, book: 1, beh: 3 });
  const c = await comp(request);
  expect([c.attendance, c.textbook, c.attitude]).toEqual([78, 95, 91]);
  await expect(box(page).locator("summary")).toHaveText("가상대수 결석 2번 · 지각 1번 · 교재 미지참 1번 · 태도 지적 3번", long);
  await expect(d.locator("tr", { hasText: "가상대수" }).first()).toContainText("78.0", long);
  await shot(page, "2_넣은_뒤");
  await put(page, "결석", "1.5");
  await expect(page.getByRole("alert").filter({ hasText: "저장하지 않았습니다" }).first()).toBeVisible(long);
  await expect(cell(page, "결석")).toHaveValue("2");
  // 서버 오류: 저장됐다고 하지 않고 쓴 값이 남는다 → 다시 보내면 들어간다
  const f = await failAction(page, "carriedSave", "500");
  await put(page, "결석", "4");
  await expect.poll(() => f.hit.length, long).toBeGreaterThan(0);
  expect((await comp(request)).car.abs, "오류 동안은 앞 값").toBe(2);
  await expect(cell(page, "결석"), "쓴 값이 남음").toHaveValue("4");
  f.off();
  await expect.poll(async () => (await comp(request)).car.abs, long).toBe(4); // 저절로 다시 보냄
  await expect.poll(() => page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; }), long).toBe(false); // 남은 것이 없어야 새로 고침
  await page.reload();
  await expect(cell(page, "지각")).toHaveValue("1", long);
  await put(page, "결석", "3");
  await expect.poll(async () => (await comp(request)).car.abs, long).toBe(3);
  await page.reload();
  await expect(cell(page, "결석")).toHaveValue("3", long);
  await expect(cell(page, "결석", "가상기하")).toHaveValue("");
});

test("다른 분이 먼저 고친 칸은 덮지 않고 묻기 · 비우면 0 · 바뀐 내역", async ({ page, request }) => {
  await open(page);
  await expect(cell(page, "결석")).toHaveValue("3", long);
  await call(request, "carriedSave", { term_id: S.term, student_id: S.stu, subject_id: S.sub, field: "abs", value: 5, from: 3 }); // 그사이 다른 분
  await put(page, "결석", "1");
  const q = page.getByTestId("class-conflict");
  await expect(q).toContainText("5회", long);
  expect((await comp(request)).car.abs, "묻는 동안 덮지 않음").toBe(5);
  await page.locator("dialog[open]", { has: q }).getByRole("button", { name: "그대로 두기" }).click(); // 단추는 글 상자 밖, 창에 있다
  await expect(cell(page, "결석")).toHaveValue("5", long);
  await put(page, "교재 미지참", "");
  await expect.poll(async () => (await comp(request)).car.book, long).toBe(0);
  const L = (await call(request, "classLog", { term_id: S.term, screen: "dash" })).rows as J[];
  expect(L.filter((x) => x.target === "carried").map((x) => `${x.field_ko} ${x.before_ko}→${x.after_ko}`)).toContain("결석 3→5");
});

test("보기 권한은 글만 · 항목별 출결 · 리포트에 따로 밝힘 · 390", async ({ page, request }) => {
  await open(page, "seer@test.kr");
  const t = page.getByRole("table", { name: "날짜 모르는 지난 기록" });
  await expect(t).toContainText("가상대수", long);
  await expect(t.locator("input")).toHaveCount(0);
  await expect(t.locator("tbody tr"), "횟수가 있는 과목만").toHaveCount(1);
  const g = await call(request, "weekItemGrid", { term_id: S.term, class_id: S.cls, subject_id: S.sub, item: "att" });
  expect((g.rows as J[]).find((r) => r.student.id === S.stu)!.car).toEqual({ abs: 5, late: 1 });
  await page.goto(`/#/weiz/class/${S.term}/report/${S.cls}/1?o=${S.stu}`);
  const p = page.getByTestId("rp-carried").first();
  await expect(p).toContainText("가상대수 결석 5 · 지각 1 · 태도 지적 3", long);
  await p.scrollIntoViewIfNeeded();
  await shot(page, "3_리포트");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}/${S.stu}`);
  await expect(t).toBeVisible(long);
  await t.scrollIntoViewIfNeeded();
  await shot(page, "4_390");
});
