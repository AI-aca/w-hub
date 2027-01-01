// 관리 › 메뉴 켜기·끄기에서 '수업'만 닫았을 때 실전특강 옆 메뉴 · 주소로 바로 열기 · 서버를 계정 셋(보기 · 관리 · 원장)으로 본다(표 326줄). 자료는 모두 가상.
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, ROLES, seedBase, seedNormal, sql, token } from "./click_audit_seed";
import { API, WEB } from "./urls";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};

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
    await page.screenshot({ path: `test-results/shots/class_area_closed/${n}_${w}.png` });
  }
};
const aside = (page: Page) => page.locator("aside");

const CLASS = ["수업 현황", "시간표", "진도·계획", "학생·반편성", "특이사항·요청"];
const WHO = [["보기", ROLES[2].email], ["관리", ROLES[0].email], ["원장", OWNER.email]] as const;
const flip = (on: boolean) => sql(`update core.workspace_areas set ready = ${on} where workspace_id = '${S.wsA}' and area = 'class'`);
/** 서버를 바로 불렀을 때(반편성 명부) */
const server = async (page: Page, email: string) => (await page.request.post(API, { headers: { origin: WEB }, data: { action: "rosterList", token: await token(page.request, email), ws: S.wsA, course_id: S.course } })).status();
test.afterEach(() => flip(true));

for (const [who, email] of WHO) {
  test(`26 '수업' 영역만 닫음 — ${who} 계정: 옆 메뉴에서 수업 화면이 사라지고 주소로 열면 까닭 · 성적 화면은 그대로 · 다시 열면 돌아옴`, async ({ page }) => {
    const link = (name: string) => aside(page).getByRole("link", { name, exact: true });
    await open(page, `class/${S.term}/week`, email);
    for (const name of CLASS) await expect(link(name), `열림: ${name}`).toBeVisible();
    expect(await server(page, email), "열림: 서버").toBe(200);
    flip(false);
    await page.reload();
    await expect(link("평가 기록 대시보드")).toBeVisible();
    await shot(page, `26_${who}_1_옆메뉴`);
    for (const name of CLASS) await expect.soft(link(name), `닫힘: ${name}`).toHaveCount(0);
    for (const name of ["주간 기록", "평가 기록 대시보드", "학생 리포트"]) await expect(link(name)).toBeVisible();
    await expect(page.locator("main").getByText("가상학생11").first(), "주간 기록은 그대로").toBeVisible();
    // 서버: 원장만 지나감(영역을 켜기 전에 원장이 미리 보는 길 — lib/area_open.ts)
    expect(await server(page, email), "닫힘: 서버").toBe(who === "원장" ? 200 : 403);
    await page.goto(`/#/${S.wsA}/class/${S.term}/roster`);
    await page.waitForTimeout(2500);
    await shot(page, `26_${who}_2_주소로열기`);
    await expect(page.getByTestId("denied")).toContainText("‘수업’ 영역이 꺼져 있어");
    flip(true);
    await page.reload();
    for (const name of CLASS) await expect(link(name), `다시 열림: ${name}`).toBeVisible();
    await expect(page.locator("main").getByText("가상학생11").first()).toBeVisible();
  });
}
