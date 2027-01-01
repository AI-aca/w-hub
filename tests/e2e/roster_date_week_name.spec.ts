// 원장님 12-29: 평가의 날짜 칸 이름 = '명단 기준일' + 옆 설명 한 줄 · 진도 표의 맨 오른쪽 [고치기] 칸을 없애고 맨 왼쪽 주차 이름을 누르면 이름 바꾸기 · 삭제 창.
//   자료는 모두 가상. 사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {}, VIEWER = "ga-viewer@test.kr";
const c = (page: Page, action: string, body: J = {}) => call(page.request, S.owner, action, body, S.wsA);
const before = (n: number) => new Date(Date.now() + 9 * 3600e3 - n * 864e5).toISOString().slice(0, 10);

test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const q = (action: string, body: J = {}) => call(request, owner, action, body, S.wsA), m = await q("classMeta");
  S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.past = m.terms.find((t: J) => t.name === "가상 지난 학기2").id;
  S.c1 = m.classes[0].id;
  await q("userSave", { email: VIEWER, name: "가상보기샘", status: "approved", memberships: [{ workspace_id: S.wsA, area: "class", role: "viewer" }] });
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
  await page.waitForTimeout(500);
  await page.screenshot({ path: `test-results/shots/roster_date_week_name/${n}.png` });
};
const plan = (page: Page) => page.getByRole("table", { name: "수학 진도 표" });
const names = (page: Page) => plan(page).locator("tbody tr td:first-child").allInnerTexts();
const nameBtn = (page: Page, n: string) => page.getByRole("button", { name: `${n} 이름 바꾸기 · 삭제`, exact: true });
const dlg = (page: Page) => page.getByRole("dialog", { name: "주차 이름 바꾸기" });

test("평가: '명단 기준일' 이름과 설명 한 줄 · 고른 날은 새로 고침 · 다른 학기에 갔다 와도 그대로", async ({ page }) => {
  await open(page, `class/${S.term}/dash/${S.c1}`);
  await expect(page.locator("main table.ev")).toBeVisible();
  await shot(page, "1_평가_반명단");
  const on = page.getByLabel("명단 기준일", { exact: true }), say = page.getByText("이 날의 반 명단으로 봅니다. 점수는 학기 전체 기록입니다.");
  await expect(on).toBeVisible();
  await expect(say).toBeVisible();
  await expect(on).toHaveAccessibleDescription("이 날의 반 명단으로 봅니다. 점수는 학기 전체 기록입니다.");
  const [a, b] = [(await on.boundingBox())!, (await say.boundingBox())!];
  expect(b.x >= a.x + a.width || b.y >= a.y + a.height, "설명은 칸 옆이나 아래(겹치지 않음)").toBe(true);
  await on.fill(before(1));
  await expect(page).toHaveURL(new RegExp(`on=${before(1)}`));
  await page.reload();
  await expect(on, "새로 고침").toHaveValue(before(1));
  await page.goto(`/#/${S.wsA}/class/${S.past}/dash/${S.c1}`);
  await expect(on).not.toHaveValue(before(1));
  await page.goBack();
  await expect(on, "다른 학기에 갔다 옴").toHaveValue(before(1));
  await page.goto(`/#/${S.wsA}/class/${S.term}/rank/${S.c1}`);
  await expect(page.getByLabel("명단 기준일", { exact: true })).toBeVisible();
  await expect(say).toBeVisible();
  await shot(page, "2_평가_합친석차");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/#/${S.wsA}/class/${S.term}/dash/${S.c1}`);
  await shot(page, "3_평가_390");
  expect(await page.evaluate(() => document.documentElement.scrollWidth), "390 옆으로 안 넘침").toBeLessThanOrEqual(390);
});

test("진도 표: [고치기] 칸 없음 · 주차 이름을 눌러 이름 바꾸기 · 삭제(마우스 · 키보드) · 새로 고쳐도 그대로", async ({ page }) => {
  await c(page, "weekSave", { term_id: S.term, category: "수학", label: "가상 지울주" });
  await open(page, `class/${S.term}/math`);
  await expect(plan(page)).toBeVisible();
  const first = (await names(page))[0].trim();
  await shot(page, "4_진도표");
  await page.getByRole("button", { name: new RegExp(`^${first} (고치기|이름 바꾸기 · 삭제)$`) }).click();
  await expect(dlg(page)).toBeVisible();
  await shot(page, "5_주차이름_창");
  await dlg(page).getByRole("button", { name: "취소" }).click();
  await expect(plan(page).getByRole("columnheader", { name: "고치기" })).toHaveCount(0);
  await expect(plan(page).getByRole("button", { name: /고치기$/ })).toHaveCount(0);
  await expect(nameBtn(page, first), "닫으면 초점이 눌렀던 이름으로").toBeFocused();
  // 키보드로 열어 이름 바꾸기 → 저장 → 새로 고침
  await page.keyboard.press("Enter");
  await dlg(page).getByLabel("주차 이름").fill("가상 바꾼주");
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(nameBtn(page, "가상 바꾼주")).toBeVisible();
  await page.reload();
  await expect(nameBtn(page, "가상 바꾼주"), "새로 고침 뒤 새 이름").toBeVisible();
  // 수업이 붙은 주차: 삭제를 묻는 글에 '주차 없음'으로 남는 수업 회차 수
  const n = ((await c(page, "classTerm", { term_id: S.term })).sessions as J[]).filter((x) => x.kind === "class" && x.week_label === "가상 바꾼주").length, del = page.getByRole("dialog", { name: "주차 삭제" });
  expect(n).toBeGreaterThan(0); await nameBtn(page, "가상 바꾼주").click(); await dlg(page).getByRole("button", { name: "삭제", exact: true }).click();
  await expect(del).toContainText(`이 주의 수업 ${n}회와 거기에 적힌 점수는 삭제되지 않고 '주차 없음'으로 남습니다.`); for (const w of [1280, 1707]) { await page.setViewportSize({ width: w, height: w === 1707 ? 897 : 800 }); await shot(page, `7_주차삭제_묻는창_${w}`); }
  await del.getByRole("button", { name: "취소", exact: true }).click(); await dlg(page).getByRole("button", { name: "취소", exact: true }).click(); await expect(nameBtn(page, "가상 바꾼주")).toBeVisible();
  // 삭제
  await nameBtn(page, "가상 지울주").click();
  await dlg(page).getByRole("button", { name: "삭제", exact: true }).click();
  await page.getByRole("dialog", { name: "주차 삭제" }).getByRole("button", { name: "삭제", exact: true }).click();
  await expect(nameBtn(page, "가상 지울주")).toHaveCount(0);
  await page.reload();
  await expect(nameBtn(page, "가상 바꾼주")).toBeVisible();
  await expect(nameBtn(page, "가상 지울주"), "새로 고쳐도 없음").toHaveCount(0);
  await shot(page, "6_진도표_바꾸고_지운뒤");
});

test("진도 표: 고칠 권한이 없으면 주차 이름은 그냥 글자(눌리지 않음)", async ({ page }) => {
  await open(page, `class/${S.term}/math`, VIEWER);
  await expect(plan(page)).toBeVisible();
  await shot(page, "7_진도표_보기권한");
  const td = plan(page).locator("tbody tr td:first-child").first();
  await expect(td).toHaveText(/\S/);
  await expect(plan(page).getByRole("button")).toHaveCount(0);
  await td.click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});
