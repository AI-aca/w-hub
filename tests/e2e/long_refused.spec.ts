// 8초 넘게 걸린 저장을 서버가 거절했을 때(할 일 152번): 거절은 분명한 답이므로 위 띠가 '저장됐는지 알 수 없습니다'라고 하지 않는다. 답이 500대거나 끊기면 전처럼 모른다고 알린다. 자료는 모두 지어낸 가상 자료.
import { expect as base, type Page, test } from "@playwright/test";
import { type Base, type Call, caller, day, OWNER, seedCourse, WS } from "./class_walk_kit";
import { openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), snap = shooter("long_refused", false), WHY = "가상으로 거절함", UNSURE = "저장됐는지 알 수 없습니다";
let call: Call, S: Base;
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); await resetDb(); call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 늦은과정", term: [day(-30), day(30)], classes: ["가상가반"], subjects: [["가상기하", "수학"]] });
});
/** 평가·경보 기준을 고쳐 저장을 보내고, 8초 안내가 뜬 뒤 how 로 답함 */
async function longSave(p: Page, how: { status: number } | "cut"): Promise<void> {
  let free = () => {}; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => { if ((r.request().postDataJSON() as { action?: string } | null)?.action !== "rulesSave") return r.fallback(); await gate;
    await (how === "cut" ? r.abort("internetdisconnected") : r.fulfill({ status: how.status, contentType: "application/json", body: JSON.stringify({ ok: false, error: WHY }) })); });
  await openAs(p, OWNER, `/#/${WS}/class/${S.term}/rules`, 45_000); await p.getByLabel("결석 1번마다 뺌").fill("9"); await p.getByRole("button", { name: "저장", exact: true }).first().click();
  await expect(p.locator("#net"), "8초 안내").toContainText("저장이 끝나는 대로 알립니다"); free(); await p.waitForTimeout(900); // 띠는 0.3초 뒤에 난다
}
const shot = async (p: Page, n: string) => { for (const w of [1280, 1707]) { await p.setViewportSize({ width: w, height: 897 }); await snap(p, `${n}_${w}`); } };
const net = (p: Page) => p.locator("#net"), toasts = (p: Page) => p.locator("#toasts");

for (const status of [400, 409]) test(`서버가 거절함(${status}): 까닭은 알림 하나로, '저장됐는지 알 수 없습니다' 띠는 없음`, async ({ page: p }) => {
  await longSave(p, { status }); await expect(toasts(p)).toContainText(WHY); await shot(p, `1_거절_${status}`);
  await expect(net(p)).not.toContainText(UNSURE, { timeout: 1000 }); await expect(net(p).locator(".net-band")).toHaveCount(0, { timeout: 1000 });
});
test("서버가 거절했는데 화면이 까닭을 알리지 않으면(떠난 화면 등): 띠가 모른다고 하지 않고 까닭을 말함", async ({ page: p }) => {
  // 화면의 알림을 그려지는 대로 지워 '화면이 알리지 않은 거절'을 만든다(띠는 그대로 동작)
  await p.addInitScript((why) => { new MutationObserver(() => { for (const el of document.querySelectorAll("#toasts > .toast")) if (el.textContent?.includes(why)) el.remove(); }).observe(document, { childList: true, subtree: true }); }, WHY);
  await longSave(p, { status: 400 }); await expect(net(p)).toContainText(`서버가 처리하지 못했습니다: ${WHY}`); await expect(net(p)).not.toContainText(UNSURE); await shot(p, "3_까닭_띠");
});
test("거절된 뒤 같은 저장을 다시 눌러 되면 붉은 알림이 걷힘", async ({ page: p }) => {
  await longSave(p, { status: 400 }); const bad = toasts(p).locator(".toast.bad:not(.out)"); await expect(bad).toHaveCount(1); await p.unrouteAll({ behavior: "ignoreErrors" });
  await p.getByRole("button", { name: "저장", exact: true }).first().click(); await expect(toasts(p)).toContainText("저장했습니다"); await expect(bad).toHaveCount(0); await expect(net(p).locator(".net-band")).toHaveCount(0);
});
for (const [name, how] of [["500대", { status: 503 }], ["끊김", "cut"]] as const) test(`답이 ${name}: 전처럼 저장됐는지 모른다고 알리고 [다시 불러오기]`, async ({ page: p }) => {
  await longSave(p, how); await expect(net(p)).toContainText(UNSURE); await expect(net(p).getByRole("button", { name: "다시 불러오기" })).toBeVisible(); await shot(p, `2_모름_${name}`);
});
