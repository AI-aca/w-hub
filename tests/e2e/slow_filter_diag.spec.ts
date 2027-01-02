// 온라인 진단을 두 길로 걷는다: ① 시험지 · 응시 연도 · 학년 · 채점 상태로 거른 채 고치기 · 삭제 · 되살리기 · 확정 ② 저장 답을 붙들어 둔 채 다음 학생 · 다른 거름 · 다른 시험지로 옮김.
//   한 일은 누른 학생 · 누른 시험지에만 되고, 늦은 답이 지금 보는 목록을 덮지 않아야 한다. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("slow_filter_diag");
let call: (a: string, b?: J) => Promise<J>, n = 0;
const ck = () => `e2e${Date.now()}sf${n++}`;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext(), c = (a: string, b: J = {}) => apiCall(rq, a, b, S.T.owner, WS);
  S.T = await diagAccounts(rq, "sf");
  S.p = await diagPaper(rq, S.T.owner, "가상 늦은시험 하나", 40); S.p2 = await diagPaper(rq, S.T.owner, "가상 늦은시험 둘", 40);
  for (const g of ["중2", "중3"]) await c("diagClassesSave", { grade: g, stamp: "0", rows: [{ name: `가상${g}A반`, is_below: false }, { name: `가상${g}B반`, is_below: false }] });
  const q = S.p.q as number[], all = { [q[0]]: "2", [q[1]]: "1,3" };
  for (const nm of ["가상하나", "가상두리", "가상세찬", "가상네모"]) await diagTake(rq, S.T.de, S.p.pid, nm, { ...all, [q[3]]: "가상 작문 답" }, "가상중2A반"); // 서술형 답 → AI 키 없음 → 빈 점수
  for (const nm of ["가상다섯", "가상여섯"]) await diagTake(rq, S.T.de, S.p2.pid, nm, {}, "가상중2B반");
  for (const nm of ["가상지난하나", "가상지난두리", "가상지난세찬"]) await c("diagManualSave", { paper_id: S.p.pid, client_key: ck(), values: { taker_name: nm, grade: "중3", class_name: "가상중3A반", test_date: "2025-03-02", mode: "sections", items: {}, sections: { Reading: 1 } } });
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

const url = (scr: string, p?: number, q = "") => `/#/${WS}/diag/${scr}${p || q ? `?${[p ? `p=${p}` : "", q].filter(Boolean).join("&")}` : ""}`;
const enter = async (p: Page, scr: string, pid?: number, q = "") => { await openAs(p, "sf-dm@test.kr", url(scr, pid, q), 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
const dlg = (p: Page, name: string) => p.getByRole("dialog", { name, exact: true });
const paper = (p: Page, pid: number) => p.getByTestId("diag-paper-pick").selectOption(String(pid));
/** 계산 값이 바뀐다고 묻는 창이 뜨면 그대로 함(자료에 따라 안 뜨기도 함) */
const agree = async (p: Page) => { const d = p.locator("dialog.confirm"); if (await d.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) await d.locator(".btn.pri").click(); };
const toasts = (p: Page) => p.locator("#toasts");
const recs = async (pid: number, deleted = false) => ((await call("diagAttempts", { paper_id: pid, deleted })).rows as J[]);
const nameOf = (r: J[]) => r.map((x) => x.taker_name).sort();
const byName = async (pid: number, nm: string) => (await recs(pid)).find((r) => r.taker_name === nm)!;

test("1 응시 기록: 학년으로 거른 채 학년을 고치는 답을 붙든 사이 창이 잠김 → 그 줄만 빠지고 거른 것은 그대로 · 이어 다음 학생", async ({ page }) => {
  await enter(page, "attempts", S.p.pid);
  const list = page.getByTestId("diag-attempts"), row = (nm: string) => list.locator("tbody tr", { hasText: nm });
  await page.getByTestId("diag-att-grade").selectOption("중3"); await expect(list.locator("tbody tr")).toHaveCount(3);
  await row("가상지난하나").getByRole("button", { name: "가상지난하나 고치기" }).click();
  const d = dlg(page, "응시 기록 고치기"), h = await holdAnswers(page, ["diagAttemptSave"]);
  await d.getByTestId("diag-att-grade-in").selectOption("중2"); await d.getByTestId("diag-att-class").selectOption("가상중2B반");
  await d.getByTestId("diag-att-save").click(); await h.wait(1);
  await page.keyboard.press("Escape"); await page.waitForTimeout(300); await expect.soft(d, "답을 기다리는 동안 닫히지 않음").toBeVisible();
  await h.free(); await expect(d).toHaveCount(0, LOAD);
  await expect.soft(list.locator("tbody tr")).toHaveCount(2); await expect.soft(row("가상지난하나")).toHaveCount(0); await expect.soft(page.getByTestId("diag-att-grade")).toHaveValue("중3");
  await row("가상지난세찬").getByRole("button", { name: "가상지난세찬 고치기" }).click(); await expect.soft(d.getByTestId("diag-att-name"), "다음 창은 누른 학생").toHaveValue("가상지난세찬");
  await d.getByTestId("diag-att-class").selectOption("가상중3B반"); await d.getByTestId("diag-att-save").click(); await expect(d).toHaveCount(0, LOAD);
  const of = async (nm: string) => { const r = await byName(S.p.pid, nm); return [r.grade_at, r.class_name]; };
  expect.soft([await of("가상지난하나"), await of("가상지난두리"), await of("가상지난세찬")]).toEqual([["중2", "가상중2B반"], ["중3", "가상중3A반"], ["중3", "가상중3B반"]]);
  await quiet(page, "부딪힘 글 없음");
});

test("2 응시 기록: 거른 채 모두 고르기 → 보이는 줄만 삭제 · 삭제 답을 붙든 채 거름을 바꿈 → 바꾼 거름대로", async ({ page }) => {
  await enter(page, "attempts", S.p.pid);
  const list = page.getByTestId("diag-attempts"), before = nameOf(await recs(S.p.pid));
  await page.getByTestId("diag-att-year").selectOption("2025"); await page.getByTestId("diag-att-grade").selectOption("중3"); await expect(list.locator("tbody tr")).toHaveCount(2);
  await page.getByTestId("diag-att-all").check(); await expect(page.getByTestId("diag-att-bulk")).toHaveText("고른 2건 삭제");
  const h = await holdAnswers(page, ["diagAttemptDelete"]);
  await page.getByTestId("diag-att-bulk").click(); await dlg(page, "고른 기록 삭제").getByRole("button", { name: "삭제", exact: true }).click(); await h.wait(1);
  await page.getByTestId("diag-att-grade").selectOption("중2"); await page.getByTestId("diag-att-year").selectOption("");
  await h.free(); await expect(toasts(page)).toContainText("2건 삭제했습니다.", LOAD);
  await expect.soft(page.getByTestId("diag-att-grade")).toHaveValue("중2"); await expect.soft(list.locator("tbody tr")).toHaveCount(5);
  expect.soft(nameOf(await recs(S.p.pid)), "거른 밖의 기록은 그대로").toEqual(before.filter((x) => !["가상지난두리", "가상지난세찬"].includes(x)));
  await quiet(page, "부딪힘 글 없음");
});

test("3 응시 기록: 삭제 답을 붙든 채 [삭제한 기록 보기] → 답이 온 뒤에도 삭제한 기록만 보임 · 되살리기 답을 붙든 채 접어도 같음", async ({ page }) => {
  await enter(page, "attempts", S.p.pid);
  const list = page.getByTestId("diag-attempts"), row = (nm: string) => list.locator("tbody tr", { hasText: nm });
  await row("가상네모").getByTestId("diag-att-pick").check();
  let h = await holdAnswers(page, ["diagAttemptDelete"]);
  await page.getByTestId("diag-att-bulk").click(); await dlg(page, "고른 기록 삭제").getByRole("button", { name: "삭제", exact: true }).click(); await h.wait(1);
  await page.getByRole("button", { name: "삭제한 기록 보기", exact: true }).click(); await expect(row("가상네모"), "서버에는 이미 지워짐").toBeVisible(LOAD);
  await h.free(); await expect(toasts(page)).toContainText("1건 삭제했습니다.", LOAD); await page.waitForTimeout(500);
  await shot(page, "3_삭제한기록보기");
  await expect.soft(row("가상하나"), "살아 있는 기록이 삭제한 기록처럼 보이지 않음").toHaveCount(0);
  await expect.soft(row("가상네모"), "방금 지운 기록이 삭제한 기록에 보임").toHaveCount(1);
  await page.getByRole("button", { name: "다시 불러오기", exact: true }).click(); await expect(row("가상네모")).toHaveCount(1, LOAD); await expect(row("가상하나")).toHaveCount(0);
  await row("가상네모").getByTestId("diag-att-pick").check();
  h = await holdAnswers(page, ["diagAttemptDelete"]);
  await page.getByTestId("diag-att-bulk").click(); await dlg(page, "고른 기록 되살리기").getByRole("button", { name: "되살리기", exact: true }).click(); await h.wait(1);
  await page.getByRole("button", { name: "삭제한 기록 접기", exact: true }).click(); await expect(row("가상하나")).toBeVisible(LOAD);
  await h.free(); await expect(toasts(page)).toContainText("1건 되살렸습니다.", LOAD); await page.waitForTimeout(500);
  await shot(page, "3_접은뒤");
  await expect.soft(row("가상하나"), "접은 뒤에는 살아 있는 기록").toHaveCount(1); await expect.soft(row("가상네모")).toHaveCount(1);
  await quiet(page, "부딪힘 글 없음");
});

test("4 응시 기록: 삭제 답을 붙든 채 시험지를 바꿔 다른 기록을 고름 → 바꾼 시험지의 목록 · 고른 것은 그대로", async ({ page }) => {
  await enter(page, "attempts", S.p.pid);
  const list = page.getByTestId("diag-attempts"), row = (nm: string) => list.locator("tbody tr", { hasText: nm });
  await row("가상네모").getByTestId("diag-att-pick").check();
  const h = await holdAnswers(page, ["diagAttemptDelete"]);
  await page.getByTestId("diag-att-bulk").click(); await dlg(page, "고른 기록 삭제").getByRole("button", { name: "삭제", exact: true }).click(); await h.wait(1);
  await paper(page, S.p2.pid); await expect(row("가상다섯")).toBeVisible(LOAD); await row("가상여섯").getByTestId("diag-att-pick").check();
  await h.free(); await expect(toasts(page)).toContainText("1건 삭제했습니다.", LOAD); await page.waitForTimeout(500);
  await expect.soft(list.locator("tbody tr")).toHaveCount(2); await expect.soft(row("가상하나"), "앞 시험지의 기록이 보이지 않음").toHaveCount(0);
  await expect.soft(row("가상여섯").getByTestId("diag-att-pick"), "기다리는 동안 고른 줄이 말없이 풀리지 않음").toBeChecked();
  expect.soft([nameOf(await recs(S.p2.pid)), nameOf(await recs(S.p.pid, true)).includes("가상네모")]).toEqual([["가상다섯", "가상여섯"], true]);
  await shot(page, "4_시험지바꾼뒤");
});

const sheet = (p: Page) => p.getByTestId("diag-grade-dlg");
const grades = async (nm: string) => { const g = await call("diagGradeGet", { attempt_id: (await byName(S.p.pid, nm)).id }); return [g.attempt.grade_status, (g.items as J[]).find((i) => String(i.no) === "4")!.score]; };
test("5 채점 관리: 상태로 거른 채 확정 답을 붙든 사이 창이 잠김 → 그 줄만 빠지고 거른 것은 그대로 · 이어 다음 학생 확정", async ({ page }) => {
  await enter(page, "grading", S.p.pid);
  const list = page.getByTestId("diag-grading"), row = (nm: string) => list.locator("tbody tr", { hasText: nm }), filter = page.getByRole("group", { name: "채점 상태" }).getByRole("button", { name: "채점 중", exact: true });
  await filter.click(); await expect(row("가상하나")).toBeVisible(LOAD); const total = await list.locator("tbody tr").count();
  await row("가상하나").getByRole("button", { name: "가상하나 채점하기" }).click(); await expect(sheet(page)).toContainText("가상하나", LOAD);
  const h = await holdAnswers(page, ["diagGradeSave"]);
  await page.getByTestId("diag-score-4").fill("3"); await page.getByTestId("diag-grade-confirm").click(); await h.wait(1);
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  const stay = await sheet(page).count(); console.log("5 답을 기다리는 동안 창", stay ? "그대로" : "닫힘 또는 물음");
  await shot(page, "5_기다리는중"); await h.free(); await expect(toasts(page)).toContainText("확정했습니다.", LOAD);
  while (await page.getByRole("dialog").count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(250); }
  await expect.soft(row("가상하나"), "확정한 줄은 '채점 중'에서 빠짐").toHaveCount(0, LOAD); await expect.soft(list.locator("tbody tr")).toHaveCount(total - 1); await expect.soft(filter).toHaveAttribute("aria-pressed", "true");
  await row("가상두리").getByRole("button", { name: "가상두리 채점하기" }).click(); await expect(sheet(page)).toContainText("가상두리", LOAD); await expect.soft(page.getByTestId("diag-score-4"), "앞 학생에게 친 점수가 보이지 않음").toHaveValue("");
  await page.getByTestId("diag-score-4").fill("1"); await page.getByTestId("diag-grade-confirm").click(); await expect(row("가상두리")).toHaveCount(0, LOAD);
  expect.soft([await grades("가상하나"), await grades("가상두리"), (await grades("가상세찬"))[1]]).toEqual([["confirmed", 3], ["confirmed", 1], null]);
  await quiet(page, "부딪힘 글 없음");
});

test("6 채점 관리: [채점하기] 답이 오기 전에 다른 학생의 [채점하기]를 누름 → 나중에 누른 학생의 창 하나만", async ({ page }) => {
  await enter(page, "grading", S.p.pid);
  const row = (nm: string) => page.getByTestId("diag-grading").locator("tbody tr", { hasText: nm });
  await expect(row("가상두리")).toBeVisible(LOAD);
  const h = await holdAnswers(page, ["diagGradeGet"]);
  await row("가상두리").getByRole("button", { name: "가상두리 채점하기" }).click(); await row("가상세찬").getByRole("button", { name: "가상세찬 채점하기" }).click(); await h.wait(2);
  await h.free(); await expect(sheet(page).first()).toBeVisible(LOAD); await page.waitForTimeout(500); await shot(page, "6_두번누름");
  await expect.soft(sheet(page)).toHaveCount(1); await expect.soft(sheet(page), "나중에 누른 학생").toContainText("가상세찬");
});

test("8 응시 관리: 못 쓰게 하는 답을 붙든 채 시험지를 바꿈 → 바꾼 시험지의 목록 그대로 · 누른 코드만 못 쓰게", async ({ page, request }) => {
  for (const [p, nm] of [[S.p.pid, "가상코드하나"], [S.p.pid, "가상코드두리"], [S.p2.pid, "가상코드세찬"]] as [number, string][]) await diagIssue(request, S.T.de, p, nm);
  await enter(page, "sessions", S.p.pid);
  const list = page.locator("main table").last(), row = (nm: string) => list.locator("tbody tr", { hasText: nm });
  const h = await holdAnswers(page, ["diagSessionRevoke"]);
  await row("가상코드하나").getByRole("button", { name: "가상코드하나 코드 못 쓰게 하기" }).click(); await dlg(page, "코드 못 쓰게 하기").getByRole("button", { name: "못 쓰게 하기", exact: true }).click(); await h.wait(1);
  await paper(page, S.p2.pid); await expect(row("가상코드세찬")).toBeVisible(LOAD);
  await h.free(); await expect(toasts(page)).toContainText("코드를 못 쓰게 했습니다.", LOAD); await page.waitForTimeout(500);
  await expect.soft(row("가상코드세찬")).toHaveCount(1); await expect.soft(row("가상코드두리"), "앞 시험지의 목록이 덮지 않음").toHaveCount(0);
  const st = async (p: number, nm: string) => ((await call("diagSessions", { paper_id: p, want: 200 })).rows as J[]).find((r) => r.taker_name === nm)!.status;
  expect.soft([await st(S.p.pid, "가상코드하나"), await st(S.p.pid, "가상코드두리"), await st(S.p2.pid, "가상코드세찬")]).toEqual(["revoked", "open", "open"]);
  await quiet(page, "부딪힘 글 없음");
});

test("9 설정: 학급 평균 저장 답을 붙든 채 더 고치고 학년을 바꾸려 함 → 저장한 학년에만 · 더 고친 것은 남음", async ({ page }) => {
  await enter(page, "settings", undefined, "t=avg");
  const g = page.getByTestId("diag-avg-grade"), at = (c: string, k: string) => page.getByLabel(`${c} ${k}`, { exact: true });
  await g.selectOption("중2"); await at("가상중2A반", "Listening").fill("2");
  const h = await holdAnswers(page, ["diagClassAvgSave"]);
  await page.getByTestId("diag-avg-save").click(); await agree(page); await h.wait(1);
  await at("가상중2B반", "Reading").fill("1"); // 기다리는 동안 다음 줄
  await g.selectOption("중3"); await page.waitForTimeout(300);
  await expect.soft(g, "저장이 끝나기 전에는 학년이 그대로").toHaveValue("중2"); console.log("9 학년을 바꾸려 할 때", (await toasts(page).innerText()).replace(/\s+/g, " "));
  await h.free(); await expect(toasts(page)).toContainText("저장", LOAD); await page.waitForTimeout(500);
  await expect.soft(at("가상중2A반", "Listening")).toHaveValue("2"); await expect.soft(at("가상중2B반", "Reading"), "기다리는 동안 친 값").toHaveValue("1");
  await page.getByTestId("diag-avg-save").click(); await agree(page); await expect.poll(async () => ((await call("diagClassAvg")).avgs as J[]).find((a) => a.class_name === "가상중2B반")?.reading ?? null, LOAD).toBe(1); await page.waitForTimeout(700);
  await g.selectOption("중3"); await expect.soft(at("가상중3A반", "Listening"), "다른 학년은 빈 채").toHaveValue("");
  const avgs = (await call("diagClassAvg")).avgs as J[], v = (gr: string, c: string, k: string) => avgs.find((a) => a.grade === gr && a.class_name === c)?.[k] ?? null;
  expect.soft([v("중2", "가상중2A반", "listening"), v("중2", "가상중2B반", "reading"), v("중3", "가상중3A반", "listening")]).toEqual([2, 1, null]);
  await quiet(page, "내 앞 저장을 다른 분의 것으로 보지 않음");
});

test("9-2 설정: 학급 목록 저장 답을 붙든 채 다음 학급 이름을 고침 → 둘 다 남고 그 학년에만", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("settings"), 45_000); await listen(page); await expect(page.getByTestId("diag-grade")).toBeVisible(LOAD);
  await page.getByTestId("diag-grade").selectOption("중3"); const c = (i: number) => page.getByLabel(`${i}번째 학급 이름`, { exact: true });
  await c(1).fill("가상새A반");
  const h = await holdAnswers(page, ["diagClassesSave"]);
  await page.getByTestId("diag-classes-save").click(); await agree(page); await h.wait(1);
  await c(2).fill("가상새B반"); await h.free(); await expect(toasts(page)).toContainText("저장", LOAD); await page.waitForTimeout(500);
  await expect.soft(c(1)).toHaveValue("가상새A반"); await expect.soft(c(2), "기다리는 동안 친 이름").toHaveValue("가상새B반");
  await page.getByTestId("diag-classes-save").click(); await agree(page); await expect.poll(async () => (((await call("diagClasses")).grades as J[]).find((y) => y.grade === "중3")!.rows as J[]).length, LOAD).toBe(2); await page.waitForTimeout(700);
  const gs = (await call("diagClasses")).grades as J[], nm = (x: string) => (gs.find((y) => y.grade === x)!.rows as J[]).map((r) => r.name);
  expect.soft([nm("중2"), nm("중3")]).toEqual([["가상중2A반", "가상중2B반"], ["가상새A반", "가상새B반"]]);
  await quiet(page, "내 앞 저장을 다른 분의 것으로 보지 않음");
});

const qs = async (pid: number) => ((await call("bankQuestions", { paper_id: pid })).questions as J[]).sort((a, b) => a.no - b.no).map((q) => String(q.title_html).replace(/<[^>]*>/g, ""));
test("11 문항 관리: 차례를 바꾸는 답을 붙든 채 시험지를 바꿈 → 바꾼 시험지의 문항 그대로 · 누른 시험지만 차례가 바뀜", async ({ page }) => {
  await call("bankQuestionSave", { paper_id: S.p2.pid, client_key: ck(), values: { section: "Reading", qtype: "주관형", difficulty: "중", score: 1, title_html: "가상 둘째시험에만 있는 질문", answer: "가상" } });
  const a = await qs(S.p.pid), b = await qs(S.p2.pid);
  await openAs(page, "owner@test.kr", url("questions", S.p.pid), 45_000); await listen(page);
  const rows = page.getByTestId("diag-questions").locator("tbody tr"); await expect(rows).toHaveCount(4, LOAD);
  const h = await holdAnswers(page, ["bankQuestionMove"]);
  await page.getByRole("button", { name: "1번 아래로", exact: true }).click(); await h.wait(1);
  await paper(page, S.p2.pid); await expect(rows, "바꾼 시험지의 문항").toHaveCount(5, LOAD);
  await h.free(); await page.waitForTimeout(1000); await shot(page, "11_문항_시험지바꾼뒤");
  await expect.soft(rows, "늦은 답이 바꾼 시험지의 문항을 덮지 않음").toHaveCount(5); await expect.soft(rows.last()).toContainText("가상 둘째시험에만 있는 질문");
  expect.soft([await qs(S.p.pid), await qs(S.p2.pid)]).toEqual([[a[1], a[0], a[2], a[3]], b]);
  await quiet(page, "부딪힘 글 없음");
});

test("11-2 문항 관리: 그 늦은 답이 온 뒤 [고치기]로 저장 → 지금 보는 시험지의 문항만 고쳐짐(서버에 든 값)", async ({ page }) => {
  const a = await qs(S.p.pid), b = await qs(S.p2.pid);
  await openAs(page, "owner@test.kr", url("questions", S.p.pid), 45_000); await listen(page);
  const rows = page.getByTestId("diag-questions").locator("tbody tr"); await expect(rows).toHaveCount(a.length, LOAD);
  const h = await holdAnswers(page, ["bankQuestionMove"]);
  await page.getByRole("button", { name: "3번 아래로", exact: true }).click(); await h.wait(1);
  await paper(page, S.p2.pid); await expect(rows).toHaveCount(b.length, LOAD);
  await h.free(); await page.waitForTimeout(1000); await expect(page.getByTestId("diag-paper-pick")).toHaveValue(String(S.p2.pid));
  await page.getByRole("button", { name: "1번 고치기", exact: true }).click(); const d = dlg(page, "1번 문항 고치기");
  await d.getByTestId("diag-q-title").fill("가상 둘째시험의 첫 질문"); await shot(page, "11_2_고치는창"); await d.getByTestId("diag-q-save").click(); await agree(page); await expect(d).toHaveCount(0, LOAD);
  expect.soft(await qs(S.p2.pid), "지금 보는 시험지(둘)의 1번이 고쳐짐").toEqual(["가상 둘째시험의 첫 질문", ...b.slice(1)]);
  expect.soft(await qs(S.p.pid), "앞 시험지(하나)는 차례만 바뀌고 글은 그대로").toEqual([a[0], a[1], a[3], a[2]]);
});

test("11-3 문항 관리: [위로]의 답을 붙든 채 시험지를 바꿈 · 바꾼 시험지의 목록이 그 답보다 늦게 와도 → 바꾼 시험지의 문항", async ({ page }) => {
  const a = await qs(S.p.pid), b = await qs(S.p2.pid);
  await openAs(page, "owner@test.kr", url("questions", S.p.pid), 45_000); await listen(page);
  const rows = page.getByTestId("diag-questions").locator("tbody tr"); await expect(rows).toHaveCount(a.length, LOAD);
  const h = await holdAnswers(page, ["bankQuestionMove"]), g = await holdAnswers(page, ["bankQuestions"]);
  await page.getByRole("button", { name: "2번 위로", exact: true }).click(); await h.wait(1);
  await paper(page, S.p2.pid); await g.wait(1);
  await h.free(); await page.waitForTimeout(700); await shot(page, "11_3_위로답이먼저온때");
  await expect.soft(rows.filter({ hasText: a[3] }), "새 목록을 기다리는 동안 앞 시험지의 문항이 보이지 않음").toHaveCount(0);
  await g.free(); await page.waitForTimeout(1000);
  await expect.soft(rows, "바꾼 시험지의 문항").toHaveCount(b.length); await expect.soft(rows.last()).toContainText("가상 둘째시험에만 있는 질문");
  expect.soft([await qs(S.p.pid), await qs(S.p2.pid)]).toEqual([[a[1], a[0], a[2], a[3]], b]);
  await quiet(page, "부딪힘 글 없음");
});

test("12 문항 · 시험지 창: 저장하는 답을 붙든 사이 창이 잠김 → 답이 온 뒤 다음 문항 · 다음 시험지는 제 값", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("questions", S.p2.pid), 45_000); await listen(page);
  const before = await qs(S.p2.pid), q3 = dlg(page, "3번 문항 고치기"), q4 = dlg(page, "4번 문항 고치기");
  await page.getByRole("button", { name: "3번 고치기", exact: true }).click(); await q3.getByTestId("diag-q-title").fill("가상 고친 셋째 질문");
  let h = await holdAnswers(page, ["bankQuestionSave"]);
  await q3.getByTestId("diag-q-save").click(); await h.wait(1);
  await page.keyboard.press("Escape"); await page.waitForTimeout(300); console.log("12 문항 창", await page.getByRole("dialog").count(), (await page.getByRole("dialog").last().innerText().catch(() => "")).slice(0, 80).replace(/\s+/g, " "));
  await h.free(); await expect(q3).toHaveCount(0, LOAD); await expect.soft(page.getByRole("dialog"), "저장된 뒤 남은 물음 없음").toHaveCount(0);
  await page.getByRole("button", { name: "4번 고치기", exact: true }).click(); await expect.soft(q4.getByTestId("diag-q-title")).toHaveText(before[3]);
  await q4.getByTestId("diag-q-title").fill("가상 고친 넷째 질문"); await q4.getByTestId("diag-q-save").click(); await expect(q4).toHaveCount(0, LOAD);
  expect.soft(await qs(S.p2.pid)).toEqual([before[0], before[1], "가상 고친 셋째 질문", "가상 고친 넷째 질문", before[4]]);
  await page.evaluate((u) => { location.hash = u; }, url("papers").slice(1));
  const list = page.getByTestId("diag-papers"), box = dlg(page, "시험지 고치기"), set = (nm: string) => list.locator("tr", { hasText: nm }).getByRole("button", { name: /설정$/ }).click();
  await set("가상 늦은시험 하나"); await box.getByTestId("diag-paper-name").fill("가상 고친시험 하나");
  h = await holdAnswers(page, ["bankPaperSave"]);
  await box.getByTestId("diag-paper-save").click(); await h.wait(1); await page.keyboard.press("Escape"); await page.waitForTimeout(300); await h.free(); await expect(box).toHaveCount(0, LOAD);
  await set("가상 늦은시험 둘"); await expect.soft(box.getByTestId("diag-paper-name"), "다음 시험지의 이름").toHaveValue("가상 늦은시험 둘");
  await box.getByLabel("대상 학년").fill("중3"); await box.getByTestId("diag-paper-save").click(); await expect(box).toHaveCount(0, LOAD);
  const ps = (await call("bankPapers")).rows as J[], of = (id: number) => { const x = ps.find((y) => y.id === id)!; return [x.name, x.target_grade]; };
  expect.soft([of(S.p.pid), of(S.p2.pid)]).toEqual([["가상 고친시험 하나", "중2"], ["가상 늦은시험 둘", "중3"]]);
  await quiet(page, "부딪힘 글 없음");
});
