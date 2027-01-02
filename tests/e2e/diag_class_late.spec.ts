// 온라인 진단 › 입장 코드 발급 창 · 응시 기록 [고치기] 창: 등록 학급을 받는 중에 열면, 받은 뒤에도 학년 · 학급이 글자 칸으로 남던 것(창이 다시 그려지지 않음). 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const shot = shooter("diag_class_late"), S: J = {};
const both = async (p: Page, name: string) => { for (const [w, h] of [[1280, 800], [1707, 897]]) { await p.setViewportSize({ width: w, height: h }); await shot(p, `${name}_${w}`); } };
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "dcl"); S.p = await diagPaper(rq, S.T.owner, "가상 학급 시험지", 40);
  await apiCall(rq, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반" }, { name: "가상B반" }] }, S.T.owner, WS);
  await diagTake(rq, S.T.de, S.p.pid, "가상고칠이", { [S.p.q[0]]: "2" }, "가상A반");
  await rq.dispose();
});

/** 등록 학급의 답을 붙들어 둠 → 돌려준 것을 부르면 놓아 줌 */
async function hold(page: Page): Promise<() => void> {
  let go = () => {}; const held = new Promise<void>((r) => { go = r; });
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action === "diagClassAvg") await held; await r.fallback(); });
  return () => go();
}

test("입장 코드 발급: 등록 학급을 받는 중에 창을 열어도, 받으면 창을 건드리지 않아도 학급이 고르기 칸으로 바뀌고 친 이름은 그대로", async ({ page }) => {
  const go = await hold(page);
  await openAs(page, "dcl-de@test.kr", `/#/${WS}/diag/sessions?p=${S.p.pid}`);
  await page.getByTestId("diag-issue").click();
  const d = page.getByRole("dialog", { name: "입장 코드 발급" });
  await d.getByTestId("diag-taker").fill("가상느린");
  await expect(d.locator("input[data-testid=diag-issue-class]")).toBeVisible(); await both(page, "1_받기_전");
  go();
  await expect(d.locator("select[data-testid=diag-issue-class]")).toBeVisible(); await both(page, "2_받은_뒤");
  await expect(d.getByTestId("diag-taker")).toHaveValue("가상느린");
  await d.getByTestId("diag-issue-grade").selectOption("중2"); await d.getByTestId("diag-issue-class").selectOption("가상B반");
  await d.getByTestId("diag-issue-go").click();
  await expect(page.getByTestId("diag-code")).toBeVisible();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(page.getByTestId("diag-sessions").locator("tr", { hasText: "가상느린" })).toContainText("가상B반");
});

test("응시 기록 [고치기]: 등록 학급을 받는 중에 창을 열어도, 받으면 고르기 칸으로 바뀌고 친 이름은 그대로 · 고른 학급이 저장됨", async ({ page }) => {
  const go = await hold(page);
  await openAs(page, "dcl-de@test.kr", `/#/${WS}/diag/attempts?p=${S.p.pid}`);
  await page.getByRole("button", { name: "가상고칠이 고치기" }).click();
  const d = page.getByRole("dialog", { name: "응시 기록 고치기" }), cls = d.locator("select[data-testid=diag-att-class]");
  await d.getByTestId("diag-att-name").fill("가상고친이");
  await expect(d.locator("input[data-testid=diag-att-class]")).toHaveValue("가상A반"); await both(page, "3_고치기_받기_전");
  go();
  await expect(cls).toBeVisible(); await expect(cls).toHaveValue("가상A반"); await both(page, "4_고치기_받은_뒤");
  await expect(d.getByTestId("diag-att-name")).toHaveValue("가상고친이");
  await cls.selectOption("가상B반"); await d.getByTestId("diag-att-save").click();
  await expect(page.getByTestId("diag-attempts").locator("tr", { hasText: "가상고친이" })).toContainText("가상B반");
});
