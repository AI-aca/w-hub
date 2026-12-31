// 실전특강 낱말 · 표시 고침: 주간 기록 묶음(총괄 결정 2026-12-29).
//   탭 셋(한 주씩 쓰기 · 한 항목씩 쓰기 · 안 쓴 곳 보기) · 노트 칸 이름은 과목에 따라 · 과제 점수 · 평균에서 뺌 · 항목 점수(이번 학기) · n/n명 · 누구 수업. 자료는 모두 가상. 사진은 확인 앞에서 찍는다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const m = await call(request, owner, "classMeta", {}, S.wsA);
  S.crs = m.courses[0].id; S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.cls = m.classes[0].id;
  S.math = m.subjects.find((x: J) => x.name === "대수").id; S.sci = m.subjects.find((x: J) => x.name === "물리").id;
});
async function go(page: Page, path: string): Promise<void> {
  await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible();
  await expect(page.locator(".main .loading")).toHaveCount(0);
}
async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await go(page, path);
}
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/week_words/${n}.png` }); };
/** 글이 제 칸보다 넓은 머리 칸(잘리거나 겹침) */
const cutHeads = (page: Page) => page.locator(".main table thead th").evaluateAll((ths) => ths.filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent!.trim()));

test("한 주씩 쓰기: 탭 이름 · 태도 지적한 번수 · 수학은 오답노트, 과학은 이론노트 · 과제 점수 줄", async ({ page }) => {
  await open(page, `week/now/${S.cls}/${S.math}`);
  await shot(page, "1_한주씩_수학");
  await prPhoto(page, 838, "weekly");
  await prPhoto(page, 838, "weekly-1280", 1280);
  await expect(page.locator(".head .cond").getByRole("tab")).toHaveText(["한 주씩 쓰기", "한 항목씩 쓰기", "안 쓴 곳 보기"]);
  const head = page.locator(".main table thead").first();
  await expect(head).toContainText("태도 지적한 번수");
  await expect(head).toContainText("오답노트 미흡 번수");
  await expect(page.getByTestId("week-note")).toContainText(/과제 점수: A \d+점 · B \d+점 · C \d+점 · D \d+점/);
  await expect(page.getByTestId("week-note")).not.toContainText(/환산|과정 설정/);
  expect(await cutHeads(page)).toEqual([]);
  await go(page, `week/now/${S.cls}/${S.sci}`);
  await expect(head).toContainText("이론노트 미흡 번수");
  await shot(page, "2_한주씩_과학");
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "3_한주씩_1280");
  expect(await cutHeads(page)).toEqual([]);
});

test("한 항목씩 쓰기: 교재 미지참 · 태도 지적 · 항목 점수(이번 학기) · 복습은 점수만(비워 두면 안 본 것)", async ({ page, request }) => {
  // 복습 항목은 테스트를 '복습 테스트'로 세는 과정에만 있다(처음 값은 수업마다 테스트 칸)
  const { rules } = await call(request, S.owner, "rulesGet", { course_id: S.crs }, S.wsA);
  await call(request, S.owner, "rulesSave", { ...rules, course_id: S.crs, test_mode: "review" }, S.wsA);
  await open(page, `week/item/${S.cls}/${S.math}/att`);
  await shot(page, "4_한항목씩_출결");
  await expect(page.getByRole("columnheader", { name: "출결 점수(이번 학기)" })).toBeVisible();
  const item = page.locator(".head .cond select").filter({ has: page.locator('option[value="att"]') });
  for (const n of ["교재 미지참", "태도 지적"]) await expect(item.locator("option").filter({ hasText: new RegExp(`^${n}$`) })).toHaveCount(1);
  await item.selectOption("review");
  await expect(page.getByRole("columnheader", { name: "복습 점수(이번 학기)" })).toBeVisible();
  await expect(page.locator(".main table input[aria-label$='회 점수']").first()).toBeVisible();
  await expect(page.locator(".main table select")).toHaveCount(0); // 응시 고르기 없음 — 비워 두면 안 본 것(원장님 12-31)
  await expect(page.locator(".main")).toContainText("비워 두면 안 본 것");
  await shot(page, "5_한항목씩_복습");
});

test("안 쓴 곳 보기: n/n명 · 누구 수업 · 학기 기록 전체 엑셀로 내보내기", async ({ page }) => {
  await open(page, "week/fill/0/0/all");
  await shot(page, "6_안쓴곳");
  await expect(page.getByRole("table", { name: "주간 기록 안 쓴 곳" }).locator("tbody a").first()).toHaveText(/^\d+\/\d+명$/);
  await expect(page.getByLabel("누구 수업", { exact: true }).locator("option").first()).toHaveText("모든 수업");
  await expect(page.getByRole("button", { name: "학기 기록 전체 엑셀로 내보내기" })).toBeVisible();
});
