// 실전특강 › 학생 리포트 › 발송 기록: '수업' 권한이 없거나 그 영역이 닫혀 있어도 '불러오는 중…'에 멈추지 않고 이 반 학생이 보인다(틀25). 자료는 모두 가상.
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, ROLES, seedBase, seedNormal, sql, token } from "./click_audit_seed";
import { API, WEB } from "./urls";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
const TEACH = "snc-score@test.kr";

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
  S.c1 = m.classes[0].id;
  // '성적·실전특강' 보기 권한만 있는 선생님
  await token(request, TEACH);
  await call(request, owner, "userSave", { email: TEACH, status: "approved", memberships: [{ workspace_id: S.wsA, area: "scores_weekly", role: "viewer", center_ids: null }] });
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
    await page.screenshot({ path: `test-results/shots/sends_no_class/${n}_${w}.png` });
  }
};
const flip = (on: boolean) => sql(`update core.workspace_areas set ready = ${on} where workspace_id = '${S.wsA}' and area = 'class'`);
const sentOn = (page: Page) => page.getByLabel("가상학생11 보낸 날", { exact: true });
const row = (page: Page) => page.locator("main table.t.wide tbody tr", { hasText: "가상학생11" });
/** 못 고치는 분: 칸이 하나도 없이 글만 · 표 위에 보기 전용 한 줄 */
const textOnly = async (page: Page, why: string) => {
  await expect(page.getByTestId("view-only")).toContainText(why);
  await expect(page.locator("main table.t.wide").locator("input, textarea")).toHaveCount(0);
};
const sends = () => `class/${S.term}/reportsend/${S.c1}`;
test.afterEach(() => flip(true));

test("25 '성적·실전특강' 보기만 있는 선생님: 학생 · 안내 문구가 보이고 칸은 잠김, 서버는 저장을 막음", async ({ page }) => {
  await open(page, sends(), TEACH);
  await row(page).waitFor({ timeout: 20_000 }).catch(() => {}); // 고치기 전에는 끝까지 안 보임 — 사진은 그때 모습
  await shot(page, "1_성적권한만");
  await expect(row(page)).toBeVisible();
  await textOnly(page, "'수업' 입력 권한이 있는 분");
  await expect(page.locator("main").getByText("불러오는 중…")).toHaveCount(0);
  await expect(row(page).locator(".snd-text")).toContainText("가상학생11");
  await expect(page.locator("main").getByRole("columnheader", { name: "학부모 연락처" }), "학생 권한이 없으면 연락처 칸도 없음").toHaveCount(0);
  const sid = (await call(page.request, S.owner, "rosterList", { course_id: S.course }, S.wsA)).rows.find((x: J) => x.name === "가상학생11").student_id;
  const r = await page.request.post(API, { headers: { origin: WEB }, data: { action: "sendSave", token: await token(page.request, TEACH), ws: S.wsA, term_id: S.term, student_id: sid, kind: "report", k: 1, field: "note", value: "가상", from: "" } });
  expect(r.status()).toBe(403);
});

for (const [who, email] of [["보기", ROLES[2].email], ["관리", ROLES[0].email], ["원장", OWNER.email]] as const) {
  test(`25 '수업' 영역이 닫혀 있을 때 — ${who} 계정: 발송 기록에 학생이 보임, 다시 열면 전과 같음`, async ({ page }) => {
    await open(page, sends(), email);
    await expect(row(page)).toBeVisible();
    const names = () => page.locator("main table.t.wide tbody tr td:first-child").allInnerTexts();
    const all = await names();
    flip(false);
    await page.reload();
    await row(page).waitFor({ timeout: 20_000 }).catch(() => {}); // 고치기 전에는 끝까지 안 보임 — 사진은 그때 모습
    await shot(page, `2_수업닫힘_${who}`);
    await expect(row(page)).toBeVisible();
    expect(await names()).toEqual(all);
    if (who === "원장") await expect(sentOn(page)).toBeEnabled(); else await textOnly(page, who === "관리" ? "영역이 닫혀 있어" : "입력 권한이 있는 분");
    flip(true);
    await page.reload();
    await expect(row(page)).toBeVisible();
    expect(await names()).toEqual(all);
    if (who === "보기") await textOnly(page, "입력 권한이 있는 분"); else await expect(sentOn(page)).toBeEnabled();
  });
}

test("25 원래 되던 길: 원장이 보낸 날 · 메모를 넣으면 새로 고침 뒤에도 그대로", async ({ page }) => {
  await open(page, sends());
  await sentOn(page).fill("2026-12-20");
  await page.getByLabel("가상학생11 메모", { exact: true }).fill("가상 메모");
  await page.getByLabel("가상학생11 메모", { exact: true }).press("Tab");
  await page.waitForTimeout(1500);
  await page.reload();
  await sentOn(page).waitFor();
  await shot(page, "3_원장");
  await expect(sentOn(page)).toHaveValue("2026-12-20");
  await expect(page.getByLabel("가상학생11 메모", { exact: true })).toHaveValue("가상 메모");
});
