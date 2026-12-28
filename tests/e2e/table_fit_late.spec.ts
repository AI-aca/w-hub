// 표 폭 맞춤(web/src/shell/table_fit.ts fitAgain): 끝없이 도는 것을 막는 멈춤이, 폭이 정말로 빨리 바뀐 표까지 옛 폭으로 남기지 않는다(uiux 398 의 흔들림).
//   자료는 모두 가상(작업공간 A 학생 셋).
import { expect, test, type Page } from "@playwright/test";
import { apiCall, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const OWNER = "owner@test.kr";
test.use({ viewport: { width: 1440, height: 900 } });
test.beforeAll(async ({ request }) => {
  resetDb();
  const T = await token(request, OWNER, "원장"), c = ((await apiCall(request, "me", {}, T, "weiz")).centers as { id: number; workspace_id: string }[]).find((x) => x.workspace_id === "weiz")!;
  for (const n of ["가상폭하나", "가상폭둘", "가상폭셋"]) await apiCall(request, "studentSave", { name: n, center_id: c.id, school_name: "가상중" }, T, "weiz");
});
/** 표 상자를 넓은 폭으로 맞춘 채 준비 */
async function ready(page: Page): Promise<void> {
  await openAs(page, OWNER, "/#/weiz/students", 60_000);
  await expect(page.locator(".tbox tbody tr").first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => { const b = document.querySelector<HTMLElement>(".tbox")!; return b.dataset.fitW === String(b.clientWidth); })).toBe(true);
  await page.waitForTimeout(500);
}

test("0.3초 안에 폭이 네 번 바뀐 뒤 조용해지면 표가 새 폭에 맞음", async ({ page }) => {
  await ready(page);
  const r = await page.evaluate(async () => {
    const box = document.querySelector<HTMLElement>(".tbox")!, up = box.parentElement!, full = up.clientWidth;
    const frame = () => new Promise((ok) => requestAnimationFrame(ok)), real = performance.now.bind(performance), t0 = real();
    performance.now = () => t0 + (real() - t0) / 20; // 느린 컴퓨터에서도 네 번이 0.3초 안에 든 것으로 재게(그 사이에만)
    for (const cut of [160, 0, 160, 0]) { up.style.width = `${full - cut}px`; for (let i = 0; i < 6; i++) await frame(); } // 크기 알림 → 다음 그림에서 맞춤
    const ms = performance.now() - t0;
    performance.now = real;
    await new Promise((ok) => setTimeout(ok, 1500));
    return { ms, fit: box.dataset.fitW, now: String(box.clientWidth), over: Math.round(box.querySelector("table")!.getBoundingClientRect().width) - box.clientWidth };
  });
  expect(r.ms, "네 번이 0.3초 안").toBeLessThan(300);
  expect(r.fit, "맞춘 폭 = 지금 폭").toBe(r.now);
  expect(r.over, "표가 상자 안").toBeLessThanOrEqual(1);
});

test("맞출 때마다 폭이 바뀌어 정말로 끝없이 도는 표는 한 번 더 맞춘 뒤 멈춤", async ({ page }) => {
  await ready(page);
  const at = await page.evaluate(async () => {
    const box = document.querySelector<HTMLElement>(".tbox")!, up = box.parentElement!, full = up.clientWidth, at: number[] = [];
    let small = false;
    const t0 = performance.now();
    // 맞춤이 끝날 때마다(맞춘 폭 표가 바뀜) 폭을 뒤집어, 맞춤이 또 맞춤을 부르게 한다
    new MutationObserver(() => { at.push(Math.round(performance.now() - t0)); small = !small; up.style.width = `${full - (small ? 160 : 0)}px`; }).observe(box, { attributes: true, attributeFilter: ["data-fit-w"] });
    up.style.width = `${full - 80}px`;
    await new Promise((ok) => setTimeout(ok, 5000));
    return at;
  });
  test.info().annotations.push({ type: "맞춘 때(ms)", description: at.join(" ") });
  expect(at.length, "되풀이가 실제로 일어남").toBeGreaterThanOrEqual(3);
  expect(at.length, `맞춘 횟수(${at.join(" ")})`).toBeLessThanOrEqual(12);
  expect(at.at(-1)!, "마지막 2초는 조용함").toBeLessThan(3000);
});
