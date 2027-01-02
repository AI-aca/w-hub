// 일일보고 둘: ① 일별에서 친 직후(저장의 답 · 보고 새로 받기를 기다리는 중 · 보관 중)에 주별 · 월별 엑셀 · 인쇄 · 그림을 누름 → 앞 숫자가 말없이 나가지 않음
//   ② 설정 두 표(학생수 기준값 · 비용 구분)에서 답이 늦거나 다른 분의 고침이 실려 와 줄이 밀려도 이어 친 글이 옆 줄에 들어가지 않음(틀319). 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { type Download, expect, type Page, test } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { heard, holdAnswers, listen, quiet } from "./slow_kit";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = shooter("daily_out_rows");
/** 창 · 알림은 1280 너비로도 한 장 */
const narrow = async (p: Page, name: string) => { await p.setViewportSize({ width: 1280, height: 720 }); await shot(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, OWNER, "가상원장");
  await apiCall(rq, "dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, S.owner, WS);
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`));

const cell = (p: Page, n: number, f: string) => p.getByLabel(`${n}번째 줄 ${f}`, { exact: true });
const cost = (p: Page, n: number, f: string) => p.getByLabel(`비용 ${n}번째 줄 ${f}`, { exact: true });
const type = async (x: ReturnType<typeof cell>, v: string) => { await x.fill(v); await x.press("Tab"); };
const put = async (d: string, name: string) => { await call("dailyEntrySave", { day: d, values: { type: "new", course: "regular", amount: 100000, student_name: name } }); };
const enter = async (p: Page, s: string, d = "") => { await openAs(p, OWNER, `/#/${WS}/daily/${s}${d ? `?d=${d}` : ""}`, 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
const hash = async (p: Page, s: string, d: string) => { await p.evaluate((h) => { location.hash = h; }, `#/${WS}/daily/${s}?d=${d}`); await expect(p.getByRole("heading", { name: { day: "일별 보고", week: "주별 보고", month: "월별 보고" }[s] })).toBeVisible(LOAD); await expect(p.locator(".loading")).toHaveCount(0, LOAD); };
const out = (p: Page) => p.locator(".head").getByRole("button", { name: "엑셀로 내보내기" });
/** 나간 파일을 모은다(안 나가야 할 때도 셈) */
const files = (p: Page): Download[] => { const a: Download[] = []; p.on("download", (d) => a.push(d)); return a; };
/** 파일의 그 시트에서 글 t 가 든 줄 */
const line = async (d: Download, sheet: string, t: string) => ((await readXlsx(new Uint8Array(readFileSync(await d.path())))).find((x) => x.name === sheet)!.rows.find((r) => r.includes(t)) ?? []).map(String);
const one = async (a: Download[], n = 1) => { await expect.poll(() => a.length, { message: "나간 파일", ...LOAD }).toBe(n); return a[n - 1]; };
/** 아직 나가지 않음(기다리는 동안) */
const none = async (p: Page, a: Download[], n = 0) => { await p.waitForTimeout(1500); expect.soft(a.length, "나간 파일 없음").toBe(n); };
const held = (p: Page) => p.getByRole("dialog", { name: "저장하지 못한 줄" });

test("1 월별 엑셀: 친 저장의 답이 오기 전에 누름 → 새 값으로 하나만 나감", async ({ page }) => {
  const D = "2026-03-03"; await put(D, "가상하나");
  await enter(page, "day", D); const a = files(page), h = await holdAnswers(page, ["dailyEntrySave"]);
  await type(cell(page, 1, "수강료"), "210000"); await h.wait(1);
  await hash(page, "month", D); await out(page).click(); await out(page).click();
  await none(page, a); await shot(page, "1_기다리는_중"); await h.free();
  const r = await line(await one(a), "모든 줄", "가상하나");
  expect.soft(r[7], "수강료").toBe("210000"); await none(page, a, 1); await quiet(page, "실패 글 없음");
});

test("2 주별 엑셀: 저장은 끝났고 보고를 새로 받는 사이에 누름 → 새 값", async ({ page }) => {
  const D = "2026-03-10"; await call("dailyExpenseSave", { day: D, values: { method: (await setup()).settings.expense_methods[0], amount: 5000, note: "가상 간식" } });
  await enter(page, "day", D); const a = files(page), h = await holdAnswers(page, ["dailyExpenseSave"]);
  await type(cost(page, 1, "금액"), "7000"); await h.wait(1); await hash(page, "week", D);
  const w = await holdAnswers(page, ["dailyWeek"]); await h.free(); await w.wait(1);
  await out(page).click(); await none(page, a); await w.free();
  expect.soft((await line(await one(a), "요일별", "비용 지출(원)")).at(-1), "주 합계").toBe("7000");
  await quiet(page, "실패 글 없음");
});

test("3 저장을 보내지 못한 줄이 있음 → 몇 줄인지 묻고 · [취소]면 안 나감 · 다른 달은 묻지 않음", async ({ page }) => {
  const D = "2026-04-07"; await put(D, "가상둘"); await put("2026-05-06", "가상오월");
  await enter(page, "day", D); const a = files(page);
  const cut = async (r: import("@playwright/test").Route) => ((r.request().postDataJSON() as J | null)?.action === "dailyEntrySave" ? r.abort() : r.fallback());
  await page.route(`${API}**`, cut);
  await type(cell(page, 1, "수강료"), "330000"); await expect(page.locator(".head .savest").first()).toContainText("저장 안", LOAD);
  await hash(page, "month", D); await out(page).click();
  await expect(held(page)).toContainText("이 달에 저장하지 못한 줄이 1개", LOAD); await shot(page, "3_묻는_창"); await narrow(page, "3_묻는_창");
  await held(page).getByRole("button", { name: "취소" }).click(); await none(page, a);
  await hash(page, "month", "2026-05-06"); await out(page).click(); await one(a); await expect.soft(held(page), "다른 달").toHaveCount(0);
  await hash(page, "month", D); await out(page).click(); await held(page).getByRole("button", { name: "그대로 내보내기" }).click();
  expect.soft((await line(await one(a, 2), "모든 줄", "가상둘"))[7], "알고 내보낸 앞 값").toBe("100000");
  await page.unroute(`${API}**`, cut);
});

test("4 저장할 것이 없으면 묻지도 알리지도 않고 바로 나감(주별 · 월별)", async ({ page }) => {
  await enter(page, "month", "2026-03-03"); const a = files(page);
  await out(page).click(); await one(a); await hash(page, "week", "2026-03-03"); await out(page).click(); await one(a, 2);
  await expect.soft(page.getByRole("dialog")).toHaveCount(0); expect.soft(await heard(page)).toEqual([]);
});

test("4-2 월별에서 구분을 거른 채 누름 → 친 것을 기다려 내보낸 뒤 '모든 줄' 시트는 거르지 않는다고 알림 · 거르지 않으면 없음 · 주별에는 없음", async ({ page }) => {
  const D = "2026-03-12", said = async () => (await heard(page)).filter((t) => t.includes("고른 구분과 상관없이 이 달 모든 줄이 들어갑니다")).length; await put(D, "가상세");
  await enter(page, "day", D); const a = files(page), h = await holdAnswers(page, ["dailyEntrySave"]), tab = (t: string) => page.getByRole("tablist", { name: "구분 거르기" }).getByRole("tab", { name: t });
  await type(cell(page, 1, "수강료"), "215000"); await h.wait(1); await hash(page, "month", D); await tab("퇴원·휴원").click();
  await out(page).click(); await none(page, a); expect.soft(await said(), "아직 나가지 않았으면 알리지 않음").toBe(0); await h.free();
  expect.soft((await line(await one(a), "모든 줄", "가상세"))[7], "거른 구분이 아닌 줄도 새 값으로 들어 있음").toBe("215000");
  await expect.poll(said, LOAD).toBe(1); await shot(page, "4_모든줄_알림"); await narrow(page, "4_모든줄_알림");
  await hash(page, "week", D); await out(page).click(); await one(a, 2); await page.waitForTimeout(500); expect.soft(await said(), "주별").toBe(1);
  await hash(page, "month", D); await tab("전체").click(); await out(page).click(); await one(a, 3); await page.waitForTimeout(500); expect.soft(await said(), "거르지 않음").toBe(1);
});

test("5 기다리는 사이 다른 달로 옮김 → 나가지 않음", async ({ page }) => {
  const D = "2026-03-17"; await put(D, "가상넷");
  await enter(page, "day", D); const a = files(page), h = await holdAnswers(page, ["dailyEntrySave"]);
  await type(cell(page, 1, "수강료"), "220000"); await h.wait(1); await hash(page, "month", D); await out(page).click();
  await hash(page, "month", "2026-05-06"); await h.free(); await none(page, a);
});

test("6 저장 뒤 보고를 새로 받지 못함 → 앞 숫자로 나가지 않고 알림 · 다시 누르면 새로 받아 나감", async ({ page }) => {
  const D = "2026-03-18"; await put(D, "가상다섯");
  await enter(page, "day", D); const a = files(page), h = await holdAnswers(page, ["dailyEntrySave"]);
  await type(cell(page, 1, "수강료"), "230000"); await h.wait(1); await hash(page, "month", D);
  const cut = async (r: import("@playwright/test").Route) => ((r.request().postDataJSON() as J | null)?.action === "dailyMonth" ? r.fulfill({ status: 500, json: { ok: false, error: "가상 오류" } }) : r.fallback());
  await page.route(`${API}**`, cut); await out(page).click(); await h.free(); await none(page, a);
  expect.soft((await heard(page)).some((t) => t.includes("내보내지 않았습니다")), "까닭을 알림").toBe(true);
  await page.unroute(`${API}**`, cut); await out(page).click();
  expect.soft((await line(await one(a), "모든 줄", "가상다섯"))[7]).toBe("230000");
});

test("6-2 [보기·인쇄] · [이미지로 저장]: 친 저장의 답이 오기 전에 누름 → 새 숫자가 든 종이 · 그림은 하나 · 못 보낸 줄이 있으면 물음", async ({ page }) => {
  const D = "2026-03-24"; await put(D, "가상여섯"); const fee = async () => Number(((await call("dailyMonth", { day: D })).report as J).feeIn.total).toLocaleString(), was = await fee();
  await enter(page, "day", D); const a = files(page), h = await holdAnswers(page, ["dailyEntrySave"]), pv = page.locator("dialog.pv");
  await type(cell(page, 1, "수강료"), "240000"); await h.wait(1); await hash(page, "month", D);
  const look = page.locator(".head").getByRole("button", { name: "보기·인쇄" }), pic = page.locator(".head").getByRole("button", { name: "이미지로 저장" });
  await look.click(); await page.waitForTimeout(1000); expect.soft(await pv.count(), "답을 기다리는 동안 앞 숫자로 열리지 않음").toBe(0);
  await h.free(); await expect(pv.locator(".paper")).toContainText("월별 수강료 가감액", LOAD);
  const now = await fee(); expect(now).not.toBe(was); await expect.soft(pv.locator(".paper"), "종이의 수강료 합").toContainText(now); await shot(page, "6_종이");
  await page.keyboard.press("Escape"); await expect(pv).toHaveCount(0);
  await hash(page, "day", D); const g = await holdAnswers(page, ["dailyEntrySave"]);
  await type(cell(page, 1, "수강료"), "250000"); await g.wait(1); await hash(page, "month", D); await pic.click(); await none(page, a); await g.free();
  expect.soft((await one(a)).suggestedFilename()).toMatch(/\.png$/); await quiet(page, "실패 글 없음");
  await hash(page, "day", D); const cut = async (r: import("@playwright/test").Route) => ((r.request().postDataJSON() as J | null)?.action === "dailyEntrySave" ? r.abort() : r.fallback());
  await page.route(`${API}**`, cut); await type(cell(page, 1, "수강료"), "260000"); await expect(page.locator(".head .savest").first()).toContainText("저장 안", LOAD); await hash(page, "week", D);
  await look.click(); await expect(held(page)).toContainText("이 주에 저장하지 못한 줄이 1개", LOAD); await held(page).getByRole("button", { name: "취소" }).click(); await expect.soft(pv).toHaveCount(0);
  await page.unroute(`${API}**`, cut);
});

// ---- 설정 두 표(틀319) ----
const base = async (d: string, memo = "") => { await call("dailyBaselineSave", { day: d, regular: 90, special: 9, separate: 4, memo }); };
const setup = () => call("dailySettingsGet");
const memos = async () => Object.fromEntries(((await setup()).baselines as J[]).map((b) => [b.day, b.memo]));
const memo = (p: Page, d: string) => p.getByTestId("daily-base-row").filter({ has: p.locator(`input[aria-label*="${d.slice(5)}"]`) }).locator('input[aria-label$="까닭"]');
const methods = async (l?: string[]) => { const s = (await setup()).settings; if (l) await call("dailySettingsSave", { ver: s.ver, expense_methods: l }); return l ?? s.expense_methods as string[]; };
const saved = (p: Page) => expect(p.locator(".head .savest").first()).toHaveText("저장됨", LOAD);
const focused = (p: Page) => p.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value ?? "");

test("7 기준값: 한 줄을 저장하고 다음 줄을 치는 사이 다른 분이 넣은 보정이 실려 옴 → 이어 친 까닭은 치던 날에", async ({ page }) => {
  await base("2026-06-10"); await base("2026-06-20"); await enter(page, "settings"); await expect(memo(page, "2026-06-20")).toBeVisible(LOAD);
  await base("2026-06-15", "가상 남의 줄"); // 다른 분
  const h = await holdAnswers(page, ["dailyBaselineSave"]);
  await type(memo(page, "2026-06-10"), "가상 첫 까닭"); await h.wait(1);
  await memo(page, "2026-06-20").click(); await page.keyboard.type("가상 앞글 ");
  await h.free(); await expect(memo(page, "2026-06-15")).toBeVisible(LOAD);
  expect.soft(await focused(page), "커서가 있는 칸").toBe("가상 앞글 ");
  await page.keyboard.type("뒷글"); await shot(page, "7_줄이_끼어든_뒤"); await page.keyboard.press("Tab"); await saved(page);
  await expect.poll(memos, LOAD).toMatchObject({ "2026-06-10": "가상 첫 까닭", "2026-06-15": "가상 남의 줄", "2026-06-20": "가상 앞글 뒷글" });
});

test("8 기준값: 치던 줄을 다른 분이 지움 → 쓴 글을 알리고 · 다른 날에는 들어가지 않음", async ({ page }) => {
  await base("2026-07-10"); await base("2026-07-20"); await base("2026-07-30", "가상 끝줄"); await enter(page, "settings"); await expect(memo(page, "2026-07-20")).toBeVisible(LOAD);
  const b = ((await setup()).baselines as J[]).find((x) => x.day === "2026-07-20")!; await call("dailyBaselineDelete", { id: b.id, ver: b.ver });
  const h = await holdAnswers(page, ["dailyBaselineSave"]);
  await type(memo(page, "2026-07-10"), "가상 저장"); await h.wait(1);
  await memo(page, "2026-07-20").click(); await page.keyboard.type("가상 쓰던 글");
  await h.free(); await expect(memo(page, "2026-07-20")).toHaveCount(0, LOAD); await page.keyboard.type("이어서"); await page.keyboard.press("Tab"); await expect(page.locator(".head .savest.ing")).toHaveCount(0, LOAD);
  await expect.soft(page.getByText("쓰던 줄이 지워져 이 글은 저장하지 않았습니다: ‘가상 쓰던 글’")).toBeVisible(LOAD);
  await expect.poll(memos, LOAD).toMatchObject({ "2026-07-10": "가상 저장", "2026-07-30": "가상 끝줄" });
});

test("9 비용 구분: [빼기]의 답이 오기 전에 아래 줄을 침 → 이어 친 글은 치던 구분에", async ({ page }) => {
  await methods(["가상하나", "가상두리", "가상세찬", "가상네모"]); await enter(page, "settings");
  const h = await holdAnswers(page, ["dailySettingsSave"]);
  await page.getByRole("button", { name: "가상하나 빼기" }).click(); await page.getByRole("dialog", { name: "비용 구분 빼기" }).getByRole("button", { name: "빼기", exact: true }).click(); await h.wait(1);
  await page.getByLabel("비용 구분 3", { exact: true }).click(); await page.keyboard.press("End"); await page.keyboard.type("가");
  await h.free(); await expect(page.getByRole("button", { name: "가상하나 빼기" })).toHaveCount(0, LOAD);
  expect.soft(await focused(page), "커서가 있는 칸").toBe("가상세찬가");
  await page.keyboard.type("나"); await page.keyboard.press("Tab"); await saved(page);
  await expect.poll(() => methods(), LOAD).toEqual(["가상두리", "가상세찬가나", "가상네모"]);
});

for (const [at, want] of [["가상두리", ["가상세찬", "가상두리가", "가상네모"]], ["가상세찬", ["가상세찬가", "가상두리", "가상네모"]]] as [string, string[]][]) {
  test(`10 비용 구분: [위로]로 자리가 바뀌는 줄(${at})을 치는 중 → 커서와 글이 남고, 더 치지 않고 나가도 저장됨`, async ({ page }) => {
    await methods(["가상두리", "가상세찬", "가상네모"]); await enter(page, "settings");
    const h = await holdAnswers(page, ["dailySettingsSave"]);
    await page.getByRole("button", { name: "가상세찬 위로" }).click(); await h.wait(1);
    await page.getByLabel(`비용 구분 ${at === "가상두리" ? 1 : 2}`, { exact: true }).click(); await page.keyboard.press("End"); await page.keyboard.type("가");
    await h.free(); await expect(page.getByRole("button", { name: "가상세찬 위로" })).toBeDisabled(LOAD);
    expect.soft(await focused(page), `${at}: 커서가 있는 칸`).toBe(`${at}가`);
    await page.keyboard.press("Tab"); await saved(page);
    await expect.poll(() => methods(), LOAD).toEqual(want);
  });
}

test("11 비용 구분: 이름을 바꾸는 저장 중에 그 칸에 더 침 → 커서가 남고 마지막 글로 저장 · 새 구분 둘을 이어 넣음", async ({ page }) => {
  await methods(["가상두리", "가상세찬"]); await enter(page, "settings");
  const h = await holdAnswers(page, ["dailySettingsSave"]), x = page.getByLabel("비용 구분 1", { exact: true });
  await x.fill("가상바꿈"); await x.press("Tab"); await h.wait(1); await x.click(); await x.press("End"); await page.keyboard.type("하");
  await h.free(); await expect(page.getByRole("button", { name: "가상바꿈 빼기" })).toBeVisible(LOAD); await page.waitForTimeout(500);
  expect.soft(await focused(page), "커서가 있는 칸").toBe("가상바꿈하");
  await page.keyboard.type("나"); await page.keyboard.press("Tab"); await saved(page);
  await expect.poll(() => methods(), LOAD).toEqual(["가상바꿈하나", "가상세찬"]);
  const more = page.getByRole("button", { name: "+ 구분 추가" }); await more.click(); await more.click();
  const fresh = page.getByLabel("새 비용 구분"); await fresh.nth(0).fill("가상첫째"); await fresh.nth(1).click(); await page.keyboard.type("가상둘째"); await page.keyboard.press("Tab"); await saved(page);
  await expect.poll(() => methods(), LOAD).toEqual(["가상바꿈하나", "가상세찬", "가상첫째", "가상둘째"]);
  await quiet(page, "실패 글 없음");
});
