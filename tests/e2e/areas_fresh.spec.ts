// 관리 › 메뉴 켜기·끄기: 다른 화면에 다녀오면 그사이 다른 원장이 켜고 끈 것이 보이는가(걷기 01-02). 자료는 모두 가상.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers } from "./slow_kit";
import { API } from "./urls";

test.describe.configure({ timeout: 120_000 });
const OWNER = "owner@test.kr", LOAD = { timeout: 30_000 }, shot = shooter("areas_fresh");
let owner = "";
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  owner = await token(rq, OWNER, "가상원장");
  for (const a of ["scores_mock", "scores_naesin"]) await apiCall(rq, "areaReadySet", { workspace_id: "weiz", area: a, ready: true, from: false }, owner, "weiz").catch(() => null);
  await rq.dispose();
});
const away = async (p: Page) => { await p.getByRole("link", { name: "바뀐 내역", exact: true }).first().click(); await expect(p.locator("main h1")).toHaveText("바뀐 내역", LOAD); };

test("다른 화면에 다녀오면 그사이 다른 원장이 켜고 끈 것이 보임 · 받는 동안 앞 표 그대로 · 못 받으면 앞 표를 두고 알림", async ({ page, request }) => {
  const set = (ready: boolean) => apiCall(request, "areaReadySet", { workspace_id: "weiz", area: "scores_mock", ready, from: !ready }, owner, "weiz");
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, OWNER, "/#/weiz/admin/areas", 45_000);
  const row = page.locator(".area-card").first().locator("tbody tr").filter({ has: page.locator("td", { hasText: /^모의고사/ }) }).first(), btn = row.getByRole("button");
  await expect(row).toContainText("켜짐", LOAD);
  await away(page);
  await set(false);
  const h = await holdAnswers(page, ["areaList"]);
  await page.goBack();
  await h.wait(1);
  await expect(row, "받는 동안 앞 표").toContainText("켜짐");
  await expect(btn, "옛 값으로 누르지 않게 잠금").toBeDisabled();
  await h.free();
  await expect(row).toContainText("꺼짐", LOAD);
  await expect(btn).toBeEnabled();
  await shot(page, "다녀옴_1707");
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, "다녀옴_1280");
  await page.setViewportSize({ width: 1707, height: 897 });
  // 못 받음 → 앞 표를 두고 알림 → 다음에 들어올 때 맞음
  await away(page);
  await set(true);
  await page.route(`${API}**`, (r) => ((r.request().postDataJSON?.() as J | null)?.action === "areaList" ? r.fulfill({ status: 400, json: { ok: false, error: "가상으로 거절함" } }) : r.fallback()));
  await page.goBack();
  await expect(page.locator("#toasts")).toContainText("가상으로 거절함", LOAD);
  await expect(row).toContainText("꺼짐");
  await page.unroute(`${API}**`);
  await away(page);
  await page.goBack();
  await expect(row).toContainText("켜짐", LOAD);
});
