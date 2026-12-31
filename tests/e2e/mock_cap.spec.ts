// 모의고사 › 모의고사 설정에서 배점을 줄일 때: 넘는 점수의 목록을 보이고 [만점으로 맞추고 저장] · [취소]. 새로 고침 · 다른 화면 · 바뀐 내역까지. 자료는 모두 가상. 사진은 SHOTS_DIR 아래 mock_cap/.
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {}, LOAD = { timeout: 20_000 };
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_cap`;
async function call(rq: APIRequestContext, token: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.addStyleTag({ content: ".top .ws-switch,.top .chip.wsname{visibility:hidden}" });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

test("준비: 10점 문항에 10 · 9 · 6점", async ({ request }) => {
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`], { stdio: "inherit" });
  const credential = await (await request.get(`${SIGN}?email=${encodeURIComponent("owner@test.kr")}&name=owner`)).text();
  const o = (await call(request, "", "login", { credential })).token;
  await call(request, o, "userSave", { email: "cap-ed@test.kr", name: "가상입력샘", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin" }] });
  const names = ["가상만점", "가상구점", "가상육점"], ids: string[] = [];
  for (const n of names) ids.push((await call(request, o, "studentSave", { name: n })).id);
  S.e = (await call(request, o, "mockCreate", { school_year: 2026, round: 1, title: "가상 배점 모의" })).id;
  const g = await call(request, o, "mockGet", { id: S.e });
  await call(request, o, "mockItemAdd", { id: S.e, subject: "math", items: [{ no: "1", area: g.exam.areas.math[0], max: 10 }] });
  await call(request, o, "mockTakerAdd", { id: S.e, student_ids: ids });
  const h = await call(request, o, "mockGet", { id: S.e });
  for (const [n, v] of [["가상만점", 10], ["가상구점", 9], ["가상육점", 6]] as [string, number][]) await call(request, o, "mockCell", { id: S.e, attempt_id: h.takers.find((t: J) => t.name === n).id, item_id: h.items.math[0].id, value: v, from: null });
});

test("배점 줄이기: 취소하면 그대로, 맞추면 저장되고 바뀐 내역에 남음", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "cap-ed@test.kr", "가상입력샘");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  await page.goto(`/#/weiz/mock/${S.e}/settings`);
  const max = page.getByLabel("수학 1번 배점");
  await expect(max).toHaveValue("10", LOAD);
  // 비우면 묻지 않고 앞 배점 그대로(전에는 "점으로 줄이면" 물음이 뜨고, 누르면 점수가 모두 0점이 되었다)
  await max.fill(""); await max.press("Tab");
  await expect(page.locator("#toasts")).toContainText("이미 점수가 들어간 문항이라 배점을 비울 수 없습니다", LOAD);
  await expect(max).toHaveValue("10"); await expect(page.getByRole("dialog")).toHaveCount(0);
  await max.fill("8"); await max.press("Tab");
  await page.waitForTimeout(1200);
  await shot(page, "1_배점_줄임");
  const dlg = page.getByRole("dialog", { name: "배점보다 큰 점수" });
  await expect(dlg).toContainText("점수 2개가 배점을 넘습니다", LOAD);
  await expect(dlg).toContainText("가상만점 10점, 가상구점 9점");
  await expect(dlg).not.toContainText("가상육점");
  await dlg.getByRole("button", { name: "취소" }).click();
  await expect(max).toHaveValue("10");
  await page.reload();
  await expect(max).toHaveValue("10", LOAD);
  await max.fill("8"); await max.press("Tab");
  await dlg.getByRole("button", { name: "만점으로 맞추고 저장" }).click(LOAD);
  await expect(page.locator("#toasts")).toContainText("점수 2개를 만점으로 맞추고 저장했습니다", LOAD);
  await expect(max).toHaveValue("8");
  await shot(page, "2_맞추고_저장");
  await page.reload();
  await expect(max).toHaveValue("8", LOAD);
  await page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "성적 입력", exact: true }).click();
  for (const [n, v] of [["가상만점", "8"], ["가상구점", "8"], ["가상육점", "6"]]) await expect(page.getByLabel(`${n} 수학 1번`)).toHaveValue(v, LOAD);
  await page.getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const dr = page.locator("dialog.drawer[open]");
  await expect(dr.locator("tbody tr", { hasText: "10 → 8" }).first()).toBeVisible(LOAD);
  await expect(dr.locator("tbody tr", { hasText: "9 → 8" })).toBeVisible();
  for (const t of ["9 → 8", "10 → 8"]) { const tr = dr.locator("tbody tr", { hasText: "점수 입력" }).filter({ hasText: t }); await expect(tr).toContainText(`${t} (지금 배점 8점을 넘어 되돌릴 수 없음)`); await expect(tr.getByRole("button", { name: "되돌리기" })).toHaveCount(0); }
  await expect(dr.getByText("되돌릴 수 없음"), "까닭은 그 칸의 가장 새 줄에만").toHaveCount(2);
  await shot(page, "3_바뀐내역");
  await page.keyboard.press("Escape");
  // 다시 고치기: 배점을 올리고 점수를 고침, 넘는 점수가 없으면 묻지 않고 줄임
  await page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "모의고사 설정", exact: true }).click();
  await max.fill("12"); await max.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await max.fill("9"); await max.press("Tab");
  await page.waitForTimeout(800);
  await expect(dlg).toBeHidden();
  await page.reload();
  await expect(max).toHaveValue("9", LOAD);
});
