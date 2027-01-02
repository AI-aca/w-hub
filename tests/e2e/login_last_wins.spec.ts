// 로그인: 답이 늦은 사이 다른 계정으로 다시 누르면, 늦게 온 앞 계정의 답이 뒤 계정을 덮지 않는다(마지막에 누른 계정으로 들어가고, 새로 고쳐도 그 계정). 가상 로그인과 지어낸 계정만 쓴다.
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ timeout: 90_000 });
const ONE = "last-one@test.kr", TWO = "last-two@test.kr", WAIT = "last-wait@test.kr", NONE = "last-none@test.kr", STOP = "last-stop@test.kr";
const google = (page: Page) => page.getByRole("button", { name: "Google 계정으로 로그인" }), me = (page: Page) => page.getByRole("button", { name: "내 계정" });
const pick = async (page: Page, email: string, name: string) => { await page.evaluate(([e, n]) => { Object.assign(window, { __email: e, __name: n }); }, [email, name]); await google(page).click(); };
/** 이 동작의 첫 부름을 서버에 보내기 전에 붙잡는다(go 뒤에 간다) */
async function slow(page: Page, action: string): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== action || h.n) return r.fallback(); h.n++; await gate; return r.fallback(); });
  return h;
}
const held = (h: { n: number }) => expect.poll(() => h.n, "앞 계정의 부름을 붙잡음").toBe(1);
async function open(page: Page): Promise<void> { await prepare(page); await page.goto("/"); await expect(google(page)).toBeVisible({ timeout: 20_000 }); }
/** 뒤 계정으로 들어가 있고, 새로 고쳐도 그대로 */
async function second(page: Page): Promise<void> {
  await expect(me(page)).toContainText("가상둘째", { timeout: 15_000 }); await page.waitForTimeout(1200); await expect(me(page), "늦은 답이 온 뒤에도").toContainText("가상둘째");
  await page.reload(); await expect(me(page), "새로 고친 뒤에도").toContainText("가상둘째", { timeout: 15_000 });
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000); resetDb(); const owner = await token(request, "owner@test.kr", "원장");
  for (const [email, name] of [[ONE, "가상첫째"], [TWO, "가상둘째"]] as const) {
    await token(request, email, name);
    await apiCall(request, "userSave", { email, status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] }, owner, "weiz");
  }
  for (const [email, name, status] of [[NONE, "가상업무없음", "approved"], [STOP, "가상차단", "blocked"]] as const) { await token(request, email, name); await apiCall(request, "userSave", { email, status, memberships: [] }, owner, "weiz"); }
});

test("앞 계정의 로그인 답이 늦은 사이 다른 계정으로 로그인하면, 늦은 답이 와도 뒤 계정 그대로다", async ({ page }) => {
  await open(page); const h = await slow(page, "login"); await pick(page, ONE, "가상첫째"); await held(h);
  await pick(page, TWO, "가상둘째"); await expect(me(page)).toContainText("가상둘째", { timeout: 15_000 }); h.go(); await second(page);
});

test("앞 계정으로 화면을 여는 답이 늦은 사이 다른 계정으로 로그인해도, 뒤 계정으로 들어간다", async ({ page }) => {
  await open(page); const h = await slow(page, "me"); await pick(page, ONE, "가상첫째"); await held(h);
  await pick(page, TWO, "가상둘째"); await page.waitForTimeout(1000); h.go(); await second(page);
});

test("앞 계정으로 화면을 여는 사이 승인 대기 계정을 고르면 앞 계정으로 들어가지 않고, 다시 로그인하라고 알린다", async ({ page }) => {
  await open(page); const h = await slow(page, "me"); await pick(page, ONE, "가상첫째"); await held(h);
  await pick(page, WAIT, "가상대기"); await page.waitForTimeout(1000); h.go(); await page.waitForTimeout(1200);
  await expect(google(page)).toBeVisible({ timeout: 15_000 }); await expect(me(page)).toHaveCount(0); await expect(page.locator("#toasts")).toContainText("다시 로그인해 주세요");
  await page.reload(); await expect(google(page), "새로 고친 뒤에도 앞 계정으로 들어가지 않음").toBeVisible({ timeout: 15_000 });
  await pick(page, WAIT, "가상대기"); await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible({ timeout: 15_000 });
});

test("승인 대기 계정의 로그인 답이 늦은 사이 다른 계정으로 로그인하면, 늦은 답이 와도 들어간 화면이 대기 화면으로 바뀌지 않는다", async ({ page }) => {
  await open(page); const h = await slow(page, "login"); await pick(page, WAIT, "가상대기"); await held(h);
  await pick(page, TWO, "가상둘째"); await expect(me(page)).toContainText("가상둘째", { timeout: 15_000 }); h.go(); await second(page);
});

test("앞 계정의 로그인이 늦게 실패해도, 뒤 계정으로 들어간 화면에 오류 알림이 뜨지 않는다", async ({ page }) => {
  await open(page); let n = 0, free = () => {}; const gate = new Promise<void>((ok) => { free = ok; });
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "login" || n) return r.fallback();
    n++; await gate; return r.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, json: { ok: false, error: "가상 로그인 실패", code: "bad_request" } });
  });
  await pick(page, ONE, "가상첫째"); await expect.poll(() => n).toBe(1); await pick(page, TWO, "가상둘째"); await expect(me(page)).toContainText("가상둘째", { timeout: 15_000 });
  const late = page.waitForResponse((r) => r.status() === 400); free(); await late; await page.waitForTimeout(800); await expect(page.locator("#toasts")).not.toContainText("가상 로그인 실패"); await second(page);
});

/** 이 동작의 nth 번째 부름을 붙잡았다가 go 뒤에 실패로 답한다 */
async function failAt(page: Page, action: string, nth = 1): Promise<{ n: number; go: () => void }> {
  let free = () => {}, seen = 0;
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action || ++seen !== nth) return r.fallback();
    h.n++; await gate; return r.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, json: { ok: false, error: "가상 로그인 실패", code: "bad_request" } });
  });
  return h;
}
/** 로그인 화면에 남아 있고, 새로 고쳐도 앞 계정으로 열리지 않음 */
async function stays(page: Page): Promise<void> {
  await expect(google(page)).toBeVisible({ timeout: 15_000 }); await page.waitForTimeout(1200); await expect(me(page), "앞 계정으로 들어가지 않음").toHaveCount(0); await expect(google(page)).toBeVisible();
  await reloaded(page);
}
async function reloaded(page: Page): Promise<void> {
  await page.reload(); await expect(google(page), "새로 고친 뒤에도 로그인 화면").toBeVisible({ timeout: 15_000 }); await expect(me(page)).toHaveCount(0);
}

test("앞 계정으로 화면을 여는 사이 누른 뒤 계정의 로그인이 실패하면, 앞 계정으로 들어가지 않고 로그인 화면에 남는다", async ({ page }) => {
  await open(page); const h = await slow(page, "me"), f = await failAt(page, "login", 2); await pick(page, ONE, "가상첫째"); await held(h);
  await pick(page, TWO, "가상둘째"); await held(f); f.go(); await expect(page.locator("#toasts")).toContainText("가상 로그인 실패"); h.go(); await stays(page);
  await pick(page, TWO, "가상둘째"); await expect(me(page), "다시 누르면 들어감").toContainText("가상둘째", { timeout: 15_000 });
});

test("앞 계정으로 화면이 열린 바로 뒤에 뒤 계정의 로그인이 실패해도, 로그인 화면으로 돌아와 까닭을 알린다", async ({ page }) => {
  await open(page); const h = await slow(page, "me"), f = await failAt(page, "login", 2); await pick(page, ONE, "가상첫째"); await held(h);
  await pick(page, TWO, "가상둘째"); await held(f); h.go(); await expect(me(page)).toContainText("가상첫째", { timeout: 15_000 });
  f.go(); await expect(google(page)).toBeVisible({ timeout: 15_000 }); await expect(page.locator("#toasts")).toContainText("가상 로그인 실패"); await stays(page);
});

for (const [who, name, head] of [[WAIT, "가상대기", "승인 대기 중"], [STOP, "가상차단", "사용할 수 없는 계정"]] as const) {
  test(`앞 계정이 맡은 업무 없음으로 끝난 뒤 '${head}' 계정의 답이 오면, 새로 고쳐도 앞 계정으로 열리지 않는다`, async ({ page }) => {
    await open(page); const m = await slow(page, "me"); await pick(page, NONE, "가상업무없음"); await held(m);
    const h = await slow(page, "login"); await pick(page, who, name); await held(h); m.go();
    await expect(page.getByRole("heading", { name: "아직 맡은 업무가 없습니다" })).toBeVisible({ timeout: 15_000 }); h.go();
    await expect(page.getByRole("heading", { name: head })).toBeVisible({ timeout: 15_000 }); await expect(page.locator(".gatebox")).toContainText(who); await reloaded(page);
  });
}

test("앞 계정으로 화면을 열지 못한 뒤 승인 대기 계정을 고르면, 새로 고쳐도 앞 계정으로 열리지 않는다", async ({ page }) => {
  await open(page); const f = await failAt(page, "me"); await pick(page, ONE, "가상첫째"); await held(f); f.go(); await expect(page.locator("#toasts")).toContainText("가상 로그인 실패");
  await pick(page, WAIT, "가상대기"); await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible({ timeout: 15_000 }); await reloaded(page);
});

test("다른 창에서 로그인해 둔 계정은, 이 창에서 승인 대기 계정을 골라도 그대로다", async ({ page, context }) => {
  await open(page); const other = await context.newPage(); await open(other); await pick(other, TWO, "가상둘째"); await expect(me(other)).toContainText("가상둘째", { timeout: 15_000 });
  await pick(page, WAIT, "가상대기"); await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible({ timeout: 15_000 });
  await other.reload(); await expect(me(other)).toContainText("가상둘째", { timeout: 15_000 });
});
