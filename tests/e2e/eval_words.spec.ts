// 실전특강 낱말 · 표시 고침: 평가 묶음(총괄 결정 2026-12-29).
//   탭(반별 성적 · 여러 반 석차) · 총점 · 과목 점수 · 합격선 · [성적 자세히] · 관리 대상까지 한 번에 · n명 가운데 n번째 · 혼자인 반은 'n반 석차' · 어떤 학생이 여기 나오나요?. 자료는 모두 가상.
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
  Object.assign(S, await seedNormal(request, owner, me));
  const m = await call(request, owner, "classMeta", {}, S.wsA);
  S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.cls = m.classes[0].id;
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
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/eval_words/${n}.png` }); };
/** 가로로 넘친 만큼(0 이면 화면이 옆으로 밀리지 않음) */
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("반별 성적: 탭 이름 · 총점 · 수학 평균 · 과학 평균 · [성적 자세히] · 관리 대상 까닭을 누르면 그 학생의 관리 대상", async ({ page }) => {
  await open(page, `dash/${S.cls}`);
  await shot(page, "1_반별성적");
  await prPhoto(page, 838, "class-scores");
  await prPhoto(page, 838, "class-scores-1280", 1280);
  await expect(page.locator(".head .cond").getByRole("tab")).toHaveText(["반별 성적", "여러 반 석차", "관리 대상"]);
  const heads = (await page.locator("table.t.ev thead th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim());
  for (const h of ["성적 자세히", "수학 평균", "과학 평균", "총점"]) expect.soft(heads, h).toContain(h);
  expect.soft(heads.some((h) => /^최근 모의고사( [123]번)? 평균/.test(h)), "최근 모의고사 평균(본 회 수)").toBe(true);
  for (const h of ["최종", "평가 상세"]) expect.soft(heads, h).not.toContain(h);
  await expect(page.locator(".kpis")).toContainText("1지망 합격선을 넘은 학생");
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "2_반별성적_1280");
  expect.soft(await wide(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.getByRole("link", { name: "반에서 아래 5명" }).or(page.getByRole("link", { name: / 관리 대상으로$/ })).first().click();
  await expect(page).toHaveURL(/\/care\/class\//);
  await expect(page.getByTestId("care-one")).toBeVisible();
});

test("학생 상세: n명 가운데 n번째 · 총점 · 과목 점수 · 반 평균보다 · 합격선 설명", async ({ page }) => {
  await open(page, `dash/${S.cls}`);
  await page.locator('[data-act="detail"]').first().click();
  const d = page.locator("dialog.ev-sheet");
  await expect(d).toBeVisible();
  await shot(page, "3_학생상세");
  await expect(d.locator(".ev-nav")).toContainText(/\d+명 가운데 1번째/);
  await expect(d.locator(".mini4")).toContainText("총점");
  await expect(d.locator(".mini4")).toContainText(/반 평균보다 [+−-]?\d/);
  await expect(d).toContainText("합격선은 최근 5개년 2단계 지필 통과 실적 기준으로 정한 점수입니다");
  await expect(d).not.toContainText(/표 차례|최종 종합|과목 종합/);
});

// 값 대조(2026-12-31): 같은 학생의 총점 · 수학 · 과학 평균 · 최근 모의고사가 평가 표와 학생 화면에서 같은 글자
test("학생 화면 [실전특강] 탭: 총점 · 수학 평균 · 과학 평균 · 최근 모의고사 = 반별 성적의 그 줄", async ({ page }) => {
  await open(page, `dash/${S.cls}`);
  const heads = (await page.locator("table.t.ev thead th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim());
  const row = page.locator("table.t.ev tbody tr[data-sid]").first(), sid = await row.getAttribute("data-sid");
  const td = (await row.locator("td").allInnerTexts()).map((x) => x.trim()), v = (h: string) => td[heads.findIndex((x) => x.startsWith(h))];
  await page.goto(`/#/${S.wsA}/students/${sid}/class`);
  const card = page.getByTestId("stu-course").first();
  await expect(card).toBeVisible();
  await prPhoto(page, 962, "student-class");
  await prPhoto(page, 962, "student-class-1280", 1280);
  const text = (await card.innerText()).replace(/\s+/g, " ");
  expect(text).toContain(`총점 ${v("총점")} `);
  expect(text).toContain(`수학 평균 ${v("수학 평균")} · 과학 평균 ${v("과학 평균")} · `);
  expect(text).toMatch(new RegExp(`최근 모의고사( [123]번)? 평균 ${v("최근 모의고사").replace(".", "\\.")}( |$)`));
});

test("여러 반 석차: 같이 석차 낼 반 · 합친 반이 없으면 표 제목은 그 반 이름", async ({ page }) => {
  await open(page, "rank");
  await shot(page, "4_여러반석차");
  await expect(page.getByLabel("같이 석차 낼 반", { exact: true })).toBeVisible();
  await expect(page.getByRole("table", { name: "가1반 석차" })).toBeVisible();
  const heads = (await page.getByRole("table", { name: "가1반 석차" }).locator("thead th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim());
  expect(heads.indexOf("모의고사 과학 평균")).toBeGreaterThan(-1);
  expect(heads.indexOf("모의고사 과학 평균")).toBeLessThan(heads.indexOf("총점"));
});

test("관리 대상: 모아 보기 · 어떤 학생이 여기 나오나요? · 조치 전/조치함 · 조치 기록 쓰기", async ({ page }) => {
  await open(page, "care/class/all?f=all");
  await shot(page, "5_관리대상");
  await expect(page.getByLabel("모아 보기", { exact: true })).toBeVisible();
  const rule = page.getByTestId("care-rule");
  await rule.locator("summary").click();
  expect(await rule.locator("li").count()).toBeGreaterThan(2);
  await expect(rule).toContainText("반에서 아래 5명");
  await shot(page, "6_관리대상_나오는까닭");
  await expect(page.locator("table.fu").first()).toContainText("조치 기록 쓰기");
  await expect(page.locator(".main")).not.toContainText(/반 하위 5|셈 기준 보기|기록 남기기/);
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "7_관리대상_1280");
  expect.soft(await wide(page)).toBeLessThanOrEqual(0);
});
