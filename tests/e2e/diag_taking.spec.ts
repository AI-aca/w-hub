// 온라인 진단 › 문항 관리 · 시험지 관리: 학생이 풀고 있는 시험지를 고칠 때 묻는 창. 자료는 모두 지어낸 가상 자료.
//   ① 문항 창: [취소]면 저장하지 않고 쓴 것이 창에 남음 · 묻는 사이 한 명 더 시작하면 새 수로 다시 물음 · [그래도 저장]이면 저장
//   ② 삭제 · 순서 · 붙여넣기 · 비우기 · 시험지 삭제 ③ 아무도 풀지 않으면 묻지 않음
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, examCall, WS } from "./diag_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("diag_taking");
const S: J = {};
const LOAD = { timeout: 15_000 };
const box = (page: Page) => page.getByRole("dialog", { name: "풀고 있는 시험지" });
const rows = (page: Page) => page.getByTestId("diag-questions").locator("tbody tr");
const qs = async (pid = S.p.pid) => (await apiCall(S.rq, "bankQuestions", { paper_id: pid }, S.T.owner, WS)).questions as J[];
const start = async (name: string, pid = S.p.pid) => { const c = await diagIssue(S.rq, S.T.de, pid, name); expect((await examCall(S.rq, "diagStart", { code: c.code, name })).ok).toBe(true); };
const open = (page: Page, scr = "questions", pid = S.p.pid) => openAs(page, "owner@test.kr", `/#/${WS}/diag/${scr}?p=${pid}`, 45_000);
/** 1707 · 1280 두 너비 사진 */
const shots = async (page: Page, name: string) => { for (const [w, h] of [[1280, 800], [1707, 897]]) { await page.setViewportSize({ width: w, height: h }); await shot(page, `${name}_${w}`); } };
/** 창의 글을 보고 [취소] → 닫힘 */
const says = async (page: Page, n: number, what: RegExp) => { await expect(box(page).getByText(`지금 풀고 있는 학생 ${n}명`)).toBeVisible(LOAD); await expect(box(page)).toContainText(what); await expect(box(page)).toContainText("아직 저장하지 않았습니다"); };
const no = (page: Page) => box(page).getByRole("button", { name: "취소" }).click(), yes = (page: Page) => box(page).getByRole("button", { name: "그래도 저장" }).click();
test.beforeEach(async ({ page, request }) => { S.rq = request; await page.setViewportSize({ width: 1707, height: 897 }); });

test("준비: 계정 · 가상 시험지", async ({ request }) => {
  S.T = await diagAccounts(request, "dtk");
  S.p = await diagPaper(request, S.T.owner, "가상 풀고 있는 시험지", 30);
});

test("③ 아무도 풀지 않으면 묻지 않고 저장", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "1번 고치기" }).click(LOAD);
  const q = page.getByRole("dialog", { name: "1번 문항 고치기" });
  await q.getByTestId("diag-q-score").fill("2.5"); await q.getByTestId("diag-q-save").click();
  await expect(q).toHaveCount(0, LOAD); await expect(box(page)).toHaveCount(0);
  expect((await qs())[0].score).toBe(2.5);
});

test("① 문항 고치기: 취소하면 저장하지 않고 쓴 것이 남음 · 묻는 사이 한 명 더 시작하면 새 수로 다시 물음 · [그래도 저장]", async ({ page }) => {
  await start("가상하나");
  await open(page);
  await page.getByRole("button", { name: "1번 고치기" }).click(LOAD);
  const q = page.getByRole("dialog", { name: "1번 문항 고치기" });
  await q.getByLabel("보기 2 정답").uncheck(); await q.getByLabel("보기 1 정답").check(); await q.getByTestId("diag-q-choice-3").fill("가상 고친 셋"); await q.getByTestId("diag-q-score").fill("4"); await q.getByTestId("diag-q-title").fill("가상 고친 질문");
  await q.getByTestId("diag-q-save").click();
  await says(page, 1, /정답: 새 정답으로 채점됩니다.*보기: 이미 고른 답이.*배점: 이미 시작한 학생은.*질문·지문·그림/s);
  await expect(box(page).getByRole("button", { name: "취소" })).toBeVisible(); await shots(page, "문항고치기");
  await page.keyboard.press("Enter"); // 창이 뜬 채로 엔터 = 저장하지 않음(기본은 취소)
  await expect(box(page)).toHaveCount(0); await expect(q).toBeVisible();
  await expect(q.getByTestId("diag-q-title")).toHaveText("가상 고친 질문"); await expect(q.getByTestId("diag-q-score")).toHaveValue("4"); await expect(q.getByTestId("diag-q-save")).toBeEnabled();
  expect([(await qs())[0].answer, (await qs())[0].score]).toEqual(["2", 2.5]);
  await expect(page.getByText("저장했습니다.", { exact: true })).toHaveCount(0);
  await q.getByTestId("diag-q-save").click(); await says(page, 1, /정답/);
  await start("가상둘");
  await yes(page); await says(page, 2, /그사이 시작한 학생이 있어 1명에서 2명이 되었습니다/); await shots(page, "그사이늘어남");
  expect((await qs())[0].answer).toBe("2");
  await yes(page); await expect(q).toHaveCount(0, LOAD); await expect(page.getByText("저장했습니다.", { exact: true })).toBeVisible(LOAD);
  expect([(await qs())[0].answer, (await qs())[0].score, (await qs())[0].choices[2]]).toEqual(["1", 4, "가상 고친 셋"]);
});

test("② 삭제 · 순서 · 붙여넣기: 취소하면 그대로, [그래도 저장]이면 됨", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "3번 위로" }).click(LOAD); await says(page, 2, /문항 순서: 답과 채점은 달라지지 않습니다/); await shots(page, "순서"); await no(page);
  await expect(rows(page).nth(2)).toContainText("가상 독해 질문"); await expect(page.getByRole("button", { name: "3번 위로" })).toBeEnabled();
  await page.getByRole("button", { name: "3번 위로" }).click(); await yes(page); await expect(rows(page).nth(1)).toContainText("가상 독해 질문", LOAD);
  await page.getByRole("button", { name: "4번 고치기" }).click();
  const q = page.getByRole("dialog", { name: "4번 문항 고치기" }), del = async () => { await q.getByRole("button", { name: "삭제", exact: true }).click(); await page.getByRole("dialog", { name: "문항 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(); };
  await del(); await says(page, 2, /이 문항이 0점이 되고 만점은 그대로입니다/); await shots(page, "삭제"); await no(page); await expect(q).toBeVisible(); expect((await qs()).length).toBe(4);
  await del(); await yes(page); await expect(q).toHaveCount(0, LOAD); await expect(rows(page)).toHaveCount(3);
  await page.getByTestId("diag-paste-new").click();
  const p = page.getByRole("dialog", { name: "붙여 넣어 한꺼번에 추가" }); await p.locator("textarea").first().fill("1. 가상 더한 질문\n① 하나\n② 둘\n정답: ②"); await p.getByTestId("diag-paste-save").click();
  await says(page, 2, /추가한 문항이 나오지 않습니다/); await no(page); await expect(p).toBeVisible(); expect((await qs()).length).toBe(3);
  await p.getByTestId("diag-paste-save").click(); await yes(page); await expect(p).toHaveCount(0, LOAD); await expect(rows(page)).toHaveCount(4);
});

test("② 시험지 비우기 · 삭제: 취소하면 그대로, [그래도 저장]이면 됨", async ({ page }) => {
  await open(page, "papers");
  const line = page.getByTestId("diag-papers").locator("tr", { hasText: "가상 풀고 있는 시험지" }), d = page.getByRole("dialog", { name: "시험지 고치기" });
  const press = async (name: string, title: string) => { if (!await d.count()) await line.getByRole("button", { name: /설정$/ }).click(LOAD); await d.getByRole("button", { name, exact: true }).click(); await page.getByRole("dialog", { name: title }).getByRole("button", { name, exact: true }).click(); };
  await press("비우기", "시험지 비우기"); await says(page, 2, /모든 문항이 0점이 되고 만점은 그대로입니다/); await shots(page, "비우기"); await no(page); expect((await qs()).length).toBe(4);
  await press("비우기", "시험지 비우기"); await yes(page); await expect(page.getByText("시험지를 비웠습니다.", { exact: true })).toBeVisible(LOAD); expect((await qs()).length).toBe(0);
  await press("삭제", "시험지 삭제"); await says(page, 2, /그대로 풀고 낼 수 있습니다/); await no(page); await expect(line).toHaveCount(1);
  await press("삭제", "시험지 삭제"); await yes(page); await expect(page.getByText("시험지를 삭제했습니다.", { exact: true })).toBeVisible(LOAD); await expect(line).toHaveCount(0);
});
