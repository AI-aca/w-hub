// 관리 › 센터·학교·선생님 › 학교 고치기 창의 [삭제]를 작업공간 B 에서도 끝까지 걸어 봄(작업공간 A 는 school_delete.spec.ts): 쓰는 학교는 막고 까닭을 알림 · 빈 학교는 지워지고 새로 고쳐도 없음. 자료는 모두 가상
import { expect, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.use({ viewport: { width: 1707, height: 897 } });
const WS = "yonsei", LOAD = { timeout: 30_000 }, shot = shooter("school_delete_b");
let call: (a: string, b?: J) => Promise<J>;
const names = async () => ((await call("orgList")).schools as J[]).map((x) => x.name as string).filter((n) => n.startsWith("가상")).sort();
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000);
  await resetDb();
  const rq = await playwright.request.newContext(), tk = await token(rq, "owner@test.kr", "원장");
  call = (a, b = {}) => apiCall(rq, a, b, tk, WS);
  for (const name of ["가상빈중", "가상쓴중"]) await call("schoolSave", { name, level: "중" });
  await call("studentSave", { name: "가상하나", school_name: "가상쓴중" });
});

test("작업공간 B 학교 삭제: 쓰는 학교는 몇 건인지 알리고 막음 · 빈 학교는 묻고 [취소]면 그대로, [삭제]면 지워지고 새로 고쳐도 없음", async ({ page }) => {
  test.setTimeout(120_000);
  await openAs(page, "owner@test.kr", `/#/${WS}/admin/org`, 45_000);
  const card = page.locator("[data-org=school]"), d = page.getByRole("dialog", { name: "학교 고치기" }), q = page.getByRole("dialog", { name: "학교를 삭제할까요?" }), del = d.getByRole("button", { name: "삭제", exact: true });
  await card.getByRole("button", { name: "가상쓴중 고치기" }).click(LOAD);
  await del.click(); await q.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(d.getByTestId("form-error")).toContainText("'가상쓴중'을 쓰는 자료가 있어 삭제할 수 없습니다: 학생 1명.", LOAD);
  await shot(page, "1_쓰는학교_막힘");
  await d.getByRole("button", { name: "취소" }).click(); await expect(d).toHaveCount(0);
  await card.getByRole("button", { name: "가상빈중 고치기" }).click();
  await del.click(); await shot(page, "2_묻기"); await q.getByRole("button", { name: "취소" }).click(); await expect(q).toHaveCount(0);
  expect(await names()).toEqual(["가상빈중", "가상쓴중"]);
  await del.click(); await q.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(d).toHaveCount(0, LOAD); await expect(page.locator("#toasts")).toContainText("삭제했습니다.");
  await shot(page, "3_지움");
  await page.reload(); await expect(card).toContainText("가상쓴중", LOAD); await expect(card).not.toContainText("가상빈중");
  expect(await names()).toEqual(["가상쓴중"]);
});
