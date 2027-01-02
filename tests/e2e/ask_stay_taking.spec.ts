// 학생이 풀고 있는 시험지의 문항 순서 · 비우기 · 시험지 삭제: 답을 기다리는 사이 다른 메뉴로 옮겼으면 묻지 않고, 하지 않았다고 알린다(할 일 142번). 쓴 글을 저장하다가 묻는 것(문항 고치기 · 붙여넣기)은 옮겼어도 묻는다 — diag_ask_stay.spec.ts.
//   서버는 처음 답에 물을 것만 주고 아무것도 바꾸지 않는다. 그래서 묻지 않으면 그대로여야 한다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, examCall, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";

const LOAD = { timeout: 30_000 }, NAME = "가상 푸는시험", TOLD = "화면을 옮기셔서 묻지 않았습니다. 하려던 일은 하지 않았습니다.", S: J = {};
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
test.beforeAll(async ({ playwright }) => {
  resetDb(); const rq = S.rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "ast"); S.p = await diagPaper(rq, S.T.owner, NAME, 40);
  const c = await diagIssue(rq, S.T.de, S.p.pid, "가상푸는중"); expect((await examCall(rq, "diagStart", { code: c.code, name: "가상푸는중" })).ok).toBe(true);
});
test.afterAll(() => S.rq.dispose());
const dlg = (p: Page, name: string) => p.getByRole("dialog", { name }), said = (p: Page) => p.locator("#toasts"), press = (p: Page, name: string, btn: string) => dlg(p, name).getByRole("button", { name: btn, exact: true }).click();
/** 지금 서버에 있는 것: 시험지와 문항의 차례 */
const now = async () => { const o = (a: string, b: J = {}) => apiCall(S.rq, a, b, S.T.owner, WS); return [((await o("bankPapers")).rows as J[]).some((x) => x.id === S.p.pid), ((await o("bankQuestions", { paper_id: S.p.pid })).questions as J[]).map((x) => x.id).join()]; };
const openPaper = async (p: Page) => { await p.getByTestId("diag-papers").locator("tr", { hasText: NAME }).getByRole("button", { name: /설정$/ }).click(LOAD); };

for (const [what, screen, action, go] of [
  ["문항 순서", "questions", "bankQuestionMove", (p: Page) => p.getByRole("button", { name: "3번 위로" }).click(LOAD)],
  ["시험지 비우기", "papers", "bankPaperClear", async (p: Page) => { await openPaper(p); await press(p, "시험지 고치기", "비우기"); await press(p, "시험지 비우기", "비우기"); }],
  ["시험지 삭제", "papers", "bankPaperDelete", async (p: Page) => { await openPaper(p); await press(p, "시험지 고치기", "삭제"); await press(p, "시험지 삭제", "삭제"); }],
] as const) test(`${what}(풀고 있는 시험지): 답을 기다리는 사이 옮기면 묻지 않고 알림, 그대로. 옮기지 않으면 물음`, async ({ page: p }) => {
  const was = await now(), ask = dlg(p, "풀고 있는 시험지"); await openAs(p, "owner@test.kr", `/#/${WS}/diag/${screen}?p=${S.p.pid}`, 45_000);
  await go(p); await expect(ask, "그대로 있으면 물음").toContainText("지금 풀고 있는 학생 1명", LOAD); await ask.getByRole("button", { name: "취소" }).click(); await expect(ask).toHaveCount(0); expect(await now()).toEqual(was);
  await p.reload(); await expect(p.getByTestId(screen === "papers" ? "diag-papers" : "diag-questions").locator("tbody tr").first()).toBeVisible(LOAD); const h = await holdNext(p, action); await go(p); await expect.poll(h.held, LOAD).toBe(true);
  await p.evaluate((x) => { location.hash = x; }, `#/${WS}/students`); if (screen === "papers") await press(p, "화면을 옮길까요?", "옮기기"); // 창이 열린 채 저장 중이면 먼저 묻는다
  await expect(p.locator("nav.menu a.on").filter({ hasText: "학생" })).toHaveCount(1, LOAD); h.free();
  await expect(said(p)).toContainText(TOLD, LOAD); await p.waitForTimeout(800); await expect(p.locator("dialog[open]")).toHaveCount(0); expect(await now(), "아무것도 바뀌지 않음").toEqual(was);
});
