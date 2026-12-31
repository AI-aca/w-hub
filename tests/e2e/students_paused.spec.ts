// 학생 명단의 실전특강 수에 휴회 학생도 들고 그 줄에 '휴회' 표시(원장님 2027-01-01) · 수의 속(수강 중 · 휴회 · 그만둠)이 수 옆에 보임 · 지난 해를 고르면 지금의 휴회는 붙지 않음. 자료는 모두 가상
import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { call, type J, OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { calYear } from "./naesin_year";

test.beforeAll(resetDb);
test.describe.configure({ timeout: 120_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/students_paused`;

test("실전특강 수 = 수강 중 + 휴회 + 그만둠 · 휴회 줄의 표시 · 구분 카드 · 지난 해", async ({ page, request }) => {
  const { owner, me } = await seedBase(request), ws = (me.workspaces as J[])[0].id as string, ctr = (me.centers as J[]).find((c) => c.workspace_id === ws)!.id;
  const c = (action: string, body: J = {}) => call(request, owner, action, body, ws);
  await c("classSetup", { kind: "course", name: "가상 과정" });
  const cid = (await c("classMeta")).courses[0].id as number, id: Record<string, string> = {};
  const row = async (n: string) => ((await c("rosterList", { course_id: cid })).rows as J[]).find((r) => r.student_id === id[n])!;
  for (const n of ["가상수강", "가상휴회", "가상그만", "가상없음"]) {
    id[n] = (await c("studentSave", { name: n, center_id: ctr, school_name: "가상중", entry_year: 2025 })).id;
    if (n !== "가상없음") await c("rosterAdd", { course_id: cid, student_ids: [id[n]] });
  }
  await c("classPause", { course_id: cid, student_id: id.가상휴회, paused: true, from_ver: (await row("가상휴회")).ver });
  await c("rosterSave", { course_id: cid, student_id: id.가상그만, field: "status", value: "left", from: "active" });
  const now = calYear;
  sql(`update class.enrollments set updated_at = '${now - 1}-12-20 12:00+09'`); // 지난 12월에 넣은 학생들로(해가 바뀐 뒤)
  await prepare(page); await page.goto("/"); await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${ws}/students?y=all&k=special`);
  const what = page.getByTestId("stu-what"), parts = page.getByTestId("stu-special"), tr = (n: string) => page.locator(".content table tbody tr").filter({ hasText: n }), chip = (n: string) => tr(n).getByText("휴회", { exact: true });
  await expect(what).toContainText("실전특강 3명", { timeout: 60_000 });
  await expect(parts).toContainText("지금 수강 중 1명 · 휴회 1명 · 그만둠 1명");
  await expect(chip("가상휴회")).toHaveCount(1); await expect(chip("가상수강")).toHaveCount(0); await expect(chip("가상그만")).toHaveCount(0);
  mkdirSync(OUT, { recursive: true });
  const shot = async (n: string) => { for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${n}_${w}.png` }); } };
  await shot("명단");
  // 올해: 그만둔 학생은 빠지고 휴회 학생은 남음
  await page.getByRole("combobox", { name: "연도" }).selectOption(String(now));
  await expect(what).toContainText("실전특강 2명"); await expect(parts).toContainText("지금 수강 중 1명 · 휴회 1명"); await expect(parts).not.toContainText("그만둠"); await expect(chip("가상휴회")).toHaveCount(1);
  // 지난 해: 그때 다닌 셋, 지금의 휴회 표시는 붙지 않음
  await page.getByRole("combobox", { name: "연도" }).selectOption(String(now - 1));
  await expect(what).toContainText("실전특강 3명"); await expect(chip("가상휴회")).toHaveCount(0);
  // 다른 구분에서는 속 줄이 없음
  await page.getByRole("combobox", { name: "구분" }).selectOption("all"); await expect(parts).toHaveCount(0);
  // 학생 한 명의 구분 카드: '닫은 과정'이 아니라 휴회
  await page.goto(`/#/${ws}/students/${id.가상휴회}?y=all&k=special`);
  const card = page.getByLabel("학생 구분"); await expect(card.getByText("휴회", { exact: true })).toHaveCount(2); await expect(card.getByText("닫은 과정")).toHaveCount(0);
  await expect(page.locator(".main").getByText("가상 과정 · 휴회", { exact: true })).toBeVisible(); // 탭 아래 글: 다니는 과정이 없으면 뒤에 휴회
  await shot("학생");
});
