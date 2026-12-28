// 학생 리포트(학부모께 가는 종이): 기록이 없는 칸은 '- -점 · 반 -' 처럼 기호만 겹치지 않고 '기록 없음'으로 나온다. 반 평균이 있으면 함께, 화면 · 인쇄 같은 글(총괄 12-29). 자료는 모두 가상.
import { expect as baseExpect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";

const expect = baseExpect.configure({ timeout: 45_000 });
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const S: J = {}, shot = shooter("class_report_none");
const call = (rq: APIRequestContext, a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
/** 가상과제있음 = 다 넣음 · 가상과제없음 = 같은 반, 출결만 · 가상기록없음 = 다른 반에 혼자, 주간 기록이 하나도 없음 */
const KID = { full: "가상과제있음", noHw: "가상과제없음", none: "가상기록없음" };

test("준비: 반 둘 · 학생 셋 · 모의고사 세 회", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 리포트 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 리포트", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; [S.a, S.b] = (m.classes as J[]).map((k) => k.id);
  const sub = m.subjects[0].id, id: J = {};
  for (const [k, name] of Object.entries(KID)) {
    id[k] = (await call(request, "studentSave", { name })).id;
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [id[k]] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === id[k])!;
    await call(request, "rosterSave", { course_id: S.course, student_id: id[k], ver: r.ver, class_id: k === "none" ? S.b : S.a });
  }
  for (const [i, date] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date, mathMax: 40, sciMax: 30,
    rows: Object.values(id).map((student_id, j) => ({ student_id, m: 34 - 4 * j, s: 22 - j })) });
  const t = await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-04", start_t: "18:00", end_t: "20:00", week_label: "1주차", cells: [S.a, S.b].map((class_id) => ({ class_id, subject_id: sub, staff_id: null, note: "" })) });
  const put = (student_id: string, field: string, value: unknown) => call(request, "recordSave", { session_id: t.sessions[0].id, class_id: S.a, student_id, field, value });
  await put(id.full, "att", "출석"); await put(id.full, "hw", "B"); await put(id.noHw, "att", "지각");
});

const heads = ["출결 점수", "과제 평균"];
/** 3쪽 '학습 태도 · 과제' 표의 칸 글(띄어쓰기 하나로) */
const habit = async (root: Locator) => (await root.locator(".rp-page").nth(2).locator("table").first().locator("tbody td").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
/** 3쪽 실행 계획의 목표 글 */
const goals = async (root: Locator) => (await root.locator(".rp-page").nth(2).locator(".rp-plan").innerText()).replace(/\s+/g, " ").trim();
const kpi = async (root: Locator) => (await root.locator(".rp-kpi > div").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());

for (const [who, cls, want] of [["noHw", "a", ["기록 없음 · 반 60.0"]], ["full", "a", ["B 60.0점 · 반 60.0"]], ["none", "b", ["기록 없음"]]] as [keyof typeof KID, "a" | "b", string[]][]) {
  test(`${KID[who]}: 과제 칸 '${want[0]}' · 기호만 겹친 칸 없음 · 인쇄도 같은 글`, async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/report/${S[cls]}/1`, 60_000);
    await page.getByRole("table", { name: "학생 리포트 목록" }).locator("tbody tr", { hasText: KID[who] }).locator(".pv-open").click();
    const v = page.getByRole("dialog", { name: "학생 리포트" });
    await expect(v.locator(".rp-kpi")).toBeVisible({ timeout: 45_000 });
    await shot(page, `${KID[who]}_1쪽`);
    const p3 = v.locator(".rp-page").nth(2);
    await p3.locator("table").first().scrollIntoViewIfNeeded();
    await expect(p3.locator("thead th").nth(1)).toHaveText(heads[1]);
    await shot(page, `${KID[who]}_3쪽`);
    const td = await habit(v), box = await kpi(v), goal = await goals(v);
    expect.soft(td[1], "과제 칸").toBe(want[0]);
    // 어느 칸도 빼기 기호만 덩그러니 남지 않는다(음수는 됨: '-5.0')
    if (who === "none") expect.soft(goal, "목표").toMatch(/목표 ?모의고사 종합 \d+\.\d점 이상 유지/);
    for (const x of [...td, ...box, goal]) expect.soft(x, "기호만 남은 칸").not.toMatch(/(^|\s)-(?=\s|점|회|$)/);
    // 반에 혼자라 반 평균과 같음: '0.0점 높습니다'가 아니라 '같습니다'(총평 · 차트 아래 글)
    if (who === "none") {
      const p1 = v.locator(".rp-page").first();
      for (const at of [".rp-sum p", ".rp-call"]) await expect.soft(p1.locator(at).first(), at).toHaveText(/반 평균 (\d+\.\d)점과 같습니다\./);
      await expect.soft(p1).not.toContainText(/0\.0점 (높|낮)/);
    }
    await page.evaluate(() => { const w = window as unknown as { __pt: number }; w.__pt = 0; window.print = () => { w.__pt++; }; });
    await v.getByRole("button", { name: "인쇄", exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: number }).__pt), { timeout: 30_000 }).toBe(1);
    await page.emulateMedia({ media: "print" });
    const paper = page.locator("#paper-print");
    expect.soft([await habit(paper), await kpi(paper), await goals(paper)], "인쇄").toEqual([td, box, goal]);
  });
}
