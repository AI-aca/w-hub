// 실전특강 낱말 · 표시 고침의 첫 묶음(총괄 결정 2026-12-29 — 선생님이 틀리게 누르거나 틀리게 읽던 것 여덟):
//   리포트 목록 이름 = 학생 요약 · [리포트 보기] / [1회 해설 날 바꾸기] / 앞 시험 · 뒤 시험 / 모의고사 1회 / 빈 출결 = 흐린 출석 / 수업 없음 / 조치 전 · 조치함 / 평가 옆 할 일 n
//   자료는 모두 가상. 사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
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
  S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.cls = m.classes[0].id; S.sub = m.subjects.find((x: J) => x.name === "대수").id;
  S.rep = (await call(request, owner, "reportSets", { term_id: S.term }, S.wsA)).sets[0].no;
});
async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await go(page, path);
}
const go = async (page: Page, path: string) => {
  await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible();
  await expect(page.locator(".main .loading")).toHaveCount(0);
};
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/first_words/${n}.png` }); };

test("학생 리포트 목록: 이름은 학생 요약, [리포트 보기]가 리포트", async ({ page }) => {
  await open(page, `report/${S.cls}/${S.rep}`);
  const list = page.getByRole("table", { name: "학생 리포트 목록" }), row = list.locator("tbody tr").filter({ has: page.locator(".pv-open") }).first();
  await expect(row).toBeVisible();
  await shot(page, "1_학생리포트_목록");
  await prPhoto(page, 816, "report-list");
  await expect(list.getByRole("columnheader", { name: "상세", exact: true })).toHaveCount(0);
  await row.locator("a[data-sheet]").first().click();
  await expect(page.getByTestId("stu-sheet")).toBeVisible();
  await shot(page, "1_이름을_누름");
  await page.keyboard.press("Escape");
  await row.getByRole("button", { name: /리포트 보기$/ }).click();
  await expect(page).toHaveURL(/\/report\/.*[0-9a-f-]{36}/);
});

test("시간표 날짜별 수업 · 모의고사 일정: 모의고사 1회 · [1회 해설 날 바꾸기]", async ({ page }) => {
  await open(page, "detail");
  await expect(page.locator("table.tt")).toBeVisible();
  await page.getByLabel("지난 회차 숨기기").uncheck();
  await shot(page, "2_시간표_날짜별회차");
  await prPhoto(page, 816, "timetable-dates");
  const btn = page.getByRole("button", { name: "모의고사 1회 해설 날 바꾸기" });
  await expect(btn).toHaveText("1회 해설 날 바꾸기");
  await expect(page.locator("table.tt tbody")).toContainText("모의고사 1회");
  await btn.click();
  await expect(page.getByRole("dialog", { name: "모의고사 1회 해설 날" })).toBeVisible();
  await page.keyboard.press("Escape");
  await go(page, "calendar/mock");
  await shot(page, "3_모의고사_일정");
  await expect(page.getByTestId("ov-mocks").locator("tbody tr").first()).toContainText("모의고사 1회");
});

test("학생별 담임: 앞 시험 · 뒤 시험", async ({ page }) => {
  await open(page, "roster/homeroom");
  await expect(page.getByRole("table", { name: "담임 학생 목록" })).toBeVisible();
  await shot(page, "4_학생별담임");
  for (const n of ["앞 시험", "뒤 시험"]) { await expect(page.getByLabel(n, { exact: true })).toBeVisible(); await expect(page.getByRole("columnheader", { name: new RegExp(`^${n}( \\(|$)`) })).toBeVisible(); }
});

test("주간 기록: 빈 출결은 흐린 '출석'(원장님 12-31) · 저장된 값은 그대로 빈 값 · 수업이 없는 주는 회색 '수업 없음'", async ({ page }) => {
  await open(page, `week/now/${S.cls}/${S.sub}`);
  const week = page.locator(".head .cond").getByLabel("주", { exact: true }); // 5주 = 아직 아무것도 안 넣은 주
  await week.selectOption(await week.locator("option").filter({ hasText: /^5주/ }).first().getAttribute("value") ?? "");
  const att = page.locator(".main table select[aria-label$=' 출결']").first();
  await expect(att).toBeVisible();
  await shot(page, "5_주간입력_출결");
  await prPhoto(page, 816, "weekly");
  await prPhoto(page, 816, "weekly-1280", 1280);
  await expect(att).toHaveAttribute("data-def", "def");
  await expect(att.locator("option:checked")).toHaveText("출석");
  const color = () => att.evaluate((e) => getComputedStyle(e).color), dim = await color();
  const cut = await att.evaluate((e: HTMLSelectElement) => { const c = document.createElement("canvas").getContext("2d")!, s = getComputedStyle(e); c.font = s.font; return c.measureText(e.selectedOptions[0].text).width - (e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)); });
  expect(cut, "글이 칸에서 잘리지 않음").toBeLessThanOrEqual(1);
  await att.selectOption("지각");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  expect(await color(), "넣은 값은 흐리지 않음").not.toBe(dim);
  const [, sid, cls, st] = (await att.getAttribute("data-k"))!.split(":"); // 고르기에는 빈 값이 없어 서버로 비운다
  await call(page.request, S.owner, "recordSave", { session_id: Number(sid), class_id: Number(cls), student_id: st, field: "att", value: null }, S.wsA);
  await page.reload();
  await expect(att).toHaveAttribute("data-def", "def");
  await go(page, `week/item/${S.cls}/${S.sub}/att`);
  await shot(page, "6_항목별_출결");
  await expect(page.locator(".main table tbody td[data-none]").first()).toHaveText("수업 없음");
  await page.setViewportSize({ width: 1280, height: 800 });
  await go(page, `week/now/${S.cls}/${S.sub}`);
  await shot(page, "7_주간입력_1280");
});

test("관리 대상: 조치 전 · 조치함 · 왼쪽 메뉴 [평가] 옆 할 일 n", async ({ page }) => {
  await open(page, "care/class/all?f=all");
  const rows = page.locator("table.fu tbody tr");
  await expect(rows.first()).toBeVisible();
  await shot(page, "8_관리대상");
  await prPhoto(page, 816, "care");
  await expect(page.locator(".side").getByRole("link", { name: "평가 기록 대시보드", exact: true }).locator("small")).toHaveText(/^할 일 \d+$/);
  await expect(page.locator('table.fu tbody tr[data-kind="low5"] .chip').filter({ hasText: /^조치 전$/ }).first()).toBeVisible();
  await expect(page.locator('table.fu tbody tr[data-kind="alert"] .chip').filter({ hasText: /^조치 전 · (\d+일 (남음|지남)|오늘까지)$/ }).first()).toBeVisible();
  await expect(page.locator(".main")).not.toContainText(/미조치|대응 대기|기한 경과|조치 완료|늦은 조치/);
  await rows.first().locator('[data-act="fu"]').click();
  await page.locator("dialog[open] .fu-body").fill("가상 상담 15분");
  await page.locator("dialog[open]").getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator("table.fu tbody .chip").filter({ hasText: /^(늦게 )?조치함/ }).first()).toBeVisible();
  await shot(page, "9_관리대상_조치한뒤");
});
