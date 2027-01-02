// 주간 기록: 한 주에 수업이 둘일 때 본인이 시간표에서 보던 첫 수업을 지우고 [뒤로]로 오면 알림이 뜨고, 남은 수업을 고르면 그 표가 열리는지(목록 143번).
//   남은 수업이 그 주의 첫 수업이 되어 주소에서 번호를 떼는데, 화면은 지워진 수업을 계속 기억해 골라도 알림이 그대로였다. 자료는 모두 지어낸 가상 자료.
import { expect, test } from "@playwright/test";
import { type Base, type Call, caller, day, OWNER, seedCourse, WS } from "./class_walk_kit";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";

const LOAD = { timeout: 30_000 }, shot = shooter("week_gone_self");
let wk: Call, S: Base;
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); await resetDb(); wk = await caller(playwright);
  S = await seedCourse(wk, { name: "가상 지운수업과정", term: [day(-60), day(60)], classes: ["가상가반"], subjects: [["가상기하", "수학"]], students: [["가상가하나", "가상가반"]] });
  await wk("rulesSave", { course_id: S.course, term_id: S.term, ...SHEET_RULES });
  for (const d of [-6, -4]) await wk("sessionSave", { term_id: S.term, on_date: day(d), start_t: "10:00", end_t: "12:00", week_label: "2주차", cells: [{ class_id: S.cls.가상가반, subject_id: S.sub.가상기하 }] });
});

test("본인이 시간표에서 보던 첫 수업을 지우고 뒤로: 알림이 뜨고, 남은 수업을 고르면 그 표가 열림", async ({ page }) => {
  test.setTimeout(120_000); await page.setViewportSize({ width: 1707, height: 897 });
  const term = () => wk("classTerm", { term_id: S.term }), first = ((await term()).sessions as J[]).find((x) => x.on_date === day(-6))!, w = ((await term()).weeks as J[]).find((x) => x.label === "2주차")!.id;
  const at = `#/${WS}/class/${S.term}/week/now/${S.cls.가상가반}/${S.sub.가상기하}/${w}`, gone = page.locator("main").getByTestId("pick-gone"), kid = page.getByText("가상가하나").first(), dlg = (name: string) => page.getByRole("dialog", { name });
  await openAs(page, OWNER, `/${at}`, 45_000); await expect(kid).toBeVisible(LOAD);
  await page.getByRole("link", { name: "시간표", exact: true }).first().click();
  await page.getByRole("tab", { name: "날짜별 수업" }).click(); await page.getByLabel("지난 회차 숨기기").uncheck();
  await page.locator("table.tt tbody tr").filter({ hasText: "2주차" }).first().getByRole("button", { name: /날짜·시간 고치기$/ }).click();
  await dlg("회차 고치기").getByRole("button", { name: "삭제", exact: true }).click(); await dlg("회차 삭제").getByRole("button", { name: "삭제", exact: true }).click(); await expect(dlg("회차 고치기")).toHaveCount(0);
  await expect.poll(async () => ((await term()).sessions as J[]).map((x) => x.id), "첫 수업만 지워짐").not.toContain(first.id);
  await expect.poll(async () => { if (new URL(page.url()).hash !== at) await page.goBack(); return new URL(page.url()).hash; }, "뒤로").toBe(at);
  await expect(gone).toContainText("삭제되었거나 꺼졌습니다. 다시 골라 주세요.", LOAD); await expect(kid).toHaveCount(0); await shot(page, "1_알림");
  await gone.getByRole("link").first().click(); await expect(gone, "고르면 알림이 없어짐").toHaveCount(0); await expect(kid).toBeVisible(LOAD); await shot(page, "2_고른_뒤");
});
