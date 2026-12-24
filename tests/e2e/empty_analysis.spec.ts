// 과목이 하나도 없는 센터의 기출 분석: 관리 권한이면 내신 설정으로 가는 단추, 아니면 누가 만드는지(볼 수 없는 메뉴를 가리키지 않음).
import { expect, test } from "@playwright/test";
import { EDITOR, emptyWorkspace, idle, login, open, OWNER } from "./empty_kit";

emptyWorkspace();
test("기출 분석 과목 0개: 편집 선생님은 안내 글, 원장은 [내신 설정에서 과목 넣기]", async ({ page, browser }) => {
  await login(page, EDITOR);
  await open(page, "naesin/qinput", "기출_편집");
  await expect(page.locator("main.main")).toContainText("과목은 내신 설정(관리 권한)에서 만듭니다.");
  // 과목 · 학교 안내는 본문 상자 하나에만 — 고르기 줄에는 고르는 것만(총괄 결정 12-24)
  await expect(page.getByTestId("naesin-need")).toHaveCount(1);
  await expect(page.getByTestId("naesin-need")).toContainText("학교");
  await expect(page.locator(".cond")).not.toContainText(/만듭니다|없습니다|내신 설정/);
  await expect(page.locator("main.main").getByRole("link", { name: "내신 설정에서 과목 넣기" })).toHaveCount(0);
  const op = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
  await login(op, OWNER);
  await open(op, "naesin/qinput", "기출_원장");
  await op.locator("main.main").getByRole("link", { name: "내신 설정에서 과목 넣기" }).click();
  await expect(op).toHaveURL(/\/naesin\/qsettings/);
  await expect(op.locator("main.main h1")).toContainText("내신 설정");
  await idle(op);
  await op.context().close();
});
