// 실전특강 › 수업 현황의 낱말 · 표시(총괄 결정 2026-12-29): 탭 셋(요약 · 달력 · 모의고사 일정) · n번째 수업 · 지난 수업 · 이번 학기 한눈에 · 쓰는 대로 저장됩니다.
//   자료는 모두 가상. 사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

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
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/now_words/${n}.png` }); };

test("요약: n번째 수업 · 지난 수업 · 남은 휴강 없음 · 이번 학기 한눈에", async ({ page }) => {
  await open(page, "overview");
  await expect(page.getByTestId("ov-plan")).toBeVisible();
  await shot(page, "1_요약");
  const main = page.locator(".main");
  await expect(main.locator("tbody tr").first()).toContainText(/\d+번째 수업/);
  await expect(main.locator(".kpi", { hasText: "지난 수업" }).locator(".v")).toHaveText(/^\d+번$/);
  await expect(main.locator(".kpi", { hasText: "남은 휴강" }).locator(".v")).toHaveText("없음");
  await expect(page.getByLabel("보이는 수업", { exact: true })).toBeVisible();
  await expect(page.locator(".hsave .savest")).toHaveText("쓰는 대로 저장됩니다");
  const plan = page.getByTestId("ov-plan");
  for (const t of ["이번 학기 한눈에", "시간표와 학생 수로 자동 계산", "과목별 수업 시간 합계", "주간 기록 쓸 곳 4곳(반마다 과목마다)"]) await expect(plan).toContainText(t);
});

test("달력과 모의고사 일정은 탭 · 새로 고침 · 뒤로 가기에도 그대로 · 시험을 못 찾은 날은 '시험 안 정함'", async ({ page }) => {
  // 모의고사 날로 적었지만 학기에 넣은 모의고사가 없는 수업
  const m = await call(page.request, S.owner, "classTerm", { term_id: S.term }, S.wsA);
  const s = m.sessions.find((x: J) => !x.mock && x.kind === "class");
  await call(page.request, S.owner, "sessionSave", { term_id: S.term, id: s.id, ver: s.ver, on_date: s.on_date, start_t: s.start_t, end_t: s.end_t, week_label: s.week_label, mock: true, cells: s.cells }, S.wsA);
  await open(page, `calendar/${s.on_date.slice(0, 7)}`);
  await expect(page.locator(`.cal-day[data-date="${s.on_date}"]`)).toBeVisible();
  await shot(page, "2_달력");
  await expect(page.locator(`.cal-day[data-date="${s.on_date}"]`)).toContainText("모의고사(시험 안 정함)");
  const tab = page.getByRole("tab", { name: "모의고사 일정", exact: true });
  await tab.click();
  await expect(page.getByTestId("ov-mocks")).toContainText("해설 수업 날");
  await shot(page, "3_모의고사_일정");
  await page.reload();
  await expect(tab, "새로 고쳐도 그 탭").toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("ov-mocks")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("tab", { name: "달력", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "+ 일정 추가", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "달력에 ‘중요’ 딱지 붙이기" })).toBeVisible();
  await shot(page, "4_일정_추가_창");
});

test("주간 기록: 쓰는 칸이 없는 입력 현황에는 저장 안내 글이 없음", async ({ page }) => {
  await open(page, `week/fill/${S.cls}/${S.sub}/all`);
  await expect(page.getByRole("table", { name: "주간 기록 안 쓴 곳" })).toBeVisible();
  await shot(page, "5_입력현황");
  await expect(page.locator(".hsave .savest")).toHaveCount(0);
  await page.getByRole("tab", { name: "한 주씩 쓰기", exact: true }).click();
  await expect(page.locator(".hsave .savest")).toHaveText("쓰는 대로 저장됩니다");
});
