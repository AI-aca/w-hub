// 입시 [학생 등록] 창 › '입시 명단에 넣기'(이미 있는 학생 고르기): 학생 명단을 못 받으면 그 자리에 까닭과 [다시 시도]가 나오고, 누르면 창을 닫지 않고 다시 받는다(regpick.ts). 자료는 모두 가상
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { apiCall, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { failAction } from "./save_walk_kit";

const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
test.beforeAll(() => { resetDb(); sql("update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'weiz'"); });
const shot = shooter("regpick_retry");

test("이미 있는 학생 고르기: 명단을 못 받으면 [다시 시도] → 받아 온 명단에서 고를 수 있음", async ({ page, request }) => {
  const tk = await token(request, "owner@test.kr", "원장");
  await apiCall(request, "studentSave", { name: "가상고를이", school_name: "가상중" }, tk, "weiz");
  await openAs(page, "owner@test.kr", "/#/weiz/apply");
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const d = page.getByRole("dialog", { name: "학생 등록" }), again = d.getByRole("button", { name: "다시 시도" }), kid = d.getByRole("radio", { name: /가상고를이/ });
  const f = await failAction(page, "studentList", "500");
  await d.getByRole("tab", { name: "입시 명단에 넣기" }).click();
  await expect(d.locator(".net-here")).toContainText("불러오지 못했습니다");
  await expect(again).toHaveCount(1);
  await expect(d).not.toContainText("학생 명단이 비어 있습니다");
  for (const [width, height] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width, height }); await shot(page, `못받음_${width}`); }
  const n = f.hit.length;
  await again.click(); // 아직 안 되면 같은 자리에 다시
  await expect.poll(() => f.hit.length).toBeGreaterThan(n);
  await expect(again).toHaveCount(1);
  f.off();
  await again.click();
  await expect(kid).toBeVisible();
  await expect(d.locator(".net-here")).toHaveCount(0);
  await kid.check();
  await expect(d.locator("[data-act=reg-pick-save]")).toBeEnabled();
  await shot(page, "다시_받음_1280");
});
