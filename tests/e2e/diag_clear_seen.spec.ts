// 온라인 진단 › 시험지 창의 [학생 기록 비우기](틀378): 창을 연 사이 시작하거나 낸 학생이 있으면 비우지 않고 지금 수를 알린 뒤 다시 묻는다.
//   전: 창에는 1건인데 그사이 시작한 학생의 기록까지 비워지고 풀던 시험이 끊겼다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, diagTake, examCall, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { heard, holdAnswers, listen } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("diag_clear_seen");
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => { resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "cs"); await rq.dispose(); });
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
const rows = async (pid: number) => ((await call("diagAttempts", { paper_id: pid })).rows as J[]).map((r) => r.taker_name as string).sort();
const box = (p: Page) => p.getByRole("dialog", { name: "학생 기록 비우기" }), go = (p: Page) => box(p).getByTestId("diag-records-go"), typed = (p: Page) => box(p).getByTestId("diag-records-name");
/** 시험지 창 → [학생 기록 비우기] 창(센 수가 보일 때까지) */
const open = async (p: Page, name: string, n: number) => {
  await openAs(p, "cs-owner@test.kr", `/#/${WS}/bank/papers`, 45_000); await listen(p);
  await p.getByTestId("diag-papers").getByRole("button", { name: `${name} 설정`, exact: true }).click(LOAD); await p.getByRole("dialog", { name: "시험지 고치기" }).getByTestId("diag-records-open").click();
  await expect(box(p).locator(".diag-lead")).toContainText(`응시 기록 ${n}건`, LOAD); await typed(p).fill(name);
};

test("1 창을 연 사이 다른 학생이 시작함 → 비우지 않고 지금 수를 알림 · 풀던 학생은 끝까지 냄 · 확인하고 다시 누르면 비움", async ({ page, request }) => {
  const nm = "가상 비움하나", p = await diagPaper(request, S.T.owner, nm, 40); await diagTake(request, S.T.de, p.pid, "가상먼저", {}); const c = await diagIssue(request, S.T.de, p.pid, "가상나중"); await open(page, nm, 1); await shot(page, "1_연창");
  const s = await examCall(request, "diagStart", { code: c.code, name: "가상나중" }); expect(s.ok).toBe(true); await go(page).click();
  await expect.soft(box(page).getByRole("alert"), "까닭").toContainText("창을 연 사이 기록이 바뀌어 비우지 않았습니다.", LOAD); await expect.soft(box(page).getByRole("alert")).toContainText("응시 기록 1건 → 2건"); await shot(page, "1_되물음"); expect.soft(await rows(p.pid), "아무것도 비우지 않음").toEqual(["가상나중", "가상먼저"]);
  expect.soft((await examCall(request, "diagSubmit", { session: s.session, answers: {} })).ok, "풀던 학생이 냄").toBe(true);
  await expect(box(page).locator(".diag-lead")).toContainText("응시 기록 2건"); await expect.soft(go(page), "이름을 다시 적어야 켜짐").toBeDisabled(); await page.setViewportSize({ width: 1280, height: 720 }); await shot(page, "1_되물음_1280");
  await typed(page).fill(nm); await go(page).click(); await expect.soft(box(page).getByRole("alert"), "그사이 냄 → 한 번 더").toContainText("다시 쓸 수 없게 될 코드 1개 → 0개", LOAD); await typed(page).fill(nm); await go(page).click(); await expect(box(page)).toHaveCount(0, LOAD);
  expect.soft((await heard(page)).join(" | ")).toContain("응시 기록 2건을 비웠습니다."); expect(await rows(p.pid)).toEqual([]);
});

test("2 비우는 답이 늦은 사이 학생이 시작함(비운 뒤) → 그 학생의 기록은 남음 · 창은 답을 기다림", async ({ page, request }) => {
  const nm = "가상 비움둘", p = await diagPaper(request, S.T.owner, nm, 40); await diagTake(request, S.T.de, p.pid, "가상먼저", {}); await open(page, nm, 1); const h = await holdAnswers(page, ["bankRecordsClear"]); await go(page).click(); await h.wait(1); await expect.soft(go(page)).toBeDisabled();
  await diagTake(request, S.T.de, p.pid, "가상뒤에", {}); await h.free(); await expect(box(page)).toHaveCount(0, LOAD); expect.soft((await heard(page)).join(" | ")).toContain("응시 기록 1건을 비웠습니다."); expect(await rows(p.pid)).toEqual(["가상뒤에"]);
});

test("3 혼자일 때: 바뀐 것이 없으면 한 번에 비우고 더 묻지 않음 · 되살리기도 전과 같음", async ({ page, request }) => {
  const nm = "가상 비움셋", p = await diagPaper(request, S.T.owner, nm, 40); await diagTake(request, S.T.de, p.pid, "가상하나", {}); await diagTake(request, S.T.de, p.pid, "가상둘", {}); await open(page, nm, 2); await go(page).click(); await expect(box(page)).toHaveCount(0, LOAD);
  expect.soft((await heard(page)).join(" | ")).toContain("응시 기록 2건을 비웠습니다."); expect.soft(await rows(p.pid)).toEqual([]); const t = ((await call("bankTrash", { paper_id: p.pid })).rows as J[]).find((x) => x.kind === "records")!; await call("bankTrashRestore", { id: t.id }); expect(await rows(p.pid)).toEqual(["가상둘", "가상하나"]);
});
