// 주간 기록 판의 덧붙임 사진(총괄 판정 Jg120747 — 다음 판에 더할 사진): 점수에는 쓰지 않는다. WEEK_SHOTS_OUT(사진 폴더)이 있을 때만 돈다.
//   npm run ui-score 가 가상 자료를 넣고 판 폴더들 자리(UI_SCORE_BASE)에 ws.json 을 남긴 바로 뒤에, 같은 시험 DB 로 돌린다(자료를 다시 넣지 않음).
//   사진: 항목별 · 입력 현황 · 엑셀 붙여넣기 창 · 바뀐 내역 창 · 다른 주(2주 — 휴회 학생) · 반을 옮긴 학생이 있는 주(3주) · 390 '바꾸기'를 연 모습
import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { loginAs, prepare } from "./fixtures";
import { OWNER } from "./click_audit_seed";
import { frameWs } from "./frame_seed";

const OUT = process.env.WEEK_SHOTS_OUT ?? "";
test.skip(!OUT, "WEEK_SHOTS_OUT 이 있을 때만(주간 기록 판 덧붙임 사진)");

const settle = async (page: Page) => {
  await expect(page.locator("main.main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 20_000 }).catch(() => {});
  await page.mouse.move(-10, -10);
  await page.waitForTimeout(700);
};
const snap = async (page: Page, name: string) => { await settle(page); await page.screenshot({ path: `${OUT}/${name}.png` }); };

test("주간 기록 덧붙임 사진", async ({ page, request }) => {
  mkdirSync(OUT, { recursive: true });
  const ws = await frameWs(request, process.env.UI_SCORE_BASE ?? OUT);
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${ws.A}/class/0/week`);
  const cond = page.locator(".head .cond");
  await expect(cond.getByRole("tab", { name: "주간 입력", exact: true })).toBeVisible({ timeout: 20_000 });
  await settle(page);
  const now = page.url();
  // 다른 주 · 반을 옮긴 학생이 있는 주(주 고르기 칸의 둘째 · 셋째)
  const wk = cond.getByLabel("주", { exact: true });
  await wk.selectOption({ index: 1 }); await snap(page, "week-1707-week2");
  await wk.selectOption({ index: 2 }); await snap(page, "week-1707-week3");
  await page.goto(now); await settle(page);
  // 창 둘
  await page.getByRole("button", { name: "엑셀에서 붙여넣기", exact: true }).click();
  await expect(page.locator("dialog[open]")).toBeVisible(); await snap(page, "week-1707-paste");
  await page.keyboard.press("Escape"); await expect(page.locator("dialog[open]")).toHaveCount(0);
  // 바뀐 내역에 한 줄이 보이게 칸 하나를 바꾼 뒤 연다(넣어 둔 자료는 서버 기능을 거치지 않아 내역이 없다)
  const att = page.locator(".main table select[aria-label$=' 출결']").nth(1);
  await att.selectOption("지각");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 10_000 });
  await page.getByRole("button", { name: "바뀐 내역", exact: true }).click();
  await page.waitForTimeout(800); await snap(page, "week-1707-log");
  await page.keyboard.press("Escape"); await page.waitForTimeout(400);
  // 보기 둘
  await cond.getByRole("tab", { name: "한 항목씩 쓰기", exact: true }).click(); await snap(page, "week-1707-item");
  await cond.getByRole("tab", { name: "안 쓴 곳 보기", exact: true }).click(); await snap(page, "week-1707-fill");
  // 390: '바꾸기'를 연 모습
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(now); await settle(page);
  await page.locator(".head .cond .cond-sum").click(); await snap(page, "week-390-cond-open");
});
