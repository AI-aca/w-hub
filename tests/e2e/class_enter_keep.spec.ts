// 실전특강 · 모의고사에 들어가자마자(자료가 아직 오는 중) 연 창이, 화면이 주소를 온전한 것으로 바꿔 적을 때 저절로 닫히지 않음.
//   주소가 모자란 길: 위 메뉴(#/…/class · #/…/mock) · 왼쪽 [주간 기록]. 두 너비(1707 · 1280). 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, type Page, test } from "@playwright/test";
import { call as callAs, type J, OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { hold } from "./late_kit";
import { seedTermMock } from "./term_mock_seed";

const expect = baseExpect.configure({ timeout: 10_000 });
test.describe.configure({ mode: "default", timeout: 90_000 });
const S: J = {};
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

test.beforeEach(async ({ request }) => {
  resetDb();
  const { owner, me } = await seedBase(request);
  const ws = (me.workspaces as J[])[0].id as string, cen = (me.centers as J[]).find((c) => c.workspace_id === ws)!.id;
  const c = (action: string, body: J = {}): Promise<J> => callAs(request as APIRequestContext, owner, action, body, ws);
  sql(`update core.workspace_areas set ready = true where workspace_id = '${ws}'`);
  await c("staffSave", { name: "가상들어감쌤" });
  await c("classSetup", { kind: "course", name: "가상 들어감과정" });
  const course = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id: course, name: "가상 들어감학기", starts_on: plus(-20), ends_on: plus(40) });
  await c("classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  await c("classSetup", { kind: "class", course_id: course, name: "들1반" });
  const m = await c("classMeta"), term = m.terms[0].id;
  await c("weekSave", { term_id: term, category: "수학", label: "1주차" });
  await c("sessionSave", { term_id: term, on_date: today, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: m.classes[0].id, subject_id: m.subjects[0].id, staff_id: m.staff[0].id }] });
  const kid = (await c("studentSave", { name: "가상들어감", center_id: cen, school_name: "가상중" })).id;
  await c("rosterAdd", { course_id: course, student_ids: [kid] });
  await c("rosterSave", { course_id: course, student_id: kid, field: "class_id", value: m.classes[0].id });
  await seedTermMock(c, { term_id: term, school_year: Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 8 ? 2 : 1), round: 1, date: today, mathMax: 100, sciMax: 100, rows: [{ student_id: kid, m: 80, s: 70 }] });
  Object.assign(S, { ws, term });
});

const PLACES = [["실전특강", "classMeta", /\/class\/\d+\/\w+/], ["모의고사", "mockList", /\/mock\/\d+\/\w+/]] as const;
const guide = (page: Page) => page.getByRole("dialog", { name: "사용 안내" });
const openGuide = async (page: Page) => { await page.getByRole("button", { name: "사용 안내", exact: true }).click(); await expect(guide(page)).toBeVisible(); };
/** 늦게 온 답으로 주소가 온전해진 뒤에도 창이 그대로이고, 닫으면 그 화면이 바로 쓰임 */
async function stays(page: Page, url: RegExp): Promise<void> {
  await expect(page).toHaveURL(url);
  await page.waitForTimeout(600);
  expect(await guide(page).count(), "연 사용 안내가 그대로").toBe(1);
  await page.keyboard.press("Escape");
  await expect(guide(page)).toHaveCount(0);
  await expect(page.locator(".loading")).toHaveCount(0);
  await expect(page).toHaveURL(url);
}

for (const w of [1707, 1280] as const) test.describe(`너비 ${w}`, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: w, height: w === 1707 ? 897 : 800 });
    await prepare(page);
    await page.goto("/");
    await loginAs(page, OWNER.email, OWNER.email);
    await page.goto(`/#/${S.ws}/home`);
    await expect(page.locator(".main h1").first()).toBeVisible();
  });
  const menu = (page: Page, name = "실전특강") => page.locator(".top nav.menu a").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first().click();

  for (const [name, action, url] of PLACES) test(`위 메뉴 ${name}로 들어가며 [사용 안내]를 엶 — 그대로 있고, 닫은 뒤 [뒤로] 한 번이면 홈`, async ({ page }) => {
    const h = await hold(page, action);
    await menu(page, name); await h.ready;
    await openGuide(page);
    await h.late();
    await stays(page, url);
    await page.goBack();
    await expect(page).toHaveURL(/\/home/);
  });

  for (const [name, action, url] of PLACES) test(`위 메뉴 ${name}로 들어가며 [내 계정]을 엶 — 그대로 있고, 다른 메뉴로 가면 닫힘`, async ({ page }) => {
    const h = await hold(page, action), pop = page.locator(".top .me .pop");
    await menu(page, name); await h.ready;
    await page.getByRole("button", { name: "내 계정" }).click();
    await expect(pop).toBeVisible();
    await h.late();
    await expect(page).toHaveURL(url);
    await page.waitForTimeout(600);
    expect(await pop.count(), "연 내 계정이 그대로").toBe(1);
    await page.evaluate((x) => { location.hash = x; }, `#/${S.ws}/home`);
    await expect(pop).toHaveCount(0);
  });

  test("왼쪽 [주간 기록]을 누르고 [사용 안내]를 엶 — 그대로", async ({ page }) => {
    await menu(page);
    await expect(page).toHaveURL(/\/class\/\d+\/\w+/); await expect(page.locator(".loading")).toHaveCount(0);
    const h = await hold(page, "weekStatus");
    await page.locator("aside.side").getByRole("link", { name: "주간 기록" }).click(); await h.ready;
    await openGuide(page);
    await h.late();
    await stays(page, /\/week\/now\/\d+\/\d+\/\d+/);
  });
});
