// 기다림·실패·두 번 누름 공용 표시(docs/화면_기준.md 4-10, web/src/shared/ui/net.ts)의 가벼운 늘 시험 — 누름 점검 도구(npm run audit:click)의 작은 꼴.
// 대표 화면 다섯(내신 기출·모의고사 성적 추이·학생 목록·일일보고 월별·실전특강 평가 대시보드)에서 늦춤 한 번·실패 한 번, 쓰기 하나에서 두 번 누르기.
// 자료는 모두 가상(누름 점검과 같은 씨앗 click_audit_seed.ts). 작업공간·센터는 DB 에서 받은 id 로만 쓴다(이름을 코드에 적지 않음).
import { expect, test, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { shooter } from "./daily_kit";
import { linkMock } from "./term_mock_seed";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
const shot = shooter("net_state");
let N: J = {};
let OWN = "";

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  N = await seedNormal(request, owner, me);
  OWN = owner;
});

/** 서버 동작별 손: 늦춤(ms)·한 번 실패(500)·부른 횟수 */
/** failAll = 늘 500(주기 확인 끊김) · 늦춤이 있으면 늦춘 뒤 실패(8초 안내 뒤 실패) */
/** reply = 늦춤 뒤 서버 대신 이 몸으로 200(예: 충돌 — 저장 안 함) · late = 서버는 곧바로 답하고 화면에 늦게 닿게(늦은 응답이 그때의 낡은 자료를 담게) */
interface Hand { delay: Record<string, number>; failOnce: Set<string>; failAll: Set<string>; count: Record<string, number>; last: Record<string, string>; instant: boolean; reply: Record<string, string>; late: Record<string, number> }
async function hands(page: Page): Promise<Hand> {
  const h: Hand = { delay: {}, failOnce: new Set(), failAll: new Set(), count: {}, last: {}, instant: false, reply: {}, late: {} };
  await page.route(API, async (r: Route) => {
    let a = "";
    try { a = String((JSON.parse(r.request().postData() ?? "{}") as J).action ?? ""); } catch { /* 글이 아님 */ }
    h.count[a] = (h.count[a] ?? 0) + 1;
    const lt = h.late[a]; // 요청이 왔을 때의 값(서버 답을 기다리는 사이 시험이 지워도 그대로)
    if (h.failOnce.has(a) && h.delay[a]) await new Promise((ok) => setTimeout(ok, h.delay[a]));
    if (h.failOnce.delete(a) || h.failAll.has(a)) { await r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류(시험)" }) }); return; }
    // 바로 답하기: 앞서 받은 같은 동작의 응답을 곧바로(서버 속도와 상관없이 '0.2초 안'을 만든다)
    if (h.instant && h.last[a]) { await r.fulfill({ status: 200, contentType: "application/json", body: h.last[a] }); return; }
    const ms = h.delay[a];
    if (ms) await new Promise((ok) => setTimeout(ok, ms));
    if (h.reply[a]) { await r.fulfill({ status: 200, contentType: "application/json", body: h.reply[a] }).catch(() => {}); return; }
    try { const res = await r.fetch(); const body = await res.text(); h.last[a] = body; if (lt) await new Promise((ok) => setTimeout(ok, lt)); await r.fulfill({ response: res, body }); } catch { /* 화면이 이미 떠남 */ }
  });
  return h;
}
async function open(page: Page): Promise<Hand> {
  await prepare(page);
  const h = await hands(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  return h;
}
const go = (page: Page, hash: string) => page.evaluate((x) => { location.hash = x; }, hash);
/** 본문(main)에 보이는 빈 상태 글 — 불러오는 동안에는 없어야 한다 */
const emptyShown = (page: Page) => page.locator("main .empty:visible").count();

const SCREENS = () => [
  { key: "naesin_qlist", hash: `#/${N.wsA}/naesin/qlist`, action: "anaList" },
  { key: "mock_trend", hash: `#/${N.wsA}/mock/${N.mock}/trend`, action: "mockTrend" },
  { key: "students", hash: `#/${N.wsA}/students`, action: "studentList" },
  { key: "daily_month", hash: `#/${N.wsB}/daily/month`, action: "dailyMonth" },
  { key: "class_dash", hash: `#/${N.wsA}/class/${N.term}/dash`, action: "evalClass" },
];

test("누른 뒤 200ms 안 변화 · 0.2초 넘으면 불러오는 띠 · 불러오는 동안 빈 상태 글 없음 · 오면 띠가 사라짐", async ({ page }) => {
  const h = await open(page);
  await go(page, `#/${N.wsA}/home`);
  await expect(page.locator("main .head")).toBeVisible();
  h.delay.studentList = 2500;
  const link = page.locator("header nav a").filter({ hasText: /^학생$/ });
  await link.click();
  // 누른 링크가 바로 바쁜 모양(또는 띠) — 0.2초 안 변화
  await expect(page.locator("[aria-busy=true], #net .net-bar").first()).toBeAttached({ timeout: 200 });
  await expect(page.locator("#net .net-bar")).toBeVisible({ timeout: 1000 });
  await expect(page.locator("main.main")).toHaveAttribute("aria-busy", "true");
  expect(await emptyShown(page)).toBe(0);
  await expect(page.locator("#net .net-bar")).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator("main.main")).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator("main table tbody tr").first()).toBeVisible();
});

test("빨리 오면(0.2초 안) 띠가 번쩍이지 않음", async ({ page }) => {
  const h = await open(page);
  await go(page, `#/${N.wsA}/students`);
  await expect(page.locator("main table tbody tr").first()).toBeVisible();
  await page.reload();
  await expect(page.locator("main table tbody tr").first()).toBeVisible();
  // 홈의 자료까지 다 받은 뒤에 센다: 오는 중이면 그 띠가 아직 안 켜졌을 뿐이라 아래 '띠 없음'을 지나치고, 누른 뒤에 켜진 홈의 띠를 셌다(10번 중 7번 짐)
  const home = page.waitForResponse((r) => r.request().postData()?.includes('"homeData"') ?? false);
  await go(page, `#/${N.wsA}/home`);
  await home; await page.waitForTimeout(500);
  await expect(page.locator("main .head")).toBeVisible();
  // 새로 고침 뒤 화면 코드 받기(0.2초 넘으면 띠 — shell/views.ts)부터 이어진 읽기가 다 끝나 띠가 걷힌 뒤에 센다(그 띠는 이 시험이 보는 누름의 것이 아님)
  await expect(page.locator("#net .net-bar")).toHaveCount(0, { timeout: 15_000 });
  h.instant = true;
  await page.evaluate(() => {
    const w = window as unknown as { __bar: number };
    w.__bar = 0;
    new MutationObserver(() => { if (document.querySelector("#net .net-bar")) w.__bar++; }).observe(document.body, { childList: true, subtree: true });
  });
  await page.locator("header nav a").filter({ hasText: /^학생$/ }).click();
  await expect(page.locator("main table tbody tr").first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __bar: number }).__bar)).toBe(0);
});

for (const w of [1440, 390]) {
  test(`대표 화면 다섯: 늦은 응답 중·실패 때 사진(${w}) · 실패 띠 [다시 시도]가 실제로 다시 부름`, async ({ page }) => {
    test.setTimeout(180_000);
    const h = await open(page);
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
    for (const s of SCREENS()) {
      // 늦은 응답: 처음 여는 화면(새로 불러옴)
      await go(page, `#/${N.wsA}/home`);
      await page.reload();
      await expect(page.locator("main .head")).toBeVisible();
      h.delay[s.action] = 3000;
      await go(page, s.hash);
      await expect(page.locator("#net .net-bar")).toBeVisible({ timeout: 2000 });
      expect(await emptyShown(page), `${s.key}: 불러오는 동안 빈 상태 글`).toBe(0);
      await shot(page, `${s.key}_slow_${w}`);
      await expect(page.locator("#net .net-bar")).toHaveCount(0, { timeout: 15_000 });
      delete h.delay[s.action];
      // 실패: 그 화면을 새로 열 때 한 번 500 → 그 자리에 까닭 + [다시 시도] → 누르면 다시 부르고 안내가 사라짐
      h.failOnce.add(s.action);
      await page.reload();
      const alert = page.locator("main .net-here").filter({ hasText: "가상 서버 오류" }).first();
      await expect(alert, `${s.key}: 실패 안내`).toBeVisible({ timeout: 10_000 });
      await expect(page.locator("main .loading:visible"), `${s.key}: 실패한 뒤 끝없는 불러오는 중`).toHaveCount(0);
      await shot(page, `${s.key}_fail_${w}`);
      const before = h.count[s.action] ?? 0;
      await alert.getByRole("button", { name: "다시 시도" }).click();
      await expect.poll(() => h.count[s.action] ?? 0, { message: `${s.key}: [다시 시도]가 다시 부름` }).toBeGreaterThan(before);
      await expect(page.locator("main .net-here").filter({ hasText: "가상 서버 오류" })).toHaveCount(0, { timeout: 10_000 });
    }
  });
}

test("응답 전에 [저장]을 두 번 눌러도 쓰기는 한 번 · 그동안 단추는 바쁜 모양", async ({ page }) => {
  const h = await open(page);
  await go(page, `#/${N.wsA}/class/${N.term}/rules`);
  const save = page.locator("main").getByRole("button", { name: "저장", exact: true }).first();
  await expect(save).toBeVisible();
  h.delay.rulesSave = 1500;
  await save.click();
  await expect(save).toHaveAttribute("aria-busy", "true");
  await save.click({ force: true });
  await expect(save).not.toHaveAttribute("aria-busy", "true", { timeout: 10_000 });
  expect(h.count.rulesSave ?? 0).toBe(1);
});

test("같은 읽기가 겹치면 서버에는 한 번", async ({ page }) => {
  const h = await open(page);
  await go(page, `#/${N.wsA}/home`);
  await expect(page.locator("main .head")).toBeVisible();
  h.delay.studentList = 1500;
  const before = h.count.studentList ?? 0;
  // 화면 코드가 같은 요청을 두 번 부른 것과 같다: 공용 api() 를 거치는 요청 두 개를 거의 동시에
  await go(page, `#/${N.wsA}/students`);
  await go(page, `#/${N.wsA}/home`);
  await go(page, `#/${N.wsA}/students`);
  await expect(page.locator("main table tbody tr").first()).toBeVisible({ timeout: 10_000 });
  expect((h.count.studentList ?? 0) - before).toBe(1);
});

// ── #161 검수 고침: 8초 안내(읽기·누름) · 창이 열린 동안 · 연결 끊김 · 실패 뒤 바쁜 단추 · 다른 내용 두 저장 · 학생 링크 화면 ──
const say = (page: Page) => page.locator("#net .net-say");

test("8초 넘는 읽기: '오래 걸리고 있습니다' + [그만두기] → 그 자리에 '그만두었습니다' · 읽기 프로그램 자리에 글", async ({ page }) => {
  test.setTimeout(60_000);
  const h = await open(page);
  await go(page, `#/${N.wsA}/home`);
  await expect(page.locator("main .head")).toBeVisible();
  h.delay.studentList = 14_000;
  await page.locator("header nav a").filter({ hasText: /^학생$/ }).click();
  const long = page.locator("#net .net-long");
  await expect(long).toContainText("서버 응답을 기다리는 중", { timeout: 10_000 });
  await expect(say(page)).toContainText("오래 걸리고 있습니다");
  await shot(page, "long_read_1440");
  await long.getByRole("button", { name: "그만두기" }).click();
  await expect(page.locator("main .net-here")).toContainText("그만두었습니다", { timeout: 5000 });
  await expect(long).toHaveCount(0);
  await expect(say(page)).toHaveText("");
});

test("8초 넘는 누름(저장): [그만두기] 없이 '저장이 끝나는 대로 알립니다' → 끝나면 알림", async ({ page }) => {
  test.setTimeout(60_000);
  const h = await open(page);
  await go(page, `#/${N.wsA}/class/${N.term}/rules`);
  const save = page.locator("main").getByRole("button", { name: "저장", exact: true }).first();
  await expect(save).toBeVisible();
  h.delay.rulesSave = 11_000;
  await save.click();
  const long = page.locator("#net .net-long");
  await expect(long).toContainText("저장이 끝나는 대로 알립니다", { timeout: 10_000 });
  await expect(long.getByRole("button")).toHaveCount(0);
  // 화면이 자기 성공 알림을 내므로 그것 하나만 남는다('기다리던 저장이 끝났습니다'와 겹쳐 쌓지 않음 — 총괄 결정 12-24)
  await expect(page.locator("#toasts .toast:not(.out)")).toHaveText(["저장했습니다."], { timeout: 10_000 });
  await expect(long).toHaveCount(0);
  expect(h.count.rulesSave).toBe(1);
});

// ── #161 확인 검수 N1·N2·N3 ──
/** 실전특강 평가 대시보드 학생 상세 옆 창의 1지망 고르기 칸(바꾸면 바로 hopeSave — cell_queue 를 거치지 않는 저장) */
async function hopeSel(page: Page) {
  await go(page, `#/${N.wsA}/class/${N.term}/dash`);
  await page.locator("main table.ev tbody tr").first().locator('[data-act="detail"]').click(); // 지망 칸은 학생 상세 옆 창 안(종합 [보기])
  const sel = page.locator("dialog.ev-sheet select[aria-label='1지망']:not([disabled])").first();
  await expect(sel).toBeVisible({ timeout: 15_000 });
  const vals = await sel.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  const cur = await sel.inputValue();
  // 화면을 연 읽기(대시보드·과목 등)가 다 끝난 뒤에 바꾼다 — 열던 읽기가 남아 있으면 그 읽기가 본문을 옅게 하는 것이 맞다(CI 0182c9b 에서 세 번 중 한 번 옅어짐 — 열던 읽기가 남은 것으로 추정, 확인 못 함)
  await expect(page.locator("main.main")).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator("#net .net-bar")).toHaveCount(0);
  return { sel, next: vals.find((v) => v !== cur)! };
}

test("N1 고르기 칸으로 바꾼 저장: 본문을 옅게 하지 않고 8초에 [그만두기] 없이 저장 안내 → 끝나면 알림", async ({ page }) => {
  test.setTimeout(60_000);
  const h = await open(page);
  const { sel, next } = await hopeSel(page);
  h.delay.hopeSave = 9000;
  await sel.selectOption(next);
  await expect(page.locator("#net .net-bar")).toBeAttached({ timeout: 3000 });
  expect(await page.locator("main.main").getAttribute("data-net"), "저장은 본문을 옅게 하지 않음").toBeNull();
  const long = page.locator("#net .net-long");
  await expect(long).toContainText("저장이 끝나는 대로 알립니다", { timeout: 10_000 });
  await expect(long.getByRole("button")).toHaveCount(0);
  await expect(page.locator("#toasts .toast").filter({ hasText: "기다리던 저장이 끝났습니다" })).toBeVisible({ timeout: 10_000 });
  expect(h.count.hopeSave).toBe(1);
});

test("N2 오래 걸린 저장이 200 '충돌 — 저장 안 함'으로 끝나면 성공 알림을 띄우지 않음", async ({ page }) => {
  test.setTimeout(60_000);
  const h = await open(page);
  const { sel, next } = await hopeSel(page);
  h.delay.hopeSave = 9000; h.reply.hopeSave = JSON.stringify({ ok: true, conflict: true, value: "" });
  await sel.selectOption(next);
  const long = page.locator("#net .net-long");
  await expect(long).toContainText("저장이 끝나는 대로 알립니다", { timeout: 10_000 });
  await expect(long).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(1500);
  await expect(page.locator("#toasts .toast").filter({ hasText: "기다리던 저장이 끝났습니다" })).toHaveCount(0);
});

// 같은 읽기 합치기(api.ts)는 저장이 끝난 뒤에 부른 읽기를 그 전에 시작한 읽기에 합치지 않는다 — 그 답은 저장을 담지 못한다
// (CI 4ac2f2d weekly_c 흔들림: 1지망·2지망을 잇달아 고르면 2지망 저장 뒤의 다시 읽기가 1지망 뒤에 시작한 읽기에 합쳐져 판단에 2지망이 빠짐)
test("저장이 끝난 뒤의 다시 읽기는 저장 전에 시작한 같은 읽기에 합치지 않음(서버에 따로 감)", async ({ page }) => {
  test.setTimeout(60_000);
  const h = await open(page);
  const { sel, next } = await hopeSel(page);
  const sel2 = page.locator("dialog.ev-sheet select[aria-label='2지망']:not([disabled])").first();
  const cur2 = await sel2.inputValue();
  const next2 = (await sel2.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean))).find((v) => v !== cur2)!;
  const reads = () => h.count.evalClass ?? 0, saves = () => h.count.hopeSave ?? 0;
  const r0 = reads(), s0 = saves();
  // 앞 읽기(1지망 저장 뒤)만 4초 늦춘다 — 뒤 읽기(2지망 저장 뒤)가 먼저 오고 앞 읽기가 늦게 와도 화면은 뒤 결과(2지망 반영)를 지킨다(#161 세 번째 확인 검수 L4)
  //   서버는 곧바로 답하고(그때의 자료 = 2지망 전) 화면에 늦게 닿게 한다 — 서버에 가기 전에 늦추면 늦은 읽기도 2지망 뒤 자료를 받아 덮어도 티가 나지 않는다
  h.late.evalClass = 4000;
  await sel.selectOption(next);
  await expect.poll(saves).toBe(s0 + 1);
  await expect.poll(reads, { timeout: 5000 }).toBe(r0 + 1);
  delete h.late.evalClass;
  await sel2.selectOption(next2);
  await expect.poll(saves).toBe(s0 + 2);
  await expect.poll(reads, { timeout: 5000, message: "2지망 저장 뒤의 다시 읽기가 서버에 따로 감" }).toBe(r0 + 2);
  // 늦은 앞 읽기가 온 뒤(4초 + 여유)에도 2지망 칸은 고른 값 — 앞 읽기(2지망이 빠진 답)가 뒤 결과를 덮지 않음
  await page.waitForTimeout(5000);
  await expect(page.locator("main.main")).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator("dialog.ev-sheet select[aria-label='2지망']").first()).toHaveValue(next2);
  await expect(page.locator("dialog.ev-sheet select[aria-label='1지망']").first()).toHaveValue(next);
});

// #161 세 번째 확인 검수 M1: 느린 읽기가 도는 중에 시작한 저장 — 8초에 느린 것이 읽기뿐이면 [그만두기]가 뜨지만, 누르면 읽기만 끊고 저장은 끝까지 간다
test("M1 느린 읽기와 저장이 겹쳐 8초에 [그만두기]: 안내에 '저장도 진행 중' · 누르면 읽기만 끊고 저장은 끝까지 → 저장됨·알림", async ({ page }) => {
  test.setTimeout(90_000);
  const h = await open(page);
  const { sel, next } = await hopeSel(page);
  const sel2 = page.locator("dialog.ev-sheet select[aria-label='2지망']:not([disabled])").first();
  const cur2 = await sel2.inputValue();
  const next2 = (await sel2.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean))).find((v) => v !== cur2)!;
  const reads = () => h.count.evalClass ?? 0, saves = () => h.count.hopeSave ?? 0;
  const r0 = reads(), s0 = saves();
  // ① 1지망 저장(빠름) → 그 뒤 다시 읽기(evalClass)를 30초 늦춤
  h.delay.evalClass = 30_000;
  await sel.selectOption(next);
  await expect.poll(saves).toBe(s0 + 1);
  await expect.poll(reads, { timeout: 5000 }).toBe(r0 + 1);
  // ② 2초 뒤 2지망 저장을 12초 늦춤 — 읽기가 8초가 될 때 저장은 아직 6초(느린 것은 읽기뿐)
  await page.waitForTimeout(2000);
  h.delay.hopeSave = 12_000;
  await sel2.selectOption(next2);
  await expect.poll(saves).toBe(s0 + 2);
  const long = page.locator("#net .net-long");
  await expect(long).toContainText("서버 응답을 기다리는 중", { timeout: 10_000 });
  await expect(long).toContainText("저장도 진행 중");
  await expect(long.getByRole("button", { name: "다시 시도" }), "저장이 도는 동안은 새로 고침을 주지 않음").toHaveCount(0);
  await shot(page, "long_read_with_save_1440");
  delete h.delay.evalClass; delete h.delay.hopeSave;
  await long.getByRole("button", { name: "그만두기" }).click();
  // ③ 저장은 끊기지 않음: 8초가 지나면 저장 안내 → 끝나면 '기다리던 저장이 끝났습니다' · 머리 저장 표시 '저장됨'(저장 안 됨 아님) · 저장됐는지 모른다는 띠 없음
  await expect(long).toContainText("저장이 끝나는 대로 알립니다", { timeout: 10_000 });
  await expect(page.locator("#toasts .toast").filter({ hasText: "기다리던 저장이 끝났습니다" })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("main .savest.ok")).toBeVisible({ timeout: 5000 });
  await expect(page.locator("main .savest.bad")).toHaveCount(0);
  await expect(page.locator("#net .net-band").filter({ hasText: "저장됐는지 알 수 없습니다" })).toHaveCount(0);
  expect(saves()).toBe(s0 + 2);
});

test("N3 넓은 화면 가운데 창: 저장 안내·실패 띠가 머리 줄 바로 아래, 창 내용 첫 줄을 가리지 않음", async ({ page }) => {
  test.setTimeout(90_000);
  const h = await open(page);
  await go(page, `#/${N.wsA}/mock/${N.mock}/manage`); // 시험 목록 머리의 주 단추
  await page.locator(".head").getByRole("button", { name: "+ 새 시험 만들기" }).click();
  const dlg = page.locator("dialog[open]").last();
  await expect(dlg.getByRole("button", { name: "만들기", exact: true })).toBeVisible();
  // 서버까지 가지 않는다(9초 뒤 가상 500 — DB 에 시험이 생기지 않음)
  h.delay.mockCreate = 9000; h.failOnce.add("mockCreate");
  await dlg.getByRole("button", { name: "만들기", exact: true }).click();
  const gap = () => page.evaluate(() => {
    const d = [...document.querySelectorAll("dialog[open]")].pop()!;
    const net = d.querySelector("#net")!, line = [...net.children].filter((x) => !x.classList.contains("net-say") && !x.classList.contains("net-bar")).pop()!;
    const head = d.querySelector(":scope > .dh")!.getBoundingClientRect(), b = line.getBoundingClientRect();
    const first = d.querySelector(":scope > .db, :scope > :not(.dh):not(#net):not(#toasts):not(.dlg-err)")!.getBoundingClientRect();
    return { top: Math.round(b.top - head.bottom), over: Math.round(b.bottom - first.top) };
  });
  await expect(dlg.locator("#net .net-long")).toBeVisible({ timeout: 10_000 });
  let g = await gap();
  expect(Math.abs(g.top), "8초 안내가 머리 줄 바로 아래").toBeLessThanOrEqual(1);
  expect(g.over, "8초 안내가 창 내용 첫 줄을 가리지 않음").toBeLessThanOrEqual(0);
  await expect(dlg.locator("#net .net-band")).toBeVisible({ timeout: 10_000 });
  g = await gap();
  expect(Math.abs(g.top), "실패 띠가 머리 줄 바로 아래").toBeLessThanOrEqual(1);
  expect(g.over, "실패 띠가 창 내용 첫 줄을 가리지 않음").toBeLessThanOrEqual(0);
  await shot(page, "dialog_center_band_1440");
});

for (const w of [1440, 390]) {
  test(`창이 열린 동안(${w}): 띠·8초 안내·실패 띠가 맨 위 창 안 머리 줄 아래에 보이고 눌림 · 머리 줄 ✕ 안 가림`, async ({ page }) => {
    test.setTimeout(90_000);
    const h = await open(page);
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
    // 되돌릴 기록 하나 만들기: 성적 입력 칸 하나를 바꾼다(가상 자료)
    await go(page, `#/${N.wsA}/mock/${N.mock}/input`);
    const cell = page.locator("main table tbody input:not([type=checkbox])").first();
    await expect(cell).toBeVisible({ timeout: 15_000 });
    const before = h.count.mockCell ?? 0;
    await cell.fill((await cell.inputValue()) === "0" ? "2.5" : "0"); await cell.press("Tab");
    await expect.poll(() => h.count.mockCell ?? 0, { timeout: 10_000 }).toBe(before + 1);
    const btnLog = page.locator("main").getByRole("button", { name: "바뀐 내역", exact: true });
    await expect(btnLog).toBeVisible();
    // ① 누름 단추라도 읽기 동작(mockLog — race_map "읽기")이면 읽기 안내: '서버 응답을 기다리는 중' + [그만두기]·[다시 시도]
    h.delay.mockLog = 9000;
    await btnLog.click();
    const dlg = page.locator("dialog[open]").last();
    await expect(dlg.locator("#net .net-bar")).toBeAttached({ timeout: 3000 });
    const long = dlg.locator("#net .net-long");
    await expect(long).toContainText("서버 응답을 기다리는 중", { timeout: 10_000 });
    await expect(long).not.toContainText("저장");
    await expect(long.getByRole("button", { name: "그만두기" })).toBeVisible();
    await expect(long.getByRole("button", { name: "다시 시도" })).toBeVisible();
    // 안내 가운데 점에서 맨 위에 있는 것이 안내 자신(창 판 아래에 깔리지 않음) · ✕ 가운데 점은 ✕
    const hit = async (sel: string) => page.evaluate((s) => {
      const e = document.querySelector(s)!; const r = e.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!at && (e === at || e.contains(at));
    }, sel);
    expect(await hit("dialog[open] #net .net-long"), "8초 안내가 창 안에서 맨 위").toBe(true);
    const x = await page.evaluate(() => { const d = [...document.querySelectorAll("dialog[open]")].pop()!; const b = d.querySelector(":scope > .dh button"); return b ? true : false; });
    if (x) expect(await hit("dialog[open] > .dh button"), "머리 줄 ✕ 를 가리지 않음").toBe(true);
    await shot(page, `dialog_long_${w}`);
    await expect(long).toHaveCount(0, { timeout: 10_000 });
    delete h.delay.mockLog;
    // ② 창 안 저장(되돌리기 — mockRevert)을 9초 늦춘 뒤 실패: 저장 안내(단추 없음) → 저장됐는지 모르는 실패 띠 [다시 불러오기]·[닫기]
    const undoBtn = dlg.getByRole("button", { name: "되돌리기", exact: true }).first();
    await expect(undoBtn).toBeVisible({ timeout: 10_000 });
    h.delay.mockRevert = 9000; h.failOnce.add("mockRevert");
    await undoBtn.click();
    await page.locator("dialog[open]").last().getByRole("button", { name: "되돌리기", exact: true }).click(); // 확인 창
    await expect(long).toContainText("저장이 끝나는 대로 알립니다", { timeout: 10_000 });
    await expect(long.getByRole("button")).toHaveCount(0);
    expect(await hit("dialog[open] #net .net-long"), "저장 안내가 창 안에서 맨 위").toBe(true);
    await shot(page, `dialog_long_save_${w}`);
    const band = dlg.locator("#net .net-band");
    await expect(band).toContainText("저장됐는지 알 수 없습니다", { timeout: 10_000 });
    await expect(band, "쓴 글이 없는 창이면 전과 같은 글").toContainText("저장됐는지 확인하려면 [다시 불러오기]를 누르세요.");
    await expect(band.getByRole("button", { name: "다시 불러오기" })).toBeVisible();
    expect(await hit("dialog[open] #net .net-band"), "실패 띠가 창 안에서 맨 위").toBe(true);
    await shot(page, `dialog_band_${w}`);
    await band.getByRole("button", { name: "닫기" }).click(); // force 없이 — 실제로 눌림
    await expect(band).toHaveCount(0);
    // 창을 닫으면 자리가 본문으로 돌아감
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(page.locator("body > #net")).toHaveCount(1);
  });
}

test("주기 확인만 세 번 실패 → '연결이 끊겼습니다' 한 줄 → 돌아오면 사라짐(성적 입력)", async ({ page }) => {
  test.setTimeout(90_000);
  const h = await open(page);
  // 5초 확인(mockRev)은 성적 입력 화면이 시험지를 받은 뒤에만 돈다(scores/state.ts watch)
  await go(page, `#/${N.wsA}/mock/${N.mock}/input`);
  await expect(page.locator("main table tbody input").first()).toBeVisible({ timeout: 15_000 });
  h.failAll.add("mockRev");
  const conn = page.locator("#net .net-conn");
  await expect(conn).toBeVisible({ timeout: 30_000 });
  await expect(say(page)).toContainText("연결이 끊겼습니다");
  expect(await page.locator("#net .net-band").count(), "주기 확인 실패는 실패 띠를 켜지 않음").toBe(0);
  h.failAll.delete("mockRev");
  await expect(conn).toHaveCount(0, { timeout: 15_000 });
});

test("누름이 실패하면 바쁜 모양이 풀리고 다시 누르면 다시 나감 · 실패 띠에 [다시 시도](새로 고침)는 없음", async ({ page }) => {
  const h = await open(page);
  await go(page, `#/${N.wsA}/class/${N.term}/rules`);
  const save = page.locator("main").getByRole("button", { name: "저장", exact: true }).first();
  await expect(save).toBeVisible();
  h.failOnce.add("rulesSave");
  await save.click();
  await expect(page.locator("#toasts .toast.bad").filter({ hasText: "가상 서버 오류" })).toBeVisible({ timeout: 10_000 });
  await expect(save).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator("#net").getByRole("button", { name: "다시 시도" })).toHaveCount(0);
  await save.click();
  await expect.poll(() => h.count.rulesSave ?? 0).toBe(2);
});

test("내용이 다른 두 저장(칸 둘)은 합치지 않고 따로 나감", async ({ page }) => {
  const h = await open(page);
  await go(page, `#/${N.wsA}/mock/${N.mock}/input`);
  const cells = page.locator("main table tbody input:not([type=checkbox])");
  await expect(cells.nth(1)).toBeVisible({ timeout: 15_000 });
  h.delay.mockCell = 1500;
  const bodies: string[] = [];
  page.on("request", (r) => { if (r.url() === API && r.method() === "POST" && /"action":"mockCell"/.test(r.postData() ?? "")) bodies.push(r.postData() ?? ""); });
  // 문항 점수 칸 둘: 만점 안의 값, 지금 값과 다르게(만점 넘는 값은 화면이 보내지 않는다)
  const v0 = await cells.nth(0).inputValue(), v1 = await cells.nth(1).inputValue();
  await cells.nth(0).fill(v0 === "0" ? "2.5" : "0"); await cells.nth(0).press("Tab");
  await cells.nth(1).fill(v1 === "0" ? "2.5" : "0"); await cells.nth(1).press("Tab");
  await expect.poll(() => h.count.mockCell ?? 0, { timeout: 10_000 }).toBe(2);
  expect(new Set(bodies).size).toBe(2);
});

/** 가상 입시 학생 하나의 학생 링크를 열고 [예상질문 연습]까지 — 학생 링크 시험 둘이 같이 씀 */
async function stuOpen(page: Page, request: Parameters<typeof call>[0]): Promise<Hand> {
  let rows: J[] = [];
  for (const y of [undefined, ...[0, 1, 2, 3].map((d) => calYear + d)]) {
    rows = (await call(request, OWN, "admList", y ? { school_year: y } : {}, N.wsA)).rows as J[];
    if (rows.length) break;
  }
  expect(rows.length, "가상 입시 학생").toBeGreaterThan(0);
  const link = (await call(request, OWN, "admLink", { track_id: rows[0].track_id }, N.wsA)).token as string;
  const h = await hands(page);
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(link)}`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "예상질문 연습", exact: true }).click();
  return h;
}

test("학생 링크 화면(로그인 없음): 불러오는 띠가 맨 위에 본문 폭으로 · 그 화면이 알린 실패에는 띠를 겹치지 않음", async ({ page, request }) => {
  // 첫 불러오기는 누름이 아니라 띠를 켜지 않는다(공용 규칙). [연습하기]로 부르는 읽기(stuIqGet)를 늦춘 뒤 한 번 실패시킨다
  const h = await stuOpen(page, request);
  h.delay.stuIqGet = 1500; h.failOnce.add("stuIqGet");
  await page.locator("main.stu-main").getByRole("button", { name: "연습하기" }).first().click();
  const bar = page.locator("#net .net-bar");
  await expect(bar).toBeVisible({ timeout: 3000 });
  const [bb, mb] = await Promise.all([bar.boundingBox(), page.locator("main.stu-main").boundingBox()]);
  expect(bb && bb.width > 0 && bb.y < 10, `띠 자리 ${JSON.stringify(bb)}`).toBe(true);
  if (mb && bb) expect(Math.abs(bb.width - mb.width)).toBeLessThan(2);
  await expect(page.locator("main.stu-main")).toContainText("가상 서버 오류", { timeout: 10_000 });
  await page.waitForTimeout(800);
  await expect(page.locator("#net .net-band"), "화면이 그 자리에 알렸으면 띠를 겹치지 않음").toHaveCount(0);
});

// N4: 학생 링크 동작 가운데 보기만 하는 것(race_map "학생_읽기")은 읽기로 다룬다 — 8초에 읽기 안내 + [그만두기] [다시 시도], 저장 안내 글은 없음
test("N4 학생 링크 읽기([연습하기])가 8초 넘음: 읽기 안내 + [그만두기] → 끊김 · [다시 시도] → 다시 불러옴 · 저장 안내 없음", async ({ page, request }) => {
  test.setTimeout(90_000);
  const h = await stuOpen(page, request);
  const long = page.locator("#net .net-long");
  const practice = () => page.locator("main.stu-main").getByRole("button", { name: "연습하기" }).first().click();
  // ① [그만두기]: 기다리던 읽기를 끊는다
  h.delay.stuIqGet = 14_000;
  await practice();
  await expect(long).toContainText("서버 응답을 기다리는 중", { timeout: 10_000 });
  await expect(say(page)).toContainText("오래 걸리고 있습니다");
  await expect(long).not.toContainText("저장이 끝나는 대로");
  await expect(long.getByRole("button", { name: "다시 시도" })).toBeVisible();
  await shot(page, "stu_long_read_1440");
  await long.getByRole("button", { name: "그만두기" }).click();
  await expect(long).toHaveCount(0, { timeout: 5000 });
  await page.waitForTimeout(800);
  // 띠가 없을 수도 있다(그만두기는 띠를 띄우지 않음) — 없는 것을 not.toContainText 로 보면 '찾지 못함'으로 실패한다(CI 869f453). 그 글의 띠가 0개인지로 본다
  await expect(page.locator("#net .net-band").filter({ hasText: "저장됐는지" }), "읽기를 그만둔 것은 '저장됐는지 알 수 없습니다'가 아님").toHaveCount(0);
  await expect(page.locator("#toasts .toast").filter({ hasText: "기다리던 저장이 끝났습니다" })).toHaveCount(0);
  // 그만둔 읽기는 연습 창 그 자리에 까닭을 보인다(stuiq.ts open — Q.err). [연습하기]는 첫 화면에 있으므로 [← 닫기]로 돌아간다
  await expect(page.locator("main.stu-main [role=alert]")).toBeVisible();
  await page.locator("main.stu-main").getByRole("button", { name: "← 닫기" }).click();
  // ② [다시 시도]: 같은 주소를 다시 불러옴(학생 링크 첫 화면을 다시 받음)
  await practice();
  await expect(long).toContainText("서버 응답을 기다리는 중", { timeout: 10_000 });
  const homes = h.count.stuHome ?? 0;
  h.delay.stuIqGet = 0;
  await long.getByRole("button", { name: "다시 시도" }).click();
  await expect.poll(() => h.count.stuHome ?? 0, { timeout: 15_000 }).toBeGreaterThan(homes);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(long).toHaveCount(0);
});

// 낮음 8(#161 두 번째 확인 검수): c626bfc 에서 고친 곳 가운데 반 명단·학생 명단·실전특강 설정은 실패를 일부러 내어 본다 —
// 본문이 '불러오는 중…'이나 빈 상태 글(없습니다·0명)에 남지 않고 그 자리에 까닭 + [다시 시도], 누르면 다시 받는다. 실패는 늘 실패(failAll)로 내고 띠를 본 뒤 푼다(다른 화면이 먼저 같은 읽기를 불러 한 번 실패를 써 버리지 않게)
const here = (page: Page) => page.locator("main .net-here");

test("낮음 8 반 명단(학생·반편성) 읽기 실패: 그 자리에 까닭 + [다시 시도] · 빈 상태 글 없음 → [다시 시도] 로 명단", async ({ page }) => {
  const h = await open(page);
  h.failAll.add("rosterList");
  await go(page, `#/${N.wsA}/class/${N.term}/roster`);
  await expect(here(page)).toContainText("가상 서버 오류", { timeout: 10_000 });
  await expect(page.locator("main .loading")).toHaveCount(0);
  expect(await emptyShown(page), "실패를 '없습니다'로 보이지 않음").toBe(0);
  await shot(page, "fail_roster");
  h.failAll.delete("rosterList");
  const n = h.count.rosterList ?? 0;
  await here(page).getByRole("button", { name: "다시 시도" }).click();
  await expect(here(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator("main table tbody tr").first()).toBeVisible({ timeout: 10_000 });
  expect(h.count.rosterList).toBeGreaterThan(n);
});

test("낮음 8 학생 명단 읽기 실패: 그 자리에 까닭 + [다시 시도] · '0명'·'없습니다'로 보이지 않음 → [다시 시도] 로 명단", async ({ page }) => {
  const h = await open(page);
  h.failAll.add("studentList");
  await go(page, `#/${N.wsA}/students`);
  await expect(here(page)).toContainText("가상 서버 오류", { timeout: 10_000 });
  await expect(page.locator("body")).not.toContainText(/학생 0명|찾는 학생이 없습니다/);
  expect(await emptyShown(page)).toBe(0);
  await shot(page, "fail_students");
  h.failAll.delete("studentList");
  const n = h.count.studentList ?? 0;
  await here(page).getByRole("button", { name: "다시 시도" }).click();
  await expect(here(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator("body")).toContainText(/학생 [1-9]\d*명|[1-9]\d*명/, { timeout: 10_000 });
  expect(h.count.studentList).toBeGreaterThan(n);
});

test("낮음 8·중간 1 실전특강 설정: 과정을 바꾸면 앞 과정에서 고친 칸이 남지 않음 · 기준 읽기 실패면 까닭 + [다시 시도]·[저장] 없음 · 받는 동안에도 [저장] 없음 → 받으면 새 과정 기준", async ({ page, request }) => {
  test.setTimeout(90_000);
  // 두 번째 과정·학기(가상). 이 파일 맨 끝 시험이라 앞 시험에 닿지 않는다
  const c = (a: string, b: J = {}) => call(request, OWN, a, b, N.wsA);
  await c("classSetup", { kind: "course", name: "가상 과정 둘" });
  const m = await c("classMeta");
  const c2 = (m.courses as J[]).find((x) => x.name === "가상 과정 둘")!.id;
  const t1 = (m.terms as J[]).find((x) => x.id === N.term)!;
  await c("classSetup", { kind: "term", course_id: c2, name: "가상 학기 둘", starts_on: t1.starts_on, ends_on: t1.ends_on });
  const t2 = ((await c("classMeta")).terms as J[]).find((x) => x.course_id === c2)!.id;
  const h = await open(page);
  await go(page, `#/${N.wsA}/class/${N.term}/rules`);
  const save = page.locator("main").getByRole("button", { name: "저장", exact: true });
  const first = page.locator("main .rules input").first();
  await expect(save).toBeVisible({ timeout: 15_000 });
  await first.fill("37"); await first.press("Tab");
  const has37 = () => page.locator("main input").evaluateAll((xs) => xs.some((x) => (x as HTMLInputElement).value === "37"));
  // 과정 둘로 옮기며 기준 읽기를 실패시킴: 앞 과정에서 고친 칸(37)·[저장]이 남지 않고 까닭 + [다시 시도]
  h.failAll.add("rulesGet");
  await go(page, `#/${N.wsA}/class/${t2}/rules`);
  // 고친 채 저장하지 않았으니 옮기기 전에 묻는다(총괄 결정 12-29, 틀127) → 버리고 옮김
  await page.getByRole("dialog", { name: "화면을 옮길까요?" }).getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(here(page)).toContainText("가상 서버 오류", { timeout: 10_000 });
  await expect(save).toHaveCount(0);
  expect(await has37(), "앞 과정에서 고친 칸이 새 과정 화면에 남지 않음").toBe(false);
  await shot(page, "fail_rules");
  // 다시 시도: 받는 동안은 '불러오는 중…'·[저장] 없음 → 받으면 [저장]과 새 과정 기준(37 아님)
  h.failAll.delete("rulesGet"); h.delay.rulesGet = 2500;
  await here(page).getByRole("button", { name: "다시 시도" }).click();
  await expect(page.locator("main .loading").first()).toBeVisible({ timeout: 3000 });
  await expect(save).toHaveCount(0);
  await expect(save).toBeVisible({ timeout: 15_000 });
  expect(await has37()).toBe(false);
  // 저장은 받은 과정(둘)으로 나감
  delete h.delay.rulesGet;
  const sent: J[] = [];
  page.on("request", (q) => { try { const b = JSON.parse(q.postData() ?? "{}") as J; if (b.action === "rulesSave") sent.push(b); } catch { /* 글이 아님 */ } });
  await save.click();
  await expect.poll(() => sent.length, { timeout: 10_000 }).toBe(1);
  expect(sent[0].course_id).toBe(c2);
});

// #161 세 번째 확인 검수 M2: 과정(학기)을 바꾸면 늦게 온 앞 학기 만점·학기 모의고사 응답은 버린다 — 새 학기 화면에 앞 학기 표가 보이지 않음(그 표의 회차로 새 학기에 저장되지 않음)
test("M2 실전특강 설정: 학기를 바꾼 뒤 늦게 온 앞 학기 만점·학기 모의고사 응답을 버림", async ({ page, request }) => {
  test.setTimeout(90_000);
  const c = (a: string, b: J = {}) => call(request, OWN, a, b, N.wsA);
  const m = await c("classMeta");
  const c2 = (m.courses as J[]).find((x) => x.name === "가상 과정 둘")!.id;
  const t2 = (m.terms as J[]).find((x) => x.course_id === c2)!.id;
  const h = await open(page);
  // 회차별 만점 표는 화면에서 뺐다(총괄 결정 12-21) — 학기 모의고사 표로 본다. 학기 1 에 모의고사 한 회를 이어 앞 학기 표가 실제로 있게
  const er = await c("evalRounds", { term_id: N.term });
  const mk = (er.mocks as J[])[0];
  if (!(er.rounds as J[]).length && mk) linkMock(N.term, mk.id, 1, mk.date ? "" : "2026-03-07");
  const tmTable = page.getByRole("table", { name: "평가에 드는 모의고사 표" });
  const tmEmpty = page.locator("main .card:not([data-card=report-periods])").filter({ hasText: "평가 · 리포트에 드는 모의고사" }).locator(".empty");
  // 학기 1 에는 학기 모의고사 표가 있다(앞 학기 표가 실제로 있음)
  await go(page, `#/${N.wsA}/class/${N.term}/rules`);
  if ((er.rounds as J[]).length || mk) await expect(tmTable).toBeVisible({ timeout: 15_000 });
  // 학기 둘을 받아 둔 뒤, 학기 1 의 만점·학기 모의고사 읽기만 4초 늦추고 학기 1 → 곧바로 학기 둘
  await go(page, `#/${N.wsA}/class/${t2}/rules`);
  await expect(tmEmpty).toBeVisible({ timeout: 15_000 });
  await page.route(API, async (r: Route) => {
    let b: J = {};
    try { b = JSON.parse(r.request().postData() ?? "{}") as J; } catch { /* 글이 아님 */ }
    if (b.action === "evalRounds" && b.term_id === N.term) await new Promise((ok) => setTimeout(ok, 4000));
    await r.fallback();
  });
  const late = page.waitForRequest((q) => /"action":"evalRounds"/.test(q.postData() ?? "") && (JSON.parse(q.postData() ?? "{}") as J).term_id === N.term);
  await go(page, `#/${N.wsA}/class/${N.term}/rules`);
  await late;
  await go(page, `#/${N.wsA}/class/${t2}/rules`);
  const sent: J[] = [];
  page.on("request", (q) => { try { const b = JSON.parse(q.postData() ?? "{}") as J; if (b.action === "termMockSave" || b.action === "mockMaxSave") sent.push(b); } catch { /* 글이 아님 */ } });
  // 늦은 학기 1 응답이 온 뒤(4초 + 여유): 학기 둘 화면은 그대로 '회차가 없습니다' · 앞 학기 칸 없음
  await page.waitForTimeout(6000);
  await expect(tmTable).toHaveCount(0);
  await expect(tmEmpty).toContainText("이 과정이 몇 학년도인지 알 수 없어 모의고사를 찾지 못했습니다");
  expect(sent).toEqual([]);
  await shot(page, "rules_term_switch_late");
});

// N2 '창 안 고친 것 유지'(#161 두 번째 확인 검수 낮음 2·8): 8초 넘은 창 안 저장이 200 '하나도 넣지 않음'(added 0 + errors)으로 끝나면
// '기다리던 저장이 끝났습니다'(성공 알림 — 맨 위 창의 고친 것 표시를 지운다)를 띄우지 않고, 창은 고칠 곳을 보인 채 고친 글을 지킨다(닫으면 묻는다)
test("N2 창 안 저장이 오래 걸린 뒤 '하나도 넣지 않음'(added 0 + errors): 성공 알림 없음 · 창의 고친 것 유지(닫으면 물음)", async ({ page }) => {
  test.setTimeout(60_000);
  const h = await open(page);
  await go(page, `#/${N.wsB}/daily/day`);
  await page.locator("main").getByRole("button", { name: "엑셀에서 붙여넣기" }).click();
  const dlg = page.getByRole("dialog", { name: "엑셀에서 붙여넣기" });
  await dlg.getByLabel("붙여 넣을 줄").fill("신규\t없는유형\t가상학생90\t가상중\t2\t9A\t300000\t");
  h.delay.dailyEntryPaste = 9000; // 실제 서버까지 간다 — 틀린 줄이라 아무것도 넣지 않고 added 0 + errors
  await dlg.getByRole("button", { name: "넣기" }).click();
  await expect(dlg.locator("#net .net-long")).toContainText("저장이 끝나는 대로 알립니다", { timeout: 10_000 });
  await expect(dlg.getByRole("alert").filter({ hasText: "넣지 않았습니다" })).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1500);
  await expect(page.locator("#toasts .toast").filter({ hasText: "기다리던 저장이 끝났습니다" })).toHaveCount(0);
  await dlg.getByRole("button", { name: "취소" }).click();
  await expect(page.getByRole("dialog", { name: "닫을까요?" }), "고친 것이 남아 닫을 때 물음").toBeVisible();
  await shot(page, "dialog_unsaved_keep");
  await page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" }).click();
  await expect(dlg).toHaveCount(0);
  expect(h.count.dailyEntryPaste).toBe(1);
});
