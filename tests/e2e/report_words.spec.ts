// 실전특강 낱말 · 표시 고침: 학생 리포트 묶음(총괄 결정 2026-12-29).
//   넣은 모의고사 평균(200점) · 직접 씀/자동 글 · 3줄 가운데 n줄 씀 · 안 보냄 · 목록과 보기 창이 같은 [총평·계획 쓰기] · [보낸 날 적기] 탭의 [번호 복사] · [글 복사]. 종이의 글은 그대로. 자료는 모두 가상.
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
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/report_words/${n}.png` }); };
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("리포트 목록: 칸 이름 · 자동 글 · 3줄 가운데 0줄 씀 · 안 보냄 · 바꾼 점수 설명 한 줄 · 리포트 이름과 범위", async ({ page }) => {
  await open(page, `report/${S.cls}/${S.rep}`);
  const list = page.getByRole("table", { name: "학생 리포트 목록" }), row = list.locator("tbody tr").filter({ has: page.locator(".pv-open") }).first();
  await expect(row).toBeVisible();
  await shot(page, "1_리포트_목록");
  await prPhoto(page, 838, "report-list");
  await prPhoto(page, 838, "report-list-1280", 1280);
  const heads = (await list.locator("thead th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim());
  expect(heads.slice(4)).toEqual(["넣은 모의고사 평균(200점)", "총평", "실행 계획", "보낸 날", "총평·계획 쓰기"]);
  await expect(row).toContainText("자동 글");
  await expect(row).toContainText("3줄 가운데 0줄 씀");
  await expect(row).toContainText("안 보냄");
  await expect(page.getByTestId("rep-mean")).toContainText("수학 60% + 과학 40%");
  await expect(page.locator(".hfacts")).toContainText("리포트 1차");
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "2_리포트_목록_1280");
  expect(await wide(page)).toBeLessThanOrEqual(0);
});

test("총평·계획 쓰기: 보기 창의 단추도 목록과 같은 이름이고 같은 옆 창 · 쓰면 '직접 씀'", async ({ page }) => {
  await open(page, `report/${S.cls}/${S.rep}`);
  const list = page.getByRole("table", { name: "학생 리포트 목록" }), row = list.locator("tbody tr").filter({ has: page.locator(".pv-open") }).first();
  await row.locator(".pv-open").click();
  const pv = page.locator("dialog.pv");
  await expect(pv.getByRole("button", { name: "고치러 가기" })).toHaveCount(0);
  await shot(page, "3_보기창");
  await pv.getByRole("button", { name: "총평·계획 쓰기" }).click();
  const sheet = page.getByRole("dialog", { name: /총평·계획 쓰기$/ });
  await expect(sheet).toBeVisible();
  await shot(page, "4_쓰기창");
  const box = sheet.getByLabel("총평", { exact: true });
  await box.fill("가상 총평입니다.");
  await box.blur();
  await expect(sheet).toContainText("저장된 총평");
  await page.keyboard.press("Escape");
  await expect(row).toContainText("직접 씀");
});

test("보낸 날 적기: 탭 이름 · [번호 복사]와 [글 복사]가 이름으로 갈림", async ({ page }) => {
  await open(page, `report/${S.cls}/${S.rep}`);
  await page.getByRole("tab", { name: "보낸 날 적기", exact: true }).click();
  const t = page.locator(".snd-rep table");
  await expect(t).toBeVisible();
  await expect(t.getByRole("button", { name: /안내 문구 글 복사$/ }).first()).toHaveText("글 복사");
  await shot(page, "5_보낸날적기");
  await expect(page.locator(".main")).not.toContainText("발송 기록");
});
