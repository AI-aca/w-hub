// 학생 목록을 거른 채 새 학생을 등록: 이름으로 찾은 채 · 한 센터만 보는 채면, 무엇만 보고 있어 목록에 없는지 등록 알림에 적힘. 가려지지 않으면 덧붙이지 않음.
//   두 너비 · 두 작업공간(학생 화면은 함께 쓴다). 자료는 모두 가상.
import { expect as baseExpect, type Page, test } from "@playwright/test";
import { call, type J, OWNER, seedBase } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {};

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  S.ws = (me.workspaces as J[]).map((w) => w.id as string);
  await call(request, owner, "centerSave", { name: "가상둘째센터", sort: 90, active: true }, S.ws[1]); // 작업공간 B 는 센터가 하나라 고를 것이 없다 — 하나 더
  S.cens = [];
  for (const ws of S.ws) S.cens.push(((await call(request, owner, "orgList", {}, ws)).centers as J[]).filter((c) => c.active !== false && c.kind !== "past"));
  for (const [k, ws] of S.ws.entries()) await call(request, owner, "studentSave", { name: "가상있던학생", center_id: S.cens[k][0].id, school_name: "가상중" }, ws);
});
async function open(page: Page, path: string, w: 1707 | 1280): Promise<void> {
  await page.setViewportSize(w === 1707 ? { width: 1707, height: 897 } : { width: 1280, height: 800 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${path}`);
  await expect(page.locator(".main h1").first()).toBeVisible();
  await expect(page.locator(".loading")).toHaveCount(0);
}
async function register(page: Page, name: string, center: string): Promise<void> {
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const d = page.locator("dialog[open]");
  await d.getByLabel("1번째 줄 이름").fill(name);
  await d.getByLabel(/센터$/).selectOption({ label: center });
  await d.getByLabel("1번째 줄 학교").fill("가상중");
  await d.locator(".df").getByRole("button", { name: /등록/ }).last().click();
  await expect(d).toHaveCount(0);
}
const told = (page: Page, msg: string) => expect(page.locator("#toasts .toast > span").filter({ hasText: msg }).last()).toHaveText(msg);

for (const [k, r] of ([{ name: "작업공간 A 1707", ws: 0, w: 1707 }, { name: "작업공간 A 1280", ws: 0, w: 1280 }, { name: "작업공간 B 1707", ws: 1, w: 1707 }] as const).entries()) {
  const shot = r.name.replace(/ /g, "_");
  test(`학생 목록 ${r.name}: 이름으로 찾은 채 등록하면 그 검색 결과만 보고 있어 목록에 없다고 알리고, 찾는 글에 맞는 학생이면 덧붙이지 않음`, async ({ page }) => {
    const cen = S.cens[r.ws][0].name as string;
    await open(page, `${S.ws[r.ws]}/students?y=all&q=${encodeURIComponent("가상있던")}`, r.w);
    await expect(page.getByLabel("학생 검색", { exact: true })).toHaveValue("가상있던");
    await register(page, `가상찾은채${k}`, cen);
    await told(page, "1명을 등록했습니다. 지금은 '가상있던' 검색 결과만 보고 있어 목록에 없습니다.");
    await expect(page.locator("#toasts").getByRole("button", { name: "학생 화면 열기" })).toBeVisible();
    await prPhoto(page, 0, `학생목록_찾은채_등록_${shot}`, r.w);
    await register(page, `가상있던새학생${k}`, cen);
    await told(page, "1명을 등록했습니다.");
    await expect(page.locator(".main tbody").getByText(`가상있던새학생${k}`)).toBeVisible();
  });

  test(`학생 목록 ${r.name}: 한 센터만 보는 채 다른 센터 학생을 등록하면 그 센터만 보고 있어 목록에 없다고 알림`, async ({ page }) => {
    const [a, b] = S.cens[r.ws] as J[];
    expect(b, "센터가 둘 있어야 볼 수 있음").toBeTruthy();
    await open(page, `${S.ws[r.ws]}/students?y=all&c=${a.id}`, r.w);
    await register(page, `가상다른센터${k}`, b.name);
    await told(page, `1명을 등록했습니다. 지금은 ${a.name}만 보고 있어 목록에 없습니다.`);
    await prPhoto(page, 0, `학생목록_한센터만_등록_${shot}`, r.w);
  });
}
