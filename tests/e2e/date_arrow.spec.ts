// 날짜 칸: 빈 칸에서 위아래 화살표로 해(첫 칸)만 넣고 떠남(2027-01-01) — 덜 채운 날짜라 들어가지 않는다는 것을 한 번만 알리고 칸은 빈 채로. 글자로 친 것은 mock_menu_fix · date_cells 가 본다. 자료는 모두 가상
import { expect, type Page, test } from "@playwright/test";
import { apiCall, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { testDb } from "./test_db";

const PR = 1009, OWNER = "owner@test.kr", LOAD = { timeout: 30_000 }, WHY = "시행일: 연 · 월 · 일을 다 채우지 않아 넣지 않았습니다";
test.use({ viewport: { width: 1707, height: 897 } });
let id = 0;
test.beforeAll(async ({ request: rq }) => {
  test.setTimeout(180_000);
  resetDb();
  const db = testDb(); await db`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`; await db.end();
  id = (await apiCall(rq, "mockCreate", { school_year: 2028, round: 1, title: "가상 화살표" }, await token(rq, OWNER, "원장"), "weiz")).id;
});
const bad = (p: Page) => p.locator("#toasts .toast.bad:not(.out)");

test("시행일: 화살표로 일부만 넣고 떠나면 한 번만 알리고 빈 칸으로 · 다 넣으면 저장", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/weiz/mock/${id}/settings`, 60_000);
  const c = p.getByLabel("시행일", { exact: true }), away = () => p.getByLabel("시험 이름", { exact: true }).focus(), half = () => c.evaluate((e) => (e as HTMLInputElement).validity.badInput);
  await expect(c).toHaveValue("", LOAD);
  await c.focus(); await p.keyboard.press("ArrowUp"); expect(await half(), "첫 칸만 찬 날짜").toBe(true);
  await away(); await expect(bad(p).filter({ hasText: WHY })).toBeVisible(LOAD);
  await p.waitForTimeout(500); await expect(bad(p), "알림은 하나").toHaveCount(1);
  expect([await half(), await c.inputValue()], "덜 채운 것이 칸에 남지 않음").toEqual([false, ""]);
  await prPhoto(p, PR, "date_arrow_1707"); await prPhoto(p, PR, "date_arrow_1280", 1280);
  // 세 칸을 모두 화살표로 채우면 전처럼 들어간다
  await c.focus(); for (let i = 0; i < 3; i++) { await p.keyboard.press("ArrowUp"); if (i < 2) await p.keyboard.press("ArrowRight"); }
  const day = await c.inputValue(); expect(day).toMatch(/^\d{4}-\d\d-\d\d$/);
  await away(); await expect(p.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await p.reload(); await expect(c).toHaveValue(day, LOAD);
});
