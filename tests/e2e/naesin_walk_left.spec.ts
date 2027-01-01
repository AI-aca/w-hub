// 내신 메뉴: 고친 뒤 화면에서 다시 걸어 보지 못한 걸음(전수조사 표의 남은 칸). 자료는 모두 가상.
//   틀221 저장이 끝나기 전에 결과 화면으로 옮김 — 학교별 점수 변화 · 학생별 점수 변화(학교 표 · 한 학생) · 우수자 명단(성적 통계는 naesin_new_paste.spec.ts)
//   틀222 기출 시험 목록의 작성자가 없는 시험 · 틀243 작업공간 B 의 AI 지시문(작업공간 A 는 naesin_prompt_reopen.spec.ts)
import { expect as expect0, type Page, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { lostReply, sent } from "./save_walk_kit";
import { API } from "./urls";

const expect = expect0.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const S: J = {}, OWNER = "owner@test.kr", year = naesinYear;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const main = (p: Page) => p.locator(".main");
const both = async (p: Page, name: string) => { await prPhoto(p, 0, name); await prPhoto(p, 0, `${name}-1280`, 1280); };

test.beforeAll(async ({ request }) => {
  test.setTimeout(150_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('analysis', 'scores_naesin')");
  S.T = await token(request, OWNER, "원장");
  const call = (action: string, body: J = {}) => apiCall(request, action, body, S.T, "weiz");
  S.c = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call("naesinSubjectSave", { center_id: S.c, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.c}, '걸음가상중', '중')`);
  const sc = S.sc = ((await call("naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "걸음가상중")!.id;
  const exam = (await call("naesinExamEnsure", { center_id: S.c, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  for (const [name, score] of [["걸음하나", "70"], ["걸음두울", "80"], ["걸음세엣", "90"]]) {
    const id = (await call("studentSave", { name, center_id: S.c })).id;
    await call("naesinRowAdd", { id: exam, school_id: sc, grade_at: "중2", student_id: id, score });
  }
  for (const period of ["중간", "기말"]) {
    const id = (await call("anaEnsure", { school_id: sc, school_year: year, subject: "수학", grade: 2, semester: 1, period })).id;
    await call("anaRowAdd", { id, values: { no: "1", content: `가상 ${period} 문항` }, client_key: `walk-left-${period}` });
  }
});

/** 결과 화면을 한 번 봐 둔 뒤(받아 둔 옛 값이 있게) 점수를 고치고, 저장이 가기 전에 다시 옮겨 온다. 새 값이 나와야 한다 */
async function moveEarly(page: Page, menu: string, v: string, before: () => Promise<void>, after: () => Promise<void>): Promise<void> {
  const nav = page.getByRole("navigation", { name: "내신 화면" }), go = (n: string) => nav.getByRole("link", { name: n, exact: true }).click();
  let sentAt = 0, moved = 0;
  await page.route(API, async (r) => { // 저장 요청만 서버에 3초 늦게
    if ((r.request().postDataJSON() as J | null)?.action !== "naesinCell") return r.fallback();
    await new Promise((ok) => setTimeout(ok, 3000));
    sentAt = Date.now(); await r.fallback();
  });
  await go(menu);
  await expect(main(page).locator("h1")).toHaveText(menu);
  await before();
  await go("성적 입력");
  const c = page.getByLabel("걸음가상중 중2 걸음하나 점수");
  await c.fill(v);
  await go(menu);
  await expect(main(page).locator("h1")).toHaveText(menu);
  moved = Date.now();
  await after();
  expect(sentAt, "저장이 가기 전에 옮겼음").toBeGreaterThan(moved);
  await page.unroute(API);
}
const openNaesin = (page: Page) => openAs(page, OWNER, `/#/weiz/naesin/input?c=${S.c}&y=${year}&s=${encodeURIComponent("수학")}&e=1-중간`, 60_000);

test("학교별 점수 변화: 점수 저장이 가기 전에 옮겨 와도 고친 점수로 셈한 평균(틀221)", async ({ page }) => {
  await openNaesin(page);
  const line = main(page).locator(".card", { hasText: "시험별 표" }).locator("tbody tr").first();
  await moveEarly(page, "학교별 점수 변화", "40", () => expect(line).toContainText("80"), async () => {
    await expect(line, "(40 + 80 + 90) / 3").toContainText("70");
    await expect(line, "최저").toContainText("40");
  });
  await both(page, "late-school");
});

test("학생별 점수 변화: 학교 표와 한 학생 모두 고친 점수(틀221)", async ({ page }) => {
  await openNaesin(page);
  const sc = page.getByLabel("학교", { exact: true }), line = main(page).locator("table tbody tr").filter({ hasText: "걸음하나" }).first();
  await moveEarly(page, "학생별 점수 변화", "55", async () => { await sc.selectOption(String(S.sc)); await expect(line).toContainText("40"); }, () => expect(line).toContainText("55"));
  await both(page, "late-student");
  await line.getByText("걸음하나").click();
  await expect(main(page).locator(".ch h3")).toHaveText("걸음하나");
  const one = main(page).locator(".card table tbody tr").first();
  await expect(one).toContainText("55");
  await moveEarly(page, "학생별 점수 변화", "66", () => expect(one).toContainText("55"), () => expect(one, "한 학생을 연 채로도").toContainText("66"));
});

test("우수자 명단: 저장이 가기 전에 옮겨 와도 방금 90점을 넘긴 학생이 들어 있고, 내린 학생은 빠짐(틀221)", async ({ page }) => {
  await openNaesin(page);
  const list = main(page).getByRole("table", { name: "우수자 명단" }).locator("tbody tr");
  await moveEarly(page, "우수자 명단", "97", () => expect(list).toHaveCount(1), async () => { await expect(list).toHaveCount(2); await expect(list.filter({ hasText: "97" })).toHaveCount(1); });
  await both(page, "late-honor");
  await moveEarly(page, "우수자 명단", "60", () => expect(list).toHaveCount(2), () => expect(list).toHaveCount(1));
});

test("기출 시험 목록: 작성자를 적은 시험은 그 이름, 적지 않은 시험은 다른 빈 칸처럼 '-'(틀222)", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/naesin/qinput?c=${S.c}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.sc}&g=2&e=${encodeURIComponent("1-중간")}`, 60_000);
  const who = page.getByLabel("총평 작성자", { exact: true });
  await expect(who).toBeEnabled();
  await Promise.all([page.waitForResponse((r) => r.url() === API && /"action":"anaCells?"/.test(r.request().postData() ?? "")), (async () => { await who.fill("가상작성자"); await who.blur(); })()]);
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "기출 시험 목록", exact: true }).click();
  const t = main(page).locator("table.t");
  await expect(t.locator("tbody tr")).toHaveCount(2);
  const at = (await t.locator("thead th").allInnerTexts()).findIndex((x) => x.trim().startsWith("작성자"));
  expect(at, "작성자 칸이 있음").toBeGreaterThan(0);
  const cell = (exam: string) => t.locator("tbody tr").filter({ hasText: exam }).locator("td, th").nth(at);
  await expect(cell("1학기 중간")).toHaveText("가상작성자");
  await expect(cell("1학기 기말")).toHaveText("-");
  await both(page, "paper-list-author");
});

// ---- 작업공간 B 의 AI 지시문 ----
const NAME = "4. 총평";
const row = (p: Page) => p.getByRole("table", { name: "AI 지시문 목록" }).locator("tbody tr").filter({ hasText: NAME });
const box = (p: Page) => p.getByRole("dialog", { name: `AI 지시문 · ${NAME}` });
const openIt = async (p: Page) => { await row(p).getByRole("button", { name: "고치기" }).click(); await expect(box(p)).toBeVisible(); };
/** 고친 채 창을 닫음(버릴지 물으면 버린다) */
async function shut(p: Page): Promise<void> {
  await box(p).getByRole("button", { name: "닫기" }).first().click();
  if (await p.locator("dialog[open]").count() > 1) await p.locator("dialog[open]").last().getByRole("button", { name: /버리|닫기/ }).last().click();
  await expect(box(p)).toHaveCount(0);
}
test("작업공간 B 의 AI 지시문: 다른 분이 먼저 고쳐 막힘 · 답을 잃어 막힘 → 다시 열면 최신 글이 보이고 저장됨. 작업공간 A 의 글은 그대로(틀243)", async ({ page, request }) => {
  const call = (action: string, body: J = {}, ws = "yonsei") => apiCall(request, action, body, S.T, ws);
  const now = async (ws = "yonsei") => { const p = ((await call("anaAiPrompts", {}, ws)).prompts as J[]).find((x) => x.key === "summary")!; return [p.version, p.content]; };
  await call("anaAiPromptSave", { key: "summary", content: "가상 작업공간 A 글", base: 0 }, "weiz");
  await call("anaAiPromptSave", { key: "summary", content: "가상 B 1판", base: 0 });
  await openAs(page, OWNER, "/#/yonsei/naesin/qsettings", 60_000);
  const text = box(page).getByLabel("지시문 글"), save = box(page).getByTestId("ai-prompt-save");
  await openIt(page);
  await expect(text).toHaveValue("가상 B 1판");
  await call("anaAiPromptSave", { key: "summary", content: "가상 다른 분의 B 2판", base: 1 });
  await text.fill("가상 내가 고친 B 글");
  await sent(page, "anaAiPromptSave", () => save.click());
  await expect(box(page).getByRole("alert")).toContainText("다시 열어 최신 글을 확인한 뒤 저장해 주세요");
  expect(await now(), "덮지 않음").toEqual([2, "가상 다른 분의 B 2판"]);
  await shut(page); await openIt(page);
  await expect(text).toHaveValue("가상 다른 분의 B 2판");
  await both(page, "prompt-reopen-b");
  const lost = await lostReply(page, "anaAiPromptSave");
  await text.fill("가상 답 잃은 B 3판"); await save.click();
  await expect.poll(() => lost.n).toBe(1);
  await expect(box(page).getByRole("alert")).toBeVisible();
  await shut(page); await openIt(page);
  await expect(text).toHaveValue("가상 답 잃은 B 3판");
  await text.fill("가상 이어서 고친 B 4판"); await save.click();
  await expect(box(page)).toHaveCount(0);
  expect(await now()).toEqual([4, "가상 이어서 고친 B 4판"]);
  expect((await now("weiz"))[1], "작업공간 A 는 그대로").toBe("가상 작업공간 A 글");
});
