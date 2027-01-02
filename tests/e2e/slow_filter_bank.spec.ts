// 온라인 진단의 문제은행 · 통계 · 되살리기를 답이 늦은 채 걷는다: 시험지 복사 · 삭제 · 비우기 · 학생 기록 비우기, 문항 · 묶음 · 붙여 넣기 · 되살리기 상자, 낱말 설정, 직접 넣은 점수 고치기, 거른 채 되살리기, 성적표 앞/뒤 학생, 통계.
//   '닫아도 저장은 끝까지 됩니다'에서 [닫기]를 고르고 다른 시험지로 옮긴 뒤 답이 와도, 지금 보는 시험지 · 지금 치던 것이 바뀌지 않아야 한다. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { type Held, holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("slow_filter_bank");
let call: (a: string, b?: J) => Promise<J>, n = 0, one: { pid: number; q: number[] }, two: { pid: number; q: number[] };
const ck = () => `e2e${Date.now()}sb${n++}`;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "sb");
  await apiCall(rq, "diagClassesSave", { grade: "중2", names: ["가상중2A반", "가상중2B반"], orig: [] }, S.T.owner, WS).catch(() => null);
  await rq.dispose();
});
/** 걸음마다 새 시험지 둘(문항 넷씩) — 앞 걸음이 다음 걸음의 자료를 바꾸지 않게 */
test.beforeEach(async ({ request, page }, info) => {
  call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS);
  const k = info.title.split(" ")[0];
  one = await diagPaper(request, S.T.owner, `가상 은행${k} 하나`, 40); two = await diagPaper(request, S.T.owner, `가상 은행${k} 둘`, 40);
  await call("bankQuestionSave", { paper_id: two.pid, client_key: ck(), values: { section: "Reading", qtype: "주관형", difficulty: "중", score: 1, title_html: "가상 둘째에만", answer: "가상" } });
  await page.setViewportSize({ width: 1707, height: 897 });
});

const url = (scr: string, p?: number, q = "") => `/#/${WS}/diag/${scr}${p || q ? `?${[p ? `p=${p}` : "", q].filter(Boolean).join("&")}` : ""}`;
const enter = async (p: Page, scr: string, pid?: number, q = "") => { await openAs(p, OWNER, url(scr, pid, q), 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
const to = async (p: Page, scr: string, pid?: number, q = "") => { await p.evaluate((u) => { location.hash = u; }, url(scr, pid, q).slice(1)); await p.waitForTimeout(300); };
const dlg = (p: Page, name: string | RegExp) => p.getByRole("dialog", { name, exact: true });
const paper = (p: Page, pid: number) => p.getByTestId("diag-paper-pick").selectOption(String(pid));
const now = (p: Page) => p.getByTestId("diag-paper-pick");
const agree = async (p: Page) => { const d = p.locator("dialog.confirm"); if (await d.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) await d.locator(".btn.pri, .btn.bad").last().click(); };
const toasts = (p: Page) => p.locator("#toasts");
const qs = async (pid: number) => ((await call("bankQuestions", { paper_id: pid })).questions as J[]).sort((a, b) => a.no - b.no).map((q) => String(q.title_html).replace(/<[^>]*>/g, ""));
const recs = async (pid: number, deleted = false) => ((await call("diagAttempts", { paper_id: pid, deleted })).rows as J[]).map((r) => r.taker_name as string).sort();
const ALL4 = ["가상 듣기 질문", "가상 문법 질문", "가상 독해 질문", "가상 작문 질문"];
/** 답을 기다리는 창을 [닫기]로 닫음('닫아도 저장은 끝까지 됩니다') */
const shutNow = async (p: Page, h: Held) => {
  await h.wait(1); await p.keyboard.press("Escape"); const d = dlg(p, "닫을까요?"); await expect(d).toBeVisible({ timeout: 5_000 }); await d.getByRole("button", { name: "닫기", exact: true }).last().click();
  await expect(p.getByRole("dialog")).toHaveCount(0, { timeout: 5_000 });
};
const rows = (p: Page) => p.getByTestId("diag-questions").locator("tbody tr");

test("1 시험지 복사 · 새 시험지: 답을 기다리는 창을 닫고 다른 시험지에서 점수를 치는 중에 답이 옴 → 고른 시험지 · 친 것 그대로", async ({ page }) => {
  await enter(page, "papers");
  for (const kind of ["복사", "새로"]) {
    await to(page, "papers"); await expect(page.getByTestId("diag-papers")).toBeVisible(LOAD);
    const h = await holdAnswers(page, [kind === "복사" ? "bankPaperCopy" : "bankPaperSave"]);
    if (kind === "복사") {
      await page.getByTestId("diag-papers").locator("tr", { hasText: "가상 은행1 하나" }).first().getByRole("button", { name: /설정$/ }).click(); await page.getByTestId("diag-paper-copy").click();
      await page.getByTestId("diag-copy-name").fill("가상 은행1 복사본"); await page.getByTestId("diag-copy-go").click();
    } else { await page.getByTestId("diag-paper-new").click(); await page.getByTestId("diag-paper-name").fill("가상 은행1 새것"); await page.getByTestId("diag-paper-save").click(); }
    await shutNow(page, h);
    await to(page, "manual", two.pid); await expect(now(page)).toHaveValue(String(two.pid), LOAD); await page.getByTestId("diag-man-sections").click(); await page.getByTestId("diag-man-name").fill("가상치던학생"); await page.getByLabel("듣기 점수", { exact: true }).fill("2");
    await h.free(); await page.waitForTimeout(1500); await shot(page, `1_${kind}_답이온뒤`);
    await expect.soft(now(page), `${kind}: 고른 시험지가 말없이 바뀌지 않음`).toHaveValue(String(two.pid)); await expect.soft(page.getByTestId("diag-man-name"), `${kind}: 치던 이름`).toHaveValue("가상치던학생"); await expect.soft(page.getByLabel("듣기 점수", { exact: true })).toHaveValue("2");
    await page.getByTestId("diag-man-name").fill(""); await page.getByLabel("듣기 점수", { exact: true }).fill("");
  }
  const ps = ((await call("bankPapers")).rows as J[]).filter((x) => String(x.name).startsWith("가상 은행1")).map((x) => [x.name, x.q_count]).sort();
  expect.soft(ps).toEqual([["가상 은행1 둘", 5], ["가상 은행1 복사본", 4], ["가상 은행1 새것", 0], ["가상 은행1 하나", 4]].sort());
});

test("2 시험지 삭제 · 되살리기: 삭제한 시험지를 펼친 채 답이 늦음 → 펼친 목록에도 바로 · 되살리는 동안 접거나 다른 화면에 다녀와도 맞음", async ({ page }) => {
  await enter(page, "papers"); await page.getByRole("button", { name: "삭제한 시험지 보기" }).click();
  const gone = page.getByTestId("diag-papers-deleted"), live = page.getByTestId("diag-papers"); await expect(gone).toBeVisible(LOAD);
  let h = await holdAnswers(page, ["bankPaperDelete"]);
  await live.locator("tr", { hasText: "가상 은행2 하나" }).getByRole("button", { name: /설정$/ }).click(); await dlg(page, "시험지 고치기").getByRole("button", { name: "삭제", exact: true }).click(); await dlg(page, "시험지 삭제").getByRole("button", { name: "삭제", exact: true }).click(); await h.wait(1);
  await expect.soft(dlg(page, "시험지 고치기").getByRole("button", { name: "비우기", exact: true }), "답을 기다리는 동안 다른 단추가 잠김").toBeDisabled();
  await h.free(); await expect(live.locator("tr", { hasText: "가상 은행2 하나" })).toHaveCount(0, LOAD); await expect.soft(gone.locator("tr", { hasText: "가상 은행2 하나" }), "펼친 삭제 목록에 바로 보임").toHaveCount(1); await shot(page, "2_삭제한뒤");
  await page.getByRole("button", { name: "삭제한 시험지 접기" }).click(); await page.getByRole("button", { name: "삭제한 시험지 보기" }).click(); await expect(gone.locator("tr", { hasText: "가상 은행2 하나" })).toHaveCount(1, LOAD);
  h = await holdAnswers(page, ["bankPaperRestore"]);
  await gone.locator("tr", { hasText: "가상 은행2 하나" }).getByRole("button", { name: "되살리기" }).click(); await h.wait(1);
  await page.getByRole("button", { name: "삭제한 시험지 접기" }).click(); await to(page, "questions", two.pid); await expect(rows(page)).toHaveCount(5, LOAD);
  await h.free(); await expect(toasts(page)).toContainText("되살렸습니다.", LOAD); await page.waitForTimeout(800);
  await expect.soft(now(page)).toHaveValue(String(two.pid)); await expect.soft(rows(page)).toHaveCount(5);
  await to(page, "papers"); await expect.soft(live.locator("tr", { hasText: "가상 은행2 하나" })).toHaveCount(1, LOAD); await expect.soft(gone, "접은 것은 접힌 채").toHaveCount(0);
  await quiet(page, "부딪힘 · 실패 글 없음");
});

test("3 시험지 비우기 · 학생 기록 비우기: 답이 늦은 사이 창을 닫고 다른 시험지로 → 누른 시험지만 비워지고 되살리면 그대로", async ({ page, request }) => {
  for (const p of [one, two]) await diagTake(request, S.T.de, p.pid, `가상응시${p === one ? "하나" : "둘"}`, {});
  await enter(page, "papers");
  const set = async () => { await page.getByTestId("diag-papers").locator("tr", { hasText: "가상 은행3 하나" }).getByRole("button", { name: /설정$/ }).click(); return dlg(page, "시험지 고치기"); };
  let h = await holdAnswers(page, ["bankRecordsClear"]);
  await set(); await page.getByTestId("diag-records-open").click(); await h.wait(1); await h.free(); // 먼저 셈
  await page.getByTestId("diag-records-name").fill("가상 은행3 하나"); h = await holdAnswers(page, ["bankRecordsClear"]); await page.getByTestId("diag-records-go").click(); await shutNow(page, h);
  await to(page, "attempts", two.pid); const at = page.getByTestId("diag-attempts"); await expect(at).toContainText("가상응시둘", LOAD);
  await h.free(); await expect(toasts(page)).toContainText("비웠습니다", LOAD); await page.waitForTimeout(500); await expect.soft(at).toContainText("가상응시둘"); await expect.soft(at).not.toContainText("가상응시하나");
  expect.soft([await recs(one.pid), await recs(two.pid)]).toEqual([[], ["가상응시둘"]]);
  await to(page, "papers"); const c = await holdAnswers(page, ["bankPaperClear"]); const d = await set(); await d.getByRole("button", { name: "비우기", exact: true }).click(); await agree(page); await c.wait(1).catch(() => null); if (!c.hit.length) await agree(page); await shutNow(page, c);
  await to(page, "questions", two.pid); await expect(rows(page)).toHaveCount(5, LOAD); await c.free(); await expect(toasts(page)).toContainText("시험지를 비웠습니다.", LOAD); await page.waitForTimeout(800);
  await expect.soft(rows(page), "보는 시험지의 문항은 그대로").toHaveCount(5); expect.soft([await qs(one.pid), (await qs(two.pid)).length]).toEqual([[], 5]);
  await paper(page, one.pid); await expect(page.getByTestId("diag-q-trash")).toBeVisible(LOAD); await page.getByTestId("diag-q-trash").click();
  const t = page.getByTestId("diag-trash"); await expect(t.locator("tbody tr")).toHaveCount(2, LOAD);
  const r = await holdAnswers(page, ["bankTrashRestore"]); await t.locator("tr", { hasText: "시험지 비우기" }).getByTestId("diag-trash-restore").click(); await r.wait(1);
  for (const x of await t.getByTestId("diag-trash-restore").all()) await expect.soft(x, "답을 기다리는 동안 잠김").toBeDisabled();
  await shutNow(page, r); await paper(page, two.pid); await expect(rows(page)).toHaveCount(5, LOAD); await r.free(); await expect(toasts(page)).toContainText("되살렸습니다.", LOAD); await page.waitForTimeout(800);
  await expect.soft(rows(page)).toHaveCount(5); await expect.soft(rows(page).last()).toContainText("가상 둘째에만"); expect.soft(await qs(one.pid)).toEqual(ALL4);
  await quiet(page, "부딪힘 · 실패 글 없음");
});

const ADD: [string, string, (p: Page) => Promise<void>, string[]][] = [
  ["4 새 문항", "bankQuestionSave", async (p) => { await p.getByTestId("diag-q-new").click(); const d = dlg(p, "새 문항"); await d.getByTestId("diag-q-title").fill("가상 새로 더한 질문"); await d.getByTestId("diag-q-choice-1").fill("가상 보기"); await d.getByLabel("보기 1 정답").check(); await d.getByTestId("diag-q-save").click(); }, [...ALL4, "가상 새로 더한 질문"]],
  ["5 붙여 넣어 추가", "bankQuestionBulk", async (p) => { await p.getByTestId("diag-paste-new").click(); const d = dlg(p, "붙여 넣어 한꺼번에 추가"); await d.getByTestId("diag-paste-text").fill("1. 가상 붙인 질문\n① 하나\n② 둘\n정답: ②"); await d.getByTestId("diag-paste-save").click(); }, [...ALL4, "가상 붙인 질문"]],
  ["6 새 묶음", "bankBundleSave", async (p) => { await p.getByTestId("diag-b-new").click(); const d = dlg(p, "새 묶음"); await d.getByTestId("diag-b-title").fill("가상 늦은 묶음"); await d.getByLabel("2번 묶기").check(); await d.getByTestId("diag-b-save").click(); }, ALL4],
  ["7 문항 삭제", "bankQuestionDelete", async (p) => { await p.getByRole("button", { name: "2번 고치기", exact: true }).click(); await dlg(p, "2번 문항 고치기").getByRole("button", { name: "삭제", exact: true }).click(); await dlg(p, "문항 삭제").getByRole("button", { name: "삭제", exact: true }).click(); }, ALL4.filter((x) => !x.includes("문법"))],
];
for (const [name, act, run, want] of ADD) test(`${name}: 답이 늦은 사이 창을 닫고 시험지를 바꿈 → 누른 시험지에만 되고 · 바꾼 시험지의 문항이 그대로 보임`, async ({ page }) => {
  await enter(page, "questions", one.pid); await expect(rows(page)).toHaveCount(4, LOAD);
  const h = await holdAnswers(page, [act]); await run(page); await shutNow(page, h);
  await paper(page, two.pid); await expect(rows(page)).toHaveCount(5, LOAD); await h.free(); await page.waitForTimeout(1500); await shot(page, `${name.split(" ")[0]}_바꾼시험지`);
  await expect.soft(rows(page), "바꾼 시험지의 문항").toHaveCount(5, LOAD); await expect.soft(rows(page).last()).toContainText("가상 둘째에만");
  expect.soft([await qs(one.pid), await qs(two.pid)]).toEqual([want, [...ALL4, "가상 둘째에만"]]);
  if (act === "bankBundleSave") expect.soft([(await call("bankQuestions", { paper_id: one.pid })).bundles.length, (await call("bankQuestions", { paper_id: two.pid })).bundles.length]).toEqual([1, 0]);
  await paper(page, one.pid); await expect.soft(rows(page), "돌아와도 맞음").toHaveCount(want.length, LOAD);
  await quiet(page, "부딪힘 · 실패 글 없음");
});

test("8 세부영역 · 낱말: 저장 답이 늦은 사이 이어 씀 → 남고 다시 저장됨 · 앞 저장을 다른 분의 것으로 보지 않음", async ({ page }) => {
  await enter(page, "settings", undefined, "t=words"); const g = page.getByTestId("diag-subs-Grammar"), r = page.getByTestId("diag-subs-Reading"), go = page.getByTestId("diag-words-save"); await expect(g).toBeVisible(LOAD);
  await g.fill("가상시제"); const h = await holdAnswers(page, ["bankConfigSave"]); await go.click(); await h.wait(1); await r.fill("가상주제"); await g.fill("가상시제\n가상관사");
  await h.free(); await page.waitForTimeout(800); await expect.soft(g).toHaveValue("가상시제\n가상관사"); await expect.soft(r).toHaveValue("가상주제");
  await expect(go).toBeEnabled(LOAD); await go.click(); await expect.poll(async () => { const s = (await call("bankConfigGet")).config.sub_types; return [s.Grammar, s.Reading]; }, LOAD).toEqual([["가상시제", "가상관사"], ["가상주제"]]);
  await quiet(page, "내 앞 저장을 다른 분의 것으로 보지 않음");
});

test("9 직접 넣은 점수 [고치기]: 답이 늦은 사이 다른 줄 · 다른 시험지로 → 마지막에 누른 기록만 · 바꾼 시험지에 앞 기록이 열리지 않고 새로 친 학생은 거기에 새로 들어감 · 저장 답이 늦으면 칸이 잠김", async ({ page }) => {
  for (const [nm, v] of [["가상고침하나", 1], ["가상고침둘", 2]] as [string, number][]) await call("diagManualSave", { paper_id: one.pid, client_key: ck(), values: { taker_name: nm, grade: "중2", class_name: "", test_date: "2026-12-30", mode: "sections", items: {}, sections: { Listening: v } } });
  await enter(page, "manual", one.pid); const list = page.getByTestId("diag-man-list"), ed = (nm: string) => list.locator("tr", { hasText: nm }).getByRole("button", { name: "고치기" }).click(), nm = page.getByTestId("diag-man-name"), pt = page.getByLabel("듣기 점수", { exact: true });
  await expect(list).toContainText("가상고침둘", LOAD);
  let h = await holdAnswers(page, ["diagGradeGet"]); await ed("가상고침하나"); await h.wait(1); await ed("가상고침둘"); await h.wait(2); await h.free();
  await expect(nm).toHaveValue("가상고침둘", LOAD); await expect.soft(pt).toHaveValue("2"); await page.waitForTimeout(500); await expect.soft(nm).toHaveValue("가상고침둘");
  await pt.fill("1"); const s = await holdAnswers(page, ["diagManualSave"]); await page.getByTestId("diag-man-save").click(); await agree(page); await s.wait(1); await expect.soft(page.locator(".card[inert]"), "저장하는 동안 칸이 잠김").toHaveCount(1); await s.free();
  await expect(toasts(page)).toContainText("저장했습니다.", LOAD); await expect(nm).toHaveValue("", LOAD);
  h = await holdAnswers(page, ["diagGradeGet"]); await ed("가상고침하나"); await h.wait(1); await paper(page, two.pid); await expect(list).not.toContainText("가상고침", LOAD); await h.free(); await page.waitForTimeout(1500); await shot(page, "9_바꾼시험지");
  await expect.soft(nm, "바꾼 시험지의 칸에 앞 시험지의 기록이 열리지 않음").toHaveValue(""); await expect.soft(page.getByText("고치는 중", { exact: true })).toHaveCount(0);
  const sec = page.getByTestId("diag-man-sections"); if (await sec.getAttribute("aria-pressed") !== "true") await sec.click(); await nm.fill("가상새학생"); await pt.fill("2"); await page.getByTestId("diag-man-save").click(); await agree(page); await expect(nm).toHaveValue("", LOAD); expect.soft(await recs(two.pid), "바꾼 시험지에 새로 들어감").toEqual(["가상새학생"]);
  const a = ((await call("diagAttempts", { paper_id: one.pid })).rows as J[]).map((r) => [r.taker_name, r.total]).sort(); expect.soft(a).toEqual([["가상고침둘", 1], ["가상고침하나", 1]].sort());
});

test("10 거른 채 되살리기: 학년으로 거른 채 고른 것만 · 묶음은 알린 대로 모두 · 답이 늦은 사이 거름을 바꿔도 맞음", async ({ page }) => {
  const mk = async (nm: string, grade: string) => await call("diagManualSave", { paper_id: one.pid, client_key: ck(), values: { taker_name: nm, grade, class_name: "", test_date: "2026-12-30", mode: "sections", items: {}, sections: { Listening: 1 } } });
  for (const [nm, g] of [["가상둘가", "중2"], ["가상셋가", "중3"], ["가상둘나", "중2"], ["가상셋나", "중3"]]) await mk(nm, g);
  const del = async (names: string[]) => { const r = (await call("diagAttempts", { paper_id: one.pid })).rows as J[]; await call("diagAttemptDelete", { items: r.filter((x) => names.includes(x.taker_name)).map((x) => ({ id: x.id, ver: x.ver })) }); };
  await del(["가상둘가"]); await del(["가상셋가"]); await del(["가상둘나", "가상셋나"]);
  await enter(page, "attempts", one.pid); const list = page.getByTestId("diag-attempts"), gr = page.getByTestId("diag-att-grade"); await page.getByRole("button", { name: "삭제한 기록 보기", exact: true }).click(); await expect(list.locator("tbody tr")).toHaveCount(2, LOAD);
  await gr.selectOption("중3"); await expect(list.locator("tbody tr")).toHaveCount(1); await page.getByTestId("diag-att-all").check();
  let h = await holdAnswers(page, ["diagAttemptDelete"]); await page.getByTestId("diag-att-bulk").click(); await dlg(page, "고른 기록 되살리기").getByRole("button", { name: "되살리기", exact: true }).click(); await h.wait(1);
  await gr.selectOption("중2"); await h.free(); await expect(toasts(page)).toContainText("1건 되살렸습니다.", LOAD); await page.waitForTimeout(500);
  await expect.soft(list.locator("tbody tr")).toHaveCount(1); await expect.soft(list).toContainText("가상둘가"); expect.soft(await recs(one.pid), "거른 것만 되살아남").toEqual(["가상셋가"]);
  const b = page.getByTestId("diag-att-batch"); await expect(b.getByTestId("diag-att-batch-left")).toHaveText("남은 2건"); h = await holdAnswers(page, ["diagAttemptBatchRestore"]);
  await b.getByTestId("diag-att-batch-restore").click(); const q = dlg(page, "묶음 되살리기"); await expect.soft(q).toContainText("2건"); await q.getByRole("button", { name: "되살리기", exact: true }).click(); await h.wait(1);
  await gr.selectOption("중3").catch(() => undefined); await h.free(); await expect(toasts(page)).toContainText("2건 되살렸습니다.", LOAD); await expect.soft(b).toHaveCount(0);
  expect.soft([await recs(one.pid), await recs(one.pid, true)]).toEqual([["가상둘나", "가상셋가", "가상셋나"], ["가상둘가"]]);
  await quiet(page, "부딪힘 · 실패 글 없음");
});

test("11 성적표 앞/뒤 학생 · 비교 고르기: 답이 늦은 사이 잇달아 옮김 → 마지막 학생의 종이 · 인쇄는 그 학생의 것", async ({ page }) => {
  for (const [nm, v] of [["가상성적가", 2], ["가상성적나", 1], ["가상성적다", 0.5]] as [string, number][]) await call("diagManualSave", { paper_id: one.pid, client_key: ck(), values: { taker_name: nm, grade: "중2", class_name: "", test_date: new Date().toISOString().slice(0, 10), mode: "sections", items: {}, sections: { Listening: v } } });
  await enter(page, "report", one.pid); const list = page.getByTestId("diag-report-list"); await expect(list.locator("tbody tr")).toHaveCount(3, LOAD); const order = (await list.locator("tbody tr").allInnerTexts()).map((t) => t.match(/가상성적./)![0]);
  const h = await holdAnswers(page, ["diagReport"]); await list.locator("tbody tr").first().getByRole("button", { name: /보기/ }).click(); await h.wait(1);
  const v = dlg(page, "진단 성적표"), next = v.getByRole("button", { name: "다음 학생 ▶" }), sheet = v.locator(".pv-pages");
  await next.click(); await next.click(); await page.waitForTimeout(300); await shot(page, "11_기다리는중");
  console.log("11 답을 기다리는 동안 [인쇄]:", await v.getByRole("button", { name: "인쇄", exact: true }).isDisabled() ? "잠김" : "열림");
  await h.free(); await expect(sheet).toContainText(order[2], LOAD); await page.waitForTimeout(1000); await expect.soft(sheet, "앞 학생의 늦은 답이 덮지 않음").toContainText(order[2]); await expect.soft(sheet).not.toContainText(order[0]); await expect.soft(sheet).not.toContainText(order[1]);
  await expect.soft(v).toContainText("3번째"); await shot(page, "11_마지막학생");
});

test("12 통계: 답이 늦은 사이 시험지 · 탭을 바꿈 → 지금 고른 시험지의 수", async ({ page }) => {
  const put = async (pid: number, k: number, v: number) => { for (let i = 0; i < k; i++) await call("diagManualSave", { paper_id: pid, client_key: ck(), values: { taker_name: `가상통계${pid}${"가나다"[i]}`, grade: "중2", class_name: "", test_date: "2026-12-30", mode: "sections", items: {}, sections: { Listening: v } } }); };
  await put(one.pid, 3, 2); await put(two.pid, 1, 1);
  await enter(page, "stats", two.pid); const box = page.getByTestId("diag-stats"); await expect(box).toContainText("1명", LOAD);
  for (const t of ["", "t=students"]) {
    const h = await holdAnswers(page, ["diagStats"]); await to(page, "stats", one.pid, t); await h.wait(1); await paper(page, two.pid); await h.wait(2); await h.free(); await page.waitForTimeout(1200); await shot(page, `12_${t ? "학생" : "문항"}통계`);
    const main = page.locator("main"); await expect(page.locator(".loading")).toHaveCount(0, LOAD); await expect.soft(main).toContainText("1명"); await expect.soft(main, "앞 시험지의 응시 수가 보이지 않음").not.toContainText("3명");
  }
});
