// 학생 목록: 답이 오기 전에 다음 일을 했을 때 늦게 온 답이 지금 화면에 쓰이지 않음(틀294 · 295). 자료는 모두 가상.
import { expect as baseExpect, test, type Page, type Route } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API } from "./urls";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
const S: J = {}, OUT = "가상명단뺀학생", IN = "가상명단학생";

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  for (const [ws, c, b] of [[S.wsA, S.cA, ""], [S.wsB, S.cB, "비"]]) { // 작업공간 B 의 학생은 이름 끝에 '비'
    const add = (name: string) => call(request, owner, "studentSave", { name: name + b, center_id: c, school_name: "가상중" }, ws);
    await add(IN);
    await call(request, owner, "studentArchive", { id: (await add(OUT)).id, archived: true }, ws);
  }
});

/** 고른 명단 요청의 답을 붙들어 둔다. free() 하면 그때 보낸다. seen = 지금까지 나간 명단 요청 */
async function hold(page: Page, which: (b: J) => boolean): Promise<{ free: () => void; seen: J[]; late: () => Promise<unknown> }> {
  let free = () => {};
  const wait = new Promise<void>((ok) => { free = ok; }), seen: J[] = [], held: Promise<unknown>[] = [];
  await page.route(API, async (r: Route) => {
    const b = JSON.parse(r.request().postData() || "{}") as J;
    if (b.action !== "studentList") return r.fallback();
    seen.push(b);
    if (!which(b)) return r.fallback();
    const send = (async () => { const x = await r.fetch(); await wait; await r.fulfill({ response: x }); })();
    held.push(send); await send;
  });
  return { free, seen, late: async () => { free(); await Promise.all(held); await page.waitForTimeout(300); } };
}
async function enter(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${path}`);
}
const kid = (page: Page, name: string) => page.locator(".main tbody").getByText(name, { exact: true });

for (const k of ["A", "B"]) {
  test(`작업공간 ${k} [명단에서 뺀 학생도 보기]를 켰다가 답이 오기 전에 끄면, 늦게 온 답의 뺀 학생이 섞이지 않음`, async ({ page }) => {
    const [IN_K, OUT_K] = [IN, OUT].map((n) => k === "A" ? n : `${n}비`);
    await enter(page, `${S[`ws${k}`]}/students?y=all`);
    await expect(kid(page, IN_K)).toBeVisible();
    const h = await hold(page, (b) => b.include_archived === true), box = page.getByRole("checkbox", { name: "명단에서 뺀 학생도 보기" });
    await box.check();
    await expect.poll(() => h.seen.length).toBe(1);
    const off = page.waitForResponse((x) => (x.request().postData() ?? "").includes('"include_archived":false'));
    await box.uncheck();
    await (await off).finished(); // '끔'의 답을 먼저 받은 뒤에 '켬'의 답을 푼다
    expect(h.seen.map((b) => b.include_archived)).toEqual([true, false]);
    await h.late();
    await expect(box).not.toBeChecked();
    await expect(kid(page, IN_K)).toBeVisible();
    await prPhoto(page, 0, `1_뺀학생_끔_${k}_1707`); await prPhoto(page, 0, `1_뺀학생_끔_${k}_1280`, 1280);
    await expect(kid(page, OUT_K)).toHaveCount(0);
    await box.check(); // 켠 채로 두면 전처럼 보임
    await expect(kid(page, OUT_K)).toBeVisible();
  });
}

test("명단이 뜨기 전에 작업공간을 바꾸면, 새 작업공간의 명단을 부르고 앞 작업공간 학생은 들어가지 않음", async ({ page }) => {
  await enter(page, `${S.wsA}/home`);
  await expect(page.locator(".main h1").first()).toBeVisible();
  const h = await hold(page, (b) => b.ws === S.wsA);
  await page.goto(`/#/${S.wsA}/students?y=all`);
  await expect.poll(() => h.seen.length).toBe(1);
  await page.locator(".ws-switch").getByRole("tab").nth(1).click();
  await page.goto(`/#/${S.wsB}/students?y=all`);
  await expect(kid(page, "가상B학생1")).toBeVisible();
  await h.late();
  await expect(kid(page, "가상B학생1")).toBeVisible();
  await prPhoto(page, 0, "2_작업공간_바꿈_1707"); await prPhoto(page, 0, "2_작업공간_바꿈_1280", 1280);
  await expect(kid(page, IN)).toHaveCount(0);
  expect(h.seen.map((b) => b.ws)).toEqual([S.wsA, S.wsB]);
});
