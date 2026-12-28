// 평가의 기준일: 반을 옮긴 뒤에도 지난 학기 명단 · 석차가 그때 반으로 보이는지 실제로 눌러 본다(틀23). 자료는 모두 가상.
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
const c = (page: Page, action: string, body: J = {}) => call(page.request, S.owner, action, body, S.wsA);
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const before = (n: number) => new Date(Date.now() + 9 * 3600e3 - n * 864e5).toISOString().slice(0, 10);

test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const q = (action: string, body: J = {}) => call(request, owner, action, body, S.wsA);
  const m = await q("classMeta");
  S.course = m.courses[0].id;
  S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.past = m.terms.find((t: J) => t.name === "가상 지난 학기2");
  [S.c1, S.c2] = m.classes.map((k: J) => k.id); S.alg = m.subjects.find((x: J) => x.name === "대수").id;
  // 지난 학기의 가1반 점수(반 명단 · 석차는 기록이 있는 학기에만 나옴)
  const one = (await q("classTerm", { term_id: S.past.id })).sessions[0], kids = (await q("rosterList", { course_id: S.course })).rows.filter((x: J) => x.class_id === S.c1);
  for (const [field, val] of [["att", () => "출석"], ["test", (i: number) => 90 - i * 10]] as [string, (i: number) => unknown][]) {
    await q("recordsPaste", { session_id: one.id, class_id: S.c1, field, rows: kids.map((x: J, i: number) => ({ student_id: x.student_id, value: val(i) })) });
  }
});

async function open(page: Page, path: string, email = OWNER.email): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/${S.wsA}/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible();
}
const shot = async (page: Page, n: string) => {
  for (const w of [1280, 1707]) {
    await page.setViewportSize({ width: w, height: 897 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/shots/eval_on_date/${n}_${w}.png` });
  }
};

test("23 평가 기준일: 반을 옮긴 뒤에도 끝난 학기는 그때 반, 지금 학기는 기준일을 바꾸면 그날 반", async ({ page }) => {
  const row = (await c(page, "rosterList", { course_id: S.course })).rows.find((x: J) => x.name === "가상학생12");
  await c(page, "classMove", { course_id: S.course, student_id: row.student_id, from_ver: row.ver, on_date: today, to_class: S.c2, kind: "승급", note: "" });
  await open(page, `class/${S.past.id}/dash/${S.c1}`);
  const list = page.locator("main .content");
  await expect(list.getByText("가상학생11").first()).toBeVisible();
  await shot(page, "23_지난학기_반명단");
  await expect(list.getByText("가상학생12").first()).toBeVisible();
  const on = page.getByLabel("기준일", { exact: true });
  await expect(on).toHaveValue(S.past.ends_on);
  await page.goto(`/#/${S.wsA}/class/${S.past.id}/rank/${S.c1}`);
  await expect(page.locator("main tr", { hasText: "가상학생11" })).toBeVisible();
  await shot(page, "23_지난학기_합친석차");
  await expect(page.locator("main tr", { hasText: "가상학생12" })).toBeVisible();
  // 지금 학기: 처음은 오늘(새 반) → 어제로 바꾸면 옛 반 → 비우면 다시 오늘
  await page.goto(`/#/${S.wsA}/class/${S.term}/dash/${S.c1}`);
  await expect(on).toHaveValue(today);
  await expect(list.getByText("가상학생11").first()).toBeVisible();
  await expect(list.getByText("가상학생12")).toHaveCount(0);
  await on.fill(before(1));
  await expect(list.getByText("가상학생12").first()).toBeVisible();
  await shot(page, "23_지금학기_어제");
  await on.fill("");
  await on.blur();
  await expect(on).toHaveValue(today);
  await expect(list.getByText("가상학생12")).toHaveCount(0);
});
