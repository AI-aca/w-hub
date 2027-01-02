// 온라인 진단 › 점수 직접 넣기: [고치기]의 답을 기다리는 사이 시험지를 바꿈 → 바꾼 시험지 화면에 앞 시험지 학생의 기록이 열리지 않고, 이어 친 점수는 새 기록으로 들어간다(목록 115번).
//   전: 앞 학생의 기록이 '고치는 중'으로 열려, 거기에 새 이름 · 점수를 치고 저장하면 앞 학생의 기록이 바뀌었다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { heard, holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("diag_edit_paper");
let call: (a: string, b?: J) => Promise<J>, n = 0, one: { pid: number }, two: { pid: number };
test.beforeAll(async ({ playwright }) => { resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "ep"); await rq.dispose(); });
/** 걸음마다 새 시험지 둘과 첫 시험지의 기록 하나(3점) */
test.beforeEach(async ({ request, page }, info) => {
  call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); const k = info.title.split(" ")[0]; one = await diagPaper(request, S.T.owner, `가상 고침${k} 하나`, 40); two = await diagPaper(request, S.T.owner, `가상 고침${k} 둘`, 40);
  await call("diagManualSave", { client_key: `e2e${Date.now()}ep${n++}`, paper_id: one.pid, values: { taker_name: "가상앞학생", grade: "중2", class_name: "", test_date: "2026-12-30", mode: "sections", items: {}, sections: { Listening: 1, Reading: 2 } } });
  await page.setViewportSize({ width: 1707, height: 897 }); await openAs(page, "owner@test.kr", `/#/${WS}/diag/manual?p=${one.pid}`, 45_000); await listen(page); await expect(page.getByTestId("diag-man-list")).toContainText("가상앞학생", LOAD);
});
const recs = async (pid: number) => ((await call("diagAttempts", { paper_id: pid })).rows as J[]).map((r) => [r.taker_name, r.total]);
const edit = (p: Page) => p.getByTestId("diag-man-list").getByRole("button", { name: "고치기", exact: true }).click(), pick = (p: Page, pid: number) => p.getByTestId("diag-paper-pick").selectOption(String(pid));
const nm = (p: Page) => p.getByTestId("diag-man-name"), pt = (p: Page) => p.getByLabel("독해 점수", { exact: true }), busy = (p: Page) => p.getByText("고치는 중", { exact: true }), save = (p: Page) => p.getByTestId("diag-man-save").click();

test("1 [고치기]를 기다리는 사이 시험지를 바꿈 → 앞 기록이 열리지 않음 · 새 학생을 쳐 넣으면 바꾼 시험지에 새 기록 · 앞 학생의 기록은 그대로", async ({ page }) => {
  const h = await holdAnswers(page, ["diagGradeGet"]); await edit(page); await h.wait(1); await pick(page, two.pid); await expect(page.getByTestId("diag-man-list")).toContainText("아직 직접 넣은 기록이 없습니다.", LOAD); await h.free(); await page.waitForTimeout(1500);
  await expect.soft(busy(page), "앞 기록이 열리지 않음").toHaveCount(0); await expect.soft(nm(page)).toHaveValue(""); await shot(page, "1_바꾼시험지"); await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "1_바꾼시험지_1280");
  const sec = page.getByTestId("diag-man-sections"); if (await sec.getAttribute("aria-pressed") !== "true") await sec.click(); await nm(page).fill("가상새학생"); await pt(page).fill("1"); await save(page); await expect.poll(async () => (await heard(page)).join(" | "), LOAD).toMatch(/넣었습니다|저장했습니다/);
  expect.soft(await recs(one.pid), "앞 학생의 기록").toEqual([["가상앞학생", 3]]); expect(await recs(two.pid), "바꾼 시험지의 기록").toEqual([["가상새학생", 1]]);
});

test("2 영역별 기록의 둘째 답(성적표)을 기다리는 사이 시험지를 바꿈 · 받기가 실패함 → 열리지도 알리지도 않음", async ({ page }) => {
  const h = await holdAnswers(page, ["diagReport"]); await edit(page); await h.wait(1); await pick(page, two.pid); await h.free(); await page.waitForTimeout(1200); await expect.soft(busy(page)).toHaveCount(0); await expect.soft(nm(page)).toHaveValue(""); await quiet(page, "떠난 시험지의 일을 알리지 않음");
});

test("3 혼자일 때: 시험지를 바꾸지 않으면 전처럼 열려 고치고 저장됨 · 갔다가 돌아와 다시 눌러도 됨", async ({ page }) => {
  await pick(page, two.pid); await expect(page.getByTestId("diag-man-list")).toContainText("아직 직접 넣은 기록이 없습니다.", LOAD); await pick(page, one.pid); await expect(page.getByTestId("diag-man-list")).toContainText("가상앞학생", LOAD);
  await edit(page); await expect(busy(page)).toBeVisible(LOAD); await expect(nm(page)).toHaveValue("가상앞학생"); await pt(page).fill("1"); await save(page); await expect.poll(async () => (await heard(page)).join(" | "), LOAD).toContain("저장했습니다."); expect(await recs(one.pid)).toEqual([["가상앞학생", 2]]); expect(await recs(two.pid)).toEqual([]);
});
