// [바뀐 내역]: 고칠 권한이 없는 분께는 [되돌리기]가 말없이 없던 것 → 표 위 한 줄로 까닭(내신 · 내신 기출 분석 · 실전특강 진도 · 학생·반편성 · 주간 기록).
//   입력 권한이면 전처럼 [되돌리기]가 있고 그 줄이 없다. 모의고사(과목 선생님)는 mock_own.spec.ts. 자료는 모두 가상.
import { expect as expect0, type Locator, type Page, test } from "@playwright/test";
import { call, type J, ROLES, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { naesinYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";

const expect = expect0.configure({ timeout: 20_000 }), S: J = {};
const ED = ROLES[1], VW = ROLES[2], en = encodeURIComponent;
test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);

test("준비: 입력 계정 · 보기 계정 · 가상 자료", async ({ request }) => {
  test.setTimeout(150_000);
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  const pick = await call(request, owner, "naesinPick", { area: "analysis" }, S.wsA);
  S.school = (pick.schools as J[]).find((x) => x.name === "가상중")!.id;
});

const start = async (p: Page, who: { email: string; name: string }, h: string) => {
  await prepare(p); await p.goto("/"); await loginAs(p, who.email, who.name);
  await expect(p.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await to(p, h);
};
const to = async (p: Page, h: string) => { await p.evaluate((x) => { location.hash = x; }, h); await expect(p.locator(".main .loading")).toHaveCount(0); };
/** 머리의 [바뀐 내역]을 눌러 옆 창을 연다(줄이 하나는 있음) */
const openLog = async (p: Page): Promise<Locator> => {
  await p.locator(".main").getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const d = p.getByRole("dialog", { name: "바뀐 내역" });
  await expect(d.getByRole("table", { name: "바뀐 내역" }).locator("tbody td.empty")).toHaveCount(0);
  await expect(d.locator("tbody tr").first()).toBeVisible();
  return d;
};
const shut = async (p: Page) => { await p.keyboard.press("Escape"); await expect(p.getByRole("dialog", { name: "바뀐 내역" })).toHaveCount(0); };
const undo = (d: Locator) => d.locator("tbody").getByRole("button", { name: /^(되돌리기|되살리기)$/ });
const why = (d: Locator) => d.getByTestId("undo-why");
/** 보기 계정: 단추 · 칸이 없고 까닭 한 줄이 표 위에 있다 */
const told = async (p: Page, text: string): Promise<Locator> => {
  const d = await openLog(p);
  await expect(why(d)).toHaveText(text);
  await expect(undo(d)).toHaveCount(0);
  await expect(d.getByRole("columnheader", { name: "되돌리기" })).toHaveCount(0);
  const [a, b] = [await why(d).boundingBox(), await d.getByRole("table", { name: "바뀐 내역" }).boundingBox()];
  expect(a!.y + a!.height, "표 위").toBeLessThanOrEqual(b!.y);
  return d;
};
const naesin = () => `#/${S.wsA}/naesin/input?c=${S.cA}&y=${naesinYear}&s=${en("수학")}&e=${en("1-중간")}`;
const paper = () => `#/${S.wsA}/analysis/input?c=${S.cA}&y=${naesinYear}&s=${en("수학")}&l=${en("중")}&sc=${S.school}&g=2&e=${en("1-중간")}`;
const cls = (x: string) => `#/${S.wsA}/class/${S.term}/${x}`;

test("입력 권한: [되돌리기]가 그대로 있고 까닭 줄은 없음", async ({ page }) => {
  await start(page, ED, naesin());
  const score = page.locator('.main tr[data-row] input[data-f="score"]').first();
  await score.fill("77"); await score.press("Tab");
  await expect(page.locator(".main .savest")).toHaveText("저장됨");
  let d = await openLog(page);
  await expect(undo(d).first()).toBeVisible(); await expect(why(d)).toHaveCount(0);
  await shut(page);
  await to(page, paper());
  const t = page.getByLabel("1번째 줄 세부 내용");
  await t.fill("가상 문항 하나 고침"); await t.blur();
  await expect(page.locator(".main .savest")).toHaveText("저장됨");
  d = await openLog(page);
  await expect(undo(d).first()).toBeVisible(); await expect(why(d)).toHaveCount(0);
  await shut(page);
  for (const x of ["roster", "week"]) {
    await to(page, cls(x));
    if (x === "week") { // 처음 자료에는 주간 기록을 고친 것이 없다 — 칸 하나를 고쳐 둔다(아래 보기 권한 시험도 이 줄을 본다)
      const c = page.locator('.main input[data-f="beh"]:enabled, .main input[data-f="test"]:enabled').first();
      await c.fill("1"); await c.press("Tab");
      await expect(page.locator(".main .savest")).toHaveText("저장됨");
    }
    d = await openLog(page);
    await expect(undo(d).first(), x).toBeVisible(); await expect(why(d), x).toHaveCount(0);
    await shut(page);
  }
});

test("보기 권한: 내신 · 내신 기출 분석 — 누가 되돌릴 수 있는지 한 줄", async ({ page }) => {
  await start(page, VW, naesin());
  await told(page, "되돌리기는 내신 입력 권한이 있는 분만 할 수 있습니다.");
  await prPhoto(page, 0, "undo-why-naesin"); await prPhoto(page, 0, "undo-why-naesin-1280", 1280);
  await shut(page);
  await to(page, paper());
  await told(page, "되돌리기는 내신 기출 분석 입력 권한이 있는 분만 할 수 있습니다.");
  await prPhoto(page, 0, "undo-why-paper"); await prPhoto(page, 0, "undo-why-paper-1280", 1280);
});

test("보기 권한: 실전특강 — 반편성 · 진도는 수업, 주간 기록은 점수 권한 · 원래 보기만 하는 시간표에는 까닭 줄이 없음", async ({ page }) => {
  await start(page, VW, cls("roster"));
  await told(page, "되돌리기는 실전특강 수업 입력 권한이 있는 분만 할 수 있습니다.");
  await prPhoto(page, 0, "undo-why-class"); await prPhoto(page, 0, "undo-why-class-1280", 1280);
  await shut(page);
  await to(page, cls("math"));
  await told(page, "되돌리기는 실전특강 수업 입력 권한이 있는 분만 할 수 있습니다.");
  await shut(page);
  await to(page, cls("week"));
  await told(page, "되돌리기는 실전특강 점수 입력 권한이 있는 분만 할 수 있습니다.");
  await shut(page);
  await to(page, cls("detail"));
  const d = await openLog(page);
  await expect(d).toContainText("이 화면의 기록은 보기만 합니다"); await expect(why(d)).toHaveCount(0);
});
