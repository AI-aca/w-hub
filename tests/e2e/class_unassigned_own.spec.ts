// 담당 선생님이 [+ 학생 넣기]로 넣은 학생의 반(총괄 결정 12-29): 맡은 반에는 바로 넣고, 맡지 않은 반은 서버가 까닭을 알리며 막는다.
//   전에는 미배정 학생을 남의 반 학생으로 보아 맡은 반을 골라도 '담당하신 반·과목의 칸만 …'으로 막혔다. 자료는 모두 가상.
import { expect, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const long = { timeout: 30_000 }, TEACHER = "unown1@test.kr", KID = "가상새학생";
const shot = shooter("class_unassigned_own");

test("담당 선생님이 넣은 학생: 맡지 않은 반은 까닭을 알리고 미배정 그대로 · 맡은 반은 저장되고 새로 고침 뒤에도 그 반", async ({ page, request }) => {
  const owner = await token(request, "owner@test.kr", "원장");
  const call = (action: string, body: J = {}) => apiCall(request, action, body, owner, "weiz");
  await token(request, TEACHER, "가상강사하나");
  await call("userSave", { email: TEACHER, name: "가상강사하나", status: "approved", memberships: ["class", "scores_weekly", "students"].map((area) => ({ workspace_id: "weiz", area, role: "editor" })) });
  await call("staffSave", { name: "가상강사하나", email: TEACHER });
  await call("staffSave", { name: "가상강사둘" });
  await call("classSetup", { kind: "course", name: "가상 새학생 과정" });
  const course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: course, name: "가상 새학생 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call("classSetup", { kind: "subject", course_id: course, name: "가상대수", category: "수학" });
  for (const n of ["가반", "나반"]) await call("classSetup", { kind: "class", course_id: course, name: n });
  const m = await call("classMeta"), id = (a: string, n: string) => (m[a] as J[]).find((x) => x.name === n)!.id;
  const cells = [["가반", "가상강사하나"], ["나반", "가상강사둘"]].map(([k, s]) => ({ class_id: id("classes", k), subject_id: m.subjects[0].id, staff_id: id("staff", s) }));
  await call("sessionSave", { term_id: m.terms[0].id, on_date: "2026-03-18", start_t: "10:00", end_t: "12:00", week_label: "1주", cells });
  await call("studentSave", { name: KID });

  await openAs(page, TEACHER, `/#/weiz/class/${m.terms[0].id}/roster`);
  await page.getByRole("button", { name: "+ 학생 넣기" }).first().click(long);
  const dlg = page.locator("dialog[open]");
  await dlg.getByLabel("학생 검색").fill(KID);
  await dlg.getByRole("button", { name: "검색", exact: true }).click();
  await dlg.getByText(KID).first().click(long);
  await dlg.locator(".btn.pri").click();
  await expect(dlg).toHaveCount(0, long);
  const pick = page.locator(".main").getByLabel(`${KID} 반`, { exact: true }), bad = page.locator("#toasts > .toast.bad:not(.out)");
  await expect(pick).toHaveValue("", long);

  await pick.selectOption({ label: "나반" });
  await expect(bad).toContainText("맡지 않은 반에는 학생을 넣을 수 없습니다. 그 반 담당 선생님이나 실전특강 관리 선생님께 요청하세요.", long);
  await expect(bad).toHaveCount(1);
  await expect(pick).toHaveValue("");
  await shot(page, "1_not_mine");
  await bad.getByRole("button", { name: "닫기" }).click(); // 실패 알림은 닫을 때까지 남는다(공용 규칙)
  await expect(bad).toHaveCount(0);

  await pick.selectOption({ label: "가반" });
  await expect(page.locator(".main .hsave .savest")).toContainText("저장됨", long);
  await expect(bad).toHaveCount(0, long);
  await shot(page, "2_mine");
  await page.reload();
  await expect(pick).toHaveValue(String(id("classes", "가반")), long);
});
