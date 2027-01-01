// 온라인 진단을 처음 여는 순간 시험지 목록을 못 받으면(인터넷 끊김 · 서버 오류 500) 그 글 자리에 [다시 불러오기] — 누르면 처음 받기를 다시 한다.
//   전에는 글만 남아(문항 관리는 '불러오는 중'이 끝없이) 화면을 새로 고쳐야 했다. 자료는 모두 지어낸 가상 자료. AI 는 부르지 않는다.
import { expect, test, type Page } from "@playwright/test";
import { openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { type Fail, failAction } from "./save_walk_kit";

test.describe.configure({ mode: "serial", timeout: 150_000 });
test.use({ actionTimeout: 30_000, viewport: { width: 1707, height: 897 } });
const LOAD = { timeout: 30_000 }, snap = shooter("diag_first_retry");
const SAY: Record<Fail, string> = { cut: "서버에 연결하지 못했습니다", "500": "가상 서버 오류" };
/** 두 너비 사진: 1707 · 1280 */
const shot = async (p: Page, name: string) => { await snap(p, name); await p.setViewportSize({ width: 1280, height: 800 }); await snap(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };

test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext(), T = await diagAccounts(rq, "dfr");
  await diagPaper(rq, T.owner, "가상 진단 갑", 40);
  await diagPaper(rq, T.owner, "가상 진단 을", 40);
  await rq.dispose();
});

for (const [how, screens] of [["cut", ["sessions", "manual", "questions"]], ["500", ["report", "stats", "questions"]]] as const) {
  test(`본문의 [다시 불러오기](${how}): 아직 안 되면 글과 단추가 남고, 되면 시험지를 고르는 화면이 열림`, async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/${WS}/home`);
    for (const s of screens) {
      await page.goto("about:blank"); // 화면이 들고 있던 목록까지 버리고 처음 여는 때로
      const f = await failAction(page, "bankPapers", how);
      await page.goto(`/#/${WS}/diag/${s}`);
      const main = page.locator("main.main"), box = main.getByRole("alert"), again = page.getByRole("button", { name: "다시 불러오기", exact: true });
      await expect(box, s).toContainText(SAY[how], LOAD);
      await expect(again, `${s}: 단추는 하나`).toHaveCount(1);
      await expect(page.getByTestId("diag-paper-pick")).toContainText("불러오지 못했습니다");
      await expect(main, `${s}: 못 받았는데 고르라고 하지 않음`).not.toContainText("고르세요");
      if (s !== "questions" || how === "500") await shot(page, `${how}_${s}`);
      const had = f.hit.length;
      await again.click();
      await expect.poll(() => f.hit.length, { message: `${s}: 다시 받기를 보냄`, ...LOAD }).toBeGreaterThan(had);
      await expect(box, `${s}: 아직 안 되면 그대로`).toContainText(SAY[how], LOAD);
      f.off();
      await again.click();
      await expect(page.getByTestId("diag-pick-list").getByRole("link"), `${s}: 열림`).toHaveCount(2, LOAD);
      await expect(box).toHaveCount(0);
    }
  });
}

test("본문이 따로 열리는 화면(응시 기록)은 왼쪽 시험지 칸 아래에 [다시 불러오기]: 누르면 시험지를 고를 수 있음", async ({ page }) => {
  const f = await failAction(page, "bankPapers", "cut");
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/attempts`);
  const pick = page.getByTestId("diag-paper-pick"), again = page.locator(".diag-pick + button", { hasText: "다시 불러오기" });
  await expect(again).toBeVisible(LOAD);
  await page.waitForTimeout(1000); // 붉은 줄은 실패 0.3초 뒤에 뜬다
  await expect(page.locator("#net .net-band"), "까닭은 왼쪽 칸이 알림 — 본문은 새로 받은 자료라 '앞 자료입니다' 붉은 줄이 뜨지 않음").toHaveCount(0);
  await expect(page.locator("main.main")).toContainText("아직 응시 기록이 없습니다.");
  await shot(page, "cut_attempts");
  f.off();
  await again.click();
  await expect(pick.locator("option", { hasText: "가상 진단" })).toHaveCount(2, LOAD);
  await expect(again).toHaveCount(0);
});

test("왼쪽 목록을 접어 시험지 칸이 안 보이면 붉은 줄이 알림", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/attempts`);
  await page.getByRole("button", { name: "화면 목록 접기" }).click();
  await failAction(page, "bankPapers", "cut"); await page.reload();
  await expect(page.locator("#net .net-band")).toContainText(SAY.cut, LOAD);
  await expect(page.getByTestId("diag-paper-pick")).toBeHidden();
  await page.getByRole("button", { name: "화면 목록 펼치기" }).click();
});
