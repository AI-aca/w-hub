// 화면 코드를 메뉴마다 나눠 받을 때(web/src/shell/views.ts — 첫 화면이 빨리 뜨게 홈 말고는 그 메뉴에 처음 들어갈 때 받음):
//   · 받는 동안 앞 화면(홈)이 그대로 남고 옅어진다(빈 화면이 번쩍이지 않음) → 다 받으면 그 화면
//   · 못 받으면(연결 끊김 · 배포 직후 옛 파일 이름) 쉬운 말과 [새로 고침]. 위 띠는 그대로라 다른 메뉴로 갈 수 있다. [새로 고침]을 누르면 그 화면이 열린다
//   (다른 메뉴 표의 학생 이름 → 학생 요약 옆 창은 학생 영역 코드를 따로 받아도 예전처럼 — students_sheet_places.spec.ts 가 메뉴마다 본다)
// 시험은 개발 서버로 돌므로 화면 코드 파일은 /src/areas/<영역>/view.ts 로 받는다(빌드에서는 assets/view-<지문>.js). 자료는 모두 가상(click_audit_seed 의 계정만).
import { expect, test } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { type J, OWNER, seedBase } from "./click_audit_seed";
import { shooter } from "./daily_kit";

test.describe.configure({ mode: "serial" });
const shot = shooter("view_load");
let wsA = "";
const CLASS_CODE = /\/src\/areas\/class\/view\.ts/;

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { me } = await seedBase(request); // 계정·작업공간만(자료 없이도 메뉴와 화면 틀은 그려진다)
  wsA = ((me.workspaces as J[])[0]?.id as string) ?? "";
});

test("받는 동안 앞 화면(홈)이 그대로 옅게 남고, 다 받으면 실전특강 화면", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page);
  let release = (): void => {};
  const held = new Promise<void>((ok) => { release = ok; });
  await page.route(CLASS_CODE, async (r) => { await held; await r.continue().catch(() => {}); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await expect(page.locator("main.main h1").filter({ hasText: "안녕하세요" })).toBeVisible();
  await page.locator("header.top").getByRole("link", { name: "실전특강", exact: true }).click();
  await expect(page).toHaveURL(/\/class/);
  // 아직 받는 중: 홈 그대로(빈 본문이 아님) + 옅게(주소를 바꾼 읽기와 같은 모양)
  await expect(page.locator("main.main")).toHaveAttribute("data-net", "load");
  await expect(page.locator("main.main h1").filter({ hasText: "안녕하세요" })).toBeVisible();
  await shot(page, "01_wait_home_kept");
  release();
  await expect(page.locator("main.main h1")).toContainText("실전특강", { timeout: 30_000 });
  await expect(page.locator("main.main h1").filter({ hasText: "안녕하세요" })).toHaveCount(0);
  await shot(page, "02_class_open");
});

test("못 받으면 쉬운 말 + [새로 고침] · 다른 메뉴는 열림 · [새로 고침]을 누르면 열림", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page);
  let broken = true, asked = 0;
  await page.route(CLASS_CODE, async (r) => {
    asked++;
    if (broken) await r.fulfill({ status: 404, contentType: "text/plain", body: "not found" });
    else await r.continue().catch(() => {});
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await expect(page.locator("main.main h1").filter({ hasText: "안녕하세요" })).toBeVisible();
  await page.goto(`/#/${wsA}/class`);
  const bad = page.getByTestId("view-load-failed");
  await expect(bad).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("main.main h1, main.main h2").first()).toHaveText("화면을 불러오지 못했습니다");
  await expect(bad).toContainText("[새로 고침]을 눌러 주세요");
  await expect(page.locator("main.main")).not.toHaveAttribute("data-net", "load");
  await shot(page, "03_load_failed");
  // 위 띠는 그대로 — 다른 메뉴로 간다
  await page.locator("header.top").getByRole("link", { name: "홈", exact: true }).click();
  await expect(page.locator("main.main h1").filter({ hasText: "안녕하세요" })).toBeVisible();
  // 그 주소로 돌아와도 빈 화면이 아니라 같은 안내(크롬은 한 번 못 받은 화면 파일을 그 페이지가 살아 있는 동안 다시 받지 않는다 — 다시 받는 길은 [새로 고침])
  await page.goto(`/#/${wsA}/class`);
  await expect(bad).toBeVisible({ timeout: 30_000 });
  expect(asked).toBeGreaterThan(0);
  // 파일이 다시 받아지면(새로 올라간 사이트) [새로 고침]으로 그 화면이 열린다
  broken = false;
  await bad.getByRole("button", { name: "새로 고침" }).click();
  await expect(page.locator("main.main h1")).toContainText("실전특강", { timeout: 60_000 });
  await expect(bad).toHaveCount(0);
});

