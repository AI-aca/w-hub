// 온라인 진단 · 일일보고: 그사이 다른 분이 고쳐 받지 않은 저장의 붉은 알림이, 같은 것을 다시 저장해 되면 화면에서 걷히는가(다른 분의 저장은 서버로 진짜 넣는다).
//   자리마다의 갈래는 toast_done_diag_daily.spec.ts(브라우저 없이). 자료는 모두 지어낸 가상 자료.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 15_000 });
const shot = shooter("toast_done_diag"), S: J = {};
const both = async (p: Page, name: string) => { for (const [w, h] of [[1280, 800], [1707, 897]]) { await p.setViewportSize({ width: w, height: h }); await shot(p, `${name}_${w}`); } };
let call: (action: string, body?: J) => Promise<J>;
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "tdd");
  await apiCall(rq, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반" }, { name: "가상B반" }] }, S.T.owner, WS);
  S.p = await diagPaper(rq, S.T.owner, "가상 알림 시험지", 40);
  await diagTake(rq, S.T.de, S.p.pid, "가상알림생", { [S.p.q[0]]: "2", [S.p.q[2]]: "apple" }, "가상A반");
  S.att = (await apiCall(rq, "diagAttempts", { paper_id: S.p.pid }, S.T.de, WS)).rows[0].id;
  await rq.dispose();
});
test.beforeEach(({ request }) => { call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); });
const said = (p: Page, t: RegExp) => p.locator("#toasts .toast.bad:not(.out), .dlg-err, [role=alert]").filter({ hasText: t }).filter({ visible: true });

test("학급 평균: 다른 분이 먼저 고침 → 붉은 알림 → 확인하고 다시 [저장] → 걷힘", async ({ page }) => {
  await openAs(page, "tdd-de@test.kr", `/#/${WS}/diag/settings?t=avg`);
  const cell = page.getByLabel("가상A반 Listening"), save = page.getByTestId("diag-avg-save"), NO = /그사이 다른 분이 이 학년의 학급 평균을 고쳤습니다/;
  await expect(cell).toBeVisible();
  const d = await call("diagClassAvg"); // 다른 분: 다른 학급을 먼저 저장
  await call("diagClassAvgSave", { grade: "중2", stamp: d.stamps["중2"] ?? "", rows: [{ class_name: "가상B반", listening: 2, reading: 1, writing: 1, vocab: 1, grammar: 1, total: 6 }] });
  const yes = async () => { await save.click(); const q = page.getByRole("dialog", { name: "학급 평균 바꾸기" }); await q.getByRole("button", { name: "저장", exact: true }).click(); };
  await cell.fill("3"); await yes();
  await expect(said(page, NO)).toHaveCount(1); await both(page, "1_학급평균_전");
  await cell.fill("4"); await yes();
  await expect(page.locator("#toasts .toast.ok")).toContainText("저장했습니다.");
  await expect(said(page, NO)).toHaveCount(0); await both(page, "2_학급평균_뒤");
});

test("채점: 다른 분이 먼저 고침 → 붉은 알림 → 점수를 고쳐 다시 [저장] → 걷힘", async ({ page }) => {
  await openAs(page, "tdd-de@test.kr", `/#/${WS}/diag/grading?p=${S.p.pid}`);
  await page.getByRole("button", { name: "가상알림생 채점하기" }).click();
  const box = page.getByTestId("diag-grade-dlg"), save = page.getByTestId("diag-grade-save"), NO = /그사이 다른 분이 이 채점을 고쳤습니다/;
  await expect(box).toContainText("가상알림생");
  const g = await call("diagGradeGet", { attempt_id: S.att });
  await call("diagGradeSave", { attempt_id: S.att, ver: g.attempt.ver, scores: { [g.items[1].item_id]: 1 }, confirm: false });
  await page.getByTestId("diag-score-4").fill("2"); await save.click();
  await expect(said(page, NO).first()).toBeVisible(); await both(page, "3_채점_전");
  await page.getByTestId("diag-score-4").fill("3"); await save.click();
  await expect.poll(async () => (await call("diagGradeGet", { attempt_id: S.att })).items[3].score).toBe(3);
  await expect(said(page, NO)).toHaveCount(0); await both(page, "4_채점_뒤");
});

test("성적표의 [학급 저장]: 다른 분이 먼저 고침 → 붉은 알림 → 다시 골라 저장 → 걷힘", async ({ page }) => {
  await openAs(page, "tdd-de@test.kr", `/#/${WS}/diag/report?p=${S.p.pid}`);
  await page.getByTestId("diag-report-list").locator("tr", { hasText: "가상알림생" }).getByRole("button", { name: "보기" }).click();
  const v = page.getByRole("dialog", { name: "진단 성적표" }), cls = v.getByTestId("diag-report-class"), save = v.getByTestId("diag-report-class-save"), NO = /그사이 다른 분이 이 응시 기록을 고쳤습니다/;
  await expect(v.locator(".pv-pages")).toContainText("가상알림생");
  // 학급을 고르면 성적표를 새로 받으므로, 겹침은 고른 뒤 [학급 저장]을 누르기 전에 다른 분이 고친 때에 생긴다
  const pick = async () => {
    const fresh = page.waitForResponse((x) => x.request().method() === "POST" && (x.request().postDataJSON() as J | null)?.action === "diagReport"); await cls.selectOption("가상B반");
    const q = page.getByRole("dialog", { name: "학급 고르기" }); await expect(q.or(save.and(page.locator(":enabled"))).first()).toBeVisible(); if (await q.count()) await q.getByRole("button", { name: "고르기" }).click();
    await fresh; await expect(save).toBeEnabled();
  };
  await pick();
  const row = (await call("diagAttempts", { paper_id: S.p.pid })).rows[0]; await call("diagAttemptSave", { id: row.id, ver: row.ver, values: { test_date: "2026-12-01" } });
  await save.click();
  await expect(said(page, NO).first()).toBeVisible(); await both(page, "5_학급저장_전");
  await pick(); await save.click();
  await expect(v.getByTestId("diag-report-class-name").first()).toContainText("가상B반");
  await expect(said(page, NO)).toHaveCount(0); await both(page, "6_학급저장_뒤");
});
