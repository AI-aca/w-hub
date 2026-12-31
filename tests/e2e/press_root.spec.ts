// 누름이 버려지지 않는다 — 뿌리(web/src/shared/ui/net.ts '누름의 요청', 총괄 12-23).
// 하루에 같은 꼴의 흠이 네 번(PR 371 · 377 · 378 · 387): 상관없는 읽기 · 저장이 누른 단추를 바쁨(누름 막기)으로 묶어 다음 누름이 말없이 버려졌다.
// 지금 규칙: 단추에는 그 누름이 직접 일으킨 요청만 묶이고, 다시 누름을 막는 것은 그 누름의 저장뿐이다(그동안 단추는 바쁜 모양).
// 이 시험은 읽기를 모두 늦춰(겹치는 때를 늘려) 여러 화면에서 빠른 연속 누름 · 누른 직후 다른 단추 · 창 닫은 직후 누름을 되풀이하고,
//   버려진 누름이 하나도 없는지(창 바깥에서 들은 click 이 net.ts 를 지나 화면까지 갔는지) 센다. 저장 두 번 누름만은 버리되 바쁜 모양이어야 한다.
// 자료는 모두 가상(가명 학생 · 가명 센터 '달빛(지역)').
import { expect as baseExpect, test, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { shooter } from "./daily_kit";
import { seedPress } from "./press_seed";
import { API } from "./urls";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
let S: J = {};
const STU = ["가상누름갑", "가상누름을", "가상누름병"];
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const shot = shooter("press_root");
/** 사진에서 작업공간 이름을 가린다(공개 저장소) */
const MASK = ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}"
  + ".top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}";

test.beforeAll(() => { resetDb(); });

test("준비: 과정 · 학기 · 반 · 학생 셋 · 모의고사 세 회", async ({ request }) => {
  test.setTimeout(120_000);
  S = await seedPress(request, { course: "가상 누름과정", term: "가상 누름학기", cls: "가상누름반", stu: STU, school: "가상누름중학교", mock: "가상 누름모의" });
});

/** 서버 동작마다 늦춤(ms) · 부른 횟수. slow 가 켜져 있으면 로그인 밖 모든 동작을 늦춘다 */
interface Hand { slow: number; delay: Record<string, number>; count: Record<string, number> }
async function hands(page: Page): Promise<Hand> {
  const h: Hand = { slow: 0, delay: {}, count: {} };
  await page.route(API, async (r: Route) => {
    let a = "";
    try { a = String((JSON.parse(r.request().postData() ?? "{}") as J).action ?? ""); } catch { /* 글이 아님 */ }
    h.count[a] = (h.count[a] ?? 0) + 1;
    const ms = h.delay[a] ?? (a === "login" || a === "me" ? 0 : h.slow);
    if (ms) await new Promise((ok) => setTimeout(ok, ms));
    await r.fallback().catch(() => {});
  });
  return h;
}
/** 누름 듣기: 창(window) capture 는 net.ts(document capture)보다 먼저, 뒤에 붙인 document capture 는 net.ts 다음에 듣는다.
 *  앞에서 들었는데 뒤에서 못 들었으면 net.ts 가 버린 누름이다. busy = 누른 때 그 단추가 바쁜 모양(aria-busy)이었는지 */
async function listen(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __pr: { label: string; busy: boolean; reached: boolean }[] };
    if (w.__pr) { w.__pr.length = 0; return; }
    w.__pr = [];
    const PRESS = "button, a[href], [role=tab], [role=button], summary, select, input[type=checkbox], input[type=radio]";
    addEventListener("click", (e) => {
      const el = e.target instanceof Element ? e.target.closest(PRESS) : null;
      if (el) w.__pr.push({ label: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30), busy: el.getAttribute("aria-busy") === "true", reached: false });
    }, true);
    document.addEventListener("click", () => { const x = w.__pr[w.__pr.length - 1]; if (x) x.reached = true; }, true);
  });
}
const dropped = (page: Page) => page.evaluate(() => (window as unknown as { __pr: { label: string; busy: boolean; reached: boolean }[] }).__pr.filter((x) => !x.reached));
const pressed = (page: Page) => page.evaluate(() => (window as unknown as { __pr: unknown[] }).__pr.length);

async function open(page: Page): Promise<Hand> {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  const h = await hands(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  return h;
}

test("학생 리포트 보기 창: 빠른 연속 누름 · 누른 직후 다른 단추 · 창 닫은 직후 [보기] — 버려진 누름 0", async ({ page }) => {
  test.setTimeout(240_000);
  const h = await open(page);
  await page.goto(`/#/weiz/class/${S.term}/report/${S.cls}/1`);
  await idle(page);
  await listen(page);
  const list = page.getByRole("table", { name: "학생 리포트 목록" });
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  const pos = v.locator(".pv-pos");
  const fwd = v.getByRole("button", { name: /다음 학생/ }), back = v.getByRole("button", { name: /앞 학생/ });
  for (let n = 1; n <= 3; n++) {
    await list.locator(".pv-open").first().click();
    await expect(pos).toHaveText("1번째 / 모두 3명");
    await idle(page);
    h.slow = 900; // 지금부터 읽기가 겹친다
    // 빠른 연속 누름: [뒤 학생 ▶] 두 번 → 3번째
    await fwd.click(); await fwd.click();
    await expect(pos, `${n}회 빠른 연속 [뒤 학생 ▶] 두 번`).toHaveText("3번째 / 모두 3명", { timeout: 3_000 });
    // 누른 직후 다른 단추: [◀ 앞 학생] → 바로 [◀ 앞 학생] → 바로 [뒤 학생 ▶] → 2번째
    await back.click(); await back.click(); await fwd.click();
    await expect(pos, `${n}회 앞 · 앞 · 뒤`).toHaveText("2번째 / 모두 3명", { timeout: 3_000 });
    // 창 닫은 직후: 읽기가 도는 채로 닫고 바로 셋째 학생 [보기]
    await back.click();
    await page.keyboard.press("Escape");
    await expect(v).toHaveCount(0);
    await list.locator(".pv-open").nth(2).click();
    await expect(pos, `${n}회 창 닫은 직후 셋째 [보기]`).toHaveText("3번째 / 모두 3명", { timeout: 3_000 });
    h.slow = 0;
    await idle(page);
    await page.keyboard.press("Escape");
    await expect(v).toHaveCount(0);
  }
  expect(await dropped(page), "버려진 누름").toEqual([]);
  expect(await pressed(page)).toBe(3 * 8);
});

test("[바뀐 내역] 세 화면(평가 · 학생 리포트 · 설정): 창 닫은 직후 다시 누르면 다시 열림 — 버려진 누름 0", async ({ page }) => {
  test.setTimeout(240_000);
  const h = await open(page);
  const drawer = page.locator("dialog.drawer");
  let n = 0;
  for (const [name, hash] of [["평가 기록 대시보드", `dash/${S.cls}`], ["학생 리포트", `report/${S.cls}/1`], ["설정", "rules"]] as const) {
    await page.goto(`/#/weiz/class/${S.term}/${hash}`);
    await idle(page);
    await listen(page);
    const log = page.locator("main").getByRole("button", { name: "바뀐 내역", exact: true });
    for (let k = 1; k <= 3; k++) {
      h.slow = 900; // [바뀐 내역]이 부른 읽기(classLog)가 도는 채로 닫는다
      await log.click();
      await expect(drawer).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(drawer).toHaveCount(0);
      await log.click();
      await expect(drawer, `${name} ${k}회 창 닫은 직후 [바뀐 내역] 다시`).toBeVisible({ timeout: 2_000 });
      h.slow = 0;
      await expect(drawer.locator(".loading")).toHaveCount(0, { timeout: 10_000 });
      await page.keyboard.press("Escape");
      await expect(drawer).toHaveCount(0);
      n += 2;
    }
    expect(await dropped(page), `${name}: 버려진 누름`).toEqual([]);
    expect(await pressed(page)).toBe(6);
  }
  expect(n).toBe(18);
});

test("평가 학생 상세: 빠른 연속 [다음 학생 ▶] · 누른 직후 다른 단추 · 창 닫은 직후 다른 학생 [보기] — 버려진 누름 0", async ({ page }) => {
  test.setTimeout(240_000);
  const h = await open(page);
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}`);
  await idle(page);
  await expect(page.locator("table.ev tbody tr")).toHaveCount(3);
  await listen(page);
  // 표 차례(최종 높은 순)는 자료가 정한다 — 첫 줄 [보기]로 열고 '표 차례'로 센다
  const sheet = page.locator(".ev-sheet");
  const at = sheet.locator(".ev-nav .note");
  const next = sheet.getByRole("button", { name: /다음 학생/ }), prev = sheet.getByRole("button", { name: /앞 학생/ });
  const see = page.locator("table.ev tbody tr [data-act=detail]");
  for (let n = 1; n <= 3; n++) {
    await see.first().click();
    await expect(at).toHaveText("표 차례 1 / 3");
    await idle(page);
    h.slow = 900;
    await next.click(); await next.click();
    await expect(at, `${n}회 빠른 연속 [다음 학생 ▶] 두 번`).toHaveText("표 차례 3 / 3", { timeout: 3_000 });
    await prev.click(); await prev.click(); await next.click();
    await expect(at, `${n}회 앞 · 앞 · 다음`).toHaveText("표 차례 2 / 3", { timeout: 3_000 });
    await prev.click();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await see.nth(2).click();
    await expect(at, `${n}회 창 닫은 직후 셋째 줄 [보기]`).toHaveText("표 차례 3 / 3", { timeout: 3_000 });
    h.slow = 0;
    await idle(page);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  }
  expect(await dropped(page), "버려진 누름").toEqual([]);
  expect(await pressed(page)).toBe(3 * 8);
});

test("실전특강 설정 [저장]: 응답 전 두 번 누르면 저장은 한 번 · 버린 누름이 있으면 바쁜 모양이던 단추 · 끝나면 다시 누를 수 있음", async ({ page }) => {
  test.setTimeout(120_000);
  const h = await open(page);
  await page.goto(`/#/weiz/class/${S.term}/rules`);
  await idle(page);
  const save = page.locator("main").getByRole("button", { name: "저장", exact: true }).first();
  await expect(save).toBeVisible();
  await listen(page);
  h.delay.rulesSave = 4000;
  await save.click();
  await expect(save).toHaveAttribute("aria-busy", "true");
  await save.click({ force: true });
  await page.addStyleTag({ content: MASK });
  await shot(page, "설정_저장중_두번째누름_1707"); // 저장이 도는 동안 [저장]은 바쁜 모양(옅게 · 기다림 커서)
  await expect(save).not.toHaveAttribute("aria-busy", "true", { timeout: 10_000 });
  expect(h.count.rulesSave ?? 0).toBe(1);
  // 이 화면은 저장하는 동안 [저장]을 스스로 끈다(disabled — 그때는 click 이 나지 않는다). net.ts 가 버린 누름이 있으면 모두 바쁜 모양이던 단추여야 한다
  expect((await dropped(page)).filter((x) => !x.busy), "바쁜 모양이 아닌데 버린 누름").toEqual([]);
  h.delay.rulesSave = 0;
  await save.click();
  await expect.poll(() => h.count.rulesSave ?? 0).toBe(2);
});
