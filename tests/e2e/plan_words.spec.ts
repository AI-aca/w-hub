// 실전특강 낱말 · 표시 고침: 진도·계획 묶음(총괄 결정 2026-12-29).
//   메뉴 이름 · 네 과목을 한 고르기에 · 안 씀/쓰는 중/다 씀 · 16자 씀 · 안내장 발송 기록 탭 · 이름 없이 한 장 · 모든 학생 인쇄. 자료는 모두 가상. 사진은 확인 앞에서 찍는다.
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
async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible();
  await expect(page.locator(".main .loading")).toHaveCount(0);
}
const shot = async (page: Page, n: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/plan_words/${n}.png` }); };

test("진도: 메뉴 진도·계획 · 과목별 보기는 네 과목을 한 고르기에서 · 반별 보기에만 수학/과학", async ({ page }) => {
  await open(page, "math");
  await shot(page, "1_진도_과목별");
  await expect(page.locator(".side").getByRole("link", { name: "진도·계획" })).toBeVisible();
  await expect(page.locator(".main h1")).toHaveText("진도·계획");
  const sub = page.getByLabel("보기 과목", { exact: true });
  await expect(page.getByLabel("수학/과학", { exact: true })).toHaveCount(0);
  const names = (await sub.locator("option").allTextContents()).map((x) => x.trim());
  for (const n of ["대수", "물리"]) expect(names.some((x) => x.includes(n)), n).toBe(true);
  await sub.selectOption({ index: names.findIndex((x) => x.includes("물리")) });
  await expect(page).toHaveURL(/\/science$/);
  await expect(sub.locator("option:checked")).toContainText("물리");
  await sub.selectOption({ index: names.findIndex((x) => x.includes("대수")) });
  await expect(page).toHaveURL(/\/math$/);
  await expect(sub.locator("option:checked")).toContainText("대수");
  await page.getByRole("combobox", { name: "보기", exact: true }).selectOption({ label: "반별 보기" });
  await page.getByLabel("보기 반", { exact: true }).selectOption({ index: 1 });
  const cls = await page.getByLabel("보기 반", { exact: true }).inputValue();
  await page.getByLabel("수학/과학", { exact: true }).selectOption({ label: "과학" });
  await expect(page).toHaveURL(/\/science$/);
  await expect(page.getByLabel("보기 반", { exact: true }), "보던 반 그대로").toHaveValue(cls);
  await shot(page, "2_진도_반별");
});

test("수업 계획서: 안 씀 → 쓰는 중 → 다 씀 · n자 씀 · 네 칸을 다 쓴 과목", async ({ page }) => {
  await open(page, "syllabus");
  await shot(page, "3_수업계획서");
  const card = page.locator('section[aria-label$=" 수업 계획서"]').first(), chip = card.locator(".chip"), box = card.locator("textarea");
  await expect(chip).toHaveText("안 씀");
  await expect(page.locator(".head .cond")).toContainText(/네 칸을 다 쓴 과목 0 \/ \d+/);
  await box.nth(0).fill("가상 목표 열여섯 글자입니다요"); await box.nth(0).press("Tab");
  await expect(card).toContainText("16자 씀 · 70자쯤이 좋습니다");
  await expect(chip).toHaveText("쓰는 중");
  for (const i of [1, 2, 3]) { await box.nth(i).fill("가상 글"); await box.nth(i).press("Tab"); }
  await expect(chip).toHaveText("다 씀");
  await expect(card.getByLabel("학부모 안내장에 나갈 한 줄", { exact: true })).toHaveValue("가상 글");
  await page.getByLabel("상태", { exact: true }).selectOption({ label: "덜 쓴 과목만" });
  await expect(page.locator('section[aria-label$=" 수업 계획서"] .chip').filter({ hasText: "다 씀" })).toHaveCount(0);
  await shot(page, "4_수업계획서_쓴뒤");
});

test("학부모 안내장: 발송 기록은 탭 · 모든 반 · 이름 없이 한 장 · [인쇄]는 노란 단추 · 바로 뒤에 [PDF로 저장] · [종이로 보기] 창에서도 빈 칸을 먼저 물음", async ({ page }) => {
  await open(page, "letter");
  await shot(page, "5_안내장");
  await expect(page.locator(".head .cond").getByLabel("반", { exact: true }).locator("option:checked")).toHaveText("모든 반");
  await expect(page.getByLabel("받는 분", { exact: true }).locator("option:checked")).toHaveText("이름 없이 한 장");
  const all = page.getByRole("button", { name: /^모든 학생 인쇄 \(\d+명\)$/ }), one = page.getByRole("button", { name: "인쇄", exact: true });
  await expect(one).toHaveClass(/pri/);
  expect((await one.boundingBox())!.x, "[모든 학생 인쇄]가 그 왼쪽").toBeGreaterThan((await all.boundingBox())!.x);
  const pdf = page.locator(".head").getByRole("button", { name: "PDF로 저장", exact: true }), a = (await one.boundingBox())!, b = (await pdf.boundingBox())!;
  expect([Math.round(b.y - a.y), b.x > a.x, b.x - a.x - a.width < 20], "[인쇄] 바로 뒤, 같은 줄").toEqual([0, true, true]);
  await prPhoto(page, 0, "letter-head"); await prPhoto(page, 0, "letter-head-1280", 1280); await prPhoto(page, 0, "letter-head-390", 390);
  await page.evaluate(() => { const w = window as unknown as { __p: number }; w.__p = 0; window.print = () => { w.__p++; }; });
  const ask = page.getByRole("dialog", { name: "빈 칸이 있는 안내장" }), files: string[] = [];
  page.on("download", (d) => files.push(d.suggestedFilename()));
  await pdf.click();
  await expect(ask).toContainText("그대로 저장하면 이 칸은 종이에 나오지 않습니다.");
  await ask.getByRole("button", { name: "취소", exact: true }).click();
  await page.getByRole("button", { name: "종이로 보기", exact: true }).click();
  const v = page.locator("dialog.pv"), sheet = v.locator(".paper.lt-page");
  await expect(sheet).toHaveCount(1);
  await expect(sheet).toContainText("시간표");
  await expect(sheet, "빈 칸은 종이처럼 빠짐").not.toContainText("아직 넣지 않음");
  await prPhoto(page, 0, "letter-view"); await prPhoto(page, 0, "letter-view-1280", 1280);
  for (const [n, go] of [["인쇄", "그대로 인쇄"], ["PDF로 저장", "그대로 저장"]]) { // 창 안에서도 묻고, 그만두면 내보내지 않음
    await v.getByRole("button", { name: n, exact: true }).click();
    await expect(ask.getByRole("button", { name: go })).toBeVisible();
    await ask.getByRole("button", { name: "취소", exact: true }).click();
    await expect(ask).toHaveCount(0);
  }
  await page.waitForTimeout(1500); // 나가지 않는 것을 본다
  expect([await page.evaluate(() => (window as unknown as { __p: number }).__p), files], "취소하면 인쇄도 저장도 안 함").toEqual([0, []]);
  await v.getByRole("button", { name: "PDF로 저장", exact: true }).click();
  await ask.getByRole("button", { name: "그대로 저장" }).click();
  await expect.poll(() => files.length, "그대로 저장").toBe(1);
  await v.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(v).toHaveCount(0);
  await page.getByRole("tab", { name: "안내장 보낸 날 적기" }).click();
  await expect(page).toHaveURL(/letter\/sends\/0$/);
  await expect(page.getByRole("tab", { name: "안내장 보낸 날 적기" })).toHaveAttribute("aria-selected", "true");
  await shot(page, "6_안내장_발송기록");
  await page.getByRole("tab", { name: "학부모 안내장", exact: true }).click();
  await expect(one).toBeVisible();
  await page.locator(".head .cond").getByLabel("반", { exact: true }).selectOption(String(S.cls));
  await expect(page.getByRole("button", { name: /^반 전체 인쇄 \(\d+명\)$/ })).toBeVisible();
});
