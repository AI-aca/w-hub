// 관리 › 계정·권한 · 센터·학교·선생님: 방금 저장한 줄을 새 목록이 오기 전에 다시 열어 고쳐도 혼자인데 '먼저 바꿨습니다'로 거절되지 않음 ·
//   작업공간을 오가는 사이 늦게 온 앞 작업공간 명부가 지금 명부를 덮지 않음 · 다른 화면에 갔다가 돌아오면 그사이 다른 분이 넣은 것이 보임. 작업공간 A 는 두 너비(1707 · 1280), B 는 1707(관리 화면은 함께 쓴다). 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, type Page, test } from "@playwright/test";
import { call, type J, OWNER, ROLES, seedBase } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { hold } from "./late_kit";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 10_000 });
test.describe.configure({ mode: "default", timeout: 90_000 });
const S: J = {};
type Api = (action: string, body?: J) => Promise<J>;
/** 가상 자료를 새로 넣는다. k = 걷는 작업공간(0 = A, 1 = B) */
async function ready(request: APIRequestContext, k: number): Promise<void> {
  test.setTimeout(150_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  S.ws = (me.workspaces as J[]).map((w) => w.id);
  if (k) S.ws.reverse(); // 앞 것 = 걷는 작업공간, 뒤 것 = 오가는 다른 작업공간
  const of = (ws: string): Api => (action, body = {}) => call(request, owner, action, body, ws);
  S.c = of(S.ws[0]);
  for (const u of (await S.c("userList")).users as J[]) { const r = ROLES.find((x) => x.email === u.email); if (r) await S.c("userSave", { ...u, name: r.name }); }
  await S.c("staffSave", { name: "가상에이쌤" });
  await of(S.ws[1])("staffSave", { name: "가상비쌤" });
}
async function open(page: Page, path: string, w: number): Promise<void> {
  await page.setViewportSize(w === 1707 ? { width: 1707, height: 897 } : { width: 1280, height: 800 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.ws[0]}/admin/${path}`);
  await expect(page.locator(".main h1").first()).toBeVisible();
  await expect(page.locator(".loading")).toHaveCount(0);
}
const go = (page: Page, i: number, path: string) => page.evaluate((h) => { location.hash = h; }, `#/${S.ws[i]}/admin/${path}`);

for (const [k, w] of [[0, 1707], [0, 1280], [1, 1707]] as const) test.describe(`작업공간 ${k ? "B" : "A"} 너비 ${w}`, () => {
  test.beforeEach(({ request }) => ready(request, k));
  test("계정: 저장한 바로 뒤 같은 계정을 다시 고쳐도 거절되지 않고, 방금 저장한 이름이 보임", async ({ page }) => {
    await open(page, "users", w);
    const e = ROLES[0].email, d = page.locator("dialog[open]"), name = d.locator("input[data-f=name]"), btn = page.locator(".main tbody tr").filter({ hasText: e }).getByRole("button", { name: / 고치기$/ });
    const save = () => d.getByRole("button", { name: "저장", exact: true }).click(), h = await hold(page, "userList");
    await btn.click(); await name.fill("가상첫이름"); await save(); await expect(d).toHaveCount(0);
    await h.ready;
    await btn.click();
    await page.waitForTimeout(400);
    await prPhoto(page, 0, `계정_여는중_${k ? "B" : "A"}_${w}`, w);
    await h.late();
    await expect(name, "방금 저장한 이름").toHaveValue("가상첫이름");
    await name.fill("가상둘째이름"); await save();
    await expect(d, "혼자 고쳤으니 거절되지 않음").toHaveCount(0);
    expect(((await S.c("userList")).users as J[]).find((u) => u.email === e)!.name).toBe("가상둘째이름");
  });
  test("선생님: 저장한 바로 뒤 같은 선생님을 다시 고쳐도 거절되지 않고, 방금 저장한 직함이 보임", async ({ page }) => {
    await open(page, "org", w);
    const d = page.locator("dialog[open]"), title = d.locator("input[data-f=title]"), btn = page.locator("[data-org=staff]").getByRole("button", { name: "가상에이쌤 고치기", exact: true });
    const save = () => d.getByRole("button", { name: "저장", exact: true }).click(), h = await hold(page, "orgList");
    await btn.click(); await title.fill("가상팀장"); await save(); await expect(d).toHaveCount(0);
    await h.ready;
    await btn.click();
    await page.waitForTimeout(400);
    await h.late();
    await expect(title, "방금 저장한 직함").toHaveValue("가상팀장");
    await title.fill("가상실장"); await save();
    await expect(d, "혼자 고쳤으니 거절되지 않음").toHaveCount(0);
    expect(((await S.c("orgList")).staff as J[]).find((x) => x.name === "가상에이쌤")!.title).toBe("가상실장");
  });
  test("명부: 받는 중에 작업공간을 옮기면, 늦게 온 앞 작업공간 명부가 덮지 않음. 돌아와도 제 작업공간 것", async ({ page }) => {
    await open(page, "logs", w);
    const h = await hold(page, "orgList"), staff = page.locator("[data-org=staff] tbody");
    await go(page, 0, "org"); await h.ready;
    await go(page, 1, "org");
    await expect(staff).toContainText("가상비쌤");
    await h.late();
    await expect(staff).toContainText("가상비쌤");
    await expect(staff).not.toContainText("가상에이쌤");
    await go(page, 0, "org");
    await expect(staff).toContainText("가상에이쌤");
    await expect(staff).not.toContainText("가상비쌤");
  });
  test("다시 들어오면: 그사이 다른 분이 넣은 계정과 선생님이 새로 고치지 않아도 보임", async ({ page }) => {
    await open(page, "users", w);
    await go(page, 0, "org");
    await expect(page.locator("[data-org=staff] tbody")).toContainText("가상에이쌤");
    await go(page, 0, "logs");
    await expect(page.locator(".main h1").first()).toHaveText("바뀐 내역");
    await S.c("userSave", { email: "ca-new@test.kr", name: "가상새계정", status: "approved", is_owner: false, memberships: [] });
    await S.c("staffSave", { name: "가상새쌤" });
    await go(page, 0, "users");
    await expect(page.locator(".main tbody")).toContainText("가상새계정");
    await go(page, 0, "org");
    await expect(page.locator("[data-org=staff] tbody")).toContainText("가상새쌤");
  });
});
