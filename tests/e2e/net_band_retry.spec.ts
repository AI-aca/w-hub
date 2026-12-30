// 실패 띠('서버가 처리하지 못했습니다')가 같은 저장을 다시 눌러 성공한 뒤에도 남던 것(원장 하루 걷기 ④, 총괄 결정 12-23 — shared/ui/net.ts).
//   까닭: net.ts 는 실패 0.3초 뒤에 화면이 그 글을 보였는지 찾는다. 그 사이 같은 저장을 다시 누르면 화면이 앞 안내를 지운다(새 저장 시작) → 못 찾아 띠를 띄우고,
//   띠는 [닫기] · 주소 바뀜에만 사라졌다. 응답을 늦춰 '0.3초 안에 다시 누름'을 늘 만든다. 자료는 가상(생기부 설정 목표 점수만 바꿈).
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";

test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(() => {
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true"], { stdio: "inherit" });
});

test("실패한 저장을 0.3초 안에 다시 누름(늦은 응답) → 실패 띠 없음 · 그 뒤 성공 → 띠 없음", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/record/settings");
  const tg = page.getByLabel("목표 점수", { exact: true });
  await expect(tg).toBeEnabled({ timeout: 30_000 });
  // 두 번째 목표 점수 저장부터 응답을 1.5초 늦춘다(첫 실패의 0.3초 확인 때 두 번째가 아직 돌고 있게)
  let n = 0;
  await page.route((u) => u.href === API, async (r) => {
    if (/"action":"admScoringSave"/.test(r.request().postData() ?? "") && ++n >= 2) await new Promise((ok) => setTimeout(ok, 1500));
    await r.continue();
  });
  const save = page.locator(".card[aria-label='목표 점수 · 몇 점이면 무엇이라고 적을지']").getByRole("button", { name: "저장", exact: true });
  const msg = page.locator(".card[aria-label='목표 점수 · 몇 점이면 무엇이라고 적을지'] [role=alert]");
  await tg.fill("-5");
  await save.click();
  await expect(msg).toHaveText("목표 점수는 0~400 사이 정수로 넣으세요.");
  await save.click(); // 같은 값으로 곧바로 다시(0.3초 안)
  await expect(msg).toHaveText("목표 점수는 0~400 사이 정수로 넣으세요.", { timeout: 10_000 });
  await page.waitForTimeout(800);
  await page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]:nth-child(1)::after{font-size:13px;content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{font-size:13px;content:'작업공간 B'}" }); // 사진에 작업공간 이름을 남기지 않음
  await page.screenshot({ path: `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/net_band_retry/01_다시누른_뒤.png` });
  await expect(page.locator(".net-band"), "화면이 스스로 알린 실패 — 띠 없음").toHaveCount(0);
  await tg.fill("350");
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "저장했습니다. 이후 진단부터 적용됩니다." })).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(500);
  await expect(page.locator(".net-band"), "성공한 뒤 앞 실패 띠가 남지 않음").toHaveCount(0);
});

test("실패 띠가 뜬 뒤 같은 저장이 성공하면 띠를 거둔다(다른 저장의 성공은 거두지 않음)", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/record/settings");
  const tg = page.getByLabel("목표 점수", { exact: true });
  await expect(tg).toBeEnabled({ timeout: 30_000 });
  const card = page.locator(".card[aria-label='목표 점수 · 몇 점이면 무엇이라고 적을지']");
  const save = card.getByRole("button", { name: "저장", exact: true });
  // 화면 안내가 그려지는 대로 지워 '화면이 알리지 않은 실패'를 만든다 → 띠가 떠야 한다(띠 자체는 그대로 동작)
  await page.evaluate(() => {
    const mo = new MutationObserver(() => { const el = document.querySelector(".card[aria-label='목표 점수 · 몇 점이면 무엇이라고 적을지'] [role=alert]"); if (el) el.remove(); }); // 다시 그려져도 계속 지운다(목표 점수 칸 안내만)
    mo.observe(document.body, { childList: true, subtree: true });
  });
  await tg.fill("-5");
  await save.click();
  await expect(page.locator(".net-band")).toContainText("서버가 처리하지 못했습니다: 목표 점수는 0~400 사이 정수로 넣으세요.");
  await tg.fill("350");
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "저장했습니다. 이후 진단부터 적용됩니다." })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".net-band"), "같은 저장(admScoringSave)이 성공 → 띠 거둠").toHaveCount(0);
});
