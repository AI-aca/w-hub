// 일일보고 걷기(작업공간 B, 12-22): 선생님 일 차례 그대로 한 번에 — 입력 권한이 그날 줄 · 비용 줄을 쓰고(저장) → 월별 '이 달 모든 줄'·주별에서 보고(목록)
//   → 날짜 링크로 그 날에 돌아와 수강료를 고치고 바뀐 내역에서 확인(고치기) → 열람 권한 계정으로 같은 날 · 같은 달을 봄(잠김 · 같은 값).
// 자료는 모두 지어낸 가상 자료(가상걷기학생01 · 가상걷기중). 날짜는 지난 날(2026-04)로 고정. 영역은 이 시험 DB 에서만 켠다.
// 사진(1707×960)은 SHOTS_DIR 아래 daily_walk_b/.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, repCounts, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
const S: J = {};
const WS = "yonsei";
const START = "2026-04-01", DAY = "2026-04-14";
const call = (rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> => apiCall(rq, action, body, tk, WS);
const dayUrl = (d: string) => `/#/${WS}/daily/day?d=${d}`;
const cell = (page: Page, n: number, f: string) => page.getByLabel(`${n}번째 줄 ${f}`, { exact: true });
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.mouse.move(1, 1);
  await page.screenshot({ path: `${shots}/daily_walk_b/${name}.png` });
};
const dbRows = async () => await db`select kind, sub, course, student_name, amount, grade, school_name, deleted_at is not null as deleted from daily.entries
  where workspace_id = ${WS} and day = ${DAY}::date order by id`;

test("준비: 작업공간 B 일일보고 켜기 · 입력 · 열람 · 관리 가상 계정 · 시작 기준값(04-01 정규 100 · 특강 10 · 별도 5)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  for (const [k, e, role] of [["ed", "dw-ed@test.kr", "editor"], ["vw", "dw-vw@test.kr", "viewer"], ["ad", "dw-ad@test.kr", "admin"]] as const) {
    await token(request, e, `가상${k}`);
    await call(request, "userSave", { email: e, name: `가상${k}`, status: "approved", memberships: [{ workspace_id: WS, area: "daily", role, center_ids: null }] });
    S[k] = await token(request, e, `가상${k}`);
  }
  await call(request, "dailyBaselineSave", { day: START, regular: 100, special: 10, separate: 5, memo: "가상 시작" }, S.ad);
});

test("걷기: 쓰기 → 저장 → 목록(월별 · 주별) → 고치기(바뀐 내역) → 열람 계정에서 보기", async ({ page, request, browser }) => {
  test.setTimeout(180_000);
  // ① 쓰기: 입력 권한 선생님이 그 날 일별 보고에서 '+ 그날 줄' → 신규 정규 학생 한 줄 + 비용 한 줄
  await openAs(page, "dw-ed@test.kr", dayUrl(DAY));
  await expect(page.locator("h1.title")).toHaveText("일별 보고");
  await expect.poll(() => repCounts(page, "당일 학생수")).toEqual([100, 10, 5, 115]);
  await page.locator(".head").getByRole("button", { name: "+ 그날 줄" }).click();
  await cell(page, 1, "유형").selectOption("regular");
  await cell(page, 1, "학생").fill("가상걷기학생01");
  await cell(page, 1, "학생").press("Tab");
  await cell(page, 1, "수강료").fill("300,000");
  await cell(page, 1, "수강료").press("Tab");
  await cell(page, 1, "학년").selectOption("2");
  await cell(page, 1, "학교").fill("가상걷기중");
  await cell(page, 1, "학교").press("Tab");
  await page.locator(".card").filter({ has: page.getByRole("heading", { name: "비용 지출" }) }).getByRole("button", { name: "+ 지출 줄" }).click();
  await page.getByLabel("비용 1번째 줄 금액").fill("42000");
  await page.getByLabel("비용 1번째 줄 금액").press("Tab");
  await page.getByLabel("비용 1번째 줄 내용").fill("가상 교재");
  await page.getByLabel("비용 1번째 줄 내용").press("Tab");
  // ② 저장: 머리 '저장됨' · DB 에 쓴 그대로 · 학생수 101
  await expect.poll(async () => (await dbRows()).map((r) => [r.kind, r.sub, r.course, r.student_name, r.amount, r.grade, r.school_name])
    , { timeout: 15_000 }).toEqual([["in", "new", "regular", "가상걷기학생01", 300000, 2, "가상걷기중"]]);
  await expect.poll(async () => (await db`select amount, note from daily.expenses where workspace_id = ${WS} and day = ${DAY}::date and deleted_at is null`).map((x) => [x.amount, x.note]))
    .toEqual([[42000, "가상 교재"]]);
  await expect(page.locator(".savest.ok")).toHaveText("저장됨");
  await expect.poll(() => repCounts(page, "당일 학생수")).toEqual([101, 10, 5, 116]);
  await expect(page.getByTestId("daily-sum")).toContainText("비용 지출 42,000원");
  await shot(page, "01_일별_쓰고_저장");
  // 새로 열어도 그대로(저장된 값을 다시 받음)
  await page.reload();
  await expect(cell(page, 1, "학생")).toHaveValue("가상걷기학생01");
  await expect(cell(page, 1, "수강료")).toHaveValue("300,000");
  // ③ 목록: 월별 보고 '이 달 모든 줄'에 그 줄 · 당월 학생수 101 · 비용 지출 · 주별 보고의 이번 주 변화
  await page.locator(".side").getByRole("link", { name: "월별 보고" }).click();
  await expect(page.locator("h1.title")).toHaveText("월별 보고");
  const rows = page.getByTestId("daily-month-rows");
  await expect(rows.locator("tbody tr")).toHaveCount(1);
  await expect(rows.locator("tbody tr").first()).toContainText("가상걷기학생01");
  await expect(rows.locator("tbody tr").first()).toContainText("300,000");
  await expect.poll(() => repCounts(page, "당월 학생수")).toEqual([101, 10, 5, 116]);
  await expect(page.getByTestId("daily-kpis")).toContainText("비용 지출");
  await expect(page.getByTestId("daily-kpis")).toContainText("42,000원");
  await shot(page, "02_월별_목록");
  const mres = await call(request, "dailyMonth", { day: DAY }, S.ed);
  expect(["regular", "special", "separate", "total"].map((k) => mres.report.cur[k])).toEqual([101, 10, 5, 116]);
  await page.locator(".side").getByRole("link", { name: "주별 보고" }).click();
  await expect(page.locator("h1.title")).toHaveText("주별 보고");
  await expect.poll(() => repCounts(page, "주 끝 학생수")).toEqual([101, 10, 5, 116]);
  await shot(page, "03_주별");
  // ④ 고치기: 월별 목록의 날짜 링크 → 그 날 일별 → 수강료 300,000 → 280,000 · 바뀐 내역에 남음
  await page.locator(".side").getByRole("link", { name: "월별 보고" }).click();
  await page.getByTestId("daily-month-rows").locator("tbody tr").first().getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/daily/day\\?d=${DAY}`));
  await cell(page, 1, "수강료").fill("280,000");
  await cell(page, 1, "수강료").press("Tab");
  await expect.poll(async () => (await dbRows()).map((r) => r.amount)).toEqual([280000]);
  await expect(page.locator(".savest.ok")).toHaveText("저장됨");
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  const drawer = page.getByRole("dialog", { name: "바뀐 내역" });
  await expect(drawer.getByRole("row").filter({ hasText: "금액" }).first()).toContainText("300,000 → 280,000"); // 금액은 쉼표(12-22 걷기 흠 — 전에는 300000 → 280000)
  await expect(drawer).toContainText("가상걷기학생01");
  await shot(page, "04_고침_바뀐내역");
  await drawer.getByRole("button", { name: "닫기", exact: true }).click();
  // ⑤ 열람 권한 계정: 같은 날 — 고친 값이 보이고 칸 · 단추가 잠김(까닭) · 같은 달 목록도 같은 값
  const vp = await (await browser.newContext({ baseURL: `${WEB}/`, locale: "ko-KR", viewport: { width: 1707, height: 960 } })).newPage(); // 다른 계정은 새 창(앞 계정 로그인이 남지 않게)
  await openAs(vp, "dw-vw@test.kr", dayUrl(DAY));
  await expect(cell(vp, 1, "학생")).toHaveValue("가상걷기학생01");
  await expect(cell(vp, 1, "수강료")).toHaveValue("280,000");
  await expect(cell(vp, 1, "수강료")).toBeDisabled();
  await expect(vp.getByTestId("daily-lock")).toContainText("보기만 할 수 있는 권한(열람)입니다");
  await expect(vp.locator(".head").getByRole("button", { name: "+ 그날 줄" })).toHaveCount(0);
  await expect(vp.getByRole("button", { name: "1번째 줄 삭제" })).toHaveCount(0);
  await expect.poll(() => repCounts(vp, "당일 학생수")).toEqual([101, 10, 5, 116]);
  await expect(vp.getByTestId("daily-sum")).toContainText("비용 지출 42,000원");
  await shot(vp, "05_열람_일별");
  await vp.locator(".side").getByRole("link", { name: "월별 보고" }).click();
  await expect(vp.getByTestId("daily-month-rows").locator("tbody tr").first()).toContainText("280,000");
  await expect(vp.locator(".side").getByRole("link", { name: "일일보고 설정" })).toHaveCount(0);
  await shot(vp, "06_열람_월별");
  await vp.context().close();
  // 열람 권한은 서버도 막음(화면만 잠근 것이 아님)
  const [row] = await db`select id::int as id, ver from daily.entries where workspace_id = ${WS} and day = ${DAY}::date`;
  const r = await (await request.post(API, { headers: { origin: WEB }, data: { action: "dailyEntrySave", token: S.vw, ws: WS, id: row.id, ver: row.ver, values: { amount: 1 } } })).json();
  expect(r.ok).toBe(false);
  expect((await dbRows()).map((x) => x.amount)).toEqual([280000]);
});

test("끝: 시험 DB 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = '${WS}' and area = 'daily'`);
});
