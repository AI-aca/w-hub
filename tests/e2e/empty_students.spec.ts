// 학생이 하나도 없는 작업공간(처음 쓰는 때): '이 연도에는 …'이 아니라 다음에 할 일 — 넣을 수 있으면 단추 이름, 아니면 누가 넣는지.
import { expect, test } from "@playwright/test";
import { EDITOR, emptyWorkspace, login, open, VIEWER } from "./empty_kit";

emptyWorkspace();
test("학생 0명: 편집 선생님에게는 [+ 학생 등록]을, 보기만 하는 분에게는 누가 넣는지를", async ({ page, browser }) => {
  await login(page, EDITOR);
  await open(page, "students", "학생_편집");
  await expect(page.locator("main.main table.t td.empty")).toHaveText("명단에 학생이 없습니다. 오른쪽 위 [+ 학생 등록]으로 넣으세요.");
  await expect(page.locator(".head").getByRole("button", { name: "+ 학생 등록" })).toBeEnabled(); // 안내한 단추가 정말 있음
  const vp = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
  await login(vp, VIEWER);
  await open(vp, "students", "학생_보기");
  await expect(vp.locator("main.main table.t td.empty")).toHaveText("명단에 학생이 없습니다. 학생은 입력 권한이 있는 선생님이 넣습니다.");
  await expect(vp.getByRole("button", { name: "+ 학생 등록" })).toHaveCount(0);
  await vp.context().close();
});
