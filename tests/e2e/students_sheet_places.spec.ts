// 학생 요약 옆 창 — 학생 이름을 링크로 둔 다른 메뉴 표 14곳마다 "이름 누름 → 옆 창(주소 그대로) → Esc = 닫고 그 이름으로 커서"(#204 검수 12).
//   자료는 누름 점검의 보통 가상 자료(click_audit_seed — 수업·경보·모의고사·내신·작업공간 B)에 일일보고 줄 하나(명부 학생과 이음)를 더한다. 원장 계정 하나로 돈다.
//   평가 대시보드(class/dash.ts) 반 명단의 이름도 같은 옆 창(#203 뒤, #204 검수 6) — 줄을 누르면 여는 학생 상세 옆 창과 겹치지 않는지 따로 본다.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { naesinYear } from "./naesin_year";
import { loginAs, prepare, resetDb } from "./fixtures";
import { call, type J, OWNER, ROLES, seedBase, seedNormal } from "./click_audit_seed";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const D: J = {};
const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date()); // 오늘(일일보고는 앞날에 넣을 수 없다 — 올해 1월 15일로 두면 1월 앞쪽에 진다)

test("준비: 보통 가상 자료 + 작업공간 B 일일보고 줄 하나(명부 학생과 이음)", async ({ request }) => {
  test.setTimeout(180_000);
  const { owner, me } = await seedBase(request);
  Object.assign(D, await seedNormal(request, owner, me));
  D.owner = owner;
  D.rep = (await call(request, owner, "reportSets", { term_id: D.term }, D.wsA)).sets[0].no; // seedNormal 이 만든 1차
  D.cls = (await call(request, owner, "classMeta", {}, D.wsA)).classes[0].id;
  await call(request, owner, "dailyEntrySave", { day: DAY, values: { type: "new", course: "regular", student_name: "가상B학생1", student_id: D.idsB[0], amount: 300000 } }, D.wsB);
});

/** 자리: 주소 · (필요하면) 링크가 보이게 하는 준비 · 누를 링크 */
const nsq = (screen: string) => `naesin/${screen}?c=${D.cA}&y=${naesinYear}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`;
const first = (p: Page): Locator => p.locator(".main a[data-sheet]").first();
const PLACES: [string, () => string, ((p: Page) => Promise<void>) | null, (p: Page) => Locator][] = [
  ["실전특강 평가 › 관리 대상(선생님별 전체)", () => `${D.wsA}/class/${D.term}/care/teacher/all?f=all`, null, first],
  ["실전특강 평가 › 관리 대상(반별 전체)", () => `${D.wsA}/class/${D.term}/care/class/all?f=all`, null, first],
  ["실전특강 성적표", () => `${D.wsA}/class/${D.term}/mock`, null, first],
  ["실전특강 학생 리포트(이름 칸)", () => `${D.wsA}/class/${D.term}/report/${D.cls}/${D.rep}`, null, (p) => p.locator(".rp-list tbody a[data-sheet]").first()],
  ["실전특강 학생·반편성", () => `${D.wsA}/class/${D.term}/roster`, null, first],
  // 주간 기록의 칸은 주(수학 주차)에 붙은 회차만 — 보통 자료의 주차(가상 1주차)는 회차 이름(1주~5주)과 달라, 회차 이름과 같은 주를 하나 넣는다(weekSave 가 같은 이름의 회차를 붙임)
  ["실전특강 주간 기록(항목별 — 학생 줄이 늘 있음)", () => `${D.wsA}/class/${D.term}/week/item`, async (p) => {
    if (!D.wk) D.wk = await call(p.request, D.owner, "weekSave", { term_id: D.term, category: "수학", label: "4주" }, D.wsA);
    await p.reload();
  }, first],
  ["실전특강 평가 › 반 명단", () => `${D.wsA}/class/${D.term}/dash`, null, first],
  ["일일보고 일별 보고(요약)", () => `${D.wsB}/daily/day?d=${DAY}`, null, first],
  ["모의고사 성적 입력", () => `${D.wsA}/mock/${D.mock}/input`, null, first],
  ["모의고사 종합성적", () => `${D.wsA}/mock/${D.mock}/total`, null, first],
  ["내신 성적 입력(학생 요약 칸의 보기)", () => `${D.wsA}/${nsq("input")}`, null, (p) => p.locator(".main td.act a[data-sheet]").first()],
  ["내신 우수자 명단(실제 이름)", () => `${D.wsA}/${nsq("honor")}`, async (p) => { await p.getByLabel("이름 다 보기", { exact: true }).check(); }, first],
  ["내신 학생별 점수 변화(학생 이름 제목)", () => `${D.wsA}/${nsq("student")}`, async (p) => { await p.getByLabel("학생", { exact: true }).selectOption({ index: 1 }); }, (p) => p.locator(".main h3 a[data-sheet]")],
];

/** 한 자리를 눌러 봄 */
async function tryPlace(page: Page, [name, path, prep, pick]: typeof PLACES[number]): Promise<void> {
  await page.goto(`/#/${path()}`);
  await expect(page.locator(".main .loading"), name).toHaveCount(0, { timeout: 15_000 });
  if (prep) await prep(page);
  const a = pick(page);
  await expect(a, `${name}: 학생 이름 링크`).toBeVisible({ timeout: 15_000 });
  const url = page.url();
  await a.click();
  const sh = page.getByTestId("stu-sheet");
  await expect(sh, `${name}: 옆 창`).toBeVisible();
  expect(page.url(), `${name}: 주소 그대로`).toBe(url);
  await expect(page.getByRole("dialog").getByRole("link", { name: "학생 화면 열기" }), name).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sh, name).toHaveCount(0);
  await expect(a, `${name}: 닫으면 누른 이름으로`).toBeFocused();
}

test("14곳 중 13곳(원장 — 학교 표의 ↗ 는 없앰, 이름 링크 하나 틀 기준 msg_29167e16f833): 이름 누름 → 학생 요약 옆 창(주소 그대로) → Esc 로 닫으면 그 이름으로 커서", async ({ page }) => {
  test.setTimeout(240_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  for (const p of PLACES) await tryPlace(page, p);
});

test("14번째: 내신 성적 입력 표의 이름 칸(열람 계정 — 고칠 수 없어 이름이 글자 링크)", async ({ page }) => {
  const viewer = ROLES.find((r) => r.role === "viewer")!;
  await prepare(page);
  await page.goto("/");
  await loginAs(page, viewer.email, viewer.name);
  await tryPlace(page, ["내신 성적 입력(이름 칸)", () => `${D.wsA}/${nsq("input")}`, null, (p) => p.locator(".main td > a[data-sheet]").first()]);
});

test("평가 › 반 명단: 이름 누름 = 학생 요약 옆 창만(학생 상세 옆 창은 안 열림) · 종합 [보기] = 학생 상세 옆 창만 · 줄 누름은 아무것도 안 엶 · 상세 옆 창 안 이름은 학생 화면으로", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${D.wsA}/class/${D.term}/dash`);
  await expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
  const row = page.locator(".main table.ev tbody tr").first();
  const detail = page.getByRole("dialog", { name: "학생 상세" }), sheet = page.getByTestId("stu-sheet");
  await row.locator("a[data-sheet]").click();
  await expect(sheet).toBeVisible();
  await expect(detail).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await row.locator("td").last().click();
  await page.waitForTimeout(300);
  await expect(page.getByRole("dialog"), "줄의 다른 칸 누름은 창을 열지 않음(짜임 승인 12-20)").toHaveCount(0);
  await row.locator('[data-act="detail"]').click();
  await expect(detail).toBeVisible();
  await expect(sheet).toHaveCount(0);
  const inName = detail.locator("a[data-sheet]").first();
  if (await inName.count()) {
    await inName.click();
    await expect(page).toHaveURL(/\/class\/[0-9a-f-]{36}$/); // 학생 화면의 [실전특강] 탭(stuHref)
    await expect(sheet).toHaveCount(0);
  }
});
