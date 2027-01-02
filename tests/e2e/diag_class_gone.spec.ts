// 온라인 진단 설정 › 학급 목록: 내가 고치던 학급을 그사이 다른 분이 뺐을 때. 내가 쓴 것은 새 줄로 남고, 그 말이 알림에 있어야 한다(그대로 저장하면 뺀 학급이 되살아나므로).
//   자료는 모두 지어낸 가상 자료.
import { expect, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, WS } from "./diag_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "default", timeout: 90_000 });
test.use({ actionTimeout: 20_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("diag_class_gone"), G = "중2";
test.beforeAll(async ({ playwright }) => { resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "cg"); await rq.dispose(); });

test("내가 고치던 학급을 다른 분이 뺌: 이름을 고친 것 · 미달반만 바꾼 것 모두 새 줄로 남고 알림에 적힘 · 손대지 않은 학급은 말없이 빠짐 · 빼고 저장하면 되살아나지 않음", async ({ page, request }) => {
  const call = (a: string, b: J = {}): Promise<J> => apiCall(request, a, b, S.T.owner, WS), now = async () => ((await call("diagClasses")).grades as J[]).find((g) => g.grade === G) as J;
  await page.setViewportSize({ width: 1707, height: 897 });
  await call("diagClassesSave", { grade: G, stamp: "0", rows: ["가상가반", "가상나반", "가상다반", "가상라반"].map((name) => ({ name })) });
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/settings`);
  const cls = (i: number) => page.getByLabel(`${i}번째 학급 이름`, { exact: true }), save = page.getByTestId("diag-classes-save"), toasts = page.locator("#toasts");
  const shown = () => page.getByTestId("diag-classes").getByLabel(/번째 학급 이름$/).evaluateAll((e) => e.map((x) => (x as HTMLInputElement).value));
  await expect(cls(4)).toHaveValue("가상라반", LOAD);
  await cls(2).fill("가상나내가"); await page.getByLabel("3번째 학급 미달반", { exact: true }).check();
  const g = await now(); await call("diagClassesSave", { grade: G, stamp: g.stamp, rows: [{ id: g.rows[0].id, name: "가상가반" }] });
  await save.click(); await expect(toasts).toContainText("그사이 다른 분이 이 학년의 학급 목록을 고쳤습니다", LOAD);
  expect(await shown(), "내가 고치던 둘은 남고 손대지 않은 라반은 빠짐").toEqual(["가상가반", "가상나내가", "가상다반"]);
  await expect(toasts).toContainText("그분이 뺀 학급 가운데 내가 고치던 것은 새 줄로 남겼습니다(가상나반 → 가상나내가, 가상다반). 저장하면 다시 생기니, 필요 없으면 빼 주세요.");
  await shot(page, "1_뺀학급_알림"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "1_뺀학급_알림_1280");
  expect((await now()).rows.map((r: J) => r.name), "막힌 저장은 아무것도 바꾸지 않음").toEqual(["가상가반"]);
  await page.getByRole("button", { name: "3번째 학급 빼기", exact: true }).click(); await save.click(); await expect(save).toBeDisabled(LOAD);
  await expect.poll(async () => (await now()).rows.map((r: J) => r.name)).toEqual(["가상가반", "가상나내가"]);
});
