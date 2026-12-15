// 기다림·실패·두 번 누름 공용 표시(docs/화면_기준.md 4-8, web/src/shared/ui/net.ts)의 가벼운 늘 시험 — 누름 점검 도구(npm run audit:click)의 작은 꼴.
// 대표 화면 다섯(내신 기출·모의고사 성적 추이·학생 목록·일일보고 월별·실전특강 평가 대시보드)에서 늦춤 한 번·실패 한 번, 쓰기 하나에서 두 번 누르기.
// 자료는 모두 가상(누름 점검과 같은 씨앗 click_audit_seed.ts). 작업공간·센터는 DB 에서 받은 id 로만 쓴다(이름을 코드에 적지 않음).
import { expect, test, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";
import { type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { shooter } from "./daily_kit";

test.describe.configure({ mode: "serial" });
const shot = shooter("net_state");
let N: J = {};

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  N = await seedNormal(request, owner, me);
});

/** 서버 동작별 손: 늦춤(ms)·한 번 실패(500)·부른 횟수 */
interface Hand { delay: Record<string, number>; failOnce: Set<string>; count: Record<string, number>; last: Record<string, string>; instant: boolean }
async function hands(page: Page): Promise<Hand> {
  const h: Hand = { delay: {}, failOnce: new Set(), count: {}, last: {}, instant: false };
  await page.route(API, async (r: Route) => {
    let a = "";
    try { a = String((JSON.parse(r.request().postData() ?? "{}") as J).action ?? ""); } catch { /* 글이 아님 */ }
    h.count[a] = (h.count[a] ?? 0) + 1;
    if (h.failOnce.delete(a)) { await r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류(시험)" }) }); return; }
    // 바로 답하기: 앞서 받은 같은 동작의 응답을 곧바로(서버 속도와 상관없이 '0.2초 안'을 만든다)
    if (h.instant && h.last[a]) { await r.fulfill({ status: 200, contentType: "application/json", body: h.last[a] }); return; }
    const ms = h.delay[a];
    if (ms) await new Promise((ok) => setTimeout(ok, ms));
    try { const res = await r.fetch(); const body = await res.text(); h.last[a] = body; await r.fulfill({ response: res, body }); } catch { /* 화면이 이미 떠남 */ }
  });
  return h;
}
async function open(page: Page): Promise<Hand> {
  await prepare(page);
  const h = await hands(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  return h;
}
const go = (page: Page, hash: string) => page.evaluate((x) => { location.hash = x; }, hash);
/** 본문(main)에 보이는 빈 상태 글 — 불러오는 동안에는 없어야 한다 */
const emptyShown = (page: Page) => page.locator("main .empty:visible").count();

const SCREENS = () => [
  { key: "naesin_qlist", hash: `#/${N.wsA}/naesin/qlist`, action: "anaList" },
  { key: "mock_trend", hash: `#/${N.wsA}/mock/${N.mock}/trend`, action: "mockTrend" },
  { key: "students", hash: `#/${N.wsA}/students`, action: "studentList" },
  { key: "daily_month", hash: `#/${N.wsB}/daily/month`, action: "dailyMonth" },
  { key: "class_dash", hash: `#/${N.wsA}/class/${N.term}/dash`, action: "evalClass" },
];

test("누른 뒤 200ms 안 변화 · 0.2초 넘으면 불러오는 띠 · 불러오는 동안 빈 상태 글 없음 · 오면 띠가 사라짐", async ({ page }) => {
  const h = await open(page);
  await go(page, `#/${N.wsA}/home`);
  await expect(page.locator("main .head")).toBeVisible();
  h.delay.studentList = 2500;
  const link = page.locator("header nav a").filter({ hasText: /^학생$/ });
  await link.click();
  // 누른 링크가 바로 바쁜 모양(또는 띠) — 0.2초 안 변화
  await expect(page.locator("[aria-busy=true], #net .net-bar").first()).toBeAttached({ timeout: 200 });
  await expect(page.locator("#net .net-bar")).toBeVisible({ timeout: 1000 });
  await expect(page.locator("main.main")).toHaveAttribute("aria-busy", "true");
  expect(await emptyShown(page)).toBe(0);
  await expect(page.locator("#net .net-bar")).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator("main.main")).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator("main table tbody tr").first()).toBeVisible();
});

test("빨리 오면(0.2초 안) 띠가 번쩍이지 않음", async ({ page }) => {
  const h = await open(page);
  await go(page, `#/${N.wsA}/students`);
  await expect(page.locator("main table tbody tr").first()).toBeVisible();
  await page.reload();
  await expect(page.locator("main .head")).toBeVisible();
  await go(page, `#/${N.wsA}/home`);
  await expect(page.locator("main .head")).toBeVisible();
  h.instant = true;
  await page.evaluate(() => {
    const w = window as unknown as { __bar: number };
    w.__bar = 0;
    new MutationObserver(() => { if (document.querySelector("#net .net-bar")) w.__bar++; }).observe(document.body, { childList: true, subtree: true });
  });
  await page.locator("header nav a").filter({ hasText: /^학생$/ }).click();
  await expect(page.locator("main table tbody tr").first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __bar: number }).__bar)).toBe(0);
});

for (const w of [1440, 390]) {
  test(`대표 화면 다섯: 늦은 응답 중·실패 때 사진(${w}) · 실패 띠 [다시 시도]가 실제로 다시 부름`, async ({ page }) => {
    test.setTimeout(180_000);
    const h = await open(page);
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
    for (const s of SCREENS()) {
      // 늦은 응답: 처음 여는 화면(새로 불러옴)
      await go(page, `#/${N.wsA}/home`);
      await page.reload();
      await expect(page.locator("main .head")).toBeVisible();
      h.delay[s.action] = 3000;
      await go(page, s.hash);
      await expect(page.locator("#net .net-bar")).toBeVisible({ timeout: 2000 });
      expect(await emptyShown(page), `${s.key}: 불러오는 동안 빈 상태 글`).toBe(0);
      await shot(page, `${s.key}_slow_${w}`);
      await expect(page.locator("#net .net-bar")).toHaveCount(0, { timeout: 15_000 });
      delete h.delay[s.action];
      // 실패: 그 화면을 새로 열 때 한 번 500 → 그 자리에 까닭 + [다시 시도] → 누르면 다시 부르고 안내가 사라짐
      h.failOnce.add(s.action);
      await page.reload();
      const alert = page.locator("[role=alert]").filter({ hasText: "가상 서버 오류" }).first();
      await expect(alert, `${s.key}: 실패 안내`).toBeVisible({ timeout: 10_000 });
      await expect(page.locator("main .loading:visible"), `${s.key}: 실패한 뒤 끝없는 불러오는 중`).toHaveCount(0);
      await shot(page, `${s.key}_fail_${w}`);
      const before = h.count[s.action] ?? 0;
      await alert.getByRole("button", { name: "다시 시도" }).click();
      await expect.poll(() => h.count[s.action] ?? 0, { message: `${s.key}: [다시 시도]가 다시 부름` }).toBeGreaterThan(before);
      await expect(page.locator("[role=alert]").filter({ hasText: "가상 서버 오류" })).toHaveCount(0, { timeout: 10_000 });
    }
  });
}

test("응답 전에 [저장]을 두 번 눌러도 쓰기는 한 번 · 그동안 단추는 바쁜 모양", async ({ page }) => {
  const h = await open(page);
  await go(page, `#/${N.wsA}/class/${N.term}/rules`);
  const save = page.locator("main").getByRole("button", { name: "저장", exact: true }).first();
  await expect(save).toBeVisible();
  h.delay.rulesSave = 1500;
  await save.click();
  await expect(save).toHaveAttribute("aria-busy", "true");
  await save.click({ force: true });
  await expect(save).not.toHaveAttribute("aria-busy", "true", { timeout: 10_000 });
  expect(h.count.rulesSave ?? 0).toBe(1);
});

test("같은 읽기가 겹치면 서버에는 한 번", async ({ page }) => {
  const h = await open(page);
  await go(page, `#/${N.wsA}/home`);
  await expect(page.locator("main .head")).toBeVisible();
  h.delay.studentList = 1500;
  const before = h.count.studentList ?? 0;
  // 화면 코드가 같은 요청을 두 번 부른 것과 같다: 공용 api() 를 거치는 요청 두 개를 거의 동시에
  await go(page, `#/${N.wsA}/students`);
  await go(page, `#/${N.wsA}/home`);
  await go(page, `#/${N.wsA}/students`);
  await expect(page.locator("main table tbody tr").first()).toBeVisible({ timeout: 10_000 });
  expect((h.count.studentList ?? 0) - before).toBe(1);
});
