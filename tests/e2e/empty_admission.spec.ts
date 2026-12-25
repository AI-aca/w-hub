// 입시 학생 · 입학요강이 하나도 없는 때: 할 수 없는 일([+ 학생 등록]으로 입시 등록 — 학생 관리, 또는 학생 입력 + 입시 입력 권한만)을 시키지 않고 누가 하는지 알린다.
import { expect, test } from "@playwright/test";
import { EDITOR, emptyWorkspace, login, open, OWNER, VIEWER } from "./empty_kit";

emptyWorkspace();
const LISTS = [["record", "생기부"], ["essay", "자소서"], ["interview", "면접"], ["apply", "지원합격"]];
test("편집 선생님(학생 입력 + 입시 입력)은 입시 목록 넷에서 직접 등록(목록 19), 입학요강은 누가 올리는지", async ({ page }) => {
  await login(page, EDITOR);
  for (const [path, name] of LISTS) {
    await open(page, path, `입시_${name}_편집`);
    await expect(page.locator("main.main table.t td.empty"), name).toHaveText("입시 학생이 없습니다. [+ 학생 등록]으로 '외고·국제고' 입시 학생을 등록하세요.");
  }
  await open(page, "apply/materials", "입시_입학요강_편집");
  await expect(page.locator("main.main table.t td.empty").first()).toHaveText("파일이 없습니다. 관리 권한 선생님이 올리면 여기에 보입니다.");
});
test("보기만 하는 선생님: 누가 등록하는지 알려 주고 단추가 없음", async ({ page }) => {
  await login(page, VIEWER);
  await open(page, "record", "입시_생기부_보기");
  await expect(page.locator("main.main table.t td.empty")).toHaveText("입시 학생이 없습니다. 입시 등록은 학생 입력 권한이 있는 선생님이 합니다.");
  await expect(page.locator(".head").getByRole("button", { name: "+ 학생 등록" })).toHaveCount(0);
});
test("원장: 전과 같이 [+ 학생 등록]을 알려 주고 그 단추가 있음", async ({ page }) => {
  await login(page, OWNER);
  await open(page, "record", "입시_생기부_원장");
  await expect(page.locator("main.main table.t td.empty")).toHaveText("입시 학생이 없습니다. [+ 학생 등록]으로 '외고·국제고' 입시 학생을 등록하세요.");
  await expect(page.locator(".head").getByRole("button", { name: "+ 학생 등록" })).toBeEnabled();
});
