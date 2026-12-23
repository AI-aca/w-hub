// 저장 걷기 — 일일보고(작업공간 B): 비용 줄 삭제 · 되살리기 · 그날 줄 삭제 · 이 달 마감.
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창(늦은 쪽은 덮지 않고 안내) · 서버 오류·끊김 때 거짓 '저장됨' 없음 + 그대로 · 빠르게 두 번 눌러 한 번.
//   이미 다른 시험이 보는 것: 줄 넣기·고치기의 실패·끊김·답 끊김·두 사람 충돌(daily_day) · 설정·기준값 충돌·끊김(daily_setup) · 마감·풀기(daily_range).
//   자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { countSent, failAction, lastToast, noFalseSaved, secondWindow, sent } from "./save_walk_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const WS = "yonsei";
const START = "2026-04-01", DAY = "2026-04-14", MONTH_DAY = "2026-05-12";
const S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, WS);
const dayUrl = (d: string) => `/#/${WS}/daily/day?d=${d}`;
const day = async (rq: APIRequestContext, d: string) => await call(rq, "dailyDay", { day: d });
const expCard = (page: Page) => page.locator(".card").filter({ has: page.getByRole("heading", { name: "비용 지출" }) });
const delCard = (page: Page) => page.locator(".card").filter({ has: page.getByRole("heading", { name: "삭제한 줄" }) });
const confirm = (page: Page, name: string, btn: string) => page.getByRole("dialog", { name }).getByRole("button", { name: btn, exact: true });

test("준비: 일일보고 켜기 · 시작 기준값 · 비용 줄 둘 · 그날 줄 하나(API)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "dailyBaselineSave", { day: START, regular: 100, special: 10, separate: 5, memo: "가상 시작" });
  S.x1 = (await call(request, "dailyExpenseSave", { day: DAY, values: { method: "법인카드", amount: 11000, note: "가상 비품 하나" } })).row.id;
  S.x2 = (await call(request, "dailyExpenseSave", { day: DAY, values: { method: "법인카드", amount: 22000, note: "가상 비품 둘" } })).row.id;
  S.e1 = (await call(request, "dailyEntrySave", { day: DAY, values: { type: "new", course: "regular", student_name: "가상걷기일일", amount: 300000 } })).row.id;
});

test("비용 줄 삭제: 서버 오류·끊김이면 줄이 그대로 · '삭제했습니다' 없음 → [삭제] 두 번 = 한 번 · 새로 고쳐도 빠짐 → 되살리기도 같은 꼴", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", dayUrl(DAY));
  const del = expCard(page).getByRole("button", { name: "비용 1번째 줄 삭제" });
  await expect(expCard(page).getByLabel("비용 1번째 줄 내용")).toHaveValue("가상 비품 하나", { timeout: 15_000 });
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "dailyExpenseDelete", how);
    await del.click();
    await confirm(page, "비용 줄 삭제", "삭제").click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /^삭제했습니다/);
    await expect(expCard(page).getByLabel("비용 1번째 줄 내용"), `${how}: 줄 그대로`).toHaveValue("가상 비품 하나");
    await expect(del, `${how}: 다시 누를 수 있음`).toBeEnabled({ timeout: 15_000 });
    f.off();
  }
  expect((await day(request, DAY)).expenses.map((x: J) => x.note).sort()).toEqual(["가상 비품 둘", "가상 비품 하나"]);
  await del.click();
  const n = countSent(page, "dailyExpenseDelete");
  await confirm(page, "비용 줄 삭제", "삭제").dblclick();
  await expect(lastToast(page)).toContainText("삭제했습니다");
  await page.waitForTimeout(500);
  expect(n.n, "보냄 한 번").toBe(1);
  expect((await day(request, DAY)).expenses.map((x: J) => x.note)).toEqual(["가상 비품 둘"]);
  await page.reload();
  await expect(expCard(page).getByLabel("비용 1번째 줄 내용"), "새로 고쳐도 빠짐").toHaveValue("가상 비품 둘", { timeout: 15_000 });
  await delCard(page).getByRole("button", { name: "펼치기" }).click();
  const back = delCard(page).getByRole("button", { name: "비용 법인카드 되살리기" });
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "dailyExpenseRestore", how);
    await back.click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /^되살렸습니다/);
    await expect(back, `${how}: 삭제한 줄에 그대로`).toBeEnabled({ timeout: 15_000 });
    f.off();
  }
  expect((await day(request, DAY)).expenses).toHaveLength(1);
  const m = countSent(page, "dailyExpenseRestore");
  await back.dblclick();
  await expect(lastToast(page)).toContainText("되살렸습니다");
  await page.waitForTimeout(500);
  expect(m.n, "보냄 한 번").toBe(1);
  await page.reload();
  await expect(expCard(page).getByLabel("비용 2번째 줄 내용"), "새로 고쳐도 되살아남").toBeVisible({ timeout: 15_000 });
  expect((await day(request, DAY)).expenses).toHaveLength(2);
});

test("두 창: 한 창이 비용 줄 금액을 고친 뒤 다른 창(고치기 전 화면)이 그 줄을 삭제하면 지우지 않고 안내", async ({ page, browser, request }) => {
  await openAs(page, "owner@test.kr", dayUrl(DAY));
  const b = await secondWindow(browser, "owner@test.kr", dayUrl(DAY));
  const row = (await day(request, DAY)).expenses.find((x: J) => x.note === "가상 비품 둘");
  const i = (await expCard(page).locator("input[aria-label$='번째 줄 내용']").evaluateAll((es) => es.map((e) => (e as HTMLInputElement).value))).indexOf("가상 비품 둘") + 1;
  const amt = expCard(page).getByLabel(`비용 ${i}번째 줄 금액`);
  await amt.fill("23000");
  await sent(page, "dailyExpenseSave", () => amt.press("Tab"));
  await expect.poll(async () => (await day(request, DAY)).expenses.find((x: J) => x.id === row.id).amount).toBe(23000);
  await expCard(b).getByRole("button", { name: `비용 ${i}번째 줄 삭제` }).click();
  await sent(b, "dailyExpenseDelete", () => confirm(b, "비용 줄 삭제", "삭제").click());
  await expect(b.locator("#toasts .toast.bad").last(), "늦은 창: 그사이 바뀜 안내").toContainText("그사이 다른 분이");
  await noFalseSaved(b, /^삭제했습니다/);
  const after = (await day(request, DAY)).expenses.find((x: J) => x.id === row.id);
  expect(after?.amount, "삭제되지 않고 먼저 고친 값 그대로").toBe(23000);
  await b.context().close();
});

test("그날 줄 삭제: 서버 오류·끊김이면 줄 그대로 · 거짓 '삭제했습니다' 없음 → 두 번 = 한 번 · 새로 고쳐도 빠짐", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", dayUrl(DAY));
  const del = page.getByRole("button", { name: "1번째 줄 삭제", exact: true });
  await expect(del).toBeVisible({ timeout: 15_000 });
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "dailyEntryDelete", how);
    await del.click();
    await confirm(page, "줄 삭제", "삭제").click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /^삭제했습니다/);
    await expect(del, `${how}: 줄 그대로`).toBeEnabled({ timeout: 15_000 });
    f.off();
  }
  expect((await day(request, DAY)).rows.map((r: J) => r.student_name)).toEqual(["가상걷기일일"]);
  await del.click();
  const n = countSent(page, "dailyEntryDelete");
  await confirm(page, "줄 삭제", "삭제").dblclick();
  await expect(lastToast(page)).toContainText("삭제했습니다");
  await page.waitForTimeout(500);
  expect(n.n, "보냄 한 번").toBe(1);
  expect((await day(request, DAY)).rows).toHaveLength(0);
  await page.reload();
  await expect(delCard(page), "새로 고쳐도 삭제한 줄에").toContainText("1개", { timeout: 15_000 });
});

test("이 달 마감: 서버 오류·끊김이면 '마감했습니다' 없음 · 마감 칩 없음 → [마감] 두 번 = 한 번 · 새로 고쳐도 마감", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", `/#/${WS}/daily/month?d=${MONTH_DAY}`);
  const close = page.locator(".head").getByRole("button", { name: "이 달 마감" });
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "dailyMonthClose", how);
    await close.click();
    await confirm(page, "이 달 마감", "마감").click();
    await expect.poll(() => f.hit.length).toBeGreaterThan(0);
    await noFalseSaved(page, /^마감했습니다/);
    await expect(page.getByTestId("daily-closed"), `${how}: 마감 칩 없음`).toHaveCount(0);
    await expect(close, `${how}: 다시 누를 수 있음`).toBeEnabled({ timeout: 15_000 });
    f.off();
  }
  expect((await day(request, MONTH_DAY)).closed, "서버: 마감 안 됨").toBe(false);
  await close.click();
  const n = countSent(page, "dailyMonthClose");
  await confirm(page, "이 달 마감", "마감").dblclick();
  await expect(lastToast(page)).toContainText("마감했습니다");
  await page.waitForTimeout(500);
  expect(n.n, "보냄 한 번").toBe(1);
  await page.reload();
  await expect(page.getByTestId("daily-closed"), "새로 고쳐도 마감").toHaveText("마감된 달", { timeout: 15_000 });
});

test("끝: 시험 DB 일일보고 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`);
});
