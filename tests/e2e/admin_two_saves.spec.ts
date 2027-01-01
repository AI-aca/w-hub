// 관리에서 잇달아 두 번 저장: 앞 저장 뒤 목록을 다시 받는 사이 다른 줄을 고쳐 저장해도, 늦게 온 앞 목록이 뒤에 저장한 줄을 고치기 전 모습으로 되돌리지 않음.
//   계정·권한(이름 · 권한 · 센터)과 센터·학교·선생님(이름 · 소속 센터). 서버에 든 값도 함께 본다. 두 너비 · 두 작업공간. 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, type Page, test } from "@playwright/test";
import { call, type J, OWNER, ROLES, seedBase } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { hold } from "./late_kit";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, RUNS = [{ name: "작업공간 A 1707", ws: 0, w: 1707 }, { name: "작업공간 A 1280", ws: 0, w: 1280 }, { name: "작업공간 B 1707", ws: 1, w: 1707 }] as const;

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  S.owner = owner;
  S.ws = (me.workspaces as J[]).map((w) => w.id as string);
  S.cen = S.ws.map((ws: string) => (me.centers as J[]).find((c) => c.workspace_id === ws && c.active !== false && c.kind !== "past"));
  for (const ws of S.ws) for (const name of ["가상명부갑", "가상명부을"]) await call(request, owner, "staffSave", { name }, ws);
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
const users = async (rq: APIRequestContext, ws: string, email: string) => ((await call(rq, S.owner, "userList", {}, ws)).users as J[]).find((u) => u.email === email)!;
const row = (page: Page, text: string) => page.locator(".main tbody").getByText(text, { exact: true });
const save = async (page: Page) => { const d = page.locator("dialog[open]"); await d.getByRole("button", { name: "저장", exact: true }).click(); await expect(d).toHaveCount(0); };

for (const [i, r] of RUNS.entries()) {
  test(`계정·권한 ${r.name}: 잇달아 고친 두 계정 가운데 뒤의 것이 저장한 그대로 보임(이름 · 권한 · 센터), 서버 값도 같음`, async ({ page, request }) => {
    const ws = S.ws[r.ws] as string, cen = S.cen[r.ws] as J, names = [`가상앞${i}`, `가상뒤${i}`];
    await open(page, `${ws}/admin/users`, r.w);
    const h = await hold(page, "userList"), dlg = page.locator("dialog[open]"), edit = (x: string) => page.locator(".main").getByRole("button", { name: `${x} 고치기`, exact: true }).click();
    const was = [ROLES[0].email, ROLES[1].email].map(async (e) => { const u = await users(request, ws, e); return (u.name || u.email) as string; }), [a, b] = await Promise.all(was);
    await edit(a); await dlg.locator("input[data-f=name]").fill(names[0]); await save(page);
    await h.ready; // 앞 저장 뒤의 목록(뒤 계정은 아직 고치기 전)을 붙듦
    await edit(b); await dlg.locator("input[data-f=name]").fill(names[1]);
    const perm = dlg.locator(".perm-row[data-area=students]").nth(r.ws);
    await perm.getByRole("button", { name: "열람", exact: true }).click();
    await perm.locator(".cens").getByRole("button", { name: cen.name, exact: true }).click();
    await save(page);
    await expect(row(page, names[1])).toBeVisible();
    await h.late();
    await prPhoto(page, 0, `계정_${r.name.replace(/ /g, "_")}`, r.w);
    const u = await users(request, ws, ROLES[1].email), m = (u.memberships as J[]).find((x) => x.workspace_id === ws && x.area === "students")!;
    console.log(`[서버 값] 계정 ${r.name}: ${JSON.stringify({ name: u.name, role: m.role, centers: m.center_ids })}`);
    expect({ name: u.name, role: m.role, centers: (m.center_ids as unknown[])?.map(Number) }, "서버에 든 값 = 저장한 값").toEqual({ name: names[1], role: "viewer", centers: [Number(cen.id)] });
    await expect(row(page, names[1]), "화면도 저장한 이름").toBeVisible({ timeout: 3_000 });
    await expect(row(page, names[0])).toBeVisible();
    await edit(names[1]);
    await expect(perm.locator(".seg .on")).toHaveText("열람");
    await expect(perm.locator(".cens .on")).toHaveText(cen.name);
  });

  test(`센터·학교·선생님 ${r.name}: 잇달아 고친 두 선생님 가운데 뒤의 것이 저장한 그대로 보임(이름 · 센터), 서버 값도 같음`, async ({ page, request }) => {
    const ws = S.ws[r.ws] as string, cen = S.cen[r.ws] as J, old = i === 1 ? ["가상쌤앞0", "가상쌤뒤0"] : ["가상명부갑", "가상명부을"], names = [`가상쌤앞${i}`, `가상쌤뒤${i}`];
    await open(page, `${ws}/admin/org`, r.w);
    const staff = page.locator("[data-org=staff]"), dlg = page.locator("dialog[open]"), h = await hold(page, "orgList");
    const at = async (k: 0 | 1) => await staff.getByRole("button", { name: `${old[k]} 고치기`, exact: true }).count() ? old[k] : ["가상명부갑", "가상명부을"][k]; // 앞 걸음이 져서 자료를 새로 넣었으면 처음 이름
    const edit = async (x: string) => await staff.getByRole("button", { name: `${x} 고치기`, exact: true }).click(), [a, b] = [await at(0), await at(1)];
    await edit(a); await dlg.locator("input[data-f=name]").fill(names[0]); await save(page);
    await h.ready;
    await edit(b); await dlg.locator("input[data-f=name]").fill(names[1]); await dlg.getByLabel("소속 센터").selectOption({ label: cen.name }); await save(page);
    await expect(row(page, names[1])).toBeVisible();
    await h.late();
    await prPhoto(page, 0, `명부_${r.name.replace(/ /g, "_")}`, r.w);
    const x = ((await call(request, S.owner, "orgList", {}, ws)).staff as J[]).find((y) => y.name === names[1]);
    console.log(`[서버 값] 선생님 ${r.name}: ${JSON.stringify({ name: x?.name, center: x?.center_id })}`);
    expect(Number(x?.center_id), "서버에 든 값 = 저장한 값").toBe(Number(cen.id));
    await expect(row(page, names[1]), "화면도 저장한 이름").toBeVisible({ timeout: 3_000 });
    await expect(staff.locator("tbody tr", { hasText: names[1] })).toContainText(cen.name);
  });
}
