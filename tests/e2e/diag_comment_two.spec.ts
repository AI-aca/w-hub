// 온라인 진단 › 성적표 보기 창의 코멘트: 총평을 쓰는 사이 다른 분이 같은 칸을 고침 → 다른 칸을 저장한 답(또는 AI 로 만든 답)에 새 글이 실려 와도 묻지 않고 덮지 않는다(목록 98).
//   다른 분의 글이 그 칸 아래에 보이고, 내 글로 바꿀지 그대로 둘지 고른다. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { holdAnswers } from "./slow_kit";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 150_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("diag_comment_two");
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "cw"); S.p = await diagPaper(rq, S.T.owner, "가상 코멘트시험", 40);
  for (const k of [1, 2, 3, 4, 5]) await diagTake(rq, S.T.de, S.p.pid, `가상글${k}`, { [S.p.q[0]]: "2", [S.p.q[1]]: "1,3" }, "");
  const rows = (await apiCall(rq, "diagAttempts", { paper_id: S.p.pid }, S.T.owner, WS)).rows as J[]; for (const r of rows) S[r.taker_name] = r.id; await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });
const list = async (id: number): Promise<J[]> => (await call("diagReport", { attempt_id: id })).comments;
const text = async (id: number, kind: string) => (await list(id)).find((c) => c.kind === kind)?.body ?? "";
/** 다른 분(원장)이 그 칸을 고침 */
const other = async (id: number, kind: string, body: string) => { const c = (await list(id)).find((x) => x.kind === kind); const r = await call("diagCommentSave", { attempt_id: id, kind, section: "", body, ver: c?.ver ?? 0 }); expect(r.conflict).toBeFalsy(); };
const open = async (p: Page, name: string) => {
  await openAs(p, "cw-de@test.kr", `/#/${WS}/diag/report?p=${S.p.pid}`, 45_000); await p.getByTestId("diag-report-list").locator("tr", { hasText: name }).getByRole("button", { name: "보기" }).click();
  const v = p.getByRole("dialog", { name: "진단 성적표" }); await expect(v.locator(".pv-pages")).toContainText(name, LOAD); return v;
};
const box = (p: Page, k: string) => p.getByTestId(`diag-comment-${k}`), theirs = (p: Page, k: string) => p.getByTestId(`diag-comment-theirs-${k}`);
// 앞 저장의 알림(2.5초)이 접힌 뒤 누른다: 알림이 단추 위에 걸치는데, 시험이 그 자리를 거듭 누르려 하면 마우스가 알림에 올라가 접히지 않는다
const save = async (p: Page, k: string) => { await p.mouse.move(2, 2); await expect(p.locator("#toasts :is(.toast.ok, .toast.warn)")).toHaveCount(0, LOAD); await p.locator(`.dr-edit:has([data-testid=diag-comment-${k}])`).getByRole("button", { name: "저장", exact: true }).click(); };

test("1 총평을 쓰는 중에 선생님 한마디를 저장함 → 그사이 다른 분이 고친 총평을 덮지 않고 그 글을 보임 → [내 글로 바꾸기]", async ({ page }) => {
  const id = S.가상글1; await other(id, "overall", "가상 처음 총평"); await open(page, "가상글1"); await expect(box(page, "overall")).toHaveValue("가상 처음 총평"); await box(page, "overall").fill("가상 내가 길게 쓴 총평"); await other(id, "overall", "가상 다른 분이 고친 총평");
  await box(page, "note").fill("가상 한마디"); await save(page, "note"); await expect.poll(() => text(id, "note"), LOAD).toBe("가상 한마디"); await page.waitForTimeout(1000); await expect.soft(box(page, "overall"), "쓰던 글 그대로").toHaveValue("가상 내가 길게 쓴 총평");
  await save(page, "overall"); await page.waitForTimeout(2500); await box(page, "overall").scrollIntoViewIfNeeded(); await shot(page, "1_다른분글"); expect.soft(await text(id, "overall"), "묻지 않고 덮지 않음").toBe("가상 다른 분이 고친 총평"); await page.setViewportSize({ width: 1280, height: 800 }); await box(page, "overall").scrollIntoViewIfNeeded(); await shot(page, "1_다른분글_1280"); await page.setViewportSize({ width: 1707, height: 897 });
  await expect(theirs(page, "overall"), "새 글이 그 칸 아래에").toContainText("가상 다른 분이 고친 총평"); await expect.soft(page.getByTestId("diag-comment-err-overall")).toContainText("그사이 다른 분이 이 코멘트를 고쳤습니다");
  await theirs(page, "overall").getByRole("button", { name: "내 글로 바꾸기" }).click(); await expect.poll(() => text(id, "overall"), LOAD).toBe("가상 내가 길게 쓴 총평"); await expect(theirs(page, "overall")).toHaveCount(0, LOAD); await expect.soft(page.getByTestId("diag-comment-err-overall")).toHaveCount(0);
  await page.getByTestId("diag-comment-hist-overall").click(); await expect.soft(page.getByTestId("diag-comment-hists-overall"), "덮은 글은 바뀐 내역에").toContainText("가상 다른 분이 고친 총평", LOAD);
});

test("2 [다른 분 글로 두기] → 칸에 그 글 · 저장하지 않은 것이 없음 · 이어 고치면 그 글 위에 저장", async ({ page }) => {
  const id = S.가상글2; await open(page, "가상글2"); await box(page, "overall").fill("가상 내 글"); await other(id, "overall", "가상 다른 분 글"); await save(page, "overall"); await expect(theirs(page, "overall")).toContainText("가상 다른 분 글", LOAD); await expect.soft(box(page, "overall")).toHaveValue("가상 내 글");
  await theirs(page, "overall").getByRole("button", { name: "다른 분 글로 두기" }).click(); await expect(box(page, "overall")).toHaveValue("가상 다른 분 글"); await expect.soft(theirs(page, "overall")).toHaveCount(0); await expect.soft(page.getByTestId("diag-comment-err-overall")).toHaveCount(0);
  await box(page, "overall").fill("가상 다른 분 글에 더함"); await save(page, "overall"); await expect.poll(() => text(id, "overall"), LOAD).toBe("가상 다른 분 글에 더함"); await expect.soft(theirs(page, "overall")).toHaveCount(0);
});

test("3 다른 칸을 [AI 로 다시 만들기] 한 답(가짜)에 다른 분의 총평이 실려 옴 → 덮지 않음", async ({ page }) => {
  const id = S.가상글3; await other(id, "note", "가상 처음 한마디");
  // 시험 환경은 AI 를 꺼 두어 단추가 잠긴다 — 성적표 답에서 잠근 까닭만 지운다(AI 를 부르는 답은 아래에서 가짜로)
  await page.route(`${API}**`, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== "diagReport") return r.fallback(); const x = await r.fetch(), d = await x.json() as J; await r.fulfill({ response: x, json: { ...d, comment_ai: null, attempt: { ...d.attempt, total: d.attempt.total ?? 3 } } }); });
  await open(page, "가상글3"); await box(page, "note").fill("가상 내 한마디"); await other(id, "note", "가상 다른 분 한마디");
  await page.route(`${API}**`, async (r) => ((r.request().postDataJSON() as J | null)?.action === "diagCommentAi" ? r.fulfill({ json: { ok: true, comments: await list(id) } }) : r.fallback()));
  const b = page.getByTestId("diag-comment-ai-overall"); await expect(b).toBeEnabled(LOAD); await b.click(); await page.getByRole("dialog", { name: "AI 코멘트 만들기" }).getByRole("button", { name: "만들기", exact: true }).click(); await page.waitForTimeout(1500);
  await save(page, "note"); await page.waitForTimeout(2000); expect.soft(await text(id, "note")).toBe("가상 다른 분 한마디"); await expect.soft(theirs(page, "note")).toContainText("가상 다른 분 한마디"); await expect.soft(box(page, "note")).toHaveValue("가상 내 한마디");
});

test("4 혼자: 저장 답이 늦은 사이 더 쓰고 다른 칸도 저장 → 부딪힌다고 하지 않고 마지막 글이 들어감", async ({ page }) => {
  const id = S.가상글4; await open(page, "가상글4"); await box(page, "overall").fill("가상 혼자 하나"); const h = await holdAnswers(page, ["diagCommentSave"]); await save(page, "overall"); await h.wait(1); await box(page, "overall").fill("가상 혼자 둘"); await box(page, "note").fill("가상 혼자 한마디"); await h.free(); await page.waitForTimeout(1500);
  await expect.soft(box(page, "overall")).toHaveValue("가상 혼자 둘"); await expect.soft(theirs(page, "overall")).toHaveCount(0); await save(page, "note"); await expect.poll(() => text(id, "note"), LOAD).toBe("가상 혼자 한마디"); await page.waitForTimeout(800); await save(page, "overall"); await expect.poll(() => text(id, "overall"), LOAD).toBe("가상 혼자 둘");
  await expect.soft(theirs(page, "overall")).toHaveCount(0); await expect.soft(page.getByTestId("diag-comment-err-overall")).toHaveCount(0);
});

test("5 다른 분이 똑같은 글을 먼저 저장함 → 고르라고 하지 않고 · 이어 고치면 그 글 위에 저장 · 부딪힌 적이 없는 듯 다음 글도 들어감", async ({ page }) => {
  const id = S.가상글5; await open(page, "가상글5"); await box(page, "overall").fill("가상 같은 글"); await other(id, "overall", "가상 같은 글"); await save(page, "overall"); await page.waitForTimeout(1500); await shot(page, "5_같은글");
  await expect.soft(page.getByTestId("diag-comment-err-overall"), "고를 글이 없는데 고르라고 하지 않음").toHaveCount(0); await expect.soft(theirs(page, "overall")).toHaveCount(0); await expect.soft(box(page, "overall")).toHaveValue("가상 같은 글");
  await box(page, "overall").fill("가상 같은 글에 더함"); await expect.soft(theirs(page, "overall")).toHaveCount(0); await save(page, "overall"); await expect.poll(() => text(id, "overall"), LOAD).toBe("가상 같은 글에 더함");
});
