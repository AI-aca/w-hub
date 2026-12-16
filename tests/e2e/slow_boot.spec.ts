// 화면을 처음 그리는 요청이 늦을 때(항목 117 #11): 새로 고침·주소로 바로 들어옴 뒤의 요청은 누름이 없어 조용한 요청(quiet)으로 다뤄져,
//   시작 요청 config 가 12초 늦으면 12초 동안 빈 화면에 아무 표시가 없었다. 이제 시작 화면(로그인과 같은 틀 · 불러오는 중) + 공용 띠·8초 안내(net.ts),
//   실패하면 까닭과 [다시 시도]. 메뉴 11개 첫 화면 + 학생 한 명 화면의 첫 자료 요청도 띠가 켜진다. 로고 받기(brandGet)는 그대로 조용하다.
// 자료는 모두 가상(누름 점검과 같은 씨앗 click_audit_seed.ts). 작업공간은 DB 에서 받은 id 로만 쓴다(이름을 코드에 적지 않음).
import { expect, test, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";
import { type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { shooter } from "./daily_kit";

test.describe.configure({ mode: "serial" });
const shot = shooter("slow_boot");
let N: J = {};
const LONG = "오래 걸리고 있습니다. 서버 응답을 기다리는 중입니다.";

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  N = await seedNormal(request, owner, me);
});

/** 동작별 늦춤(ms)·실패. pick(동작) 이 참인 요청만 손댄다 */
interface Hand { delay: (a: string) => number; fail: Set<string> }
async function open(page: Page): Promise<Hand> {
  const h: Hand = { delay: () => 0, fail: new Set() };
  await prepare(page);
  await page.route(API, async (r: Route) => {
    let a = "";
    try { a = String((JSON.parse(r.request().postData() ?? "{}") as J).action ?? ""); } catch { /* 글이 아님 */ }
    if (h.fail.has(a)) { await r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류(시험)" }) }).catch(() => {}); return; }
    const ms = h.delay(a);
    if (ms) await new Promise((ok) => setTimeout(ok, ms));
    await r.continue().catch(() => { /* 화면이 이미 떠남 */ });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  return h;
}
const BOOT = new Set(["config", "me", "brandGet"]);

test("시작 요청 config 가 12초 늦음: 시작 화면(불러오는 중) + 띠 → 8초 넘으면 공용 안내 → 오면 화면 (1440·390)", async ({ page }) => {
  test.setTimeout(120_000);
  const h = await open(page);
  await page.goto(`/#/${N.wsA}/mock/${N.mock}/settings`);
  await expect(page.locator("header.top")).toBeVisible();
  for (const [w, hh] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: hh });
    h.delay = (a) => (a === "config" ? 12_000 : 0);
    const t0 = Date.now();
    await page.reload({ waitUntil: "commit" });
    await expect(page.locator(".gatepage h1")).toHaveText("불러오는 중", { timeout: 3_000 });
    await expect(page.locator(".gatepage")).toContainText("서버 응답을 기다리는 중입니다.");
    await expect(page.locator("#net .net-bar")).toBeAttached({ timeout: 2_000 });
    await shot(page, `boot_wait_${w}`);
    await expect(page.locator("#net .net-long")).toContainText(LONG, { timeout: 9_500 });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(7_900);
    await expect(page.locator("#net .net-long").getByRole("button", { name: "다시 시도" })).toBeVisible();
    // 안내가 화면 밖으로 넘치지 않음(온 폭)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await shot(page, `boot_long_${w}`);
    h.delay = () => 0;
    await expect(page.locator("header.top")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("#net .net-long")).toHaveCount(0);
    await expect(page.locator("#net .net-bar")).toHaveCount(0, { timeout: 5_000 });
  }
});

test("시작 요청 config 실패: 연결 오류 화면에 까닭 + [다시 시도] · 공용 실패 띠를 겹치지 않음 → [다시 시도] 로 화면", async ({ page }) => {
  const h = await open(page);
  await page.goto(`/#/${N.wsA}/home`);
  await expect(page.locator("header.top")).toBeVisible();
  h.fail.add("config");
  await page.reload();
  await expect(page.locator(".gatepage h1")).toHaveText("연결 오류");
  await expect(page.locator(".gatepage")).toContainText("가상 서버 오류(시험)");
  await page.waitForTimeout(800); // 실패 띠는 300ms 뒤에 판단
  await expect(page.locator("#net .net-band")).toHaveCount(0);
  await shot(page, "boot_fail_1440");
  h.fail.clear();
  await page.locator(".gatepage").getByRole("button", { name: "다시 시도" }).click();
  await expect(page.locator("header.top")).toBeVisible();
});

test("로고 받기(brandGet)만 늦으면 조용히: 화면이 바로 그려지고 띠·8초 안내 없음", async ({ page }) => {
  test.setTimeout(60_000);
  const h = await open(page);
  await page.goto(`/#/${N.wsA}/home`);
  await expect(page.locator("header.top")).toBeVisible();
  h.delay = (a) => (a === "brandGet" ? 10_000 : 0);
  await page.reload();
  await expect(page.locator("header.top")).toBeVisible({ timeout: 3_000 });
  await expect(page.locator("main .head")).toBeVisible();
  await page.waitForTimeout(8_500);
  await expect(page.locator("#net .net-long")).toHaveCount(0);
  await expect(page.locator("#net .net-bar")).toHaveCount(0);
});

const SCREENS = () => [
  ["home", `#/${N.wsA}/home`], ["students", `#/${N.wsA}/students`], ["student_one", `#/${N.wsA}/students/${N.ids[0]}`],
  ["mock", `#/${N.wsA}/mock`], ["naesin", `#/${N.wsA}/naesin`], ["daily", `#/${N.wsB}/daily`], ["class", `#/${N.wsA}/class`],
  ["record", `#/${N.wsA}/record`], ["essay", `#/${N.wsA}/essay`], ["interview", `#/${N.wsA}/interview`], ["apply", `#/${N.wsA}/apply`], ["admin", `#/${N.wsA}/admin`],
] as const;

test("새로 고침 뒤 첫 자료 요청이 늦으면 불러오는 띠(메뉴 11개 첫 화면 + 학생 한 명)", async ({ page }) => {
  test.setTimeout(180_000);
  const h = await open(page);
  const miss: string[] = [];
  for (const [key, hash] of SCREENS()) {
    h.delay = () => 0;
    await page.goto(`/${hash}`);
    await expect(page.locator("header.top")).toBeVisible();
    await page.waitForTimeout(500);
    h.delay = (a) => (BOOT.has(a) ? 0 : 2_500);
    await page.reload({ waitUntil: "commit" });
    const seen = await page.locator("#net .net-bar").waitFor({ state: "attached", timeout: 2_000 }).then(() => true, () => false);
    if (!seen) miss.push(key);
    h.delay = () => 0;
    await expect(page.locator("#net .net-bar")).toHaveCount(0, { timeout: 15_000 });
  }
  expect(miss, "늦은 첫 자료 요청에 띠가 없던 화면").toEqual([]);
});

test("새로 고침 뒤 첫 자료 요청이 8초 넘으면 공용 안내 + 빈 상태 글 없음(학생 목록)", async ({ page }) => {
  test.setTimeout(60_000);
  const h = await open(page);
  await page.goto(`/#/${N.wsA}/students`);
  await expect(page.locator("main table tbody tr").first()).toBeVisible();
  h.delay = (a) => (a === "studentList" ? 10_000 : 0);
  await page.reload({ waitUntil: "commit" });
  await expect(page.locator("#net .net-long")).toContainText(LONG, { timeout: 9_500 });
  expect(await page.locator("main .empty:visible").count()).toBe(0);
  await shot(page, "first_long_1440");
  h.delay = () => 0;
  await expect(page.locator("main table tbody tr").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#net .net-long")).toHaveCount(0);
});
