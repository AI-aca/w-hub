// 실전특강 왼쪽 '바로가기'(할 일 64번 — 옛 사이트 왼쪽 아래의 구글 채팅 · 자료 공유): 처음에는 묶음이 없음 → 실전특강 설정에서 주소를 넣으면 [운영] 아래에 나옴(새 창 · noopener noreferrer) →
//   https 가 아니면 저장 안 됨 · 다른 분이 먼저 바꿨으면 물음 · 비우면 그 줄만, 둘 다 비우면 묶음째 없음 · 열람 계정은 줄만 보고 설정은 못 엶. 주소는 모두 지어낸 것.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial", timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("class_out_links"), A = "https://chat.example.test/room/a1", B = "https://files.example.test/drive/b1";
let call: (action: string, body?: J) => Promise<J>;
const url = (p: string) => `/#/weiz/class/${S.term}/${p}`;
const box = (page: Page) => page.getByTestId("out-links"), side = (page: Page) => page.getByRole("navigation", { name: "실전특강 화면" });
const field = (page: Page, n: string) => page.getByTestId("links-card").getByLabel(`${n} 주소`);
const both = async (page: Page, name: string) => { await shot(page, `${name}_1707`); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, `${name}_1280`); await page.setViewportSize({ width: 1707, height: 897 }); };

test.beforeAll(async ({ playwright }) => {
  await resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')"], { stdio: "inherit" });
  const rq = await playwright.request.newContext(), tk = await token(rq, "owner@test.kr", "원장");
  call = (a, b = {}) => apiCall(rq, a, b, tk, "weiz");
  await call("classSetup", { kind: "course", name: "가상 바로가기 과정" });
  S.course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: S.course, name: "가상 학기" });
  S.term = (await call("classMeta")).terms[0].id;
  await call("userSave", { email: "lv@test.kr", name: "가상열람샘", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "viewer" }] });
});

test("주소를 넣기 전에는 바로가기 묶음이 없음 · 설정에서 넣으면 바로 나오고 새 창으로 열림 · 새로 고쳐도 그대로", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("setup"), 45_000);
  await expect(field(page, "구글 채팅")).toHaveValue("", LOAD);
  await expect(box(page)).toHaveCount(0);
  await field(page, "구글 채팅").fill(` ${A} `); await field(page, "자료 공유").click();
  await expect(box(page).getByRole("link")).toHaveCount(1, LOAD);
  await field(page, "자료 공유").fill(B); await field(page, "자료 공유").press("Tab");
  await expect(box(page).getByRole("link")).toHaveCount(2, LOAD);
  await page.getByTestId("links-card").scrollIntoViewIfNeeded();
  await both(page, "1_설정");
  await page.goto(url("overview")); await page.reload();
  await expect(side(page).getByTestId("out-links").locator(".grp")).toHaveText("바로가기", LOAD);
  const ls = box(page).getByRole("link");
  await expect(ls).toHaveText(["구글 채팅", "자료 공유"]);
  for (const [i, h] of [A, B].entries()) { await expect(ls.nth(i)).toHaveAttribute("href", h); await expect(ls.nth(i)).toHaveAttribute("target", "_blank"); await expect(ls.nth(i)).toHaveAttribute("rel", "noopener noreferrer"); }
  // [운영] 묶음 아래 · 실전특강 설정 위
  const y = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!.y;
  expect(await y(ls.first())).toBeGreaterThan(await y(side(page).getByRole("link", { name: "특이사항·요청" })));
  expect(await y(ls.last())).toBeLessThan(await y(side(page).getByRole("link", { name: "실전특강 설정" })));
  await both(page, "2_왼쪽_목록");
  // 왼쪽을 접어도 그림으로 남음
  await page.getByRole("button", { name: "화면 목록 접기" }).click();
  await expect(ls.first()).toBeVisible();
  const pics = await side(page).locator("a.nav svg").evaluateAll((xs) => xs.map((x) => x.innerHTML));
  expect(new Set(pics).size, "접으면 그림만 남으므로 그림이 서로 달라야 함").toBe(pics.length);
  expect(pics.length).toBeGreaterThan(8);
  await shot(page, "3_접은_목록_1707");
  await page.getByRole("button", { name: "화면 목록 펼치기" }).click();
});

test("누르면 새 창이 그 주소로 열리고 실전특강 화면은 그대로임", async ({ page, context }) => {
  await context.route(/example\.test/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>가상 채팅</title>" }));
  await openAs(page, "owner@test.kr", url("overview"), 45_000);
  const [pop] = await Promise.all([context.waitForEvent("page"), box(page).getByRole("link", { name: "구글 채팅(새 창)" }).click(LOAD)]);
  await expect(pop).toHaveURL(A, LOAD);
  expect(await pop.evaluate(() => [window.opener === null, document.referrer])).toEqual([true, ""]);
  await expect(page).toHaveURL(/class\/\d+\/overview/);
});

test("https 가 아니면 저장 안 되고 쓴 글이 남음 · 다른 분이 먼저 바꿨으면 묻고, 그대로 두면 그분 값", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("setup"), 45_000);
  const f = field(page, "구글 채팅"), links = async () => (await call("classMeta")).links;
  await expect(f).toHaveValue(A, LOAD);
  await f.fill("http://chat.example.test/x"); await f.press("Tab");
  await expect(page.getByTestId("links-card").getByTestId("kept-why")).toContainText("https:// 로 시작하는 주소만", LOAD);
  await expect(f).toHaveValue("http://chat.example.test/x");
  expect((await links()).chat).toBe(A);
  // 500자를 넘으면 잘라 저장하지 않고 쓴 글이 다 남음
  const long = `${A}?${"x".repeat(520)}`;
  await f.fill(long); await f.press("Tab");
  await expect(page.getByTestId("links-card").getByTestId("kept-why")).toContainText("500자까지", LOAD);
  await expect(f).toHaveValue(long);
  expect((await links()).chat).toBe(A);
  await f.fill(A); await f.press("Tab");
  await expect(page.getByTestId("kept-why")).toHaveCount(0, LOAD);
  await call("classLinkSave", { link: "chat", value: `${A}-other`, from: A }); // 다른 분
  await f.fill(`${A}-mine`); await f.press("Tab");
  const dlg = page.locator("dialog[open]").last();
  await expect(dlg).toContainText(`${A}-other`, LOAD);
  await shot(page, "4_다른_분이_먼저");
  await dlg.getByRole("button", { name: /그대로 두기$/ }).click();
  await expect(f).toHaveValue(`${A}-other`, LOAD);
  expect((await links()).chat).toBe(`${A}-other`);
});

test("열람 계정은 줄만 보고 주소는 못 고침 · 하나를 비우면 그 줄만, 둘 다 비우면 묶음째 없음", async ({ page }) => {
  await openAs(page, "lv@test.kr", url("overview"), 45_000);
  await expect(box(page).getByRole("link")).toHaveCount(2, LOAD);
  await expect(side(page).getByRole("link", { name: "실전특강 설정" })).toHaveCount(0);
  await call("classLinkSave", { link: "chat", value: "", from: `${A}-other` });
  await page.reload();
  await expect(box(page).getByRole("link")).toHaveText(["자료 공유"], LOAD);
  await call("classLinkSave", { link: "files", value: "", from: B });
  await page.reload();
  await expect(side(page).getByRole("link", { name: "시간표" })).toBeVisible(LOAD);
  await expect(box(page)).toHaveCount(0);
});
