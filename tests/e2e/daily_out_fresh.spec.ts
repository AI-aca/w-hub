// 일일보고 주별 · 월별의 [엑셀로 내보내기] · [보기·인쇄] · [이미지로 저장]: 화면을 열어 둔 사이 다른 분이 고친 것이 앞 숫자로 말없이 나가지 않고,
//   누를 때 새로 받은 보고로 나가며 화면의 숫자도 같아진다. 못 받으면 나가지 않고 까닭을 알린다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { type Download, expect, type Page, type Route, test } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { heard, holdAnswers, listen, quiet } from "./slow_kit";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("daily_out_fresh");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const rq = await playwright.request.newContext(); S.owner = await token(rq, OWNER, "가상원장"); await apiCall(rq, "dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, S.owner, WS); await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`));
/** 다른 분이 그날에 새 줄을 넣음 */
const put = async (d: string, name: string, amount = 100000) => { await call("dailyEntrySave", { day: d, values: { type: "new", course: "regular", amount, student_name: name } }); };
const enter = async (p: Page, s: string, d: string) => { await openAs(p, OWNER, `/#/${WS}/daily/${s}?d=${d}`, 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
const btn = (p: Page, name: string) => p.locator(".head").getByRole("button", { name });
const files = (p: Page): Download[] => { const a: Download[] = []; p.on("download", (d) => a.push(d)); return a; };
const one = async (a: Download[], n = 1) => { await expect.poll(() => a.length, { message: "나간 파일", ...LOAD }).toBe(n); return a[n - 1]; };
const none = async (p: Page, a: Download[], n = 0) => { await p.waitForTimeout(1500); expect.soft(a.length, "나간 파일 없음").toBe(n); };
const book = async (d: Download) => JSON.stringify(await readXlsx(new Uint8Array(readFileSync(await d.path()))));
const fee = async (s: "week" | "month", d: string) => Number(((await call(s === "week" ? "dailyWeek" : "dailyMonth", { day: d })).report as J).feeIn.total).toLocaleString();

test("1 월별 엑셀: 화면을 연 사이 다른 분이 줄을 넣음 → 그 줄이 든 파일 · 화면에도 그 줄 · 알림 없음", async ({ page }) => {
  const D = "2026-03-03"; await put(D, "가상먼저"); await enter(page, "month", D); await expect(page.locator(".content")).toContainText("가상먼저", LOAD); const a = files(page);
  await put(D, "가상나중", 230000); await expect.soft(page.locator(".content")).not.toContainText("가상나중"); await btn(page, "엑셀로 내보내기").click();
  const t = await book(await one(a)); expect.soft(t, "다른 분이 넣은 줄").toContain("가상나중"); expect.soft(t).toContain("가상먼저"); await expect(page.locator(".content"), "화면도 같음").toContainText("가상나중", LOAD); await shot(page, "1_월별"); await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "1_월별_1280");
  await none(page, a, 1); await quiet(page, "실패 글 없음"); expect.soft(await heard(page)).toEqual([]);
});

test("2 주별 엑셀: 화면을 연 사이 다른 분이 비용을 넣음 → 새 합계", async ({ page }) => {
  const D = "2026-03-10"; await put(D, "가상주간"); await enter(page, "week", D); const a = files(page), m = (await call("dailySettingsGet")).settings.expense_methods[0];
  await call("dailyExpenseSave", { day: D, values: { method: m, amount: 7000, note: "가상 간식" } }); await btn(page, "엑셀로 내보내기").click();
  const d = await one(a), rows = (await readXlsx(new Uint8Array(readFileSync(await d.path())))).find((x) => x.name === "요일별")!.rows; expect.soft(String(rows.find((r) => r.includes("비용 지출(원)"))?.at(-1)), "주 합계").toBe("7000"); await quiet(page, "실패 글 없음");
});

test("3 [보기·인쇄] · [이미지로 저장](주별 · 월별): 다른 분이 넣은 줄의 수강료까지 든 종이 · 그림은 화면도 새로 그린 뒤", async ({ page }) => {
  const D = "2026-04-07"; await put(D, "가상사월"); await enter(page, "month", D); const pv = page.locator("dialog.pv"), a = files(page), was = await fee("month", D); await put(D, "가상사월둘", 310000); const now = await fee("month", D); expect(now).not.toBe(was);
  await btn(page, "보기·인쇄").click(); await expect(pv.locator(".paper")).toContainText("월별 수강료 가감액", LOAD); await expect.soft(pv.locator(".paper"), "종이의 수강료 합").toContainText(now); await shot(page, "3_종이"); await page.keyboard.press("Escape"); await expect(pv).toHaveCount(0);
  await put(D, "가상사월셋", 120000); const last = await fee("month", D); await btn(page, "이미지로 저장").click(); await one(a); await expect.soft(page.locator(".content"), "그림을 뜬 화면").toContainText(last, LOAD); await quiet(page, "실패 글 없음");
});

test("4 새 보고를 받지 못함 → 앞 숫자로 나가지 않고 까닭을 알림(엑셀 · 종이) · 다시 누르면 새 값", async ({ page }) => {
  const D = "2026-05-06"; await put(D, "가상오월"); await enter(page, "month", D); const a = files(page); await put(D, "가상오월둘"); const cut = async (r: Route) => ((r.request().postDataJSON?.() as J | null)?.action === "dailyMonth" ? r.fulfill({ status: 500, json: { ok: false, error: "가상 오류" } }) : r.fallback());
  await page.route(`${API}**`, cut); await btn(page, "엑셀로 내보내기").click(); await none(page, a); await btn(page, "보기·인쇄").click(); await page.waitForTimeout(1500); await expect.soft(page.locator("dialog.pv")).toHaveCount(0); await shot(page, "4_못받음");
  const h = (await heard(page)).join(" | "); expect.soft(h).toContain("보고를 새로 받지 못해 내보내지 않았습니다."); expect.soft(h).toContain("보고를 새로 받지 못해 열지 않았습니다."); await page.unroute(`${API}**`, cut); await btn(page, "엑셀로 내보내기").click(); expect.soft(await book(await one(a))).toContain("가상오월둘");
});

test("5 새 보고를 기다리는 사이 또 누르거나 다른 달로 옮김 → 하나만 · 옮기면 나가지 않음", async ({ page }) => {
  const D = "2026-06-02"; await put(D, "가상유월"); await enter(page, "month", D); const a = files(page), h = await holdAnswers(page, ["dailyMonth"]); await btn(page, "엑셀로 내보내기").click(); await h.wait(1); await btn(page, "엑셀로 내보내기").click(); await none(page, a); await h.free(); await one(a); await none(page, a, 1);
  const g = await holdAnswers(page, ["dailyMonth"]); await btn(page, "엑셀로 내보내기").click(); await g.wait(1); await page.evaluate((x) => { location.hash = x; }, `#/${WS}/daily/month?d=2026-05-06`); await g.free(); await expect(page.locator(".content")).toContainText("가상오월", LOAD); await none(page, a, 1);
});
