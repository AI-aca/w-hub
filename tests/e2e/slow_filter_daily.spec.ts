// 일일보고를 두 길로 걷는다: ① 월별에서 구분을 거른 채 그날로 가서 고침 ② 저장 · 삭제 · 되살리기 · 붙여넣기 · 등록으로 바꾸기 · 마감 · 설정의 답을 붙들어 둔 채 다음 칸 · 다음 줄 · 다른 날짜 · 다른 화면으로 옮김.
//   친 값은 친 날 · 친 줄에만 들어가고, 옮겨 간 날의 표를 늦은 답이 덮지 않고, 혼자 쓰는데 '다른 분이 바꿨다'가 뜨지 않아야 한다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const WS = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = shooter("slow_filter_daily");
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
const add = (p: Page) => p.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click();
const saved = (p: Page) => expect(p.locator(".hsave .savest, .head .savest").first()).toHaveText("저장됨", LOAD);
const day = async (d: string) => await call("dailyDay", { day: d });
const names = async (d: string) => ((await day(d)).rows as J[]).map((r) => r.student_name);
const put = async (d: string, v: J) => (await call("dailyEntrySave", { day: d, values: { type: "new", course: "regular", amount: 100000, ...v } })).row as J;
const yes = (p: Page, name: string, btn: string) => p.getByRole("dialog", { name }).getByRole("button", { name: btn, exact: true }).click();
const enter = async (p: Page, d: string, s = "day") => { await openAs(p, OWNER, `/#/${WS}/daily/${s}?d=${d}`, 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
/** 날짜 칸으로 옮김(새로 고치지 않음) */
const toDay = async (p: Page, d: string) => { const x = p.getByLabel("날짜", { exact: true }); await x.fill(d); await x.press("Tab"); await expect(p).toHaveURL(new RegExp(`d=${d}`), LOAD); };
const gone = (p: Page, d: string) => expect(p).toHaveURL(new RegExp(`d=${d}`), LOAD);
const hash = async (p: Page, s: string, d = "") => { await p.evaluate((h) => { location.hash = h; }, `#/${WS}/daily/${s}${d ? `?d=${d}` : ""}`); await expect(p.locator(".loading")).toHaveCount(0, LOAD); };

test("1 답을 붙든 채 다음 칸 → 다음 줄 → 다음 날 → 앞날로 돌아와 또 고침 → 주별 · 월별", async ({ page }) => {
  const D1 = "2026-03-03", D2 = "2026-03-04";
  await put(D1, { student_name: "가상일하나" }); await put(D1, { student_name: "가상일두리" }); await put(D2, { student_name: "가상이하나" });
  await enter(page, D1); await expect(cell(page, 2, "학생")).toHaveValue("가상일두리", LOAD);
  const h = await holdAnswers(page, ["dailyEntrySave"]);
  await type(cell(page, 1, "수강료"), "210000"); await type(cell(page, 1, "기록"), "가상 까닭 하나"); await type(cell(page, 2, "수강료"), "220000");
  await h.wait(2);
  await page.getByRole("button", { name: "다음 날", exact: true }).click(); await expect(cell(page, 1, "학생")).toHaveValue("가상이하나", LOAD);
  await expect.soft(cell(page, 1, "수강료"), "앞날에서 친 값이 보이지 않음").toHaveValue("100,000");
  await type(cell(page, 1, "수강료"), "310000"); await h.wait(3);
  await toDay(page, D1); await page.waitForTimeout(1500); await expect.soft(page.locator(".loading"), "보낸 저장이 있는 날은 답이 온 뒤에 보임(옛 값을 보이지 않음)").toHaveCount(1);
  await h.free(); await expect(cell(page, 1, "학생")).toHaveValue("가상일하나", LOAD);
  await expect.soft(cell(page, 1, "기록"), "돌아와도 친 글").toHaveValue("가상 까닭 하나");
  await type(cell(page, 1, "학교"), "가상갑중"); await saved(page);
  await expect.poll(async () => ((await day(D1)).rows as J[]).map((r) => [r.student_name, r.amount, r.memo, r.school_name]), LOAD).toEqual([["가상일하나", 210000, "가상 까닭 하나", "가상갑중"], ["가상일두리", 220000, "", ""]]);
  expect.soft(((await day(D2)).rows as J[]).map((r) => [r.student_name, r.amount])).toEqual([["가상이하나", 310000]]);
  await expect.soft(cell(page, 1, "기록")).toHaveValue("가상 까닭 하나"); await expect.soft(cell(page, 2, "수강료")).toHaveValue("220,000");
  const g = await holdAnswers(page, ["dailyEntrySave"]);
  await type(cell(page, 2, "수강료"), "230000"); await g.wait(1);
  await hash(page, "month", D1); await g.free();
  await expect.soft(page.getByTestId("daily-month-rows").locator("tbody tr", { hasText: "가상일두리" }), "답이 온 뒤 월별도 새 값").toContainText("230,000", LOAD);
  await quiet(page, "부딪힘 · 실패 글 없음"); await shot(page, "1_월별");
});

test("2 새 줄의 답을 붙든 채: 다음 새 줄 · 지출 줄 → 다음 날에도 새 줄 → 하나씩만 · 제 날에", async ({ page }) => {
  const D1 = "2026-03-05", D2 = "2026-03-06";
  await enter(page, D1);
  const h = await holdAnswers(page, ["dailyEntrySave", "dailyExpenseSave"]);
  await add(page); await cell(page, 1, "유형").selectOption("regular"); await type(cell(page, 1, "학생"), "가상새하나"); await type(cell(page, 1, "수강료"), "110000");
  await add(page); await cell(page, 2, "유형").selectOption("special"); await type(cell(page, 2, "학생"), "가상새두리"); await type(cell(page, 2, "수강료"), "120000");
  await page.getByRole("button", { name: "+ 지출 줄" }).click(); await type(cost(page, 1, "금액"), "5000"); await type(cost(page, 1, "내용"), "가상 간식");
  await h.wait(3);
  await page.getByRole("button", { name: "다음 날", exact: true }).click(); await expect(page).toHaveURL(new RegExp(`d=${D2}`), LOAD);
  await expect(page.locator(".loading")).toHaveCount(0, LOAD); await expect.soft(cell(page, 1, "학생"), "다음 날은 빈 표").toHaveCount(0);
  await add(page); await cell(page, 1, "유형").selectOption("regular"); await type(cell(page, 1, "학생"), "가상새세찬");
  await h.free(); await saved(page);
  await expect.poll(async () => ((await day(D1)).rows as J[]).map((r) => [r.student_name, r.course, r.amount]), LOAD).toEqual([["가상새하나", "regular", 110000], ["가상새두리", "special", 120000]]);
  await expect.poll(async () => ((await day(D1)).expenses as J[]).map((r) => [r.amount, r.note]), LOAD).toEqual([[5000, "가상 간식"]]);
  await expect.poll(() => names(D2), LOAD).toEqual(["가상새세찬"]);
  await expect.soft(cell(page, 1, "학생")).toHaveValue("가상새세찬"); await expect.soft(cell(page, 2, "학생"), "앞날의 줄이 섞이지 않음").toHaveCount(0);
  await quiet(page, "부딪힘 · 실패 글 없음"); await shot(page, "2_다음날");
});

test("3 윗줄을 지우는 답을 붙든 채 아랫줄에 침 · 되살리는 답을 붙든 채 다른 날로 가서 침", async ({ page }) => {
  const D1 = "2026-03-09", D2 = "2026-03-10";
  for (const n of ["가상삼하나", "가상삼두리", "가상삼세찬"]) await put(D1, { student_name: n });
  await put(D2, { student_name: "가상사하나" });
  await enter(page, D1); await expect(cell(page, 3, "학생")).toHaveValue("가상삼세찬", LOAD);
  let h = await holdAnswers(page, ["dailyEntryDelete"]);
  await page.getByRole("button", { name: "1번째 줄 삭제", exact: true }).click(); await yes(page, "줄 삭제", "삭제"); await h.wait(1);
  const two = page.locator("tr", { has: page.locator('input[aria-label$="번째 줄 학생"]') });
  expect.soft(await two.count(), "답이 올 때까지 줄 자리는 그대로").toBe(3);
  await cell(page, 2, "기록").fill("가상 둘째 글"); await cell(page, 2, "기록").press("Tab"); // 지우는 줄 바로 아래
  await cell(page, 3, "수강료").fill("333000"); // 칸에 선 채 답이 온다
  await h.free();
  await expect(cell(page, 1, "학생")).toHaveValue("가상삼두리", LOAD);
  await page.keyboard.press("Tab"); await saved(page);
  await expect.poll(async () => ((await day(D1)).rows as J[]).map((r) => [r.student_name, r.amount, r.memo]), LOAD).toEqual([["가상삼두리", 100000, "가상 둘째 글"], ["가상삼세찬", 333000, ""]]);
  await expect.soft(cell(page, 1, "기록")).toHaveValue("가상 둘째 글"); await expect.soft(cell(page, 2, "수강료")).toHaveValue("333,000");
  await page.getByRole("button", { name: "펼치기", exact: true }).last().click();
  h = await holdAnswers(page, ["dailyEntryRestore"]);
  await page.getByRole("button", { name: "가상삼하나 되살리기", exact: true }).click(); await h.wait(1);
  await page.getByRole("button", { name: "다음 날", exact: true }).click(); await expect(cell(page, 1, "학생")).toHaveValue("가상사하나", LOAD);
  await type(cell(page, 1, "기록"), "가상 다음 날 글"); await h.free(); await saved(page);
  await expect.soft(cell(page, 1, "학생"), "되살린 답이 옮겨 간 날의 표를 덮지 않음").toHaveValue("가상사하나"); await expect.soft(cell(page, 1, "기록")).toHaveValue("가상 다음 날 글");
  await expect.soft(cell(page, 2, "학생")).toHaveCount(0);
  await expect.poll(() => names(D1).then((x) => x.sort()), LOAD).toEqual(["가상삼두리", "가상삼세찬", "가상삼하나"].sort());
  expect.soft(((await day(D2)).rows as J[]).map((r) => r.memo)).toEqual(["가상 다음 날 글"]);
  await quiet(page, "부딪힘 · 실패 글 없음");
});

test("4 붙여넣는 답을 붙든 사이: 창이 닫히지 않고 날짜도 안 바뀜 → 답이 온 뒤 다른 날에 이어 붙임", async ({ page }) => {
  const D1 = "2026-03-11", D2 = "2026-03-12", line = (n: string, a: number) => `신규\t정규\t${n}\t가상갑중\t2\t\t${a}\t`;
  await enter(page, D1);
  const open = async (t: string) => { await page.getByRole("button", { name: "엑셀에서 붙여넣기", exact: true }).click(); const d = page.getByRole("dialog", { name: "엑셀에서 붙여넣기" }); await d.getByLabel("붙여 넣을 줄").fill(t); await d.getByRole("button", { name: "넣기", exact: true }).click(); return d; };
  const h = await holdAnswers(page, ["dailyEntryPaste"]);
  const d = await open([line("가상붙하나", 1000), line("가상붙두리", 2000)].join("\n")); await h.wait(1);
  await expect.soft(d.getByRole("button", { name: "넣기", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape"); await page.waitForTimeout(300); await expect.soft(d, "답을 기다리는 동안 닫히지 않음").toBeVisible();
  await shot(page, "4_기다리는중"); await h.free(); await expect(d).toHaveCount(0, LOAD);
  await expect.soft(cell(page, 2, "학생")).toHaveValue("가상붙두리", LOAD);
  await toDay(page, D2); const e = await open(line("가상붙세찬", 3000)); await expect(e).toHaveCount(0, LOAD);
  await expect.soft(cell(page, 1, "학생")).toHaveValue("가상붙세찬", LOAD);
  expect.soft([await names(D1), await names(D2), h.hit.length]).toEqual([["가상붙하나", "가상붙두리"], ["가상붙세찬"], 1]);
  await quiet(page, "실패 글 없음");
});

test("5 월별에서 구분을 거른 채 그날로 가서 구분을 바꾸고 답을 붙든 채 돌아옴 → 거른 것은 그대로 · 그 줄만 빠지고 수가 맞음", async ({ page }) => {
  const D = "2026-04-07";
  await put(D, { student_name: "가상오하나", type: "quit" }); await put(D, { student_name: "가상오두리", type: "pause" }); await put(D, { student_name: "가상오세찬" });
  await enter(page, D, "month");
  const card = page.getByTestId("daily-month-rows"), tab = (n: string) => card.getByRole("tab", { name: n, exact: true });
  await tab("퇴원·휴원 2").click(); await expect(card.locator("tbody tr")).toHaveCount(2);
  await card.locator("tbody tr", { hasText: "가상오하나" }).getByRole("link").click(); await expect(cell(page, 1, "학생")).toHaveValue("가상오하나", LOAD);
  const h = await holdAnswers(page, ["dailyEntrySave"], true); // 서버에도 늦게 닿음(느린 인터넷)
  await cell(page, 1, "구분").selectOption("re"); await h.wait(1);
  await page.goBack(); await expect(tab("퇴원·휴원 2"), "아직 서버에 닿지 않음").toBeVisible(LOAD);
  await h.free();
  await expect.soft(tab("퇴원·휴원 1"), "답이 온 뒤 수").toBeVisible(LOAD); await expect.soft(tab("퇴원·휴원 1"), "거른 것은 그대로").toHaveAttribute("aria-selected", "true");
  await expect.soft(card.locator("tbody tr")).toHaveCount(1); await expect.soft(card.locator("tbody tr")).toContainText("가상오두리"); await expect.soft(tab("신규·재등록 2")).toBeVisible();
  await shot(page, "5_월별거른채");
  await card.locator("tbody tr", { hasText: "가상오두리" }).getByRole("link").click(); await expect(cell(page, 2, "학생")).toHaveValue("가상오두리", LOAD);
  const g = await holdAnswers(page, ["dailyEntryDelete"]);
  await page.getByRole("button", { name: "2번째 줄 삭제", exact: true }).click(); await yes(page, "줄 삭제", "삭제"); await g.wait(1);
  await page.goBack(); await g.free();
  await expect.soft(tab("퇴원·휴원 0"), "지운 줄도 빠짐").toBeVisible(LOAD); await expect.soft(card).toContainText("이 구분에 넣은 줄이 없습니다.");
  expect.soft(((await day(D)).rows as J[]).map((r) => [r.student_name, r.type])).toEqual([["가상오하나", "re"], ["가상오세찬", "new"]]);
  await quiet(page, "부딪힘 · 실패 글 없음");
});

test("5-2 월별에서 구분을 거른 채 · 고친 답을 기다렸다 내보냄 → 파일은 그 달 모든 줄 · 새 값 · 옮긴 달의 것", async ({ page }) => {
  const D = "2026-04-21", file = async () => { const [dl] = await Promise.all([page.waitForEvent("download"), page.locator(".head").getByRole("button", { name: "엑셀로 내보내기" }).click()]); const x = await readXlsx(new Uint8Array(readFileSync(await dl.path()))); return { name: dl.suggestedFilename(), rows: JSON.stringify(x.find((k) => k.name === "모든 줄")!.rows) }; };
  await put(D, { student_name: "가상낸하나", type: "quit" }); await put(D, { student_name: "가상낸두리", amount: 70000 }); await put("2026-03-31", { student_name: "가상삼월말", amount: 90000 });
  await enter(page, D, "month");
  const card = page.getByTestId("daily-month-rows");
  await card.getByRole("tab", { name: /^퇴원·휴원 / }).click(); await card.locator("tbody tr", { hasText: "가상낸하나" }).getByRole("link").click(); await expect(cell(page, 2, "학생")).toHaveValue("가상낸두리", LOAD);
  const h = await holdAnswers(page, ["dailyEntrySave"], true);
  await type(cell(page, 2, "수강료"), "77000"); await h.wait(1); await page.goBack(); await expect(card).toContainText("가상낸하나", LOAD);
  await h.free(); await expect.poll(async () => ((await day(D)).rows as J[])[1].amount, LOAD).toBe(77000); await page.waitForTimeout(1500);
  const a = await file(); expect.soft(a.name).toBe("월별 보고_2026-04.xlsx");
  expect.soft(["가상낸하나", "가상낸두리", "77000"].map((t) => a.rows.includes(t)), "거른 것과 상관없이 모든 줄 · 새 값").toEqual([true, true, true]); expect.soft(a.rows).not.toContain("70000");
  const g = await holdAnswers(page, ["dailyMonth"]); // 옮긴 달의 답이 오기 전에는 앞 달을 내보내지 않음
  await toDay(page, "2026-03-31"); await g.wait(1); await expect.soft(page.locator(".head").getByRole("button", { name: "엑셀로 내보내기" })).toBeDisabled();
  await g.free(); await expect(page.locator(".head").getByRole("button", { name: "엑셀로 내보내기" })).toBeEnabled(LOAD);
  const b = await file(); expect.soft([b.name, b.rows.includes("가상삼월말"), b.rows.includes("가상낸")]).toEqual(["월별 보고_2026-03.xlsx", true, false]);
});

test("6 등록으로 바꾸는 답 · 오지 않음 답을 붙든 채 다른 날로 가서 침 → 누른 날에 등록되고 옮겨 간 날은 그대로", async ({ page }) => {
  const P = "2026-04-13", D1 = "2026-04-14", D2 = "2026-04-15";
  for (const n of ["가상육하나", "가상육두리"]) await put(P, { type: "pre", student_name: n, amount: null });
  await put(D2, { student_name: "가상육세찬" });
  await enter(page, D1);
  let h = await holdAnswers(page, ["dailyPreConvert"]);
  await page.getByRole("button", { name: "가상육하나 등록으로 바꾸기", exact: true }).click(); await h.wait(1);
  await page.getByRole("button", { name: "다음 날", exact: true }).click(); await expect(cell(page, 1, "학생")).toHaveValue("가상육세찬", LOAD);
  await type(cell(page, 1, "기록"), "가상 육세찬 글"); await h.free(); await saved(page); await page.waitForTimeout(1500);
  await shot(page, "6_옮긴날");
  await expect.soft(cell(page, 1, "학생")).toHaveValue("가상육세찬"); await expect.soft(cell(page, 2, "학생"), "등록 줄이 옮겨 간 날에 보이지 않음").toHaveCount(0);
  expect.soft([await names(D1), await names(D2), ((await day(D2)).rows as J[])[0].memo]).toEqual([["가상육하나"], ["가상육세찬"], "가상 육세찬 글"]);
  await expect.soft(page.getByRole("button", { name: "가상육하나 등록으로 바꾸기", exact: true }), "대기 목록에서 빠짐").toHaveCount(0);
  h = await holdAnswers(page, ["dailyPreClose"]);
  await page.getByRole("button", { name: /^가상육두리 오지 않음/ }).click(); await yes(page, "오지 않음", "오지 않음"); await h.wait(1);
  await toDay(page, D1); await expect(cell(page, 1, "학생")).toHaveValue("가상육하나", LOAD);
  await type(cell(page, 1, "수강료"), "150000"); await h.free(); await saved(page);
  await expect.poll(async () => ((await day(D1)).rows as J[]).map((r) => [r.student_name, r.amount]), LOAD).toEqual([["가상육하나", 150000]]);
  await expect.soft(cell(page, 1, "수강료")).toHaveValue("150,000");
  await quiet(page, "부딪힘 · 실패 글 없음");
});

test("7 마감하는 답을 붙든 채 다른 달로 옮김 → 누른 달만 마감 · 옮겨 간 달은 그대로 고칠 수 있음", async ({ page }) => {
  await put("2026-05-12", { student_name: "가상칠하나" }); await put("2026-06-12", { student_name: "가상칠두리" });
  await enter(page, "2026-05-12", "month");
  const h = await holdAnswers(page, ["dailyMonthClose"]);
  await page.getByRole("button", { name: "이 달 마감", exact: true }).click(); await yes(page, "이 달 마감", "마감"); await h.wait(1);
  await toDay(page, "2026-06-12"); await expect(page.getByTestId("daily-month-rows")).toContainText("가상칠두리", LOAD);
  await h.free(); await expect(page.locator("#toasts")).toContainText("마감했습니다", LOAD);
  await expect.soft(page.getByTestId("daily-closed"), "옮겨 간 달은 마감되지 않음").toHaveCount(0); await expect.soft(page.getByRole("button", { name: "이 달 마감", exact: true })).toBeEnabled(LOAD);
  await expect.soft(page.getByTestId("daily-month-rows")).toContainText("가상칠두리");
  expect.soft([(await day("2026-05-12")).closed, (await day("2026-06-12")).closed].map(Boolean)).toEqual([true, false]);
  await toDay(page, "2026-05-12"); await expect.soft(page.getByTestId("daily-closed")).toBeVisible(LOAD);
  await hash(page, "day", "2026-06-12"); await expect(cell(page, 1, "수강료")).toBeEnabled(LOAD); await type(cell(page, 1, "수강료"), "160000"); await saved(page);
  await shot(page, "7_다음달");
  await call("dailyMonthOpen", { month: "2026-05" });
});

test("8 설정: 답을 붙든 채 여러 칸을 잇달아 고치고 일별로 갔다 돌아옴 → 모두 저장되고 친 값 그대로", async ({ page }) => {
  await call("dailyBaselineSave", { day: "2026-07-01", regular: 101, special: 10, separate: 5, memo: "가상 둘째" });
  await enter(page, "", "settings");
  const fee = page.getByLabel("진단비 기본 금액", { exact: true }), help = page.getByLabel("유형 안내 글", { exact: true }), m1 = page.getByLabel("비용 구분 1", { exact: true });
  const first = await m1.inputValue();
  const h = await holdAnswers(page, ["dailyBaselineSave", "dailySettingsSave"]);
  const memos = page.getByTestId("daily-base-row").locator('input[aria-label$="기준값 까닭"]');
  await type(memos.nth(0), "가상 첫째 까닭"); await h.wait(1); await type(memos.nth(1), "가상 둘째 까닭");
  await type(fee, "12000"); await type(m1, "가상카드"); await type(help, "가상 안내 글");
  await hash(page, "day", "2026-07-02"); await add(page); await cell(page, 1, "유형").selectOption("regular"); await type(cell(page, 1, "학생"), "가상팔하나");
  await hash(page, "settings");
  await expect.soft(memos.nth(1), "답이 오기 전에 돌아와도 친 글").toHaveValue("가상 둘째 까닭", LOAD); await expect.soft(help).toHaveValue("가상 안내 글");
  await h.free();
  await expect.poll(async () => { const s = await call("dailySettingsGet"); return [(s.baselines as J[]).map((b) => b.memo), s.settings.diag_fee, s.settings.expense_methods.includes("가상카드"), s.settings.expense_methods.includes(first), s.settings.type_help]; }, LOAD)
    .toEqual([["가상 첫째 까닭", "가상 둘째 까닭"], 12000, true, false, "가상 안내 글"]);
  await expect.soft(memos.nth(0)).toHaveValue("가상 첫째 까닭"); await expect.soft(memos.nth(1)).toHaveValue("가상 둘째 까닭"); await expect.soft(fee).toHaveValue("12,000"); await expect.soft(m1).toHaveValue("가상카드"); await expect.soft(help).toHaveValue("가상 안내 글");
  expect.soft(await names("2026-07-02")).toEqual(["가상팔하나"]);
  await quiet(page, "내 앞 저장을 다른 분의 값으로 보지 않음"); await shot(page, "8_설정");
});

test("9 저장하는 답이 늦어도 옮겨 간 날의 표는 바로 보임", async ({ page }) => {
  const D1 = "2026-03-17", D2 = "2026-03-18";
  await put(D1, { student_name: "가상구하나" }); await put(D2, { student_name: "가상구두리" });
  await enter(page, D1); await expect(cell(page, 1, "학생")).toHaveValue("가상구하나", LOAD);
  const h = await holdAnswers(page, ["dailyEntrySave"]);
  await type(cell(page, 1, "수강료"), "210000"); await h.wait(1);
  await page.getByRole("button", { name: "다음 날", exact: true }).click(); await gone(page, D2);
  await expect.soft(cell(page, 1, "학생"), "앞날의 저장 답을 기다리지 않고 보임").toHaveValue("가상구두리", { timeout: 6_000 }); await shot(page, "9_옮긴날_답기다리는중");
  await h.free(); await expect(cell(page, 1, "학생")).toHaveValue("가상구두리", LOAD);
  expect.soft(((await day(D1)).rows as J[]).map((r) => r.amount)).toEqual([210000]);
});

test("10 서버에 늦게 닿는 저장: 같은 날 · 돌아온 날에는 옛 값이 한 번도 보이지 않고, 옮겨 간 날의 표는 저장이 끝나면 새로 받음", async ({ page }) => {
  const D1 = "2026-03-19", D2 = "2026-03-20";
  await put(D1, { student_name: "가상십하나" }); await put(D2, { student_name: "가상십두리" });
  await enter(page, D1); await expect(cell(page, 1, "학생")).toHaveValue("가상십하나", LOAD);
  await page.evaluate(() => { const w = window as unknown as { __old: string[] }; w.__old = []; setInterval(() => { const x = document.querySelector<HTMLInputElement>('input[aria-label="1번째 줄 수강료"]'); if (x) w.__old.push(`${location.hash.slice(-10)} ${x.value}`); }, 20); });
  const h = await holdAnswers(page, ["dailyEntrySave"], true); // 서버에도 놓을 때 닿음: 그사이 받은 표는 옛 값
  await type(cell(page, 1, "수강료"), "210000"); await h.wait(1); await page.evaluate(() => { (window as unknown as { __old: string[] }).__old.length = 0; });
  await page.getByRole("button", { name: "다음 날", exact: true }).click(); await gone(page, D2); await expect(cell(page, 1, "학생")).toHaveValue("가상십두리", LOAD);
  await put(D2, { student_name: "가상십세찬" }); // 그사이 다른 창에서 들어온 줄
  await toDay(page, D1); await page.waitForTimeout(1500); await expect.soft(page.locator(".loading"), "D1 은 답이 온 뒤에").toHaveCount(1);
  await toDay(page, D2); await expect(cell(page, 2, "학생")).toHaveValue("가상십세찬", LOAD);
  await put(D2, { student_name: "가상십네온" });
  await h.free(); await expect(cell(page, 3, "학생"), "저장이 끝나면 지금 보는 날을 다시 받음").toHaveValue("가상십네온", LOAD); await saved(page);
  await toDay(page, D1); await expect(cell(page, 1, "수강료")).toHaveValue("210,000", LOAD);
  const old = await page.evaluate((d) => (window as unknown as { __old: string[] }).__old.filter((x) => x === `${d} 100,000`).length, D1);
  expect.soft(old, "그날에 옛 값 100,000 이 보인 적").toBe(0);
  await quiet(page, "부딪힘 · 실패 글 없음");
});
