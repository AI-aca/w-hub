// 일일보고 셋째 길: 내가 치거나 고르는 사이 다른 분이 그날 줄 · 비용 줄(1~8) · 일일보고 설정(9~12)을 넣거나 빼거나 고친 것이 화면에 실려 온다.
//   한 일은 내가 누른 그 줄에만 되고, 함께 정해지는 칸이 엇갈리면 묻고, 친 글은 말없이 사라지지 않아야 한다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { heard, holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "yonsei", S: J = { nth: 0 }, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = shooter("daily_third_way");
/** 창 · 알림은 1280 너비로도 한 장 */
const narrow = async (p: Page, name: string) => { await p.setViewportSize({ width: 1280, height: 720 }); await shot(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const rq = await playwright.request.newContext(), c = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, WS);
  S.owner = await token(rq, OWNER, "가상원장");
  await c("dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" });
  S.stu = (await c("studentSave", { name: "가상명부하나", school_name: "가상갑중", force: true })).id;
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`));

const cell = (p: Page, n: number, f: string) => p.getByLabel(`${n}번째 줄 ${f}`, { exact: true });
const cost = (p: Page, n: number, f: string) => p.getByLabel(`비용 ${n}번째 줄 ${f}`, { exact: true });
const put = async (d: string, name: string, v: J = {}): Promise<J> => (await call("dailyEntrySave", { day: d, values: { type: "new", course: "regular", amount: 100000, student_name: name, ...v } })).row;
const pay = async (d: string, note: string): Promise<J> => (await call("dailyExpenseSave", { day: d, values: { method: "법인카드", amount: 5000, note } })).row;
const day = async (d: string) => await call("dailyDay", { day: d });
const row = async (d: string, name: string): Promise<J> => ((await day(d)).rows as J[]).find((r) => r.student_name === name)!;
/** 다른 분이 그 줄을 고침(지금 판으로) */
const other = async (d: string, name: string, values: J) => { const r = await row(d, name), x = await call("dailyEntrySave", { id: r.id, ver: r.ver, values }); expect(x.conflict, "다른 분의 고침이 들어감").toBeUndefined(); };
const enter = async (p: Page, d: string) => { await openAs(p, OWNER, `/#/${WS}/daily/day?d=${d}`, 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
const box = (p: Page) => p.locator("dialog[open]").filter({ has: p.getByTestId("daily-conflict") });
const saved = (p: Page) => expect(p.locator(".savest.ok")).toHaveText("저장됨", LOAD);
const yes = (p: Page, name: string, btn: string) => p.getByRole("dialog", { name }).getByRole("button", { name: btn, exact: true }).click();
/** 내 다른 저장(n번째 줄 기록)의 답을 붙들어 두고 그사이 친다 → 놓으면 다른 분의 고침이 표에 실려 온다 */
const carry = async (p: Page, n: number, typing: () => Promise<void>, change: () => Promise<unknown>) => {
  const h = await holdAnswers(p, ["dailyEntrySave"]);
  await cell(p, n, "기록").fill(`가상 내 기록 ${++S.nth}`); await cell(p, n, "기록").press("Tab"); await h.wait(1); // 부를 때마다 다른 글(같은 글이면 보내지 않음)
  await typing(); await change(); await h.free(); await saved(p); await p.waitForTimeout(800);
};

test("1 금액을 치는 사이 다른 분이 그 줄을 진단으로 바꾼 것이 실려 옴 → 말없이 진단비로 넣지 않고 물음", async ({ page }) => {
  const D = "2026-03-03"; await put(D, "가상금액하나"); await enter(page, D);
  await carry(page, 1, async () => { await cell(page, 1, "수강료").press("Control+A"); await page.keyboard.type("7"); }, () => other(D, "가상금액하나", { type: "diag", course: null, amount: 100000 }));
  await page.keyboard.type("7"); await page.keyboard.press("Tab");
  await expect.soft(box(page), "묻는 창").toBeVisible({ timeout: 8_000 }); await shot(page, "1_물음"); await narrow(page, "1_물음");
  if (await box(page).count()) { await expect.soft(box(page)).toContainText("진단"); await box(page).getByRole("button", { name: "그대로 두기" }).click(); }
  await page.waitForTimeout(1000); expect.soft((await row(D, "가상금액하나")).amount, "다른 분이 진단으로 바꾼 줄의 금액 그대로").toBe(100000);
});

test("2 학교를 치는 사이 다른 분이 그 줄을 명부 학생에 이은 것이 실려 옴 → 물음(다른 학생의 학교로 말없이 넣지 않음)", async ({ page }) => {
  const D = "2026-03-04"; await put(D, "가상명부하나"); await enter(page, D);
  await carry(page, 1, async () => { await cell(page, 1, "학교").pressSequentially("가상을"); }, () => other(D, "가상명부하나", { student_id: S.stu }));
  await page.keyboard.type("중"); await page.keyboard.press("Tab");
  await expect.soft(box(page), "묻는 창").toBeVisible({ timeout: 8_000 }); await shot(page, "2_물음");
  if (await box(page).count()) await box(page).getByRole("button", { name: "그대로 두기" }).click();
  await page.waitForTimeout(1000); expect.soft((await row(D, "가상명부하나")).school_name).toBe("");
});

test("2-2 함께 정해지지 않는 칸은 묻지 않음: 기록을 치는 사이 다른 분이 금액 · 구분(신규 → 재등록)을 바꿈 → 둘 다 남음", async ({ page }) => {
  const D = "2026-03-05"; await put(D, "가상둘다하나"); await put(D, "가상둘다둘"); await enter(page, D);
  await carry(page, 1, async () => { await cell(page, 2, "기록").pressSequentially("가상 쓰"); }, () => other(D, "가상둘다둘", { type: "re", amount: 120000 }));
  await page.keyboard.type("던 글"); await page.keyboard.press("Tab"); await saved(page); await page.waitForTimeout(1000);
  await expect.soft(box(page)).toHaveCount(0); const r = await row(D, "가상둘다둘"); expect.soft([r.type, r.amount, r.memo]).toEqual(["re", 120000, "가상 쓰던 글"]); await quiet(page, "묻지 않음");
});

test("3 새 줄 둘: 아래 줄이 먼저 들어가 두 줄의 자리가 바뀜 → 위 줄에 치던 이름이 이어지고 그 줄에만", async ({ page }) => {
  const D = "2026-03-06"; await enter(page, D);
  const add = page.getByRole("button", { name: "+ 그날 줄" }); await add.click(); await add.click(); await expect(cell(page, 2, "학생")).toBeVisible();
  await cell(page, 2, "구분").selectOption("new"); await cell(page, 2, "유형").selectOption("special");
  await cell(page, 1, "구분").selectOption("re"); await cell(page, 1, "유형").selectOption("regular");
  const h = await holdAnswers(page, ["dailyEntrySave"]); await cell(page, 2, "학생").fill("가상먼저둘"); await cell(page, 2, "학생").press("Tab"); await h.wait(1);
  await cell(page, 1, "학생").click(); await page.keyboard.type("가상치던"); await h.free();
  await expect(cell(page, 1, "학생"), "먼저 들어간 줄이 위로").toHaveValue("가상먼저둘", LOAD); await page.waitForTimeout(800);
  await page.keyboard.type("하나"); await shot(page, "3_자리바뀜"); await expect.soft(cell(page, 2, "학생"), "치던 글이 그 줄에 이어짐").toHaveValue("가상치던하나");
  await page.keyboard.press("Tab"); await page.waitForTimeout(2500);
  expect.soft(((await day(D)).rows as J[]).map((r) => [r.student_name, r.type, r.course]).sort()).toEqual([["가상먼저둘", "new", "special"], ["가상치던하나", "re", "regular"]].sort());
});

test("4 치던 줄을 다른 분이 지운 것이 실려 옴 → 친 글을 알림 · 옆 줄에 들어가지 않음(그날 줄 · 비용 줄)", async ({ page }) => {
  const D = "2026-03-07"; for (const n of ["가상남을하나", "가상지울둘", "가상남을셋"]) await put(D, n);
  const x = await pay(D, "가상 비용 하나"); await pay(D, "가상 비용 둘"); await enter(page, D);
  const del = async () => { const r = await row(D, "가상지울둘"); await call("dailyEntryDelete", { id: r.id, ver: r.ver }); };
  await carry(page, 1, async () => { await cell(page, 2, "기록").pressSequentially("가상 길게 쓰던 상담"); }, del);
  await expect.soft(cell(page, 2, "학생")).toHaveValue("가상남을셋"); await expect.soft(cell(page, 2, "기록"), "옆 줄에 글이 들어가지 않음").toHaveValue("");
  expect.soft((await heard(page)).join(" | "), "쓰던 글을 알림").toContain("가상 길게 쓰던 상담"); await shot(page, "4_지워진_줄"); await narrow(page, "4_지워진_줄");
  const h = await holdAnswers(page, ["dailyEntrySave"]); await cell(page, 2, "기록").fill("가상 셋 기록"); await cell(page, 2, "기록").press("Tab"); await h.wait(1);
  await cost(page, 1, "내용").fill("가상 비용 길게 쓰던 글"); await call("dailyExpenseDelete", { id: x.id, ver: x.ver }); await h.free(); await saved(page); await page.waitForTimeout(800);
  await expect.soft(cost(page, 1, "내용")).toHaveValue("가상 비용 둘"); expect.soft((await heard(page)).join(" | "), "쓰던 비용 글을 알림").toContain("가상 비용 길게 쓰던 글");
  expect.soft(((await day(D)).rows as J[]).map((r) => [r.student_name, r.memo])).toEqual([["가상남을하나", expect.stringMatching(/^가상 내 기록 \d+$/)], ["가상남을셋", "가상 셋 기록"]]);
});

test("5 윗줄을 다른 분이 빼거나 되살려 줄이 밀림 → 이어 친 글 · 누른 [삭제]가 제 줄에만", async ({ page }) => {
  const D = "2026-03-10"; for (const n of ["가상윗줄", "가상가운데", "가상아랫줄"]) await put(D, n); await enter(page, D);
  const gone = async () => { const r = await row(D, "가상윗줄"); S.up = (await call("dailyEntryDelete", { id: r.id, ver: r.ver })).row ?? r; };
  await carry(page, 2, async () => { await cell(page, 3, "학급").pressSequentially("가상"); }, gone);
  await page.keyboard.type("학급"); await expect.soft(cell(page, 2, "학급")).toHaveValue("가상학급"); await page.keyboard.press("Tab"); await saved(page);
  const back = async () => { const r = ((await day(D)).deleted_rows as J[]).find((z) => z.student_name === "가상윗줄")!; await call("dailyEntryRestore", { id: r.id, ver: r.ver }); };
  await carry(page, 1, async () => { await cell(page, 2, "학교").pressSequentially("가상"); }, back);
  await page.keyboard.type("병중"); await page.keyboard.press("Tab"); await saved(page); await page.waitForTimeout(800); await shot(page, "5_밀린뒤");
  const now = ((await day(D)).rows as J[]).map((r) => [r.student_name, r.class_name, r.school_name]); expect.soft(now.sort()).toEqual([["가상가운데", "", ""], ["가상아랫줄", "가상학급", "가상병중"], ["가상윗줄", "", ""]]);
});

test("6 [삭제]를 묻는 사이 다른 분이 그 줄을 고침 → 지우지 않고 알리며 새 값을 보임 · 다시 누르면 지워짐", async ({ page }) => {
  const D = "2026-03-11"; await put(D, "가상삭제하나"); const x = await pay(D, "가상 비용 삭제"); await enter(page, D);
  await page.getByRole("button", { name: "1번째 줄 삭제", exact: true }).click(); await expect(page.getByRole("dialog", { name: "줄 삭제" })).toBeVisible(); await other(D, "가상삭제하나", { amount: 150000, memo: "가상 다른 분 기록" });
  await yes(page, "줄 삭제", "삭제"); await expect(cell(page, 1, "기록")).toHaveValue("가상 다른 분 기록", LOAD); await shot(page, "6_지우지않음");
  expect.soft((await heard(page)).join(" | ")).toContain("그사이 다른 분이 이 줄을 바꿨습니다"); expect.soft(((await day(D)).rows as J[]).length).toBe(1);
  await page.getByRole("button", { name: "1번째 줄 삭제", exact: true }).click(); await yes(page, "줄 삭제", "삭제"); await expect.poll(async () => ((await day(D)).rows as J[]).length, LOAD).toBe(0);
  await page.getByRole("button", { name: "비용 1번째 줄 삭제" }).click(); await call("dailyExpenseSave", { id: x.id, ver: x.ver, values: { amount: 9000 } });
  await yes(page, "비용 줄 삭제", "삭제"); await expect(cost(page, 1, "금액")).toHaveValue("9,000", LOAD); expect.soft(((await day(D)).expenses as J[]).length).toBe(1);
});

test("7 삭제한 줄 [되살리기]: 다른 분이 먼저 되살림 → 줄은 하나 · 까닭이 보이고 목록이 맞음", async ({ page }) => {
  const D = "2026-03-12"; const r = await put(D, "가상되살릴하나"); await call("dailyEntryDelete", { id: r.id, ver: r.ver }); await enter(page, D);
  await page.locator(".card", { hasText: "삭제한 줄" }).getByRole("button", { name: "펼치기" }).click(); const b = page.getByRole("button", { name: "가상되살릴하나 되살리기" }); await expect(b).toBeVisible();
  const g = ((await day(D)).deleted_rows as J[])[0]; await call("dailyEntryRestore", { id: g.id, ver: g.ver }); await b.click();
  await expect(cell(page, 1, "학생")).toHaveValue("가상되살릴하나", LOAD); await page.waitForTimeout(800); await shot(page, "7_되살린뒤");
  expect.soft(((await day(D)).rows as J[]).length).toBe(1); await expect.soft(b).toHaveCount(0); console.log("7 알림", (await heard(page)).join(" | "));
});

test("8 치는 사이 다른 분이 그 달을 마감함 → 넣지 못한 까닭과 친 값이 보임 · 마감을 풀면 다시 넣을 수 있음", async ({ page }) => {
  const D = "2026-03-13"; await put(D, "가상마감하나"); await enter(page, D);
  await cell(page, 1, "기록").fill("가상 마감 전에 쓰던 글"); await call("dailyMonthClose", { month: "2026-03" }); await cell(page, 1, "기록").press("Tab"); await page.waitForTimeout(3000); await shot(page, "8_마감");
  const h = (await heard(page)).join(" | "), on = await cell(page, 1, "기록").inputValue(); expect.soft(h.includes("가상 마감 전에 쓰던 글") || on === "가상 마감 전에 쓰던 글", `쓴 글을 다시 볼 수 있음(${h})`).toBe(true); expect.soft(h).toContain("마감");
  await expect.soft(page.getByTestId("daily-closed")).toBeVisible(LOAD); await call("dailyMonthOpen", { month: "2026-03" }); expect.soft((await row(D, "가상마감하나")).memo).toBe("");
});

// ---- 일일보고 설정(목록 98) ----
const setup = async (p: Page) => { await openAs(p, OWNER, `/#/${WS}/daily/settings`, 45_000); await expect(p.getByTestId("daily-helpset")).toBeVisible(LOAD); await listen(p); };
const conf = async (): Promise<J> => await call("dailySettingsGet");
const otherSet = async (v: J) => { const r = await call("dailySettingsSave", { ver: (await conf()).settings.ver, ...v }); expect(r.conflict).toBeFalsy(); };
const base = async (): Promise<J> => (await conf()).baselines[0];
const otherBase = async (v: J) => { const b = await base(); await call("dailyBaselineSave", { id: b.id, ver: b.ver, day: b.day, regular: b.regular, special: b.special, separate: b.separate, memo: b.memo, ...v }); };
const askBox = (p: Page) => p.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" });
const help = (p: Page) => p.getByLabel("유형 안내 글", { exact: true }), fee = (p: Page) => p.getByLabel("진단비 기본 금액", { exact: true }), why = (p: Page) => p.getByLabel(/기준값 까닭$/).first();

test("9 설정 › 유형 안내 글: 치는 사이 · 끊겨 남은 사이 다른 분이 고친 글이 다른 칸을 저장한 답에 실려 옴 → 말없이 덮지 않고 물음", async ({ page }) => {
  await otherSet({ type_help: "가상 처음 안내" }); await otherBase({ memo: "가상 처음 까닭" }); await setup(page); await expect(help(page)).toHaveValue("가상 처음 안내");
  const h = await holdAnswers(page, ["dailyBaselineSave"], true); await why(page).fill("가상 까닭 하나"); await why(page).press("Tab"); await expect.poll(() => h.hit.length, LOAD).toBe(1);
  await help(page).click(); await page.keyboard.press("End"); await page.keyboard.type(" 내가"); await otherSet({ type_help: "가상 다른 분 안내" }); await h.free(); await saved(page); await page.waitForTimeout(500);
  await expect.soft(help(page), "치던 글 그대로").toHaveValue("가상 처음 안내 내가"); await page.keyboard.type(" 씀"); await page.keyboard.press("Tab");
  await expect.soft(askBox(page), "묻는 창").toBeVisible({ timeout: 8_000 }); await shot(page, "9_안내글_물음"); await narrow(page, "9_안내글_물음"); if (await askBox(page).count()) { await expect.soft(askBox(page)).toContainText("가상 다른 분 안내"); await askBox(page).getByRole("button", { name: /그대로 두기$/ }).click(); }
  await page.waitForTimeout(800); expect.soft((await conf()).settings.type_help).toBe("가상 다른 분 안내"); await expect.soft(help(page)).toHaveValue("가상 다른 분 안내");
  await page.route("**/*", (r) => (r.request().postData()?.includes('"type_help"') ? r.abort() : r.fallback())); await help(page).fill("가상 끊긴 안내"); await help(page).press("Tab"); await expect(page.locator(".savest")).toHaveText("저장 안 됨", LOAD);
  await otherSet({ type_help: "가상 다른 분 둘째" }); await page.unroute("**/*"); await why(page).fill("가상 까닭 둘"); await why(page).press("Tab"); await expect.poll(async () => (await base()).memo, LOAD).toBe("가상 까닭 둘"); await page.waitForTimeout(800); await expect.soft(help(page)).toHaveValue("가상 끊긴 안내");
  await page.locator(".savest").click(); await expect.soft(askBox(page), "다시 보낼 때도 물음").toBeVisible({ timeout: 8_000 }); if (await askBox(page).count()) await askBox(page).getByRole("button", { name: /으?로 바꾸기$/ }).click();
  await expect.poll(async () => (await conf()).settings.type_help, LOAD).toBe("가상 끊긴 안내"); await saved(page);
});

test("10 설정 › 진단비: 다른 분이 안내 글만 바꿨으면 묻지 않고 둘 다 남음 · 같은 칸을 바꿨으면 물음", async ({ page }) => {
  await otherSet({ diag_fee: 20000, type_help: "가상 안내 하나" }); await setup(page); await expect(fee(page)).toHaveValue("20,000"); await otherSet({ type_help: "가상 안내 둘" });
  await fee(page).fill("25000"); await fee(page).press("Tab"); await page.waitForTimeout(2000); await shot(page, "10_다른칸"); await expect.soft(askBox(page), "바뀐 것은 다른 칸").toHaveCount(0); if (await askBox(page).count()) await askBox(page).getByRole("button", { name: /으?로 바꾸기$/ }).click();
  await expect.poll(async () => { const s = (await conf()).settings; return [s.diag_fee, s.type_help]; }, LOAD).toEqual([25000, "가상 안내 둘"]); await expect.soft(help(page)).toHaveValue("가상 안내 둘");
  const h = await holdAnswers(page, ["dailyBaselineSave"], true); await why(page).fill("가상 까닭 셋"); await why(page).press("Tab"); await expect.poll(() => h.hit.length, LOAD).toBe(1); await fee(page).fill("2"); await otherSet({ diag_fee: 31000 }); await h.free(); await saved(page); await page.waitForTimeout(500);
  await page.keyboard.type("6000"); await page.keyboard.press("Tab"); await expect.soft(askBox(page)).toBeVisible({ timeout: 8_000 }); if (await askBox(page).count()) { await expect.soft(askBox(page)).toContainText("31,000"); await askBox(page).getByRole("button", { name: /그대로 두기$/ }).click(); }
  await page.waitForTimeout(800); expect.soft((await conf()).settings.diag_fee).toBe(31000);
});

test("11 설정 › 기준값의 까닭: 치는 사이 다른 분이 쓴 까닭이 실려 옴 → 물음 · 다른 분이 숫자만 바꿨으면 묻지 않고 둘 다", async ({ page }) => {
  await otherBase({ memo: "가상 처음 까닭" }); await setup(page); await expect(why(page)).toHaveValue("가상 처음 까닭");
  const h = await holdAnswers(page, ["dailySettingsSave"], true); await fee(page).fill("27000"); await fee(page).press("Tab"); await expect.poll(() => h.hit.length, LOAD).toBe(1);
  await why(page).click(); await page.keyboard.press("End"); await page.keyboard.type(" 내가"); await otherBase({ memo: "가상 다른 분 까닭" }); await h.free(); await saved(page); await page.waitForTimeout(500); await page.keyboard.type(" 씀"); await page.keyboard.press("Tab");
  await expect.soft(askBox(page), "묻는 창").toBeVisible({ timeout: 8_000 }); await shot(page, "11_까닭_물음"); await narrow(page, "11_까닭_물음"); if (await askBox(page).count()) { await expect.soft(askBox(page)).toContainText("가상 다른 분 까닭"); await askBox(page).getByRole("button", { name: /그대로 두기$/ }).click(); }
  await page.waitForTimeout(800); expect.soft((await base()).memo).toBe("가상 다른 분 까닭"); await expect.soft(why(page)).toHaveValue("가상 다른 분 까닭");
  await why(page).fill("가상 내 까닭"); await otherBase({ regular: 101 }); await why(page).press("Tab"); await expect.poll(async () => { const b = await base(); return [b.regular, b.memo]; }, LOAD).toEqual([101, "가상 내 까닭"]); await expect.soft(askBox(page)).toHaveCount(0); await otherBase({ regular: 100 });
});

test("12 설정 혼자: 답이 늦은 사이 같은 칸을 이어 치고 다른 칸도 고침 → 묻지 않고 마지막에 친 값", async ({ page }) => {
  await otherSet({ diag_fee: 20000, type_help: "가상 혼자 처음" }); await otherBase({ memo: "가상 혼자 까닭" }); await setup(page); await expect(help(page)).toHaveValue("가상 혼자 처음");
  const h = await holdAnswers(page, ["dailySettingsSave", "dailyBaselineSave"]); await help(page).fill("가상 혼자 하나"); await help(page).press("Tab"); await h.wait(1); await why(page).fill("가상 까닭 가"); await why(page).press("Tab"); await fee(page).fill("21000"); await fee(page).press("Tab");
  await help(page).fill("가상 혼자 둘"); await help(page).press("Tab"); await why(page).fill("가상 까닭 나"); await h.free(); await page.waitForTimeout(1500); await page.keyboard.type("다"); await page.keyboard.press("Tab");
  await expect.poll(async () => { const c = await conf(); return [c.settings.type_help, c.settings.diag_fee, c.baselines[0].memo]; }, LOAD).toEqual(["가상 혼자 둘", 21000, "가상 까닭 나다"]); await saved(page); await expect.soft(askBox(page)).toHaveCount(0); await quiet(page, "혼자");
});
