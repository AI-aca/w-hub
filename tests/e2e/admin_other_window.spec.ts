// 관리 셋째 길 걷기: 창을 연 사이 다른 창(다른 원장)이 같은 계정 · 센터 · 학교 · 선생님을 고치거나 삭제하거나 새로 넣은 뒤 저장하면,
//   옆 줄에 들어가지 않고 · 말없이 덮지 않고 · 알림이 뜨는지. 작업공간 A 는 두 너비(1707 · 1280), B 는 1707(관리 화면은 함께 쓴다). 자료는 모두 가상. 서버에 든 값까지 본다.
import { type APIRequestContext, expect as baseExpect, type Page, test } from "@playwright/test";
import { call, type J, OWNER, ROLES, seedBase } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 10_000 });
test.describe.configure({ mode: "default", timeout: 90_000 });
const S: J = {};
type Api = (action: string, body?: J) => Promise<J>;
/** 가상 자료를 새로 넣는다. k = 걷는 작업공간(0 = A, 1 = B) */
async function ready(request: APIRequestContext, k: number): Promise<void> {
  test.setTimeout(150_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  S.ws = (me.workspaces as J[])[k].id;
  S.c = ((action, body = {}) => call(request, owner, action, body, S.ws)) as Api;
  for (const u of (await S.c("userList")).users as J[]) { const r = ROLES.find((x) => x.email === u.email); if (r) await S.c("userSave", { ...u, name: r.name }); } // 준비 자료의 계정은 이름이 비어 있음
  for (const name of ["가상창갑", "가상창을"]) await S.c("staffSave", { name });
  for (const name of ["가상창학교", "가상옆학교"]) await S.c("schoolSave", { name, level: "고", active: true });
  await S.c("centerSave", { name: "가상창센터", active: true });
}
async function open(page: Page, path: string, w: number): Promise<void> {
  await page.setViewportSize(w === 1707 ? { width: 1707, height: 897 } : { width: 1280, height: 800 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.ws}/admin/${path}`);
  await expect(page.locator(".main h1").first()).toBeVisible();
  await expect(page.locator(".loading")).toHaveCount(0);
}
const user = async (email: string): Promise<J | undefined> => ((await S.c("userList")).users as J[]).find((u) => u.email === email);
const other = async (u: J, more: J) => S.c("userSave", { email: u.email, name: u.name, status: u.status, is_owner: u.is_owner, memberships: u.memberships, stamp: u.stamp, ...more });
const org = async (k: "centers" | "schools" | "staff", name: string): Promise<J | undefined> => ((await S.c("orgList"))[k] as J[]).find((x) => x.name === name);

for (const [k, w] of [[0, 1707], [0, 1280], [1, 1707]] as const) test.describe(`작업공간 ${k ? "B" : "A"} 너비 ${w}`, () => {
  test.beforeEach(({ request }) => ready(request, k));
  test("계정 1: 창을 연 사이 다른 창이 권한을 바꾼 계정의 이름만 고치면, 권한을 되돌리지 않고 알린 뒤 지금 값으로 다시 연다", async ({ page }) => {
    await open(page, "users", w);
    const e = ROLES[0].email, d = page.locator("dialog[open]");
    await page.locator(".main").getByRole("button", { name: `${ROLES[0].name} 고치기`, exact: true }).click();
    const u = (await user(e))!;
    await other(u, { memberships: (u.memberships as J[]).map((m) => ({ ...m, role: "viewer" })) });
    await d.locator("input[data-f=name]").fill("가상내이름"); await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d.getByTestId("user-changed")).toBeVisible();
    expect((await user(e))!.name).toBe(ROLES[0].name);
    await d.getByRole("button", { name: "다시 불러오기" }).click();
    await expect(d.locator(".perm-row[data-area=students]").first().locator(".seg .on")).toHaveText("열람");
    await d.locator("input[data-f=name]").fill("가상내이름"); await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d).toHaveCount(0);
    const now = (await user(e))!;
    expect(now.name).toBe("가상내이름");
    expect([...new Set((now.memberships as J[]).map((m) => m.role))]).toEqual(["viewer"]);
  });
  test("계정 2: 창을 연 사이 다른 창이 삭제한 계정을 저장하면, 계정을 되살리지 않고 알린다", async ({ page }) => {
    await open(page, "users", w);
    const e = ROLES[1].email, d = page.locator("dialog[open]");
    await page.locator(".main").getByRole("button", { name: `${ROLES[1].name} 고치기`, exact: true }).click();
    await S.c("userDelete", { email: e, stamp: (await user(e))!.stamp });
    await d.locator("input[data-f=name]").fill("가상되살림"); await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d.getByRole("alert").first()).toBeVisible();
    expect(await user(e)).toBeUndefined();
  });
  test("계정 3: 다른 창이 계정을 새로 넣어 줄이 밀린 뒤 고치면, 누른 그 계정만 바뀐다", async ({ page }) => {
    await open(page, "users", w);
    await S.c("userSave", { email: "ca-aaa@test.kr", name: "가상가맨앞", status: "approved", is_owner: false, memberships: [] });
    await page.locator(".main").getByRole("button", { name: `${ROLES[1].name} 고치기`, exact: true }).click();
    const d = page.locator("dialog[open]");
    await d.locator("input[data-f=name]").fill("가상고침"); await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d).toHaveCount(0);
    await expect(page.locator(".main tbody")).toContainText("가상가맨앞");
    expect(((await S.c("userList")).users as J[]).filter((u) => u.name === "가상고침").map((u) => u.email)).toEqual([ROLES[1].email]);
    expect((await user("ca-aaa@test.kr"))!.name).toBe("가상가맨앞");
  });
  test("선생님: 창을 연 사이 다른 창이 연락처를 바꾼 선생님의 직함만 고치면, 연락처를 되돌리지 않고 알린다", async ({ page }) => {
    await open(page, "org", w);
    await page.locator("[data-org=staff]").getByRole("button", { name: "가상창갑 고치기", exact: true }).click();
    const d = page.locator("dialog[open]"), x = (await org("staff", "가상창갑"))!;
    await S.c("staffSave", { ...x, phone: "010-0000-0001" });
    await d.locator("input[data-f=title]").fill("가상팀장"); await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d.getByTestId("org-changed")).toBeVisible();
    expect(await org("staff", "가상창갑")).toMatchObject({ phone: "010-0000-0001", title: x.title ?? "" });
    await d.getByRole("button", { name: "다시 불러오기" }).click();
    await expect(d.locator("input[data-f=phone]")).toHaveValue("010-0000-0001");
  });
  test("학교: 창을 연 사이 다른 창이 삭제한 학교를 저장하면, 되살리거나 옆 학교를 바꾸지 않고 알린다", async ({ page }) => {
    await open(page, "org", w);
    await page.locator("[data-org=school]").getByRole("button", { name: "가상창학교 고치기", exact: true }).click();
    const d = page.locator("dialog[open]"), x = (await org("schools", "가상창학교"))!;
    await S.c("schoolDelete", { id: x.id, stamp: x.stamp });
    await d.locator("input[data-f=name]").fill("가상되살린학교"); await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d.getByRole("alert").first()).toBeVisible();
    expect(await org("schools", "가상되살린학교")).toBeUndefined();
    expect(await org("schools", "가상옆학교")).toBeTruthy();
  });
  test("센터: 창을 연 사이 다른 창이 이름을 바꾼 센터를 저장하면, 이름을 되돌리지 않고 알린다", async ({ page }) => {
    await open(page, "org", w);
    await page.locator("[data-org=center]").getByRole("button", { name: "가상창센터 고치기", exact: true }).click();
    const d = page.locator("dialog[open]"), x = (await org("centers", "가상창센터"))!;
    await S.c("centerSave", { ...x, name: "가상새센터이름" });
    await d.locator("input[data-f=sort]").fill("9"); await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d.getByTestId("org-changed")).toBeVisible();
    expect(await org("centers", "가상창센터")).toBeUndefined();
    expect(await org("centers", "가상새센터이름")).toBeTruthy();
  });
});
