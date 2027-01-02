// [저장]의 답을 기다리다 [그래도 옮기기]로 떠난 뒤 저장이 막혔을 때(할 일 142번): 평가·경보 기준 · AI 기능별 모델. 자료는 모두 지어낸 가상 자료.
//   ① 평가·경보 기준: 그사이 다른 분이 바꿨으면 묻지 않고 알린다. 전에는 버리고 남은 옛 기준이 '고친 것'으로 남아, 돌아와 [저장]을 누르면 다른 분의 기준이 옛것으로 되돌아갔다.
//   ② AI 모델: 없는 모델 이름이면 묻지 않고 알린다. 전에는 [그대로 저장]을 눌러도 보낼 것이 비어 아무 일이 없었다.
import { expect as base, type Page, test } from "@playwright/test";
import { type Base, type Call, caller, day, OWNER, seedCourse, WS } from "./class_walk_kit";
import { openAs, shooter } from "./daily_kit";
import { sql } from "./click_audit_seed";
import { resetDb } from "./fixtures";
import { moveAsk } from "./leave_kit";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), shot = shooter("left_conflict", false);
let call: Call, S: Base;
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); await resetDb(); call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 기준과정", term: [day(-30), day(30)], classes: ["가상가반"], subjects: [["가상기하", "수학"]], students: [["가상가하나", "가상가반"]] });
  sql(`insert into core.settings (key, value) values ('gemini_key', '"secret-fake-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
});

/** action 을 서버에 닿기 전에 붙잡아 둠 */
async function hold(p: Page, action: string): Promise<{ sent: () => boolean; free: () => void }> {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => { if ((r.request().postDataJSON() as { action?: string } | null)?.action !== action || n) return r.fallback(); n++; await gate; await r.continue(); });
  return { sent: () => n > 0, free: () => free() };
}
const both = async (p: Page, n: string) => { await shot(p, `${n}_1707`); await p.setViewportSize({ width: 1280, height: 720 }); await shot(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), toasts = (p: Page) => p.locator("#toasts");
/** 답을 기다리지 않고 홈으로 */
const force = async (p: Page) => { await go(p, `#/${WS}/home`); await moveAsk(p).getByRole("button", { name: "그래도 옮기기" }).click({ timeout: 25_000 }); await expect(p.locator("main h1").first()).not.toHaveText("실전특강 설정"); await expect(p.locator("dialog[open]")).toHaveCount(0); };

const rulesAt = () => `#/${WS}/class/${S.term}/rules`, abs = (p: Page) => p.getByLabel("결석 1번마다 뺌"), now = async () => (await call("rulesGet", { course_id: S.course })).rules, ASK = "다른 분이 먼저 바꿨습니다";
/** 결석 점수를 v 로 고쳐 저장을 보내고 떠난 사이 다른 분이 other 로 바꿈 */
async function leftWhileSaving(p: Page, v: string, other: number) {
  await openAs(p, OWNER, `/${rulesAt()}`, 45_000); await expect(abs(p)).toBeVisible(); await abs(p).fill(v);
  const h = await hold(p, "rulesSave"); await p.getByRole("button", { name: "저장", exact: true }).first().click(); await expect.poll(h.sent).toBe(true); await force(p);
  const r = await now(); await call("rulesSave", { course_id: S.course, ...r, points: { ...r.points, abs: other }, from: r });
  return h;
}

test("평가·경보 기준: 떠난 뒤 다른 분이 먼저 바꾼 것으로 끝나면 묻지 않고 알림 · 돌아오면 다른 분의 기준이고 '고친 것'이 없음", async ({ page: p }) => {
  const h = await leftWhileSaving(p, "9", 4); h.free();
  const ask = p.getByRole("dialog", { name: ASK }); await expect(ask.or(toasts(p).locator(".toast.bad")).first()).toBeVisible();
  // 전에는 다른 화면 위에서 물었다. [취소]를 누른 것과 같게 하고 아래를 본다
  const asked = await ask.isVisible(); if (asked) await ask.getByRole("button", { name: "취소" }).click(); else await both(p, "1_기준_알림");
  await go(p, rulesAt()); await expect(abs(p), "돌아오면 다른 분이 바꾼 값").toHaveValue("4"); await expect(p.getByRole("button", { name: "고친 것 버리기" }), "고친 것이 없음").toBeDisabled(); expect((await now()).points.abs).toBe(4);
  expect(asked, "떠난 뒤에는 묻지 않음").toBe(false); await expect(toasts(p)).toContainText("다른 분이 먼저 바꿔 평가·경보 기준이 저장되지 않았습니다. 고친 것은 남아 있지 않으니 다시 고쳐 주세요.");
});

test("평가·경보 기준: 떠났다가 돌아와 다시 고치던 중이면 지금처럼 묻고, [취소]면 고치던 값이 남음", async ({ page: p }) => {
  const h = await leftWhileSaving(p, "7", 6); await go(p, rulesAt()); await expect(abs(p)).toBeVisible(); await abs(p).fill("8"); h.free();
  const ask = p.getByRole("dialog", { name: ASK }); await expect(ask).toBeVisible(); await ask.getByRole("button", { name: "취소" }).click(); await expect(abs(p)).toHaveValue("8"); expect((await now()).points.abs).toBe(6);
});

test("평가·경보 기준: 막힌 뒤 새 기준을 받는 사이 [버리고 옮기기]로 떠나도 묻지 않고 알림 · 돌아오면 다른 분의 기준이고 '고친 것'이 없음 · 위 붉은 띠는 겹치지 않음", async ({ page: p }) => {
  await openAs(p, OWNER, `/${rulesAt()}`, 45_000); await expect(abs(p)).toBeVisible(); await abs(p).fill("9"); const r = await now(); await call("rulesSave", { course_id: S.course, ...r, points: { ...r.points, abs: 1 }, from: r });
  const h = await hold(p, "rulesGet"), band = p.locator("#net .net-band"); await p.getByRole("button", { name: "저장", exact: true }).first().click(); await expect.poll(h.sent).toBe(true); await p.waitForTimeout(900); await expect.soft(band, "새 기준을 받는 동안").toHaveCount(0, { timeout: 1000 });
  await go(p, `#/${WS}/home`); await moveAsk(p).getByRole("button", { name: "버리고 옮기기" }).click(); await expect(p.locator("main h1").first()).not.toHaveText("실전특강 설정"); await expect(p.locator("dialog[open]")).toHaveCount(0); h.free();
  const ask = p.getByRole("dialog", { name: ASK }), told = toasts(p).locator(".toast.bad", { hasText: "다른 분이 먼저 바꿔 평가·경보 기준이 저장되지 않았습니다" }); await expect(ask.or(told).first()).toBeVisible();
  const asked = await ask.isVisible(); if (asked) await ask.getByRole("button", { name: "취소" }).click(); else await both(p, "1_기준_받는중_떠남");
  await go(p, rulesAt()); await expect(abs(p), "돌아오면 다른 분이 바꾼 값").toHaveValue("1"); await expect(p.getByRole("button", { name: "고친 것 버리기" }), "고친 것이 없음").toBeDisabled(); expect((await now()).points.abs).toBe(1);
  expect(asked, "떠난 뒤에는 묻지 않음").toBe(false); await expect(band).toHaveCount(0);
});

test("평가·경보 기준(과정 공통): 저장되지 않았다는 알림은 학기 기준을 저장한 것으로는 남고, 같은 기준을 다시 저장하면 걷힘", async ({ page: p }) => {
  const h = await leftWhileSaving(p, "9", 3), bad = toasts(p).locator(".toast.bad:not(.out)", { hasText: "평가·경보 기준이 저장되지 않았습니다" }), at = p.getByLabel("기준을 쓸 곳"), save = async (v: string) => { await abs(p).fill(v); const ok = p.waitForResponse((r) => (r.request().postData() ?? "").includes('"action":"rulesSave"')); await p.getByRole("button", { name: "저장", exact: true }).first().click(); expect((await ok).status()).toBe(200); await p.waitForTimeout(800); };
  h.free(); await expect(bad).toHaveCount(1); await go(p, rulesAt()); await expect(abs(p)).toHaveValue("3"); await expect(at).toHaveValue("0");
  await at.selectOption(String(S.term)); await expect(at).toHaveValue(String(S.term)); await expect(abs(p)).toHaveValue("3"); await save("7"); await expect(bad, "학기 기준의 저장으로는 걷히지 않음").toHaveCount(1);
  await at.selectOption("0"); await expect(abs(p)).toHaveValue("3"); await save("2"); await expect(bad, "같은 기준을 다시 저장하면 걷힘").toHaveCount(0); expect((await now()).points.abs).toBe(2);
});

const cell = (p: Page) => p.getByRole("textbox", { name: /면접 예상질문 모델 차례/ }), card = (p: Page) => p.locator('[aria-label="AI 기능별 모델"]').first();
async function leftModels(p: Page, v: string) {
  await openAs(p, OWNER, `/#/${WS}/admin/settings`, 45_000); await expect(cell(p)).toBeVisible(); const was = await cell(p).inputValue(); await cell(p).fill(v);
  const h = await hold(p, "aiModelsSave"); await card(p).getByRole("button", { name: "저장", exact: true }).click(); await expect.poll(h.sent).toBe(true); await force(p);
  return { ...h, was };
}
test("AI 모델: 떠난 뒤 없는 이름으로 막히면 묻지 않고 그 이름을 알림 · 돌아오면 저장된 값", async ({ page: p }) => {
  const h = await leftModels(p, "no-such-model"); h.free();
  await expect(toasts(p), "저장되지 않았다는 것과 이름").toContainText(/AI 모델이 저장되지 않았습니다\. .*no-such-model/); await expect(p.locator("dialog[open]")).toHaveCount(0); await both(p, "2_모델_알림");
  await expect(toasts(p).locator(".toast.bad")).toHaveCount(1);
  await go(p, `#/${WS}/admin/settings`); await expect(cell(p)).toHaveValue(h.was);
});

test("AI 모델: 떠난 뒤 다른 창이 먼저 바꾼 것으로 끝나면 고친 값이 남았다고 하지 않음", async ({ page: p }) => {
  const h = await leftModels(p, "fake-fast"), f = ((await call("aiModels")).features as { id: string; name: string; models: string[]; no_temp: boolean }[]).find((x) => x.name === "면접 예상질문")!;
  await call("aiModelsSave", { anyway: true, items: [{ id: f.id, models: ["fake-lite"], no_temp: f.no_temp, from: { models: f.models, no_temp: f.no_temp } }] }); h.free();
  await expect(toasts(p)).toContainText("AI 모델이 저장되지 않았습니다. 고친 것은 남아 있지 않으니 다시 고쳐 주세요."); await expect(toasts(p)).not.toContainText("그대로 두었습니다");
  await go(p, `#/${WS}/admin/settings`); await expect(cell(p)).toHaveValue("fake-lite");
});
