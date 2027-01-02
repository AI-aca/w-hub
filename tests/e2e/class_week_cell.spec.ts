// 시간표 › 날짜별 수업의 주차 칸: 진도에서 지운 주차면 '주차 없음' 하나만(전에는 '1주 주차 없음'이 한 칸에 같이). 지운 이름은 칸 설명과 [고치기] 창에. 자료는 모두 지어낸 가상 자료.
import { expect, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb, showPast } from "./fixtures";

test.describe.configure({ timeout: 180_000 });
const shot = shooter("class_week_cell"), OWNER = "owner@test.kr";
test.beforeAll(resetDb);

test("주차 칸에는 하나만: 이어진 주차 이름 또는 '주차 없음'", async ({ page, request }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  const tk = await token(request, OWNER, "원장"), c = (a: string, b: J = {}) => apiCall(request, a, b, tk, "weiz");
  await c("classSetup", { kind: "course", name: "가상 주차 과정" });
  const course_id = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id, name: "가상 주차 학기", starts_on: "2026-03-01", ends_on: "2027-02-28" });
  await c("classSetup", { kind: "subject", course_id, name: "가상대수", category: "수학" });
  await c("classSetup", { kind: "class", course_id, name: "가상주차반" });
  const m = await c("classMeta"), term_id = m.terms[0].id, cells = [{ class_id: m.classes[0].id, subject_id: m.subjects[0].id }];
  for (const [on_date, week_label] of [["2027-01-09", "1주"], ["2027-01-16", "2주"]]) await c("sessionSave", { term_id, on_date, start_t: "10:00", end_t: "12:00", week_label, cells });
  const w = ((await c("classTerm", { term_id })).weeks as J[]).find((x) => x.label === "1주" && x.category === "수학")!;
  await c("weekSave", { term_id, category: "수학", id: w.id, remove: true });
  await openAs(page, OWNER, `/#/weiz/class/${term_id}/detail`, 60_000);
  await showPast(page); // 앞 회차만 지난 날에는 그 줄이 숨은 채 열린다
  const week = (d: string) => page.locator("tr[data-ses]").filter({ hasText: d }).locator("td").first();
  await expect(week("01-16")).toHaveText("2주", { timeout: 30_000 });
  await shot(page, "주차_칸");
  await expect(week("01-09"), "한 칸에 하나").toHaveText("주차 없음");
  await expect(week("01-09").locator("[title]")).toHaveAttribute("title", "‘1주’ 주차가 진도에 없음");
  await page.locator("tr[data-ses]").filter({ hasText: "01-09" }).getByRole("button", { name: /날짜·시간 고치기$/ }).click();
  await expect(page.getByTestId("tt-unlinked")).toContainText("‘1주’ 주차가 진도에 없어");
});
