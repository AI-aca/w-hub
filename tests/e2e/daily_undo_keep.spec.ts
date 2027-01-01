// 작업공간 B 일일보고 › 등록 대기의 [되돌리기](틀246): 못 했으면 단추가 남아 다시 누를 수 있고, 답만 잃었으면 된 것으로 알리고,
//   새로 고친 뒤에도 '오지 않음으로 둔 학생' 목록에서 되돌린다. [등록으로 바꾸기] 뒤의 [되돌리기]도 같다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page, type Route } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "yonsei", ED = "duk-ed@test.kr", S: J = {}, LOAD = { timeout: 30_000 };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = shooter("daily_undo_keep");
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, "owner@test.kr", "가상원장");
  await token(rq, ED, "가상입력");
  await apiCall(rq, "userSave", { email: ED, name: "가상입력", status: "approved", memberships: [{ workspace_id: WS, area: "daily", role: "editor", center_ids: null }] }, S.owner, WS);
  await apiCall(rq, "dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, S.owner, WS);
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`));

const url = (d: string) => `/#/${WS}/daily/day?d=${d}`;
const pre = async (day: string, name: string) => (await call("dailyEntrySave", { day, values: { type: "pre", course: "regular", student_name: name, amount: null } })).row as J;
const waiting = async (day: string): Promise<string[]> => (await call("dailyDay", { day })).pending.rows.map((x: J) => x.student_name);
const undo = (p: Page) => p.locator(".daily-undo").getByRole("button", { name: "되돌리기" });
const out = (p: Page, name: string) => p.getByRole("button", { name: `${name} 오지 않음` });
const close = async (p: Page, name: string) => { await out(p, name).click(); await p.getByRole("dialog", { name: "오지 않음" }).getByRole("button", { name: "오지 않음", exact: true }).click(); await expect(undo(p)).toBeEnabled(LOAD); };
/** 그 동작을 끊음: before = 서버에 닿지 못함 · after = 서버에는 들어갔는데 답만 잃음. also = 그때 함께 끊기는 읽기 · once = 첫 번만 */
async function cut(p: Page, action: string, how: "before" | "after", also = "", once = false) {
  const hit: string[] = [];
  const h = async (r: Route) => {
    const a = (r.request().postDataJSON?.() as J | null)?.action as string | undefined;
    if (once && hit.length || a !== action && !(also && a === also && hit.length)) return r.fallback();
    if (a === action) { hit.push(a); if (how === "after") await r.fetch(); }
    await r.abort("internetdisconnected");
  };
  await p.route(`${API}**`, h);
  return { hit, off: () => p.unroute(`${API}**`, h) };
}
/** 화면에 뜬 알림 글을 모은다 */
const listen = (p: Page) => p.evaluate(() => { const w = window as unknown as { __t: string[] }; w.__t = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { const t = (n.textContent ?? "").trim(); if (t && t.length < 200) w.__t.push(t); } }).observe(document.body, { childList: true, subtree: true }); });
const okToast = (p: Page) => p.locator("#toasts .toast.ok:not(.out)").last(), unsure = (p: Page) => p.locator("#net .net-band");
/** 앞 일의 알림을 접는다(같은 글의 알림은 새로 쌓이지 않고 합쳐지므로) */
const hush = async (p: Page) => { await p.locator("#toasts .toast.ok").evaluateAll((l) => l.forEach((x) => (x as HTMLElement).click())); await expect(p.locator("#toasts .toast.ok")).toHaveCount(0); };
const heard = async (p: Page) => (await p.evaluate(() => (window as unknown as { __t: string[] }).__t)).join(" | ");

test("[오지 않음] 되돌리기를 보내지 못하면 단추가 남고, 연결된 뒤 다시 누르면 됨", async ({ page }) => {
  const D = "2026-03-10", N = "가상되돌하나"; await pre(D, N);
  await openAs(page, ED, url(D), 45_000); await close(page, N);
  const c = await cut(page, "dailyPreReopen", "before");
  await undo(page).click(); await expect.poll(() => c.hit.length).toBe(1);
  await expect(undo(page), "못 했으면 단추가 남음").toBeEnabled(LOAD); expect(await waiting(D)).not.toContain(N);
  await shot(page, "01_못한뒤"); await c.off();
  await undo(page).click(); await expect(out(page, N)).toBeVisible(LOAD); await expect(undo(page)).toHaveCount(0); expect(await waiting(D)).toContain(N);
});

test("[오지 않음] 되돌리기의 답만 잃음(서버에는 됨): 다시 받은 대기 목록에 있으면 된 것으로 알림 · 목록도 못 받았으면 다시 눌러도 틀림으로 알리지 않음", async ({ page }) => {
  const D = "2026-03-11", A = "가상되돌둘", B = "가상되돌셋"; await pre(D, A); await pre(D, B);
  await openAs(page, ED, url(D), 45_000); await listen(page);
  await close(page, A); let c = await cut(page, "dailyPreReopen", "after", "", true);
  await undo(page).click(); await expect(out(page, A)).toBeVisible(LOAD); await expect(undo(page)).toHaveCount(0);
  await expect(okToast(page)).toContainText("되돌렸습니다"); await expect(page.locator(".hsave .savest, .head .savest").first(), "된 일을 '저장 안 됨'으로 남기지 않음").not.toContainText("안 됨");
  await page.waitForTimeout(500); await expect(unsure(page), "이미 된 것을 알았으면 '저장됐는지 알 수 없습니다'가 남지 않음").toHaveCount(0); await c.off();
  await shot(page, "02_답만_잃은뒤"); await hush(page); await close(page, B); c = await cut(page, "dailyPreReopen", "after", "dailyDay");
  await undo(page).click(); await expect.poll(() => c.hit.length).toBe(1); await expect(undo(page)).toBeEnabled(LOAD); await c.off(); expect(await waiting(D)).toContain(B);
  await undo(page).click(); await expect(out(page, B)).toBeVisible(LOAD); await expect(undo(page)).toHaveCount(0);
  await expect(okToast(page)).toContainText("되돌렸습니다"); await expect(unsure(page), "된 것을 알았으면 붉은 줄도 걷힘").toHaveCount(0); expect(await heard(page)).not.toContain("다른 분");
  expect((await call("dailyDay", { day: D })).rows.map((x: J) => [x.student_name, x.pre_closed])).toEqual([[A, false], [B, false]]);
});

test("새로 고친 뒤 · 다른 날에서도 '오지 않음으로 둔 학생' 목록에서 되돌림 · 열람 권한에는 없음", async ({ page, request, browser }) => {
  const D = "2026-03-12", A = "가상되돌넷", B = "가상되돌다섯"; await pre(D, A); await pre(D, B);
  await openAs(page, ED, url(D), 45_000); await close(page, A); await close(page, B);
  await page.goto(url("2026-03-13")); await page.reload();
  const box = page.getByTestId("daily-pre-closed"), fold = box.getByRole("button", { name: "펼치기" });
  await expect(box).toContainText("오지 않음으로 둔 학생", LOAD); await expect(undo(page)).toHaveCount(0);
  await fold.click(); const t = page.getByRole("table", { name: "오지 않음으로 둔 학생" });
  await expect(t.locator("tbody tr td:nth-child(1)"), "나중에 둔 학생이 먼저").toHaveText([B, A]);
  for (const [w, h] of [[1280, 800], [1707, 897]] as const) { // 목록까지 보이게 내린 뒤 찍음
    await page.setViewportSize({ width: w, height: h }); await box.evaluate((el) => el.scrollIntoView({ block: "center" })); await prPhoto(page, 246, `daily-pre-closed-${w}`, w);
  }
  const c = await cut(page, "dailyPreReopen", "before"); const one = page.getByRole("button", { name: `${A} 되돌리기` });
  await one.click(); await expect.poll(() => c.hit.length).toBe(1); await expect(one, "못 했으면 그 줄이 남음").toBeEnabled(LOAD); await c.off();
  await one.click(); await expect(out(page, A)).toBeVisible(LOAD); await expect(t.locator("tbody tr")).toHaveCount(1); expect(await waiting(D)).toContain(A);
  const V = "duk-vw@test.kr"; await token(request, V, "가상열람");
  await call("userSave", { email: V, name: "가상열람", status: "approved", memberships: [{ workspace_id: WS, area: "daily", role: "viewer", center_ids: null }] });
  const ctx = await browser.newContext(), v = await ctx.newPage(); await openAs(v, V, url(D), 45_000); await expect(v.getByText("아직 등록하지 않은 가등록 학생")).toBeVisible(LOAD); await expect(v.getByTestId("daily-pre-closed")).toHaveCount(0); await ctx.close();
});

test("[오지 않음] 뒤 다른 분이 그 줄의 기록을 고침: 되돌리기가 막히면 알리고 단추가 남음 · 다시 누르면 되고 다른 분이 쓴 기록도 남음", async ({ page }) => {
  const D = "2026-03-15", N = "가상되돌일곱", memo = "가상 다른 분이 씀"; const p = await pre(D, N);
  const row = async () => (await call("dailyDay", { day: D })).rows.find((x: J) => x.id === p.id) as J;
  await openAs(page, ED, url(D), 45_000); await listen(page); await close(page, N);
  const now = await row(); await call("dailyEntrySave", { id: p.id, ver: now.ver, values: { memo } });
  await undo(page).click(); await expect.poll(() => heard(page), LOAD).toContain("다른 분");
  await expect(undo(page), "막혔으면 단추가 남음").toBeEnabled(LOAD); expect(await waiting(D)).not.toContain(N); await shot(page, "03_다른분이_고쳐_막힘");
  await undo(page).click(); await expect(out(page, N)).toBeVisible(LOAD); await expect(undo(page)).toHaveCount(0);
  await expect(okToast(page)).toContainText("되돌렸습니다"); expect(await waiting(D)).toContain(N);
  expect(await row()).toMatchObject({ memo, pre_closed: false }); await shot(page, "04_다시_눌러_되돌림");
});

test("[오지 않음]을 누른 답만 잃음(서버에는 됨): 등록 대기에서 빠지고, '오지 않음으로 둔 학생' 목록에서 바로 되돌림", async ({ page }) => {
  const D = "2026-03-16", N = "가상되돌여덟"; await pre(D, N);
  await openAs(page, ED, url(D), 45_000); const c = await cut(page, "dailyPreClose", "after", "", true);
  await out(page, N).click(); await page.getByRole("dialog", { name: "오지 않음" }).getByRole("button", { name: "오지 않음", exact: true }).click();
  await expect.poll(() => c.hit.length).toBe(1); await expect(out(page, N), "새로 고치지 않아도 대기에서 빠짐").toHaveCount(0, LOAD); await c.off(); expect(await waiting(D)).not.toContain(N);
  const box = page.getByTestId("daily-pre-closed"); await expect(box).toBeVisible(LOAD); await box.getByRole("button", { name: "펼치기" }).click();
  const one = page.getByRole("button", { name: `${N} 되돌리기` }); await expect(one).toBeEnabled(LOAD); await one.scrollIntoViewIfNeeded(); await shot(page, "05_오지않음_답만_잃은뒤");
  await one.click(); await expect(out(page, N)).toBeVisible(LOAD); expect(await waiting(D)).toContain(N);
});

test("[등록으로 바꾸기] 되돌리기도 같음: 못 보내면 단추가 남음 · 답만 잃고 다시 눌러도 틀림으로 알리지 않음", async ({ page }) => {
  const D = "2026-03-14", N = "가상되돌여섯"; await pre(D, N);
  const go = page.getByRole("button", { name: `${N} 등록으로 바꾸기` }), made = async () => (await call("dailyDay", { day: D })).rows.filter((x: J) => x.type === "new").length;
  await openAs(page, ED, url(D), 45_000); await listen(page); await go.click(); await expect(undo(page)).toBeEnabled(LOAD);
  let c = await cut(page, "dailyEntryDelete", "before"); await undo(page).click(); await expect.poll(() => c.hit.length).toBe(1);
  await expect(undo(page)).toBeEnabled(LOAD); expect(await made()).toBe(1); await c.off();
  c = await cut(page, "dailyEntryDelete", "after", "dailyDay"); await undo(page).click(); await expect.poll(() => c.hit.length).toBe(1); await expect(undo(page)).toBeEnabled(LOAD); await c.off(); expect(await made()).toBe(0);
  await undo(page).click(); await expect(go).toBeVisible(LOAD); await expect(undo(page)).toHaveCount(0);
  await expect(okToast(page)).toContainText("되돌렸습니다"); await expect(unsure(page)).toHaveCount(0); expect(await heard(page)).not.toContain("다른 분"); expect(await waiting(D)).toContain(N);
});
