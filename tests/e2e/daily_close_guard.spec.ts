// 일일보고 › 달 마감 확인 창 · 0원 지출(일일보고 걸음표 A1 · A2 · B1 · B2, 총괄 12-25). 자료는 모두 지어낸 가상 자료. 영역은 이 시험 DB 에서만 켠다.
//   A1 마감·풀기가 설정의 '마감한 달'에 바로 · A2 0원은 '저장됨'이 아니라 까닭 · B1 끝나지 않은 달은 남은 날과 잠기는 것을 보이고 확인 칸 · B2 앞 달이 열려 있으면 알리기만
//   브라우저 시계는 건드리지 않는다. 서버가 준 오늘(dailySettingsGet 의 today)만 바꿔 어느 날에 돌려도 같은 글을 본다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { countSent, lastToast } from "./save_walk_kit";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } }); // 원장님 노트북 화면
test.beforeAll(resetDb);
const save = shooter("daily_close_guard");
/** 사진(보고용): 볼 자리를 화면 가운데로 · 창이 다 뜬 뒤 · 작업공간 이름은 가림 */
const shot = async (page: Page, name: string, at?: string) => {
  if (at) await page.locator(at).first().evaluate((e) => e.scrollIntoView({ block: "center" }));
  await page.evaluate(async () => {
    const ends = document.getAnimations().filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime))); // 끝이 없는 움직임은 기다리지 않는다
    await Promise.all(ends.map((a) => a.finished.catch(() => null)));
    const ws = document.querySelector<HTMLElement>('[role="tablist"]');
    if (ws) ws.style.visibility = "hidden";
  });
  await save(page, name);
};
const WS = "yonsei";
const S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, WS);
const url = (scr: string, d: string) => `/#/${WS}/daily/${scr}?d=${d}`;
const dlg = (page: Page) => page.getByRole("dialog", { name: "이 달 마감" });
const side = (page: Page, name: string) => page.locator(".side").getByRole("link", { name }).click();
const closeBtn = (page: Page) => page.locator(".head").getByRole("button", { name: "이 달 마감" });
const list = (page: Page) => page.getByTestId("daily-closed-list");
/** 서버가 준 오늘만 바꾼다(끝나지 않은 달을 정해진 날짜로 보려고) */
const todayIs = (page: Page, today: string) => page.route("**/api", async (r) => {
  if (r.request().postDataJSON()?.action !== "dailySettingsGet") return r.fallback();
  const res = await r.fetch();
  await r.fulfill({ response: res, json: { ...(await res.json()), today } });
});

test("준비: 일일보고 켜기 · 시작 기준값 2026-02-10", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "dailyBaselineSave", { day: "2026-02-10", regular: 100, special: 10, separate: 5, memo: "가상 시작" });
});

test("A1 · B2: 설정을 먼저 연 뒤 달을 마감해도 '마감한 달'에 바로 · 앞 달이 열려 있으면 알리기만 · 풀면 목록에서 바로 빠짐", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("month", "2026-03-11"));
  await side(page, "일일보고 설정");
  await expect(list(page)).toContainText("마감한 달이 없습니다");
  await side(page, "월별 보고");
  await closeBtn(page).click();
  await expect(dlg(page)).toContainText("2026년 3월을 마감할까요?");
  await expect(page.getByTestId("daily-close-open")).toContainText("2026년 2월은 아직 마감하지 않았습니다. 이대로 마감해도 됩니다.");
  await expect(page.getByTestId("daily-close-left"), "지난 달에는 남은 날 글 없음").toHaveCount(0);
  await expect(dlg(page).getByRole("checkbox")).toHaveCount(0);
  await shot(page, "B2_앞달_열림_알림");
  await dlg(page).getByRole("button", { name: "마감", exact: true }).click();
  await expect(page.getByTestId("daily-closed")).toHaveText("마감된 달");
  await side(page, "일일보고 설정");
  await expect(list(page)).toContainText("2026년 3월");
  await expect(list(page).locator(".chip")).toHaveText("1개");
  await expect(page.getByTestId("daily-base-locked"), "기준값 칸도 바로 잠김").toBeVisible();
  await shot(page, "A1_설정_마감한달", '[data-testid="daily-closed-list"]');
  await side(page, "월별 보고");
  await page.locator(".head").getByRole("button", { name: "마감 풀기" }).click();
  await page.getByRole("dialog", { name: "마감 풀기" }).getByRole("button", { name: "마감 풀기" }).click();
  await expect(closeBtn(page)).toBeVisible();
  await side(page, "일일보고 설정");
  await expect(list(page)).toContainText("마감한 달이 없습니다");
});

test("B2: 앞 달을 모두 마감했으면 알림 없음 · 시작 기준값이 든 달도 알림 없음", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("month", "2026-02-20"));
  await closeBtn(page).click();
  await expect(dlg(page)).toContainText("2026년 2월을 마감할까요?");
  await expect(page.getByTestId("daily-close-open")).toHaveCount(0);
  await dlg(page).getByRole("button", { name: "마감", exact: true }).click();
  await expect(page.getByTestId("daily-closed")).toBeVisible();
  await page.goto(url("month", "2026-03-11"));
  await expect(closeBtn(page)).toBeVisible();
  await closeBtn(page).click();
  await expect(dlg(page)).toContainText("2026년 3월을 마감할까요?");
  await expect(page.getByTestId("daily-close-open")).toHaveCount(0);
  await dlg(page).getByRole("button", { name: "취소" }).click();
  expect((await call(request, "dailySettingsGet")).closed.map((c: J) => c.month)).toEqual(["2026-02-01"]);
});

test("B1: 끝나지 않은 달은 남은 날과 잠기는 것을 보이고 확인 칸을 눌러야 [마감] · 취소하면 마감 안 됨", async ({ page, request }) => {
  await todayIs(page, "2026-03-25");
  await openAs(page, "owner@test.kr", url("month", "2026-03-11"));
  const n = countSent(page, "dailyMonthClose");
  await closeBtn(page).click();
  const left = page.getByTestId("daily-close-left");
  await expect(left).toContainText("이 달은 아직 끝나지 않았습니다. 3월 31일까지 6일 남았습니다.");
  await expect(left).toContainText("오늘부터 3월 31일까지의 그날 줄과 비용도 넣을 수 없습니다");
  const go = dlg(page).getByRole("button", { name: "마감", exact: true });
  await expect(go).toBeDisabled();
  await shot(page, "B1_끝나지않은달_확인창");
  await dlg(page).getByRole("button", { name: "취소" }).click();
  await expect(dlg(page)).toHaveCount(0);
  await expect(closeBtn(page), "취소 뒤 다시 누를 수 있음").toBeEnabled();
  expect(n.n, "취소는 보내지 않음").toBe(0);
  await closeBtn(page).click();
  await dlg(page).getByRole("checkbox", { name: "3월이 아직 끝나지 않은 것을 확인했습니다" }).check();
  await go.dblclick();
  await expect(lastToast(page)).toContainText("마감했습니다");
  await expect(page.getByTestId("daily-closed")).toHaveText("마감된 달");
  expect(n.n, "두 번 눌러도 한 번").toBe(1);
  await call(request, "dailyMonthOpen", { month: "2026-03" });
});

test("A2: 0원 지출은 '저장됨'이 아니라 까닭을 보임 · 날짜를 옮길 때 물음 · 금액을 넣으면 저장 · 저장된 줄을 0으로 고쳐도 같음", async ({ page, request }) => {
  const DAY = "2026-04-14", saved = async () => (await call(request, "dailyDay", { day: DAY })).expenses.map((x: J) => x.amount);
  await openAs(page, "owner@test.kr", url("day", DAY));
  await page.getByRole("button", { name: "+ 지출 줄" }).click();
  const amt = page.getByLabel("비용 1번째 줄 금액"), why = page.getByTestId("daily-wait-x");
  await amt.fill("0");
  await amt.press("Tab");
  await expect(why).toHaveText("비용 1번째 줄은 0원이라 저장하지 않았습니다. 금액을 1원 이상 넣으세요(쓰지 않은 비용이면 이 줄을 삭제하세요).");
  await expect(page.getByTestId("daily-unsaved")).toHaveText("저장 안 된 줄 1개");
  await expect(page.locator(".head")).not.toContainText("저장됨");
  expect(await saved()).toEqual([]);
  await shot(page, "A2_0원_까닭", '[data-testid="daily-wait-x"]');
  await page.getByRole("button", { name: "다음 날" }).click();
  await page.getByRole("dialog", { name: "저장 안 된 줄" }).getByRole("button", { name: "취소" }).click();
  await amt.fill("5000");
  await amt.press("Tab");
  await expect.poll(saved).toEqual([5000]);
  await expect(why).toHaveCount(0);
  await amt.fill("0");
  await amt.press("Tab");
  await expect(why).toContainText("0원이라 저장하지 않았습니다");
  await expect(page.locator(".head").getByText("저장 안 됨")).toBeVisible();
  expect(await saved(), "서버 값은 그대로").toEqual([5000]);
  await amt.fill("7000");
  await amt.press("Tab");
  await expect.poll(saved).toEqual([7000]);
});

test("끝: 시험 DB 일일보고 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where area = 'daily' and workspace_id = '${WS}'`);
});
