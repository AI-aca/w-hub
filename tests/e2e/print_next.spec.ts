// 출력물 보기 창: [인쇄] 창을 닫은 바로 뒤 [뒤 학생 ▶] · [◀ 앞 학생] 누름이 버려지지 않는다(총괄 12-23 — 학생 리포트에서 3번 중 1번 먹지 않던 것).
// 인쇄 창은 window.print 를 바꿔 두고(바로 돌아옴) afterprint 를 보내 닫은 것으로 친다. 여러 번 되풀이해 가끔 나는 것을 잡는다.
// 까닭: 옮길 때 그리는 아래 칸(모의고사 성적 읽기 mockScoresOf)이 누른 [뒤 학생 ▶]에 묶여(net.ts) 그 읽기가 도는 동안 단추가 바쁨(누름 막기)이 되고,
//   그사이 같은 단추를 다시 누르면 click 이 삼켜졌다. 인쇄는 사이 시간을 만들 뿐이다. 고친 뒤(뿌리): net.ts 는 읽기로 누름을 막지 않는다(press_root.spec.ts).
// 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터 '달빛(지역)').
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { seedPress } from "./press_seed";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
let S: J = {};
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });

test.beforeAll(() => { resetDb(); });

test("준비: 과정 · 학기 · 과목 둘 · 반 · 학생 셋 · 모의고사 세 회", async ({ request }) => {
  test.setTimeout(120_000);
  S = await seedPress(request, { course: "가상 인쇄과정", term: "가상 인쇄학기", cls: "가상인쇄반", stu: ["가상인쇄갑", "가상인쇄을", "가상인쇄병"], school: "가상인쇄중학교", mock: "가상 인쇄모의" });
});

test("학생 리포트 보기 창: [인쇄] → 인쇄 창 닫힘 → 바로 [뒤 학생 ▶] · [◀ 앞 학생] 을 8번 되풀이해도 누름마다 옮겨짐", async ({ page }) => {
  test.setTimeout(240_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/class/${S.term}/report/${S.cls}/1`);
  await idle(page);
  await page.getByRole("table", { name: "학생 리포트 목록" }).locator(".pv-open").first().click();
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  const pos = v.locator(".pv-pos");
  await expect(pos).toHaveText("1번째 / 모두 3명");
  await page.evaluate(() => { const w = window as unknown as { __pt: number }; w.__pt = 0; window.print = () => { w.__pt++; }; });
  let at = 1;
  for (let n = 1; n <= 8; n++) {
    await v.getByRole("button", { name: "인쇄", exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: number }).__pt)).toBe(n);
    await page.evaluate(() => dispatchEvent(new Event("afterprint"))); // 인쇄 창 닫힘
    await expect(page.locator("#paper-print")).toHaveCount(0);
    const d = at === 3 ? -1 : at === 1 ? 1 : n % 2 ? 1 : -1;
    await v.getByRole("button", { name: d > 0 ? /다음 학생/ : /앞 학생/ }).click();
    at += d;
    await expect(pos, `${n}번째 인쇄 뒤 ${d > 0 ? "뒤" : "앞"} 학생`).toHaveText(`${at}번째 / 모두 3명`, { timeout: 3_000 });
  }
});
