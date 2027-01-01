// 주간 기록 표를 열어 둔 사이 다른 분이 그 반에 학생을 넣거나 뺌(틀318): 저장이 끝나 표를 새로 받아 줄이 늘거나 줄어도, 치던 글은 치던 학생에게만 들어가야 한다.
//   고치기 전: 줄을 차례로 그려, 이어 친 글자가 그 자리에 온 옆 학생의 점수로 저장됐다. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 180_000 });
const S: J = { kid: {} }, LOAD = { timeout: 30_000 }, TEACHER = "wrs1@test.kr";
const A = ["가상가하나", "가상나두리", "가상다세찬", "가상라네모"];
const shot = shooter("week_row_shift");
let call: (a: string, b?: J) => Promise<J>;

test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, "owner@test.kr", "가상원장");
  const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
  await token(rq, TEACHER, "가상강사하나");
  await c("userSave", { email: TEACHER, name: "가상강사하나", status: "approved", memberships: ["class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "editor" })) });
  await c("staffSave", { name: "가상강사하나", email: TEACHER }); await c("staffSave", { name: "가상강사둘" });
  await c("classSetup", { kind: "course", name: "가상 늦은과정" });
  S.course = ((await c("classMeta")).courses as J[]).find((x) => x.name === "가상 늦은과정")!.id;
  await c("classSetup", { kind: "term", course_id: S.course, name: "가상 늦은학기", starts_on: "2026-10-01", ends_on: "2026-12-31" });
  await c("classSetup", { kind: "subject", course_id: S.course, name: "가상기하", category: "수학" });
  await c("classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  for (const n of ["가상가반", "가상나반"]) await c("classSetup", { kind: "class", course_id: S.course, name: n });
  const m = await c("classMeta"), id = (a: string, n: string) => (m[a] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { term: id("terms", "가상 늦은학기"), geo: id("subjects", "가상기하"), alg: id("subjects", "가상대수"), A: id("classes", "가상가반"), B: id("classes", "가상나반") });
  await c("rulesSave", { course_id: S.course, term_id: S.term, ...SHEET_RULES });
  for (const [cls, names] of [[S.A, A]] as [number, string[]][]) {
    for (const [k, n] of names.entries()) {
      const s = (await c("studentSave", { name: n, school_name: k % 2 ? "가상갑중" : "가상을중" })).id;
      S.kid[n] = s;
      await c("rosterAdd", { course_id: S.course, student_ids: [s] });
      await c("rosterSave", { course_id: S.course, student_id: s, field: "class_id", value: cls });
    }
  }
  const me = id("staff", "가상강사하나"), other = id("staff", "가상강사둘");
  // 3주차에는 가상가반 수업이 둘(토 · 일)
  for (const [d, w] of [["2026-10-10", 1], ["2026-10-17", 2], ["2026-10-24", 3]] as [string, number][]) {
    await c("sessionSave", { term_id: S.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: `${w}주차`, cells: [{ class_id: S.A, subject_id: S.geo, staff_id: me }, { class_id: S.B, subject_id: S.geo, staff_id: other }] });
    await c("sessionSave", { term_id: S.term, on_date: d, start_t: "13:00", end_t: "15:00", week_label: `${w}주차`, cells: [{ class_id: S.A, subject_id: S.alg, staff_id: other }, { class_id: S.B, subject_id: S.alg, staff_id: me }] });
  }
  await c("sessionSave", { term_id: S.term, on_date: "2026-10-25", start_t: "10:00", end_t: "12:00", week_label: "3주차", cells: [{ class_id: S.A, subject_id: S.geo, staff_id: me }] });
  const t = await c("classTerm", { term_id: S.term });
  S.w = [1, 2, 3].map((i) => (t.weeks as J[]).find((x) => x.category === "수학" && x.label === `${i}주차`)!.id);
  S.sun = (t.sessions as J[]).find((x) => x.on_date === "2026-10-25")!.id;
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, "weiz"); await page.setViewportSize({ width: 1707, height: 897 }); });

const cell = (p: Page, n: string, l: string) => p.getByLabel(`${n} ${l}`, { exact: true });
const ready = (p: Page) => expect(p.locator(".loading")).toHaveCount(0, LOAD);
const enter = async (p: Page, path: string, who = "owner@test.kr") => { await openAs(p, who, `/#/weiz/class/${S.term}/week/${path}`, 45_000); await ready(p); await listen(p); };
const saved = (p: Page) => expect(p.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
/** 그 주 그 반 그 과목 기록 가운데 이 학생의 한 칸(DB 값) */
const val = async (w: number, n: string, f: string, o: { cls?: number; sub?: number; sid?: number } = {}) =>
  ((await call("weekSheet", { term_id: S.term, class_id: o.cls ?? S.A, subject_id: o.sub ?? S.geo, week_id: S.w[w - 1], ...(o.sid ? { session_id: o.sid } : {}) })).rows as J[]).find((r) => r.student.id === S.kid[n])?.[f];
/** 다른 창에서 반에 학생을 넣음 · 뺌 */
const join = async (n: string) => {
  S.kid[n] = (await call("studentSave", { name: n, school_name: "가상갑중" })).id;
  await call("rosterAdd", { course_id: S.course, student_ids: [S.kid[n]] });
  await call("rosterSave", { course_id: S.course, student_id: S.kid[n], field: "class_id", value: S.A });
};
const leave = async (n: string) => {
  const at = { course_id: S.course, student_id: S.kid[n] };
  await call("classMove", { ...at, to_class: S.B, on_date: "2026-10-01", kind: "기타", note: "", from_ver: (await call("classHistory", at)).ver });
};
/** 첫 학생을 저장(답은 붙듦) → 다음 학생 칸에 한 글자 → 그사이 명단이 바뀌고 답이 옴 → 이어서 한 글자 → 나감 */
const typeAcross = async (p: Page, act: string, l: string, first: string, change: () => Promise<unknown>, seen: () => Promise<void>) => {
  const h = await holdAnswers(p, [act]), x = cell(p, A[1], l);
  await expect(x).toBeVisible(LOAD);
  await cell(p, A[0], l).fill(first); await cell(p, A[0], l).press("Tab"); await h.wait(1);
  await x.click(); await p.keyboard.type("8");
  await change(); await h.free(); await seen();
  await expect.soft(x, "표가 바뀌어도 커서는 치던 학생에게").toBeFocused();
  await expect.soft(x, "치던 글 그대로").toHaveValue("8");
  await p.keyboard.type("5");
  await expect.soft(x, "이어 친 글도 그 학생에게").toHaveValue("85");
};
/** 복습 1회 점수(DB 값). 항목 표에서 넣은 점수는 수업에 묶이지 않아 주간 표(weekSheet)에는 나오지 않는다 */
const rev = async (n: string) => ((await call("reviewScores", { term_id: S.term, class_id: S.A, subject_id: S.geo })).rows as J[]).find((r) => r.student.student_id === S.kid[n])?.scores[0].score ?? null;

test("1 한 주씩: 치는 사이 앞줄에 새 학생이 들어옴 → 이어 친 점수는 치던 학생에게, 새 학생은 빈 채", async ({ page }) => {
  const N = "가상나가새로";
  await enter(page, `now/${S.A}/${S.geo}/${S.w[0]}`);
  await typeAcross(page, "recordSave", "테스트", "91", () => join(N), () => expect(cell(page, N, "테스트")).toBeVisible(LOAD));
  await shot(page, "1_새학생이_들어온_뒤");
  await page.keyboard.press("Enter");
  await expect.soft(cell(page, A[2], "테스트"), "Enter 는 지금 보이는 아래 학생").toBeFocused();
  await saved(page);
  await expect.poll(async () => [await val(1, A[0], "test"), await val(1, N, "test"), await val(1, A[1], "test"), await val(1, A[2], "test")], LOAD).toEqual([91, null, 85, null]);
  await quiet(page, "부딪힘 글 없음");
  await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "1_저장된_뒤_1280");
});

test("2 한 주씩: 치는 사이 앞줄 학생이 다른 반으로 옮겨 감 → 이어 친 점수는 치던 학생에게, 아래 학생은 빈 채", async ({ page }) => {
  const N = "가상나가나감"; await join(N);
  await enter(page, `now/${S.A}/${S.geo}/${S.w[1]}`);
  await expect(cell(page, N, "테스트")).toBeVisible(LOAD);
  await typeAcross(page, "recordSave", "테스트", "92", () => leave(N), () => expect(cell(page, N, "테스트")).toHaveCount(0, LOAD));
  await page.keyboard.press("Tab"); await saved(page);
  await expect.poll(async () => [await val(2, A[0], "test"), await val(2, A[1], "test"), await val(2, A[2], "test")], LOAD).toEqual([92, 85, null]);
  await quiet(page, "부딪힘 글 없음");
});

test("3 한 항목씩: 치는 사이 앞줄에 새 학생이 들어옴 → 이어 친 점수는 치던 학생 · 치던 주에게", async ({ page }) => {
  const N = "가상나나새로", at = (n: string) => val(2, n, "test", { sub: S.alg });
  await enter(page, `item/${S.A}/${S.alg}/test`);
  await typeAcross(page, "recordSave", "2주차 테스트", "93", () => join(N), () => expect(cell(page, N, "2주차 테스트")).toBeVisible(LOAD));
  await shot(page, "3_새학생이_들어온_뒤");
  await page.keyboard.press("Tab"); await saved(page);
  await expect.poll(async () => [await at(A[0]), await at(N), await at(A[1]), await at(A[2])], LOAD).toEqual([93, null, 85, null]);
  await quiet(page, "부딪힘 글 없음");
  await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "3_저장된_뒤_1280");
});

test("4 복습: 치는 사이 앞줄에 새 학생이 들어옴 → 이어 친 점수는 치던 학생에게", async ({ page }) => {
  const N = "가상나다새로";
  await enter(page, `item/${S.A}/${S.geo}/review`);
  await typeAcross(page, "reviewSave", "복습 1회 점수", "94", () => join(N), () => expect(cell(page, N, "복습 1회 점수")).toBeVisible(LOAD));
  await shot(page, "4_새학생이_들어온_뒤");
  await page.keyboard.press("Tab"); await saved(page);
  await expect.poll(async () => [await rev(A[0]), await rev(N), await rev(A[1]), await rev(A[2])], LOAD).toEqual([94, null, 85, null]);
  await quiet(page, "부딪힘 글 없음");
  await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "4_저장된_뒤_1280");
});

test("5 휴대폰 폭의 학생 카드: 치는 사이 새 학생이 들어옴 → 이어 친 점수는 치던 학생에게", async ({ page }) => {
  const N = "가상나라새로";
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page, `now/${S.A}/${S.alg}/${S.w[0]}`);
  await typeAcross(page, "recordSave", "테스트", "95", () => join(N), () => expect(cell(page, N, "테스트")).toBeVisible(LOAD));
  await page.keyboard.press("Tab"); await saved(page);
  const at = (n: string) => val(1, n, "test", { sub: S.alg });
  await expect.poll(async () => [await at(A[0]), await at(N), await at(A[1]), await at(A[2])], LOAD).toEqual([95, null, 85, null]);
  await quiet(page, "부딪힘 글 없음");
});
