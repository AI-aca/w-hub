// 온라인 진단을 처음 쓰는 때의 안내: 갈 수 없는 탭을 가리키지 않고, 시험지가 없으면 만들러 가는 길, 시험지를 고르기 전 글은 자연스럽게.
import { expect, test } from "@playwright/test";
import { asOwner, EDITOR, emptyWorkspace, idle, login, open, OWNER } from "./empty_kit";

emptyWorkspace();
test("문항 관리: 시험지가 없으면 [시험지 관리로 가기]가 그 화면으로 감", async ({ page }) => {
  await login(page, OWNER);
  await open(page, "diag/questions", "진단_문항관리");
  await page.locator("main.main").getByRole("link", { name: "시험지 관리로 가기" }).click();
  await expect(page).toHaveURL(/\/diag\/papers/);
  await expect(page.getByTestId("diag-papers")).toBeVisible();
  await idle(page);
});
test("진단 설정: '학급 목록' 탭이 없는 선생님에게는 누가 더하는지, 원장에게는 그 탭을", async ({ page, browser }) => {
  await login(page, EDITOR);
  await open(page, "diag/settings", "진단_설정_편집");
  await expect(page.locator("main.main")).toContainText("학급은 문제은행 관리 권한 선생님이 추가합니다.");
  await expect(page.locator("main.main")).not.toContainText("학급 목록");
  const op = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
  await login(op, OWNER);
  await open(op, "diag/settings?t=avg", "진단_설정_원장");
  await expect(op.locator("main.main")).toContainText("학급은 ‘학급 목록’ 탭에서 추가합니다.");
  await op.context().close();
});
test("시험지가 하나면 바로 열림 · 둘이면 네 화면 모두 안내 글과 시험지 단추(누르면 그 시험지로)", async ({ page, request }) => {
  await asOwner(request, "bankPaperSave", { client_key: `em${Date.now()}`, values: { name: "가상 빈 시험지", classification: "A", target_grade: "중2", time_limit_min: 20 } });
  await login(page, EDITOR);
  await open(page, "diag/sessions", "진단_시험지하나");
  await expect(page.getByTestId("diag-issue"), "하나뿐이면 고르지 않아도 열림").toBeVisible();
  await asOwner(request, "bankPaperSave", { client_key: `em2${Date.now()}`, values: { name: "가상 둘째 시험지", classification: "A", target_grade: "중2", time_limit_min: 20 } });
  await page.reload();
  for (const [path, what] of [["sessions", "이 시험지의 응시"], ["report", "이 시험지의 성적표"], ["stats", "이 시험지의 통계"], ["manual", "점수 직접 넣기"]]) {
    await open(page, `diag/${path}`, `진단_고르기전_${path}`);
    await expect(page.getByTestId("diag-pick-first")).toContainText(`시험지를 고르면 여기에 ${what} 화면이 나옵니다.`);
    await expect(page.getByTestId("diag-pick-list").getByRole("link")).toHaveCount(2);
  }
  await page.getByTestId("diag-pick-list").getByRole("link", { name: "가상 둘째 시험지" }).click();
  await expect(page).toHaveURL(/[?&]p=\d+/);
  await expect(page.getByTestId("diag-pick-first")).toHaveCount(0);
});
