// 같은 읽기가 이미 나가 있으면 그 답을 함께 쓴다(shared/core/api.ts). 그때도 확인 창은 '누가 먼저 보냈나'가 아니라 '이번에 누른 화면을 떠났나'로 가른다(할 일 142번).
//   전에는 먼저 보낸 쪽의 누름만 남아, 떠나지 않았는데 묻지 않거나 떠났는데 확인 창이 떴다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";

const LOAD = { timeout: 30_000 }, WS = "yonsei", MONTH = `#/${WS}/daily/month?d=2026-03-11`, TOLD = "화면을 옮기셔서 묻지 않았습니다. 하려던 일은 하지 않았습니다.";
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeEach(async ({ page: p, request: rq }) => {
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`], { stdio: "inherit" });
  await token(rq, "owner@test.kr", "가상원장"); await openAs(p, "owner@test.kr", `/${MONTH}`, 60_000); await expect(shut(p)).toBeVisible(LOAD);
});
const shut = (p: Page) => p.locator(".head").getByRole("button", { name: "이 달 마감" }), dlg = (p: Page) => p.getByRole("dialog", { name: "이 달 마감" }), said = (p: Page) => p.locator("#toasts");
const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), side = (p: Page, name: string) => p.locator(".side").getByRole("link", { name }).click();
/** 일일보고 설정 읽기를 세고, 첫 답을 붙든다 */
const hold = async (p: Page) => { let n = 0; p.on("request", (r) => { if ((r.postDataJSON() as { action?: string } | null)?.action === "dailySettingsGet") n++; }); return { h: await holdNext(p, "dailySettingsGet"), sent: () => n }; };

test("떠나지 않았으면 물음: 일일보고 설정을 눌러 열다가 곧바로 월별 보고로 옮겨 [이 달 마감] — 설정 화면이 먼저 보낸 읽기를 함께 써도 창이 뜸", async ({ page: p }) => {
  const { h, sent } = await hold(p);
  await side(p, "일일보고 설정"); await expect.poll(h.held).toBe(true); await side(p, "월별 보고"); await expect(shut(p)).toBeVisible(LOAD); await shut(p).click();
  await p.waitForTimeout(300); await expect(dlg(p), "답을 기다리는 중").toHaveCount(0); h.free();
  await expect(dlg(p)).toBeVisible(LOAD); await expect(said(p)).not.toContainText(TOLD); expect(sent(), "읽기 하나를 함께 씀").toBe(1);
  await dlg(p).getByRole("button", { name: "취소" }).click(); await expect(shut(p)).toBeVisible();
});

test("떠났으면 묻지 않음: 누름 없이 나간 읽기(주소로 연 설정 화면)를 함께 써도, [이 달 마감]을 누르고 다른 메뉴로 옮겼으면 창 없이 알림만", async ({ page: p }) => {
  const { h, sent } = await hold(p); await p.waitForTimeout(1200); // 앞 누름의 종류가 남는 1초가 지난 뒤
  await go(p, `#/${WS}/daily/settings`); await expect.poll(h.held).toBe(true); await go(p, MONTH); await expect(shut(p)).toBeVisible(LOAD); await shut(p).click(); await p.waitForTimeout(300);
  await go(p, `#/${WS}/home`); await expect(shut(p)).toHaveCount(0); h.free();
  await expect(said(p)).toContainText(TOLD, LOAD); await p.waitForTimeout(800); await expect(p.locator("dialog[open]")).toHaveCount(0); expect(sent(), "읽기 하나를 함께 씀").toBe(1);
});
