// 내신 다섯 화면을 두 길로 걷는다: (가) 거른 채로 함 — 학교 · 학년으로 거르거나 빈 줄만 보는 채 붙여넣기 · 고치기 · 보내기가 보이는 것만 하는지, 안 보이게 되면 말해 주는지.
//   (나) 답이 오기 전에 다음 일을 함 — 저장 · 불러오기 답을 붙잡아 둔 채 거름 · 과목 · 화면 · 작업공간을 바꾸고 놓는다.
//   걸음마다 시험 하나(하나가 져도 나머지를 본다). 자료는 모두 지어낸 것이고 걸음마다 다른 시험(학기 · 회차)을 쓴다.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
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
const idle = async (page: Page) => { await expect(page.getByText("저장 중…"), "저장이 끝남").toHaveCount(0); await expect(page.locator(".loading")).toHaveCount(0); };
async function pasteAt(page: Page, c: Locator, text: string): Promise<void> {
  await c.focus();
  await page.evaluate((t) => { const dt = new DataTransfer(); dt.setData("text/plain", t);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
}
const url = (tab: string, e: string, more: J = {}) => `/#/weiz/naesin/${tab}?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "수학", e, h: "1", ...more })}`;
const open = (page: Page, tab: string, e: string, more: J = {}) => openAs(page, OWNER, url(tab, e, more), 30_000);
const hash = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h.slice(1));
const examKey = (e: string, subject = "수학") => ({ center_id: S.cid, school_year: year, semester: Number(e.split("-")[0]), period: e.split("-")[1], subject });
/** 서버에 든 점수(이름 → 점수) */
const scores = async (e: string): Promise<J> => Object.fromEntries(((await call("naesinExamGet", examKey(e))).rows as J[]).map((r) => [r.name, r.score === null ? null : Number(r.score)]));
const grade = (page: Page, g: string) => page.getByLabel("학년", { exact: true }).selectOption(g);
const school = (page: Page, n: string) => page.getByLabel("학교", { exact: true }).selectOption(String(S.sch[n]));
const score = (page: Page, who: string) => page.getByLabel(new RegExp(`${who} 점수$`));
/** 이 시험의 줄을 처음 꼴로: 길중 1학년 셋(가하나 · 가두리 · 가세나) · 2학년 둘(나하나 · 나두리), 길고 1학년 하나(다하나) */
async function seed(e: string, val: Record<string, number | null>, subject = "수학"): Promise<void> {
  const id = (await call("naesinExamEnsure", examKey(e, subject))).id as number;
  for (const [n, v] of Object.entries(val)) {
    const k = S.kids[n];
    await call("naesinRowAdd", { id, school_id: k.school, grade_at: k.at, student_id: k.id, score: v === null ? "" : String(v), status: "정상", detail_subject: "", achievement: "", rank_grade: "", teacher_name: "", memo: "" });
  }
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('analysis','scores_naesin')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  const cs = (await call("me")).centers as J[];
  S.cid = cs.find((c) => c.workspace_id === "weiz")!.id; S.cidB = cs.find((c) => c.workspace_id === "yonsei")!.id;
  for (const [n, sort] of [["수학", 10], ["과학", 20]] as const) await call("naesinSubjectSave", { center_id: S.cid, name: n, layout: "basic", sort });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상길중', '중'), ('weiz', ${S.cid}, '가상길고', '고')`);
  const pick = (await call("naesinPick", { area: "scores_naesin" })).schools as J[];
  S.sch = Object.fromEntries(pick.map((s) => [s.name, s.id])); S.kids = {};
  for (const [n, sc, at] of [["가하나", "가상길중", "중1"], ["가두리", "가상길중", "중1"], ["가세나", "가상길중", "중1"], ["나하나", "가상길중", "중2"], ["나두리", "가상길중", "중2"], ["다하나", "가상길고", "고1"]]) {
    S.kids[n] = { school: S.sch[sc], at, id: (await call("naesinStudentAdd", { center_id: S.cid, school_year: year, name: n, school_id: S.sch[sc], grade_at: at })).student.id };
  }
  await seed("1-중간", { 가하나: null, 가두리: null, 나하나: 51, 나두리: 52, 다하나: 53 });
  await seed("1-기말", { 가하나: 61, 가두리: null, 가세나: 63, 나하나: 64, 나두리: null });
  await seed("2-중간", { 가하나: 71, 가두리: 72, 나하나: 74 });
  await seed("2-기말", { 가하나: 91, 가두리: 92, 나하나: 93, 나두리: 94, 다하나: 95 });
  await seed("2-기말", { 가하나: 41, 가두리: 42, 나하나: 43, 나두리: 44, 다하나: 45 }, "과학");
});
test.afterAll(() => S.rq?.dispose());

// ---- (가) 거른 채로 함 ----
test("성적 입력: 1학년만 보는 채 세 줄을 붙이면 보이는 두 줄에만 들어가고, 안 보이는 줄은 그대로이며 넘친 칸을 말해 준다", async ({ page }) => {
  await open(page, "input", "1-중간"); await grade(page, "1"); await school(page, "가상길중");
  await expect(score(page, "가하나")).toBeVisible(); await expect(score(page, "나하나")).toHaveCount(0);
  await pasteAt(page, score(page, "가두리"), "81\n82\n83"); // 차례는 이름순(가두리 → 가하나)
  await expect(page.locator("#toasts")).toContainText("넘친 1칸"); await idle(page);
  expect(await scores("1-중간")).toEqual({ 가두리: 81, 가하나: 82, 나하나: 51, 나두리: 52, 다하나: 53 });
});

test("성적 입력: 점수 빈 줄만 보는 채 붙이면 빈 줄에만 들어가고 이미 있던 점수는 그대로", async ({ page }) => {
  await open(page, "input", "1-기말", { b: "all" });
  await expect(page.getByText("점수 안 넣은 줄만 보는 중")).toBeVisible();
  await expect(score(page, "가하나")).toHaveCount(0);
  await pasteAt(page, score(page, "가두리"), "66\n77"); await expect(page.locator("#toasts")).toContainText("2칸을 붙여넣어"); await idle(page);
  expect(await scores("1-기말")).toEqual({ 가하나: 61, 가두리: 66, 가세나: 63, 나하나: 64, 나두리: 77 });
});

test("성적 입력: 중학교 줄로 더한 새 줄은 학교급을 고등학교로 바꿔도 제 학교가 보인다(빈칸처럼 보인 채 저장되지 않게)", async ({ page }) => {
  await open(page, "input", "2-중간"); await expect(score(page, "가하나")).toBeVisible();
  await page.getByRole("button", { name: "+ 줄 추가" }).click(); await page.getByRole("menuitem", { name: "1줄", exact: true }).click();
  const sch = page.getByLabel("새 줄 학교");
  await sch.selectOption({ label: "가상길중" }); await page.getByLabel("새 줄 학년").selectOption("1"); await page.getByLabel("새 줄 점수").fill("88");
  await page.getByLabel("학교급", { exact: true }).selectOption("고");
  const shown = () => sch.evaluate((x) => (x as HTMLSelectElement).selectedOptions[0]?.textContent?.trim() ?? "");
  // 줄이 다른 학교급이라 안 보이는 것도 괜찮다(그때는 저장할 길도 없다). 보이는데 학교가 비어 보이면 짐
  if (await sch.count()) expect(await shown(), "보이는 새 줄의 학교").toBe("가상길중");
});

test("성적 입력: 1학년만 보는 채 그 줄의 학년을 2학년으로 고치면, 줄이 표에서 없어질 때 까닭을 말해 준다", async ({ page }) => {
  await open(page, "input", "2-중간", { g: "1" });
  const lv = page.getByLabel(/가하나 학년$/); await lv.focus(); await lv.selectOption("2"); await idle(page); // 줄의 고르기 칸은 커서가 올 때 목록을 채운다
  await expect.poll(async () => ((await call("naesinExamGet", examKey("2-중간"))).rows as J[]).find((r) => r.name === "가하나")?.grade_at, "서버에는 2학년으로").toBe("중2");
  const stays = await score(page, "가하나").count();
  if (!stays) await expect(page.locator("#toasts, .row-note, [role=status]").filter({ hasText: "가하나" }), "안 보이게 된 까닭").not.toHaveCount(0);
});

test("성적 입력: 틀린 점수를 친 줄이 거르기로 안 보이게 돼도 저장되지 않은 칸이 있다는 말이 남는다", async ({ page }) => {
  await open(page, "input", "2-중간");
  await score(page, "가두리").fill("950"); await score(page, "가두리").blur();
  await expect(page.locator(".row-note.bad")).toContainText("저장 안 됨");
  await grade(page, "2"); await expect(score(page, "가두리")).toHaveCount(0);
  await expect(page.getByText(/저장 안 됨|저장되지 않은|저장하지 못/).filter({ visible: true }), "보이는 화면 어딘가에 저장 안 됨").not.toHaveCount(0);
  await grade(page, "0"); await expect(score(page, "가두리"), "되돌아오면 친 글이 그대로").toHaveValue("950");
});

test("성적 입력: 틀린 점수 줄이 거르기로 안 보일 때 [저장 안 됨]을 누르면 그 칸으로 가거나, 못 가면 어느 줄인지 말해 준다", async ({ page }) => {
  await open(page, "input", "2-중간");
  await score(page, "가두리").fill("950"); await score(page, "가두리").blur(); await grade(page, "2"); await expect(score(page, "가두리")).toHaveCount(0);
  await page.locator(".head").getByRole("button", { name: /저장 안 됨/ }).click(); await page.waitForTimeout(500);
  const went = await score(page, "가두리").count(), told = await page.locator("#toasts").filter({ hasText: "가두리" }).count();
  expect(went + told, "그 줄이 다시 보이거나 알림에 이름이 있음").toBeGreaterThan(0);
});

test("학생별 점수 변화: 학교 · 학년으로 거른 채 [다음 학생]은 거른 학생 안에서만 넘어간다", async ({ page }) => {
  await open(page, "student", "2-기말", { sc: String(S.sch["가상길중"]), g: "1" });
  const title = page.locator(".card .ch h3").last(), next = page.getByRole("button", { name: "다음 학생" }), seen: string[] = [];
  await expect(page.getByText(/^3명 · 이름을 누르면/)).toBeVisible();
  for (let i = 0; i < 4; i++) { await next.click(); seen.push((await title.innerText()).trim()); }
  expect([...new Set(seen)].sort()).toEqual(["가두리", "가세나", "가하나"]);
  await expect(page.locator("#toasts")).toContainText("마지막 학생입니다");
});

test("성적 통계: 학교 · 학년으로 거르면 응시 수와 학교별 표가 거른 것만", async ({ page }) => {
  await open(page, "stats", "2-기말", { sc: String(S.sch["가상길중"]), g: "2" }); await idle(page);
  await expect(page.locator(".content")).not.toContainText("가상길고");
  await expect(page.locator(".content")).not.toContainText("중1");
  await expect(page.locator(".content")).toContainText("93.5"); // 나하나 93 · 나두리 94
});

test("우수자 명단: 표의 줄을 눌러 한 학교만 본 채로도, 입력 화면에서 거른 학교 · 학년이 명단을 몰래 줄이지 않는다", async ({ page }) => {
  await open(page, "input", "2-기말", { sc: String(S.sch["가상길중"]), g: "1" });
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "우수자 명단" }).click(); await idle(page);
  const foot = page.getByRole("table", { name: "학교별 우수자 수" }).locator("tfoot td").last(), list = page.getByRole("table", { name: "우수자 명단" }).locator("tbody tr");
  await expect(foot).toHaveText("5"); await expect(list).toHaveCount(5);
  await page.getByRole("table", { name: "학교별 우수자 수" }).getByRole("row", { name: /가상길고/ }).click();
  await expect(list).toHaveCount(1); await expect(page.getByText("가상길고만 · 1명")).toBeVisible(); await expect(foot, "학교별 수는 센터 전체 그대로").toHaveText("5");
  await page.getByRole("button", { name: "모든 학교 보기" }).click(); await expect(list).toHaveCount(5);
});

// ---- (나) 답이 오기 전에 다음 일을 함 ----
test("성적 입력: 점수 저장 답이 늦은 채 학년을 걸러도 그 줄의 값이 제대로 들어가고 저장 표시가 풀린다", async ({ page }) => {
  await open(page, "input", "1-기말");
  const h = await hold(page, "naesinCell");
  await score(page, "가하나").fill("68"); await score(page, "가하나").blur(); await held(h);
  await grade(page, "2"); await expect(score(page, "가하나")).toHaveCount(0);
  await score(page, "나하나").fill("69"); await score(page, "나하나").blur();
  h.go(); await idle(page);
  await grade(page, "0"); await expect(score(page, "가하나")).toHaveValue("68"); await expect(score(page, "나하나")).toHaveValue("69");
  const now = await scores("1-기말"); expect([now.가하나, now.나하나]).toEqual([68, 69]);
});

test("성적 입력: 붙여넣기 답이 늦은 채 학년을 거르고 다른 줄을 고쳐도 둘 다 남는다", async ({ page }) => {
  await open(page, "input", "1-중간");
  await sqlScore("1-중간", "가하나", null); await sqlScore("1-중간", "가두리", null); await page.reload(); await idle(page);
  const h = await hold(page, "naesinPaste");
  await pasteAt(page, score(page, "가두리"), "84\n85"); await held(h);
  await grade(page, "2"); await score(page, "나하나").fill("56"); await score(page, "나하나").blur();
  h.go(); await idle(page); await grade(page, "0");
  for (const [n, v] of [["가두리", "84"], ["가하나", "85"], ["나하나", "56"]]) await expect(score(page, n), n).toHaveValue(v);
  const now = await scores("1-중간"); expect([now.가두리, now.가하나, now.나하나, now.나두리]).toEqual([84, 85, 56, 52]);
});

test("성적 입력: 불러오는 답이 늦은 채 시험을 갔다 돌아와도 지금 시험의 줄만 보인다", async ({ page }) => {
  await open(page, "input", "2-기말"); await expect(score(page, "다하나")).toBeVisible();
  const h = await hold(page, "naesinExamGet", (b) => b.semester === 1 && b.period === "기말"), exam = page.getByRole("group", { name: "시험", exact: true });
  await exam.getByRole("button", { name: /1학기 기말/ }).click(); await held(h);
  await exam.getByRole("button", { name: /2학기 기말/ }).click(); await expect(score(page, "다하나")).toHaveValue("95");
  h.go(); await page.waitForTimeout(800);
  await expect(score(page, "다하나")).toHaveValue("95"); await expect(score(page, "가세나"), "1학기 기말에만 있는 학생").toHaveCount(0);
});

for (const [tab, name] of [["stats", "성적 통계"], ["school", "학교별 점수 변화"], ["student", "학생별 점수 변화"], ["honor", "우수자 명단"]]) {
  test(`${name}: 수학 자료의 답이 늦은 채 과학으로 바꾸면 늦게 온 수학이 과학을 덮지 않는다`, async ({ page }) => {
    await open(page, "input", "2-기말");
    const h = await hold(page, "naesinQuery", (b) => b.subject === "수학");
    await hash(page, url(tab, "2-기말", tab === "student" ? { sc: String(S.sch["가상길중"]) } : {})); await held(h);
    await page.getByLabel("과목", { exact: true }).selectOption("과학"); await idle(page);
    const main = page.locator(".content"), want = (await main.textContent())!; // 받는 중에는 빈 안내가 가려져 innerText 로는 달라 보인다
    expect(want.length, "과학 화면이 떠 있음").toBeGreaterThan(20);
    h.go(); await page.waitForTimeout(800);
    expect(await main.textContent()).toBe(want);
  });
}

test("성적 통계: 처음 받는 답이 늦은 사이 성적 입력에서 점수를 고치고 돌아오면, 늦게 온 옛 답이 새 점수를 덮지 않는다", async ({ page }) => {
  await open(page, "input", "2-기말");
  const nav = page.getByRole("navigation", { name: "내신 화면" }), h = await hold(page, "naesinQuery");
  await nav.getByRole("link", { name: "성적 통계" }).click(); await held(h); // 서버는 고치기 전 점수로 이미 답했다
  await nav.getByRole("link", { name: "성적 입력" }).click(); await score(page, "다하나").fill("15"); await score(page, "다하나").blur(); await idle(page);
  await expect.poll(async () => (await scores("2-기말")).다하나).toBe(15);
  const main = page.locator(".content");
  await nav.getByRole("link", { name: "성적 통계" }).click(); await expect(main, "통계 화면으로 바뀐 뒤에 잰다(입력 화면에도 같은 평균이 있다)").toContainText("점수대별 학생 수"); await idle(page);
  const want = (await main.textContent())!; // 받는 중에는 빈 안내가 가려져 innerText 로는 달라 보인다
  expect(want, "새 평균(91 · 92 · 93 · 94 · 15)").toContain("77");
  h.go(); await page.waitForTimeout(800);
  expect(await main.textContent(), "늦게 온 옛 답 뒤").toBe(want);
});

test("성적 통계: 자료의 답이 늦은 채 작업공간을 바꾸면 늦게 온 답이 다른 작업공간 화면에 섞이지 않는다", async ({ page }) => {
  await open(page, "input", "2-기말");
  const h = await hold(page, "naesinQuery");
  await hash(page, url("stats", "2-기말")); await held(h);
  await hash(page, `/#/yonsei/naesin/stats?c=${S.cidB}`); await idle(page);
  h.go(); await page.waitForTimeout(800);
  await expect(page.locator(".content")).not.toContainText("가상길"); await expect(page.getByText("결과를 불러오지 못했습니다")).toHaveCount(0);
});

/** 걸음의 처음 꼴을 다시 만든다(가상 DB) */
async function sqlScore(e: string, name: string, v: number | null): Promise<void> {
  const k = examKey(e), id = (await call("naesinExamEnsure", k)).id;
  sql(`update assess.attempts set score = ${v === null ? "null" : v} where assessment_id = ${id} and student_id = '${S.kids[name].id}'`);
}
