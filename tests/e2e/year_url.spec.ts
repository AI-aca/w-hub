// 주소의 학년도(?y=)로 연 한 학년도 화면(틀65): 면접 › 공통과제(작업공간 B) · 모의면접 일정(두 작업공간).
//   앞서 본 해(2027)를 기억한 사람이 2028 주소를 열거나 새로 고치면 처음 그릴 때부터 고르기 · 자료 · 저장 대상이 모두 2028 이어야 한다.
//   고치기 전에는 화면을 먼저 그리고 나서 주소의 해를 넣어, 2027 것이 보이다가 첫 글자에서 2028 로 바뀌며 쓴 글이 알림 없이 버려졌다.
//   학생 목록 답과 화면 자료 답 가운데 어느 쪽이 늦어도 같아야 하므로 둘 다 늦춰 본다. 자료는 모두 가상. BEFORE=1 이면 고치기 전 화면에서 사진만.
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const BEFORE = !!process.env.BEFORE;
const OUT = `${process.env.SHOTS_DIR ?? "test-results/shots"}/year_url${BEFORE ? "/고치기전" : ""}`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
type J = Record<string, unknown>;
const db = testDb();
let owner = "";
const DAY = { weiz: { 2027: "2026-07-07", 2028: "2027-07-08" }, yonsei: { 2027: "2026-10-07", 2028: "2027-10-08" } } as const;
type Ws = keyof typeof DAY;

async function call(rq: APIRequestContext, ws: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: owner, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const year = (page: Page) => page.getByLabel("입시 학년도", { exact: true });
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
/** 2027 을 기억한 사람이 주소를 새로 엶(받은 링크 · 다른 창과 같음). late = 답을 늦출 요청 */
async function open(page: Page, ws: Ws, path: string, late = "admList") {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.route(API, async (r: Route) => {
    if ((r.request().postDataJSON() as J | null)?.action === late) await new Promise((x) => setTimeout(x, 1200));
    await r.continue();
  });
  await page.addInitScript(() => { if (location.protocol === "http:") for (const w of ["weiz", "yonsei"]) { const k = `whub.admission.year.owner@test.kr.${w}`; if (!localStorage.getItem(k)) localStorage.setItem(k, "2027"); } });
  const list = page.waitForResponse((x) => x.url() === API && (x.request().postDataJSON() as J | null)?.action === "admList", { timeout: 80_000 });
  await page.goto(`/#/${ws}/${path}`);
  await loginAs(page, "owner@test.kr", "원장"); // 받은 링크를 열고 로그인 — 그 주소가 그대로 열린다
  if (late === "admList" && !BEFORE) { // 학생 목록이 오기 전에도 다른 해가 보이면 안 됨
    await expect(year(page)).toHaveValue("2028", { timeout: 30_000 });
    await expect(page.locator(".content")).not.toContainText(/2027학년도|가상 2027/);
  }
  await (await list).finished();
  await expect(year(page)).toBeVisible({ timeout: 30_000 });
  await idle(page);
}
const task = (page: Page, n = 1) => page.getByLabel(`${n}번째 과제 내용`);
const asgRows = async (y: number) => (await db`select content from admission.assignments where workspace_id = 'yonsei' and school_year = ${y} order by sort, id`).map((r) => r.content);
const save = async (page: Page) => {
  await page.getByLabel("공통과제", { exact: true }).getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("공통과제를 저장했습니다");
  await expect(task(page), "저장 뒤 다시 받기까지 끝남").not.toHaveAttribute("readonly");
};

test.beforeAll(async ({ request }) => {
  test.setTimeout(200_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`;
  const cred = await (await request.get(`${SIGN}?email=owner%40test.kr&name=${encodeURIComponent("원장")}`)).text();
  owner = ((await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()) as { token: string }).token;
  const centers = (await call(request, "weiz", "me")).centers as { id: number; workspace_id: string }[];
  for (const ws of ["weiz", "yonsei"] as Ws[]) for (const y of [2027, 2028] as const) {
    const id = (await call(request, ws, "studentSave", { name: `가상해${y}${ws === "weiz" ? "갑" : "을"}`, center_id: centers.find((c) => c.workspace_id === ws)!.id, school_name: "가상해중학교" })).id;
    await call(request, ws, "studentTrackSave", { student_id: id, school_year: y });
    await call(request, ws, "admMockDaySave", { school_year: y, ...(ws === "weiz" ? { kind: "gifted" } : {}), day_date: DAY[ws][y], category: `가상 ${y} 일정`, start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["면접관 1"] });
    if (ws === "yonsei") await call(request, ws, "admAsgSave", { school_year: y, sig: "", items: [{ label: "공통과제 1", content: `가상 ${y} 과제` }] });
  }
});
test.afterAll(async () => { await db`update core.workspace_areas set ready = false where area = 'admission'`; await db.end(); });

test("공통과제: 2028 주소로 열면 처음부터 2028 · 붙여넣은 글이 남고 2028 로 저장 · 2027 은 그대로", async ({ page }) => {
  test.setTimeout(200_000);
  await open(page, "yonsei", "interview/assign?y=2028");
  await shot(page, "1_공통과제_2028주소로_연_직후");
  const LONG = "가상 붙여넣은 과제 글입니다. ".repeat(12).trim();
  if (BEFORE) {
    await expect(task(page), "고치기 전: 2027 것이 보임").toHaveValue("가상 2027 과제");
    await task(page).fill(LONG);
    await expect(task(page), "고치기 전: 붙여넣은 글이 버려짐").toHaveValue("가상 2028 과제");
    await shot(page, "2_공통과제_붙여넣은_직후");
    return;
  }
  await expect(year(page)).toHaveValue("2028");
  await expect(task(page)).toHaveValue("가상 2028 과제");
  await task(page).fill(LONG);
  await expect(task(page)).toHaveValue(LONG);
  await shot(page, "2_공통과제_붙여넣은_직후");
  await save(page);
  expect([await asgRows(2027), await asgRows(2028)]).toEqual([["가상 2027 과제"], [LONG]]);
  // 새로 고침: 글자 치기 첫 글자부터 남음
  await page.reload();
  await expect(task(page)).toHaveValue(LONG, { timeout: 30_000 });
  await task(page).press("End");
  await task(page).pressSequentially("가나다");
  await expect(task(page)).toHaveValue(`${LONG}가나다`);
  await save(page);
  // 새로 고침: [+ 과제 추가] 첫 번부터 남음
  await page.reload();
  await expect(task(page)).toHaveValue(`${LONG}가나다`, { timeout: 30_000 });
  await page.getByRole("button", { name: "+ 과제 추가" }).click();
  await task(page, 2).fill("가상 둘째 과제");
  await save(page);
  expect([await asgRows(2027), await asgRows(2028)]).toEqual([["가상 2027 과제"], [`${LONG}가나다`, "가상 둘째 과제"]]);
});

test("공통과제: 화면 자료가 늦게 와도 2028 · 왼쪽 고르기로 바꾸기와 그 뒤 새로 고침은 하던 대로 · 주소에 해가 없으면 기억한 해", async ({ page }) => {
  test.skip(BEFORE);
  test.setTimeout(200_000);
  await open(page, "yonsei", "interview/assign?y=2028", "admAsgSettings");
  await expect(year(page)).toHaveValue("2028");
  await expect(task(page)).toHaveValue(/가나다$/);
  await year(page).selectOption("2027");
  await expect(task(page)).toHaveValue("가상 2027 과제");
  await expect(page).toHaveURL(/y=2027/);
  await page.reload();
  await expect(task(page)).toHaveValue("가상 2027 과제", { timeout: 30_000 });
  await task(page).fill("가상 2027 고친 과제");
  await save(page);
  expect(await asgRows(2027)).toEqual(["가상 2027 고친 과제"]);
  // 같은 창에서 주소만 2028 로(뒤로 가기 · 주소 고쳐 적기)
  await page.evaluate(() => { location.hash = "#/yonsei/interview/assign?y=2028"; });
  await expect(task(page)).toHaveValue(/가나다$/);
  await page.goto("about:blank");
  await page.goto("/#/yonsei/interview/assign");
  await expect(year(page)).toHaveValue("2027", { timeout: 30_000 });
  await expect(task(page)).toHaveValue("가상 2027 고친 과제", { timeout: 30_000 });
});

for (const ws of ["weiz", "yonsei"] as Ws[]) {
  const k = ws === "weiz" ? "A" : "B";
  test(`모의면접 일정(작업공간 ${k}): 2028 주소로 열면 2028 일정 · [+ 날짜 추가]도 2028 로 저장 · 고르기는 하던 대로`, async ({ page }) => {
    test.setTimeout(200_000);
    const days = async (y: number) => (await db`select category from admission.mock_interview_days where workspace_id = ${ws} and school_year = ${y} order by id`).map((r) => r.category);
    const head = (y: number) => page.getByRole("heading", { name: new RegExp(`가상 ${y} 일정`) });
    const add = async (name: string, date: string) => {
      await page.getByRole("button", { name: "+ 날짜 추가" }).click();
      const d = page.getByRole("dialog");
      await d.getByLabel("날짜", { exact: true }).fill(date);
      await d.getByLabel("구분(선택)").fill(name);
      await d.getByRole("button", { name: "저장", exact: true }).click();
      await expect(d).toHaveCount(0);
    };
    await open(page, ws, "interview/mock?y=2028");
    await shot(page, `3_모의면접_${k}_2028주소로_연_직후`);
    if (BEFORE) {
      await expect(head(2027), "고치기 전: 2027 일정이 보임").toBeVisible();
      await add("가상 고치기 전 새 날짜", "2027-07-20");
      console.log(`고치기 전 작업공간 ${k} — 2027 화면에서 더한 날짜: 2027 =`, await days(2027), "2028 =", await days(2028));
      return;
    }
    await expect(year(page)).toHaveValue("2028");
    await expect(head(2028)).toBeVisible();
    await expect(head(2027)).toHaveCount(0);
    await add("가상 새 날짜", "2027-07-20");
    await expect(page.getByRole("heading", { name: /가상 새 날짜/ })).toBeVisible();
    await shot(page, `4_모의면접_${k}_날짜_추가_뒤`);
    expect([await days(2027), await days(2028)]).toEqual([["가상 2027 일정"], ["가상 2028 일정", "가상 새 날짜"]]);
    await page.reload();
    await expect(head(2028)).toBeVisible({ timeout: 30_000 });
    await year(page).selectOption("2027");
    await expect(head(2027)).toBeVisible();
    await add("가상 앞 해 새 날짜", "2026-07-21");
    expect([await days(2027), await days(2028)]).toEqual([["가상 2027 일정", "가상 앞 해 새 날짜"], ["가상 2028 일정", "가상 새 날짜"]]);
  });
}

test("다른 작업공간 주소로 옮겨도(조건 글이 같아도) 주소의 해로 · 생기부 목록도 같음", async ({ page }) => {
  test.skip(BEFORE);
  test.setTimeout(200_000);
  await open(page, "yonsei", "interview/mock?y=2028");
  await page.evaluate(() => { location.hash = "#/weiz/interview/mock?y=2028"; });
  await expect(page.getByRole("heading", { name: /가상 2028 일정/ })).toBeVisible({ timeout: 30_000 });
  await expect(year(page)).toHaveValue("2028");
  await expect(page).toHaveURL(/weiz\/interview\/mock\?.*y=2028/);
  await page.evaluate(() => { location.hash = "#/yonsei/record?y=2028"; });
  await expect(page.locator(".content table.t tbody tr").filter({ hasText: "가상해2028을" })).toHaveCount(1, { timeout: 30_000 });
  await expect(year(page)).toHaveValue("2028");
});
