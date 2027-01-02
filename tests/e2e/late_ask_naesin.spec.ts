// 내신 성적 · 학부모 안내장: 단추를 누르거나 칸을 고치고 답을 기다리는 사이 다른 메뉴로 옮기면, 늦게 온 답이 옮겨 간 화면 위에 창을 띄우지 않는다(할 일 142번).
//   같은 화면에 있으면 전처럼 창이 뜬다. 하지 않은 일은 서버 값이 그대로이고, 쓰던 새 줄은 그 시험에 남는다.
//   치던 줄의 학생이 바뀐 것을 묻는 창만은 옮긴 화면에서도 뜬다(막으면 친 점수가 묻지도 않고 버려진다). 자료는 모두 지어낸 것.
import { type Page, test } from "@playwright/test";
import { caller, seedCourse } from "./class_walk_kit";
import { type J, openAs } from "./daily_kit";
import { resetDb } from "./fixtures";
import { homepageOn } from "./homepage_on";
import { call, cellOf, expect, hash, held, hold, idle, OWNER, S, setup, Walk, walk } from "./naesin_ways_kit";
import { API } from "./urls";

test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const E = "1-중간", TOLD = /화면을 옮기셔서/, AWAY = "/#/weiz/students";
const said = (page: Page) => page.locator("#toasts"), dlg = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const shut = (page: Page, name: string | RegExp, btn: string) => dlg(page, name).getByRole("button", { name: btn, exact: true }).click();
/** 학생 메뉴로 옮겨 누른 화면이 사라질 때까지 */
async function leave(page: Page, was = "시험"): Promise<void> {
  await expect(page.getByRole("group", { name: was, exact: true }).or(page.getByRole("button", { name: was, exact: true })).first()).toBeVisible(); await hash(page, AWAY);
  await expect(page).toHaveURL(/#\/weiz\/students/); await expect(page.getByRole("group", { name: was, exact: true }).or(page.getByRole("button", { name: was, exact: true })), "누른 화면을 떠남").toHaveCount(0);
}
/** 답을 놓은 뒤 옮긴 화면에 아무 창도 뜨지 않는다 */
const none = async (page: Page) => { await page.waitForTimeout(1200); await expect(page.locator("dialog[open]")).toHaveCount(0); };

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" })); // 남은 요청이 다음 시험의 실패로 잡히지 않게

test.describe("내신 성적", () => {
  test.beforeAll(async () => { test.setTimeout(180_000); await setup(); });
  test.afterAll(() => S.rq?.dispose());
  const MERGE = "이미 입력된 학생입니다", OTHER = "이 시험에 다른 학년으로 이미 있는 학생입니다", KID = /사이 학생이 바뀌었습니다/;

  test("우수자 명단 [홈페이지에 명단 보내기]: 명단을 새로 받는 사이 옮기면 보내는 창이 뜨지 않는다", async ({ page }) => {
    await call("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 1 }); const w = new Walk("수학"); await w.seed(E, { 가하나: 95, 나하나: 97 }); await homepageOn(page);
    await w.open(page, "honor", E); await expect(page.getByRole("table", { name: "우수자 명단" }).locator("tbody tr")).toHaveCount(2); await idle(page);
    const btn = page.getByRole("button", { name: "홈페이지에 명단 보내기" }), T = "홈페이지로 명단 보내기";
    const a = await hold(page, "naesinQuery"); await btn.click(); await held(a); a.go(); await expect(dlg(page, T), "같은 화면이면 창").toContainText("2명"); await shut(page, T, "취소"); await expect(dlg(page, T)).toHaveCount(0);
    const b = await hold(page, "naesinQuery"); await btn.click(); await held(b); await leave(page); b.go(); await none(page); await expect(said(page)).toContainText(TOLD);
  });

  /** 새 줄 하나를 채우고 이름을 고르면 저장이 나간다(by = 누르기 · Enter) */
  async function newLine(page: Page, who: string, g: string, score: string, by: "click" | "Enter"): Promise<void> {
    await page.getByRole("button", { name: "+ 줄 추가" }).click(); await page.getByRole("menuitem", { name: "1줄", exact: true }).click();
    await page.getByLabel("새 줄 학교").first().selectOption({ label: "가상길중" }); await page.getByLabel("새 줄 학년").first().selectOption(g); await page.getByLabel("새 줄 점수").first().fill(score);
    const name = page.getByLabel("새 줄 이름").first(), pick = page.getByRole("option", { name: new RegExp(`^${who}`) }).first(); await name.fill(who); await expect(pick).toBeVisible();
    if (by === "click") await pick.click(); else { if (await pick.getAttribute("aria-selected") !== "true") await name.press("ArrowDown"); await name.press("Enter"); }
  }
  for (const [where, to] of [["학생 메뉴", AWAY], ["같은 메뉴의 우수자 명단", ""]] as const) test(`새 줄: 이미 있는 학생이라는 답이 늦은 사이 옮기면(${where}), 묻지 않고 그 시험 이름으로 알리며 돌아오면 새 줄이 남아 [다시]로 합칠 수 있다`, async ({ page }) => {
    const w = await walk({ [E]: { 가하나: 11 } }); await w.open(page, "input", E); await expect(cellOf(page, "가하나")).toHaveValue("11");
    const h = await hold(page, "naesinRowAdd"); await newLine(page, "가하나", "1", "77", "click"); await held(h);
    await hash(page, to || w.url("honor", E)); await expect(page.getByLabel("새 줄 점수"), "누른 화면을 떠남").toHaveCount(0); h.go(); await none(page);
    await expect(said(page)).toContainText("1학기 중간"); await expect(said(page)).toContainText("이미 입력되어 있습니다"); expect(await w.scores(E)).toEqual({ 가하나: 11 });
    await hash(page, w.url("input", E)); await expect(page.getByLabel("새 줄 점수").first()).toHaveValue("77"); await page.getByRole("button", { name: "다시", exact: true }).click();
    await expect(dlg(page, MERGE), "그 화면에서는 물음").toBeVisible(); await shut(page, MERGE, "이 줄로 합치기"); await expect.poll(() => w.scores(E)).toEqual({ 가하나: 77 });
  });

  test("새 줄: 다른 학년으로 이미 있다는 답이 늦은 사이 옮기면(이름을 Enter 로 고름), 옮긴 화면에서 묻지 않고 넣지도 않는다", async ({ page }) => {
    const w = await walk({ [E]: { 나하나: 21 } }); await w.open(page, "input", E); await expect(cellOf(page, "나하나")).toHaveValue("21");
    const h = await hold(page, "naesinRowAdd"); await newLine(page, "나하나", "3", "70", "Enter"); await held(h); await leave(page); h.go(); await none(page);
    await expect(said(page)).toContainText("1학기 중간"); expect((await w.rows(E)).map((r) => [r.name, r.grade_at, Number(r.score)])).toEqual([["나하나", "중2", 21]]);
    await hash(page, w.url("input", E)); await expect(page.getByLabel("새 줄 점수").first()).toHaveValue("70"); await page.getByRole("button", { name: "다시", exact: true }).click();
    await expect(dlg(page, OTHER), "그 화면에서는 물음").toBeVisible(); await shut(page, OTHER, "취소"); expect((await w.rows(E)).length).toBe(1);
  });

  for (const [btn, want] of [["넣기", "휴회"], ["넣지 않기", "정상"]] as const) test(`상태 고르기: 줄의 학생이 바뀌었다는 답이 늦은 사이 옮겨도 묻고, [${btn}]면 '${want}'이다(고른 값이 말없이 버려지지 않음)`, async ({ page }) => {
    const w = await walk({ [E]: { 가하나: 71, 가두리: 82 } }); await w.open(page, "input", E); await expect(cellOf(page, "가두리")).toBeVisible();
    await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action === "naesinRev") return; return r.fallback(); }); // 화면이 다른 분의 고침을 아직 모르는 때
    const row = (await w.rows(E)).find((r) => r.name === "가두리")!, id = (await call("naesinExamGet", w.key(E))).exam.id;
    expect((await call("naesinCell", { id, attempt_id: row.id, field: "student_id", value: S.kids["가세나"].id, from: S.kids["가두리"].id })).conflict).toBeFalsy();
    const h = await hold(page, "naesinCell"), c = cellOf(page, "가두리", "상태"); await c.focus(); await c.selectOption("휴회"); await held(h); await leave(page); h.go();
    await expect(dlg(page, KID), "옮긴 화면에서도 물음").toContainText("가세나"); await shut(page, KID, btn); await expect(dlg(page, KID)).toHaveCount(0); await page.waitForTimeout(800);
    const now = (await w.rows(E)).find((r) => r.name === "가세나")!; expect([now.status, Number(now.score)]).toEqual([want, 82]); await expect(said(page)).not.toContainText(TOLD);
  });

  test("[바뀐 내역]: 시험을 받는 중에 누르고 옮기면 옮긴 화면 위에 옆 창이 열리지 않고, 돌아와 다시 누르면 다 받은 뒤 열린다", async ({ page }) => {
    const w = await walk({ [E]: { 가하나: 71 }, "1-기말": { 가하나: 72 } }), log = dlg(page, "바뀐 내역"), btn = page.getByRole("button", { name: "바뀐 내역", exact: true });
    const press = async () => { const h = await hold(page, "naesinExamGet", (b) => b.period === "기말"); await hash(page, w.url("input", "1-기말")); await held(h); await btn.click(); await expect(said(page)).toContainText("다 불러오면 바뀐 내역을 엽니다"); return h; };
    await w.open(page, "input", E); await expect(cellOf(page, "가하나")).toHaveValue("71");
    const a = await press(); a.go(); await expect(log, "같은 화면이면 열림").toContainText("1학기 기말"); await page.keyboard.press("Escape"); await expect(log).toHaveCount(0);
    await hash(page, w.url("input", E)); await expect(cellOf(page, "가하나")).toHaveValue("71"); const b = await press(); await leave(page); b.go(); await none(page);
    await hash(page, w.url("input", E)); await expect(cellOf(page, "가하나")).toHaveValue("71"); const c = await press(); await leave(page); await hash(page, w.url("input", "1-기말")); await btn.click(); c.go(); await expect(log, "돌아와 다시 누른 것").toContainText("1학기 기말");
  });

  test("붙여넣기: 내 칸 저장을 기다리는 사이 옮기면 '이미 값이 있는 칸' 물음이 뜨지 않고 아무것도 바꾸지 않는다", async ({ page }) => {
    const w = await walk({ [E]: { 가하나: 71, 가두리: 82, 가세나: 90 } }); await w.open(page, "input", E); await expect(cellOf(page, "가세나")).toHaveValue("90"); const ASK = "이미 값이 있는 칸을 바꿉니다";
    const press = async (v: string) => {
      const h = await hold(page, "naesinCell"), last = cellOf(page, "가세나"), at = cellOf(page, "가하나"); await last.fill(v); await last.blur(); await held(h); await at.focus();
      await at.evaluate((el) => { const d = new DataTransfer(); d.setData("text/plain", "60\n61"); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); });
      await page.waitForTimeout(600); await expect(dlg(page, ASK), "저장이 도는 동안은 묻지 않고 기다림").toHaveCount(0); return h;
    };
    const a = await press("91"); a.go(); await expect(dlg(page, ASK), "같은 화면이면 물음").toBeVisible(); await shut(page, ASK, "취소"); await idle(page);
    const b = await press("92"); await leave(page); b.go(); await none(page); await expect(said(page)).toContainText(TOLD); expect(Object.values(await w.scores(E)).sort()).toEqual([71, 82, 92]);
  });
});

test.describe("학부모 안내장", () => {
  let term = 0;
  test.beforeAll(async ({ playwright }) => {
    test.setTimeout(150_000); resetDb(); const c = await caller(playwright), o = await seedCourse(c, { name: "가상 안내과정", classes: ["가상매화"], subjects: [["대수", "수학"]], students: [["가상하나", "가상매화"]] }); term = o.term;
    for (const part of ["overview", "rules", "notice"]) await c("letterTextSave", { course_id: o.course, part, value: `가상 ${part} 글`, from: "" }); // 빈 칸이 있으면 먼저 묻는다
    await c("syllabusSave", { term_id: term, subject_id: o.sub["대수"], field: "summary", value: "가상 요약", from: "" });
  });
  for (const [btn, not] of [["종이로 보기", "열지"], ["인쇄", "인쇄하지"], ["PDF로 저장", "저장하지"]] as const) test(`[${btn}]: 새 내용을 받는 사이 다른 메뉴로 옮기면, 옮긴 화면 위에서 ${btn === "종이로 보기" ? "종이 창이 열리지" : btn === "인쇄" ? "인쇄 창이 열리지" : "파일이 내려받아지지"} 않는다`, async ({ page }) => {
    await page.addInitScript(() => { const w = window as unknown as { print: () => void; __n: number }; w.__n = 0; w.print = () => { w.__n++; }; }); let files = 0; page.on("download", () => { files++; });
    await openAs(page, OWNER, `/#/weiz/class/${term}/letter/letter/0`, 30_000); await idle(page); const press = page.getByRole("button", { name: btn, exact: true }), printed = () => page.evaluate(() => (window as unknown as { __n: number }).__n); await expect(press).toBeVisible();
    const h = await hold(page, "syllabusList"); await press.click(); await held(h); await leave(page, btn); h.go(); await page.waitForTimeout(3000); await none(page);
    expect([await printed(), files]).toEqual([0, 0]); await expect(said(page)).toContainText(`안내장을 ${not} 않았습니다`);
    await hash(page, `/#/weiz/class/${term}/letter/letter/0`); await expect(press).toBeVisible(); await idle(page); await press.click(); // 그 화면에서는 전처럼 나간다
    if (btn === "종이로 보기") await expect(page.locator("dialog.pv .paper.lt-page").first()).toBeVisible(); else if (btn === "인쇄") await expect.poll(printed, { timeout: 15_000 }).toBe(1); else await expect.poll(() => files, { timeout: 30_000 }).toBe(1);
  });
});
