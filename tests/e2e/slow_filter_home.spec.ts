// 홈을 답이 늦은 채 걷는다: 읽는 중에 다른 메뉴 · 다른 센터 · 다른 작업공간으로 옮김, 그사이 저장된 것, 센터 하나만 맡은 선생님 · 열람 권한.
//   늦게 온 앞 답이 지금 보는 홈의 수 · 할 일 · 이어서 하기를 덮지 않아야 한다. 견주는 값은 서버 homeData 그대로. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { call as raw, type J, OWNER, seedBase, seedNormal, token } from "./click_audit_seed";
import { openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 180_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, ONE = "sfh1@test.kr", shot = shooter("slow_filter_home");
let call: (a: string, b?: J, ws?: string, tk?: string) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(240_000); resetDb();
  const rq = await playwright.request.newContext(), { owner, me } = await seedBase(rq);
  S.owner = owner; [S.A, S.B] = (me.workspaces as J[]).map((w) => w.id as string); await seedNormal(rq, owner, me);
  const cs = (ws: string) => (me.centers as J[]).filter((c) => c.workspace_id === ws); [S.a1, S.a2] = cs(S.A); S.b1 = cs(S.B)[0];
  for (const n of ["가상둘째하나", "가상둘째두리"]) S[n] = (await raw(rq, owner, "studentSave", { name: n, center_id: S.a2.id, school_name: "가상중" }, S.A)).id;
  await token(rq, ONE, "가상한센터"); // 승인 전이라 열쇠는 아직 없음(신청만)
  await raw(rq, owner, "userSave", { email: ONE, name: "가상한센터", status: "approved", memberships: ["students", "scores_naesin"].map((area) => ({ workspace_id: S.A, area, role: "viewer", center_ids: [S.a2.id] })) });
  S.one = await token(rq, ONE, "가상한센터"); expect(S.one, "승인 뒤의 열쇠").toBeTruthy();
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}, ws = S.A, tk = S.owner) => raw(request, tk, a, b, ws); await page.setViewportSize({ width: 1707, height: 897 }); });

const roster = (p: Page) => p.locator(".roster .pg-v b"), pick = (p: Page) => p.getByRole("combobox", { name: "센터", exact: true }), menu = (p: Page, n: string) => p.locator("header.top").getByRole("link", { name: n, exact: true });
const enter = async (p: Page, who = OWNER.email as string) => { await openAs(p, who, `/#/${S.A}/home`, 60_000); await expect(roster(p)).toBeVisible(LOAD); await listen(p); };
/** 화면의 기록 학생 수 · 할 일 묶음(열쇠: 수) · 이어서 하기 첫 줄 = 서버 값 */
const seen = async (p: Page) => ({ n: await roster(p).innerText(), todo: (await p.locator(".ht-g").evaluateAll((L) => L.map((x) => `${(x as HTMLElement).dataset.key}:${x.querySelector(".ht-n b")?.textContent}`))).sort(), first: (await p.locator(".hr-list>li b").allInnerTexts())[0] ?? "" });
const want = async (center = 0, ws = S.A, tk = S.owner) => { const d = await call("homeData", center ? { center } : {}, ws, tk); return { n: d.roster ? d.roster.n.toLocaleString() : "", todo: (d.todos as J[]).map((t) => `${t.key}:${t.total.toLocaleString()}`).sort(), first: d.recent[0]?.head ?? d.recent[0]?.what ?? "" }; };
const same = async (p: Page, why: string, center = 0, ws = S.A, tk = S.owner) => { const w = await want(center, ws, tk); await expect.soft.poll(() => seen(p), { message: why, timeout: 15_000 }).toEqual(w); };

test("1 (13 · 14) 읽는 중에 학생 메뉴로 갔다가 고치고 돌아옴 → 간 화면 그대로 · 돌아온 홈은 새 수 · 방금 고친 것이 이어서 하기 맨 위 · 줄은 그 화면으로", async ({ page }) => {
  await enter(page); const h = await holdAnswers(page, ["homeData"]);
  await menu(page, "학생").click(); await expect(page.getByLabel("학생 검색")).toBeVisible(LOAD); await menu(page, "홈").click(); await h.wait(1); await menu(page, "학생").click(); await expect(page.getByLabel("학생 검색")).toBeVisible(LOAD);
  { await page.getByRole("button", { name: "+ 학생 등록" }).first().click(); const d = page.getByRole("dialog", { name: "학생 등록" }); await d.getByLabel("1번째 줄 이름").fill("가상늦게넣은"); await d.getByLabel("1번째 줄 학교").fill("가상중"); await d.getByLabel("센터", { exact: true }).selectOption(String(S.a2.id)); await d.locator(".df").getByRole("button", { name: "등록", exact: true }).click(); await expect(d).toHaveCount(0, LOAD); } await menu(page, "홈").click(); await h.wait(2); await shot(page, "1_읽는중"); await h.free();
  await same(page, "돌아온 홈 = 지금 서버 값"); await expect.soft(page.locator(".hr-list>li").first()).toContainText("가상늦게넣은"); await shot(page, "1_돌아온홈");
  // 읽는 중에 할 일 줄을 눌러 감 → 늦은 답이 와도 간 화면 그대로
  const g = await holdAnswers(page, ["homeData"]); await menu(page, "홈").click(); await g.wait(1); const a = page.locator(".ht-list a:visible").first(), to = (await a.getAttribute("href"))!; await a.click(); await g.free(); await page.waitForTimeout(800); await shot(page, "1_할일줄");
  expect.soft(decodeURIComponent(new URL(page.url()).hash).startsWith(decodeURIComponent(to).split("?")[0].replace(/\/(focus|alerts)\/.*$/, "/care/")), `할 일 줄의 화면 그대로(${to})`).toBe(true); await expect.soft(page.locator(".home")).toHaveCount(0);
  await page.goBack(); await expect(roster(page)).toBeVisible(LOAD); await same(page, "뒤로 온 홈도 서버 값"); await quiet(page, "실패 글 없음");
});

test("2 (15 · 16) 센터를 잇달아 고름 · 고르고 바로 다른 작업공간으로 → 마지막에 고른 것의 수", async ({ page }) => {
  await enter(page); let h = await holdAnswers(page, ["homeData"]);
  await pick(page).selectOption(String(S.a1.id)); await h.wait(1); await pick(page).selectOption(String(S.a2.id)); await h.wait(2); await h.free();
  await same(page, "둘째 센터의 수", S.a2.id); await expect.soft(pick(page)).toHaveValue(String(S.a2.id)); await page.waitForTimeout(500); await same(page, "늦은 앞 센터가 덮지 않음", S.a2.id); await shot(page, "2_둘째센터");
  h = await holdAnswers(page, ["homeData"]); await pick(page).selectOption(String(S.a1.id)); await h.wait(1); await page.locator(".top").getByRole("tab").nth(1).click(); await expect(page).toHaveURL(new RegExp(`#/${S.B}/home`), LOAD); await h.wait(2); await h.free();
  await same(page, "옮긴 작업공간의 수", 0, S.B); await page.waitForTimeout(500); await same(page, "앞 작업공간의 답이 덮지 않음", 0, S.B); await expect.soft(page.locator(".home-none[role=alert]")).toHaveCount(0); await quiet(page, "실패 글 없음");
});

test("3 (17) 센터 하나만 맡은 열람 선생님: 읽는 중에 내신에 다녀옴 · 로고를 또 누름 → 맡은 센터의 수만", async ({ page }) => {
  await enter(page, ONE); const h = await holdAnswers(page, ["homeData"]);
  await menu(page, "학생").click(); await expect(page.getByLabel("학생 검색")).toBeVisible(LOAD); await menu(page, "홈").click(); await h.wait(1); await page.locator("header.top a.logo").click(); await page.waitForTimeout(300); await h.free();
  await same(page, "맡은 센터의 수", 0, S.A, S.one); expect.soft(await roster(page).innerText()).toBe(String(((await call("studentList", {}, S.A, S.one)).rows as J[]).length)); await expect.soft(pick(page), "센터가 하나뿐이면 고르는 칸이 없음").toHaveCount(0);
  await expect.soft(page.locator(".home")).not.toContainText("가상학생"); await quiet(page, "실패 글 없음"); await shot(page, "3_한센터");
});
