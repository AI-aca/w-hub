// 일일보고: 누르고 기다리는 사이 다른 날 · 다른 화면으로 옮기면 하지 않는 일들이, 하지 않았다고 알리는지(할 일 174번). 자료는 모두 지어낸 가상 자료.
//   주별 · 월별 보고의 [엑셀로 내보내기] · [보기·인쇄] · [이미지로 저장]("저장한 뒤 … 합니다"라고 알려 놓고 말없이 그만둠)과 월별의 [이 달 마감](앞 달 마감 여부를 받는 사이 다른 달을 고름)
import { execFileSync } from "node:child_process";
import { type Download, expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers, listen } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const WS = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("daily_move_said");
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`], { stdio: "inherit" });
  const rq = await playwright.request.newContext(); S.owner = await token(rq, OWNER, "가상원장"); call = (a, b = {}) => apiCall(rq, a, b, S.owner, WS);
  await call("dailyBaselineSave", { day: "2026-02-10", regular: 100, special: 10, separate: 5, memo: "가상 시작" });
});
const both = async (p: Page, name: string) => { await shot(p, name); await p.setViewportSize({ width: 1280, height: 800 }); await shot(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
const title = { day: "일별 보고", week: "주별 보고", month: "월별 보고" } as const;
const hash = async (p: Page, s: keyof typeof title, d: string) => { await p.evaluate((h) => { location.hash = h; }, `#/${WS}/daily/${s}?d=${d}`); await expect(p.getByRole("heading", { name: title[s] })).toBeVisible(LOAD); await expect(p.locator("main .loading")).toHaveCount(0, LOAD); };
const head = (p: Page, name: string) => p.locator(".head").getByRole("button", { name, exact: true }), said = (p: Page) => p.locator("#toasts");
const files = (p: Page): Download[] => { const a: Download[] = []; p.on("download", (d) => a.push(d)); return a; };
const step = (p: Page, name: string) => p.locator("main").getByRole("button", { name }).first().click();
/** 나간 파일 · 열린 종이 · 창이 없음 */
const none = async (p: Page, a: Download[]) => { await p.waitForTimeout(1500); expect(a, "나간 파일 없음").toHaveLength(0); await expect(p.locator("dialog[open]")).toHaveCount(0); };
/** 일별에서 수강료를 치고(답은 붙잡아 둠) 그 달의 월별로 */
const typed = async (p: Page, d: string, name: string, scr: "week" | "month") => {
  await call("dailyEntrySave", { day: d, values: { type: "new", course: "regular", amount: 100000, student_name: name } }); await openAs(p, OWNER, `/#/${WS}/daily/day?d=${d}`, 45_000); await listen(p);
  const c = p.getByLabel("1번째 줄 수강료", { exact: true }), h = await holdAnswers(p, ["dailyEntrySave"]); await c.fill("210000", LOAD); await c.press("Tab"); await h.wait(1); await hash(p, scr, d); return h;
};

test("월별 엑셀: 친 저장을 기다리는 사이 지난달로 옮김 → 어느 보고를 내보내지 않았는지 알림", async ({ page: p }) => {
  const h = await typed(p, "2026-04-07", "가상하나", "month"), a = files(p); await head(p, "엑셀로 내보내기").click(); await expect(said(p)).toContainText("방금 고친 것을 저장한 뒤 내보냅니다.", LOAD);
  await step(p, "지난달"); await expect(p).toHaveURL(/d=2026-03/, LOAD); await h.free(); await none(p, a);
  await expect(said(p)).toContainText("[월별 보고 2026년 4월] 다른 날을 고르셔서 내보내지 않았습니다."); await both(p, "1_월별엑셀_지난달로");
});
test("주별 엑셀: 보고를 새로 받는 사이 지난주로 옮김 → 알림", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/daily/week?d=2026-03-11`, 45_000); await expect(head(p, "엑셀로 내보내기")).toBeEnabled(LOAD); await p.waitForTimeout(800); const a = files(p), h = await holdAnswers(p, ["dailyWeek"]); await head(p, "엑셀로 내보내기").click(); await h.wait(1);
  await step(p, "지난주"); await expect(p).toHaveURL(/d=2026-03-04/, LOAD); await h.free(); await none(p, a);
  await expect(said(p)).toContainText(/\[주별 보고 2026-03-09.* ~ 2026-03-15.*\] 다른 날을 고르셔서 내보내지 않았습니다\./); await both(p, "2_주별엑셀_지난주로");
});
for (const [btn, not] of [["보기·인쇄", "열지"], ["이미지로 저장", "그림으로 저장하지"]] as const) {
  test(`월별 [${btn}]: 친 저장을 기다리는 사이 다른 메뉴로 옮김 → 알림`, async ({ page: p }) => {
    const h = await typed(p, btn === "보기·인쇄" ? "2026-05-06" : "2026-05-07", `가상${btn.length}번`, "month"), a = files(p); await head(p, btn).click(); await expect(said(p)).toContainText("방금 고친 것을 저장한 뒤", LOAD);
    await p.locator("nav.menu").getByRole("link", { name: "학생", exact: true }).click(); await expect(p.locator("nav.menu a.on").filter({ hasText: "학생" })).toHaveCount(1, LOAD); await h.free(); await none(p, a);
    await expect(said(p)).toContainText(`[월별 보고 2026년 5월] 화면을 옮기셔서 ${not} 않았습니다.`); await both(p, `3_${not.slice(0, 2)}_메뉴옮김`);
  });
}
test("이 달 마감: 앞 달 마감 여부를 받는 사이 지난달로 옮김 → 알림 · 어느 달도 마감되지 않음", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/daily/month?d=2026-04-20`, 45_000); await expect(head(p, "이 달 마감")).toBeEnabled(LOAD); const h = await holdAnswers(p, ["dailySettingsGet"]); await head(p, "이 달 마감").click(); await h.wait(1);
  await step(p, "지난달"); await expect(p).toHaveURL(/d=2026-03/, LOAD); await h.free(); await none(p, []); expect((await call("dailySettingsGet")).closed).toEqual([]);
  await expect(said(p)).toContainText("[월별 보고 2026년 4월] 다른 달을 고르셔서 마감하지 않았습니다."); await expect(head(p, "이 달 마감")).toBeEnabled(); await both(p, "4_마감_지난달로");
});
test("이 달 마감: 앞 달 마감 여부를 받는 사이 작업공간을 옮김 → 알림 · 마감되지 않음", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${WS}/daily/month?d=2026-04-20`, 45_000); await expect(head(p, "이 달 마감")).toBeEnabled(LOAD); const h = await holdAnswers(p, ["dailySettingsGet"]); await head(p, "이 달 마감").click(); await h.wait(1);
  await p.locator("header.top").getByRole("tab").first().click(); await expect(p).toHaveURL(/#\/weiz\//, LOAD); await h.free(); await none(p, []); expect((await call("dailySettingsGet")).closed).toEqual([]);
  await expect(said(p)).toContainText("[월별 보고 2026년 4월] 작업공간을 옮기셔서 마감하지 않았습니다."); await both(p, "5_마감_작업공간");
});
test("옮기지 않으면 알림 없이 그대로: 엑셀은 나가고 [이 달 마감]은 물음 → [취소]면 말없이 그대로", async ({ page: p }) => {
  const h = await typed(p, "2026-04-08", "가상둘", "month"), a = files(p); await head(p, "엑셀로 내보내기").click(); await h.free(); await expect.poll(() => a.length, LOAD).toBe(1);
  await head(p, "이 달 마감").click(); const d = p.getByRole("dialog", { name: "이 달 마감" }); await expect(d).toBeVisible(LOAD); await d.getByRole("button", { name: "취소" }).click(); await p.waitForTimeout(1000); await expect(said(p)).not.toContainText("셔서");
});
