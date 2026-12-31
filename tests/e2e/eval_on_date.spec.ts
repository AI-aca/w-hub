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
  const on = page.getByLabel("명단 기준일", { exact: true });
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

test("78 고른 기준일은 새로 고침 · 다른 학기에서 뒤로 · 보기 탭을 옮겨도 그대로, 오늘 뒤의 날은 알리고 그대로 둠", async ({ page }) => {
  // 앞 시험이 가상학생12 를 오늘 옮겨 두었다: 어제 = 옛 반, 오늘 = 새 반
  const y = before(1), on = page.getByLabel("명단 기준일", { exact: true }), kid = page.locator("main .content").getByText("가상학생12");
  const same = async (what: string) => { await expect(on, what).toHaveValue(y); await expect(kid.first(), what).toBeVisible(); };
  await open(page, `class/${S.term}/dash/${S.c1}`);
  const list = page.locator("main .content");
  await expect(on).toHaveValue(today);
  await on.fill(y);
  await same("고른 뒤");
  const seen = () => page.locator("main .content").getByText("가상학생11").first();
  await page.reload();
  await expect(seen()).toBeVisible({ timeout: 45_000 });
  await shot(page, "78_1_새로고친뒤");
  await expect.soft(on, "새로 고친 뒤").toHaveValue(y);
  await expect.soft(kid.first(), "새로 고친 뒤 명단").toBeVisible();
  // 다른 학기는 그 학기의 처음 값, 뒤로 오면 고른 날
  await on.fill(y);
  await page.getByLabel("학기", { exact: true }).selectOption(String(S.past.id));
  await expect(on).toHaveValue(S.past.ends_on);
  // 거기서도 날을 고르면(한 학기 것만 기억하던 때는 여기서 앞 학기의 날을 잊었다)
  await on.fill(today);
  await expect.poll(() => list.getByText("가상학생11").count()).toBeGreaterThan(0);
  await page.goBack();
  await expect(page.getByLabel("학기", { exact: true })).toHaveValue(String(S.term));
  await expect(seen()).toBeVisible({ timeout: 45_000 });
  await shot(page, "78_2_다른학기에서_뒤로");
  await expect.soft(on, "다른 학기에서 뒤로").toHaveValue(y);
  // 보기 탭을 옮겨도 이어지고, 거기서 새로 고쳐도 그대로
  await on.fill(y);
  await page.getByRole("tab", { name: "여러 반 석차" }).click();
  await expect(on, "합친 석차로 옮김").toHaveValue(y);
  await page.reload();
  await expect(page.locator("main .content tbody tr").first()).toBeVisible();
  await shot(page, "78_3_합친석차_새로고친뒤");
  await expect.soft(on, "합친 석차에서 새로 고친 뒤").toHaveValue(y);
  // 오늘 뒤의 날: 까닭을 알리고 보던 날 그대로
  await on.fill(y);
  await on.fill(before(-1));
  await page.waitForTimeout(600); // 알림이 다 뜬 뒤
  await page.screenshot({ path: "test-results/shots/eval_on_date/78_4_오늘뒤의날.png" });
  await expect.soft(page.getByText("명단 기준일은 오늘까지만 고를 수 있습니다"), "까닭").toBeVisible();
  await expect.soft(on, "보던 날 그대로").toHaveValue(y);
  // 비우면 오늘로, 새로 고쳐도 오늘
  await on.fill("");
  await on.blur();
  await expect(on).toHaveValue(today);
  await page.reload();
  await expect(on).toHaveValue(today);
});
