// 로그인 · 로그아웃 · 옛 주소: 답이 오기 전에 다음 일을 한다(한 번 더 누름 · 다른 계정으로 · 이어 치기 · 다른 메뉴로).
//   엉뚱한 계정으로 들어가지 않는지 · 친 값이 말없이 사라지지 않는지 · 옮긴 화면에서 끌려가지 않는지를 본다. 가상 로그인과 지어낸 자료만 쓴다.
import { type APIResponse, type Page, type Route, test } from "@playwright/test";
import { type J, openAs, token } from "./daily_kit";
import { prepare } from "./fixtures";
import { call, cellOf, expect, hash, held, hold, OWNER, S, setup, sql, walk } from "./naesin_ways_kit";
import { API, SIGN } from "./urls";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const SEC = "door-two@test.kr", google = (page: Page) => page.getByRole("button", { name: "Google 계정으로 로그인" }), me = (page: Page) => page.getByRole("button", { name: "내 계정" });
const menu = (page: Page) => page.getByRole("navigation", { name: "메뉴" }), toasts = (page: Page) => page.locator("#toasts");
const who = (page: Page, email: string, name = email) => page.evaluate(([e, n]) => { const w = window as unknown as J; w.__email = e; w.__name = n; }, [email, name]);
/** 이 동작의 첫 부름을 서버에 보내기 전에 붙잡는다 */
async function slow(page: Page, action: string): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r: Route) => { if ((r.request().postDataJSON() as J | null)?.action !== action || h.n) return r.fallback(); h.n++; await gate; return r.fallback(); });
  return h;
}
const at = (page: Page) => page.evaluate(() => location.hash);
const logout = async (page: Page) => { await me(page).click(); await page.getByRole("button", { name: "로그아웃", exact: true }).click(); };

test.beforeAll(async () => {
  test.setTimeout(180_000); await setup(); sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'class')");
  await token(S.rq, SEC, "가상둘째"); await call("userSave", { email: SEC, status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role: "editor", center_ids: null }] });
  await call("mockCreate", { school_year: 2028, round: 1, title: "가상 문 시험" });
  await call("classSetup", { kind: "course", name: "가상 문과정" }); const course_id = (await call("classMeta")).courses[0].id, day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
  await call("classSetup", { kind: "term", course_id, name: "1차", starts_on: day(-10), ends_on: day(60) }); S.term = (await call("classMeta")).terms[0].id;
});
test.afterAll(() => S.rq?.dispose());

test("1. 로그인 단추를 누르고 답이 늦어 한 번 더 눌러도, 한 번만 들어가고 오류가 나오지 않는다", async ({ page }) => {
  // 가짜 로그인 값에는 초가 들어 있다 — 두 번 누르는 사이 초가 바뀌면 값이 달라져 다른 요청이 되므로, 처음 받은 값을 두 번 쓴다
  let got: Promise<APIResponse> | undefined; const same = async (r: Route) => r.fulfill({ response: await (got ??= r.fetch()) });
  await prepare(page); await page.route((u) => u.href.startsWith(SIGN), same); await page.goto("/"); await who(page, OWNER); let n = 0; page.on("request", (r) => { if (r.url() === API && (r.postDataJSON() as J | null)?.action === "login") n++; });
  const h = await slow(page, "login"); await google(page).click(); await held(h); await google(page).click(); await page.waitForTimeout(600); h.go(); await expect(menu(page)).toBeVisible(); await page.waitForTimeout(1200); expect(n, "같은 요청은 한 번만 간다").toBe(1); await expect(menu(page)).toBeVisible(); await expect(page.locator("#toasts .toast.bad")).toHaveCount(0); await expect(me(page)).toHaveCount(1);
});

test("2. 앞 계정의 로그인 답이 늦은 사이 다른 계정으로 로그인하면, 늦은 답이 와도 나중에 고른 계정 그대로다", async ({ page }) => {
  await prepare(page); await page.goto("/"); await who(page, OWNER); const h = await slow(page, "login"); await google(page).click(); await held(h);
  await who(page, SEC, "가상둘째"); await google(page).click(); await expect(me(page)).toContainText("가상둘째"); h.go(); await page.waitForTimeout(1500);
  await expect(me(page)).toContainText("가상둘째"); const mine = page.waitForRequest((r) => r.url() === API && (r.postDataJSON() as J | null)?.action === "me"); await page.reload(); await mine; await expect(me(page), "새로 고쳐도 나중에 고른 계정").toContainText("가상둘째");
});

test("3. [로그아웃]을 누르고 답이 늦은 사이 점수를 치면, 저장되거나 말없이 사라지지 않는다(다시 로그인하라고 알린다)", async ({ page }) => {
  const E = "1-중간", w = await walk({ [E]: { 가하나: 71 } }); await w.open(page, "input", E); await expect(cellOf(page, "가하나")).toBeVisible(); const h = await hold(page, "logout"); await logout(page); await held(h);
  const on = await cellOf(page, "가하나").isEnabled().catch(() => false); if (on) { await cellOf(page, "가하나").fill("55", { timeout: 2000 }).catch(() => {}); await page.keyboard.press("Tab"); } await page.waitForTimeout(800); h.go();
  await expect(page.getByRole("heading", { name: "로그인", exact: true })).toBeVisible(); S.T = await token(S.rq, OWNER, "원장"); const now = (await w.scores(E)).가하나;
  if (now !== 55) await expect(toasts(page), "알림이 나옴").toContainText(/저장(하지 못|되지 않)|다시 로그인해 주세요/);
});

test("4. 화면을 여는 답이 늦은 사이 주소를 바꾸면, 마지막 주소의 화면이 열린다", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/home", 30_000); const h = await slow(page, "me"); await page.reload(); await held(h); await hash(page, "#/weiz/students"); h.go();
  await expect(page.locator("main h1, main h2").first()).toContainText("학생"); expect(await at(page)).toContain("#/weiz/students");
});

test("5. 승인 대기에서 [다시 확인]의 답이 늦은 사이 [로그인 화면으로]를 누르면, 그사이 승인됐어도 그 계정으로 들어가지 않는다", async ({ page }) => {
  const email = "door-wait@test.kr"; await prepare(page); await page.goto("/"); await who(page, email); await google(page).click(); await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible();
  await call("userSave", { email, status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role: "editor", center_ids: null }] }); const h = await hold(page, "login"); await page.getByRole("button", { name: "다시 확인" }).click(); await held(h);
  await page.getByRole("button", { name: "로그인 화면으로" }).click(); await expect(google(page)).toBeVisible(); h.go(); await page.waitForTimeout(1200); await expect(google(page)).toBeVisible(); await expect(menu(page)).toHaveCount(0);
});

const drawer = (page: Page) => page.getByRole("dialog", { name: /바뀐 내역/ });
for (const [what, from, action] of [["내신 바뀐 내역", "scores/naesin/log", "naesinPick"], ["모의고사 바뀐 내역", "scores/log", "mockList"]] as const) test(`6. 옛 주소(${what})가 열리는 사이 다른 메뉴로 가면, 옆 창이 뜨거나 끌려가지 않는다. 그대로 두면 열린다`, async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/home", 30_000); const h = await slow(page, action); await hash(page, `#/weiz/${from}`); await held(h); await menu(page).getByRole("link", { name: "학생", exact: true }).click(); await expect.poll(() => at(page)).toContain("#/weiz/students");
  h.go(); await page.waitForTimeout(1500); expect(await at(page)).toContain("#/weiz/students"); await expect(drawer(page)).toHaveCount(0);
  await hash(page, `#/weiz/${from}`); await expect.poll(() => at(page)).not.toContain("scores"); await page.goBack(); await expect.poll(() => at(page), "뒤로 가기가 막히지 않음").toContain("#/weiz/students");
});

for (const old of ["input/1/1", "status", "focus", "tasks"]) test(`7. 옛 주소(실전특강 ${old})가 열리는 사이 다른 메뉴로 가면 끌려가지 않고, 다시 열면 새 자리로 간다`, async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/home", 30_000); const h = await slow(page, "classTerm"), addr = `#/weiz/class/${S.term}/${old}`; await hash(page, addr); await held(h); await menu(page).getByRole("link", { name: "학생", exact: true }).click(); await expect.poll(() => at(page)).toContain("#/weiz/students");
  h.go(); await page.waitForTimeout(1500); expect(await at(page)).toContain("#/weiz/students");
  await hash(page, addr); await expect.poll(() => at(page)).toMatch(new RegExp(`class/${S.term}/(week|care|overview)`)); await expect(page.locator(".loading")).toHaveCount(0); await page.goBack(); await expect.poll(() => at(page), "뒤로 가기가 막히지 않음").toContain("#/weiz/students");
});

test("8. 옛 학생 등록 주소가 열리는 사이 홈으로 가면 등록 창이 뜨지 않고, 그대로 두면 창이 한 번만 뜬다", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/home", 30_000); const h = await slow(page, "studentList"), d = page.getByRole("dialog", { name: /학생 등록/ }); await hash(page, "#/weiz/students/new"); await held(h); await hash(page, "#/weiz/home"); h.go(); await page.waitForTimeout(1500);
  await expect(d).toHaveCount(0); expect(await at(page)).toContain("#/weiz/home"); await hash(page, "#/weiz/students/new"); await expect(d).toHaveCount(1); await page.keyboard.press("Escape"); await expect(d).toHaveCount(0); await expect.poll(() => at(page)).not.toContain("new");
});
