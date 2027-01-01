// 기출 분석 네 화면(문항 입력 · 문항 리포트 · 출제 통계 · 기출 시험 목록)을 두 길로 걷는다.
//   (가) 거른 채로 함 — 학교 · 학년 · 시험으로 거른 채 [보기·인쇄]한 종이와 목록이 거른 것만 담는지. (나) 답이 오기 전에 다음 일을 함 — 불러오기 답을 붙잡아 둔 채 시험 · 과목 · 작업공간을 바꾸고 놓는다.
//   저장 답이 늦은 채 시험을 옮기는 길은 late_pick.spec.ts 에 있다. 걸음마다 시험 하나. 자료는 모두 지어낸 것.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear as year } from "./naesin_year";
import { API } from "./urls";

const expect = base.configure({ timeout: 10_000 });
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}, ws = "weiz"): Promise<J> => apiCall(S.rq, a, b, S.T, ws);

/** 이 동작의 첫 답을 붙잡아 둔다(서버 일은 이미 끝남). go() 뒤에 화면에 닿는다 */
async function hold(page: Page, action: string, when: (b: J) => boolean = () => true): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (b?.action !== action || h.n || !when(b)) return r.fallback();
    const res = await r.fetch(); h.n++; await gate; return r.fulfill({ response: res }).catch(() => {}); // 화면이 그 요청을 이미 버렸으면 그대로 둔다
  });
  return h;
}
const held = (h: { n: number }) => expect.poll(() => h.n, "답을 붙잡음").toBe(1);
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0);
const url = (tab: string, e: string, more: J = {}) => `/#/weiz/naesin/${tab}?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "수학", l: "중", sc: String(S.sch["가상갈중"]), g: "1", e, ...more })}`;
const open = (page: Page, tab: string, e: string, more: J = {}) => openAs(page, OWNER, url(tab, e, more), 30_000);
const hash = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h.slice(1));
const exam = (page: Page, n: RegExp) => page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: n }).click();
const main = (page: Page) => page.locator(".content");

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('analysis','scores_naesin')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  const cs = (await call("me")).centers as J[];
  S.cid = cs.find((c) => c.workspace_id === "weiz")!.id; S.cidB = cs.find((c) => c.workspace_id === "yonsei")!.id;
  for (const [n, sort] of [["수학", 10], ["과학", 20]] as const) await call("naesinSubjectSave", { center_id: S.cid, name: n, layout: "basic", sort });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상갈중', '중'), ('weiz', ${S.cid}, '가상들중', '중'), ('yonsei', ${S.cidB}, '가상샛중', '중')`);
  S.sch = Object.fromEntries(((await call("naesinPick", { area: "analysis" })).schools as J[]).map((s) => [s.name, s.id]));
  // 문항 수로 어느 시험인지 알아본다: 갈중 1학년 중간 3 · 기말 4, 2학년 중간 5, 들중 1학년 중간 7, 과학 갈중 1학년 중간 9
  for (const [sc, subject, grade, period, n] of [["가상갈중", "수학", 1, "중간", 3], ["가상갈중", "수학", 1, "기말", 4], ["가상갈중", "수학", 2, "중간", 5], ["가상들중", "수학", 1, "중간", 7], ["가상갈중", "과학", 1, "중간", 9]] as const) {
    await call("anaSave", { school_year: year, semester: 1, base: 0, school_id: S.sch[sc], subject, grade, period, comment: `${sc} ${subject} ${grade}학년 ${period} 총평`,
      questions: Array.from({ length: n }, (_, i) => ({ no: String(i + 1), form: "객관식", qtype: "계산", unit: `[중${grade}] 가상 단원 (22개정)`, difficulty: "중", content: `${sc} ${subject} ${grade}학년 ${period} 문항 ${i + 1}` })) });
  }
});
test.afterAll(() => S.rq?.dispose());

// ---- (가) 거른 채로 함 ----
test("출제 통계: 학교 · 학년으로 거른 채 [보기·인쇄]하면 종이에도 거른 것만 담기고 무엇으로 걸렀는지 적힌다", async ({ page }) => {
  await open(page, "qstats", "", { h: "1" }); await idle(page);
  await expect(main(page), "갈중 1학년 중간 3 + 기말 4").toContainText("7문항");
  await page.getByRole("button", { name: "보기·인쇄" }).click();
  const paper = page.locator("dialog.pv .paper");
  await expect(paper).toHaveCount(1);
  await expect(paper).toContainText("가상갈중"); await expect(paper).toContainText("1학년"); await expect(paper).toContainText("7문항");
  await expect(paper).not.toContainText("가상들중");
});

test("기출 시험 목록: 고른 학교 · 학년이면 그 시험만, 범위를 넓히면 모두, 줄을 누르면 그 줄의 시험이 열린다", async ({ page }) => {
  await open(page, "qlist", ""); await idle(page);
  const rows = main(page).locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await page.getByLabel("범위").selectOption("school_all"); await expect(rows).toHaveCount(3);
  await page.getByLabel("범위").selectOption("all"); await expect(rows).toHaveCount(4);
  await rows.filter({ hasText: "가상들중" }).getByRole("button", { name: /1학기 중간$/ }).click(); await idle(page);
  await expect(main(page)).toContainText("가상들중 수학 1학년 중간 문항 7"); await expect(main(page)).not.toContainText("가상갈중");
});

test("문항 입력: 안 보이는 다른 학년의 시험은 여러 칸을 붙여도 그대로", async ({ page }) => {
  await open(page, "qinput", "1-중간"); await idle(page);
  const c = main(page).locator("table [data-gr='0'][data-gc='0']");
  await c.focus();
  await page.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", "11\n12\n13"); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); });
  const nos = async (grade: number, period: string) => ((await call("anaSheet", { school_id: S.sch["가상갈중"], school_year: year, subject: "수학", grade, semester: 1, period })).questions as J[]).map((q) => q.no).join(" ");
  await expect.poll(() => nos(1, "중간")).toBe("11 12 13");
  expect([await nos(1, "기말"), await nos(2, "중간")]).toEqual(["1 2 3 4", "1 2 3 4 5"]);
});

// ---- (나) 답이 오기 전에 다음 일을 함 ----
test("문항 입력: 중간을 불러오는 답이 늦은 채 기말로 옮기면 늦게 온 중간 문항이 덮지 않는다", async ({ page }) => {
  await open(page, "qlist", ""); await idle(page);
  const h = await hold(page, "anaSheet");
  await hash(page, url("qinput", "1-중간")); await held(h);
  await exam(page, /1학기 기말/); await idle(page);
  const n = page.locator(".head").getByText("4문항", { exact: true });
  await expect(n).toBeVisible(); h.go(); await page.waitForTimeout(800); await expect(n).toBeVisible();
  await expect(page.getByLabel("문항 분석 총평")).toHaveValue("가상갈중 수학 1학년 기말 총평");
});

test("문항 리포트: 중간을 불러오는 답이 늦은 채 기말로 옮기면 늦게 온 중간 정리본이 덮지 않는다", async ({ page }) => {
  await open(page, "qlist", ""); await idle(page);
  const h = await hold(page, "anaGet");
  await hash(page, url("qreport", "1-중간", { h: "1" })); await held(h);
  await exam(page, /1학기 기말/); await idle(page);
  await expect(main(page)).toContainText("1학년 기말 문항 4"); h.go(); await page.waitForTimeout(800);
  await expect(main(page)).toContainText("1학년 기말 문항 4"); await expect(main(page)).not.toContainText("1학년 중간 문항");
});

test("출제 통계: 수학의 답이 늦은 채 과학으로 바꾸면 늦게 온 수학이 덮지 않는다", async ({ page }) => {
  await open(page, "qlist", ""); await idle(page);
  const h = await hold(page, "anaStats");
  await hash(page, url("qstats", "")); await held(h);
  await page.getByLabel("과목", { exact: true }).selectOption("과학"); await idle(page);
  await expect(main(page)).toContainText("9문항"); const want = await main(page).textContent();
  h.go(); await page.waitForTimeout(800); expect(await main(page).textContent()).toBe(want);
});

test("기출 시험 목록: 수학의 답이 늦은 채 과학으로 바꾸면 늦게 온 수학 목록이 덮지 않는다", async ({ page }) => {
  await open(page, "stats", "1-중간");
  const h = await hold(page, "anaList");
  await hash(page, url("qlist", "")); await held(h);
  await page.getByLabel("과목", { exact: true }).selectOption("과학"); await idle(page);
  const rows = main(page).locator("tbody tr");
  await expect(rows).toHaveCount(1); h.go(); await page.waitForTimeout(800); await expect(rows).toHaveCount(1);
});

test("처음 목록의 답이 늦은 채 작업공간을 바꾸면 늦게 온 앞 작업공간의 학교 · 센터가 섞이지 않는다", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/home", 30_000);
  const h = await hold(page, "naesinPick", (b) => b.ws === "weiz" && b.area === "analysis");
  await hash(page, "/#/weiz/naesin/qlist"); await held(h);
  await hash(page, "/#/yonsei/naesin/qlist"); await idle(page);
  const all = () => page.locator("main").textContent(), want = await all();
  h.go(); await page.waitForTimeout(1200);
  await expect(page.locator("main")).not.toContainText("가상갈중");
  expect(await all(), "늦게 온 답 뒤에도 그대로").toBe(want);
});
