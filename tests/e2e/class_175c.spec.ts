// 항목 175 묶음 C 화면 시험(가짜 자료, 실제 학생 · 선생님 아님): 옛 실전특강 사이트에서 빠졌던 수업 현황 둘
//   5 요약의 '학기 계획'(기간 · 수업 회차 · 휴강 · 모의고사 · 과목마다 누적 시간 · 준비 현황) · '작년과 달라지는 점' 글 칸(0044 plan_diff)
//   6 달력: 특별 일정(추가 · 그날 칸에 제목 · 고치기 · 삭제) · 모의고사 날 칩 · '모의고사 일정' 보기(회차 · 날짜 · 그날 수업 · 해설 · 남은 날)
// 파일마다 DB 를 비우고(resetDb) 스스로 과정 · 학기 · 과목 · 반 · 강사 · 요일 틀 · 회차 · 휴강 · 학생 · 모의고사(날짜만)를 만든다.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
type J = Record<string, any>;
const S: J = {};
const LOAD = { timeout: 15_000 };

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function owner(page: Page, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto(`/#/weiz/class/${S.term}/${path}`);
}

test("준비: 과정 · 학기 · 과목 둘 · 반 둘 · 선생님 둘 · 토요일 두 시간대 · 3주 회차 · 휴강 · 학생 셋 · 모의고사 두 회(날짜만)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 현황과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 현황" });
  for (const name of ["대수", "기하"]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name, category: "수학" });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  for (const name of ["가상강사갑", "가상강사을"]) await call(request, "staffSave", { name, subjects: ["수학"] });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  const sub = (n: string) => m.subjects.find((x: J) => x.name === n).id, cls = (n: string) => m.classes.find((x: J) => x.name === n).id, st = (n: string) => m.staff.find((x: J) => x.name === n).id;
  const [A, B, alg, geo, gap, eul] = [cls("가상가반"), cls("가상나반"), sub("대수"), sub("기하"), st("가상강사갑"), st("가상강사을")];
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: A, subject_id: alg, staff_id: gap }, { class_id: B, subject_id: geo, staff_id: eul }] });
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "13:00", end_t: "15:00", cells: [{ class_id: A, subject_id: geo, staff_id: eul }, { class_id: B, subject_id: alg, staff_id: gap }] });
  for (const [wl, d] of [["1주차", "2026-11-07"], ["2주차", "2026-11-14"], ["3주차", "2026-11-21"]]) await call(request, "sessionsFromSlots", { term_id: S.term, week_label: wl, dates: { 6: d } });
  await call(request, "sessionSave", { term_id: S.term, kind: "holiday", on_date: "2026-11-28", start_t: "", end_t: "", week_label: "", note: "가상 휴원", cells: [] });
  for (const [name, k] of [["가상하나", A], ["가상두리", A], ["가상세찬", B]] as [string, number][]) {
    const s = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: k });
  }
  for (const [round, d] of [[1, "2026-11-14"], [2, "2026-12-05"]] as [number, string][]) {
    const mid = (await call(request, "mockCreate", { school_year: 2097, round, title: `가상 현황 모의 ${round}` })).id;
    await call(request, "termMockSave", { term_id: S.term, assessment_id: mid, on_date: d });
  }
});

test("5 요약: 학기 계획(기간 · 수업 · 휴강 · 모의고사 · 과목마다 누적 · 준비 현황) · 작년과 달라지는 점(저장)", async ({ page }) => {
  await owner(page, "overview");
  const plan = page.getByTestId("ov-plan");
  await expect(plan).toBeVisible(LOAD);
  const row = (k: string) => plan.locator("tr").filter({ has: page.locator("th", { hasText: k }) });
  await expect(row("기간")).toContainText("2026-11-07");
  await expect(row("기간")).toContainText("2026-11-21");
  await expect(row("수업")).toContainText("6회 (토 6회)");
  await expect(row("휴강")).toContainText("1일");
  await expect(row("휴강")).toContainText("가상 휴원");
  await expect(row("모의고사")).toContainText("2회", LOAD);
  await expect(row("과목마다 누적")).toContainText("대수 6시간");
  await expect(row("과목마다 누적")).toContainText("기하 6시간");
  await expect(row("준비 현황")).toContainText("가상가반 2명", LOAD);
  await expect(row("준비 현황")).toContainText("가상나반 1명");
  await expect(row("준비 현황")).toContainText("선생님 2명");
  await expect(row("준비 현황")).toContainText("반 담임 0 / 2반");
  await expect(row("준비 현황")).toContainText("주간 기록 칸 4개");
  const box = page.getByTestId("text-plan_diff").getByLabel("작년과 달라지는 점", { exact: true });
  await expect(box).toBeVisible(LOAD);
  await box.fill("가상: 모의고사 간격을 2주 이상으로");
  await plan.click();
  await expect.poll(async () => (await call(page.request, "syllabusList", { term_id: S.term })).texts.plan_diff.body, LOAD).toBe("가상: 모의고사 간격을 2주 이상으로");
});

test("6 달력: 모의고사 날 칩 · [+ 일정 추가] → 그날 칸에 제목 · 눌러 고치기 · 삭제 · '모의고사 일정' 보기", async ({ page }) => {
  await owner(page, "calendar/2026-11");
  const cell = (d: string) => page.locator(`.cal-day[data-date="${d}"]`);
  await expect(cell("2026-11-14").locator('[data-kind="mock"]')).toHaveText("모의고사 1회", LOAD);
  await page.getByRole("button", { name: "+ 일정 추가", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "일정 추가" });
  await dlg.getByLabel("일정 날짜", { exact: true }).fill("2026-11-15");
  await dlg.getByLabel("일정 제목", { exact: true }).fill("가상 자소서특강");
  await dlg.getByRole("button", { name: "저장", exact: true }).click();
  await expect(dlg).toHaveCount(0, LOAD);
  const ev = cell("2026-11-15").locator('[data-kind="event"]');
  await expect(ev).toHaveText("가상 자소서특강");
  // 눌러 고치기
  await ev.click();
  const d2 = page.getByRole("dialog", { name: "일정 고치기" });
  await d2.getByLabel("일정 제목", { exact: true }).fill("가상 자소서특강(오후)");
  await d2.getByRole("button", { name: "저장", exact: true }).click();
  await expect(cell("2026-11-15").locator('[data-kind="event"]')).toHaveText("가상 자소서특강(오후)", LOAD);
  await page.reload();
  await expect(cell("2026-11-15").locator('[data-kind="event"]')).toHaveText("가상 자소서특강(오후)", LOAD);
  // 모의고사 일정 보기
  await page.locator(".head .cond").getByLabel("달력 보기", { exact: true }).selectOption("mock");
  const list = page.getByTestId("ov-mocks");
  await expect(list.locator("tbody tr")).toHaveCount(2, LOAD);
  await expect(list.locator("tbody tr").nth(0)).toContainText("모의고사 1회");
  await expect(list.locator("tbody tr").nth(0)).toContainText("2주차");
  await expect(list.locator("tbody tr").nth(0)).toContainText("2026-11-21");
  await expect(list.locator("tbody tr").nth(1)).toContainText("수업 없음");
  // 다시 달력 → 삭제
  await page.locator(".head .cond").getByLabel("달력 보기", { exact: true }).selectOption("cal");
  await cell("2026-11-15").locator('[data-kind="event"]').click();
  await page.getByRole("dialog", { name: "일정 고치기" }).getByRole("button", { name: "삭제", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제", exact: true }).last().click();
  await expect(cell("2026-11-15").locator('[data-kind="event"]')).toHaveCount(0, LOAD);
});
