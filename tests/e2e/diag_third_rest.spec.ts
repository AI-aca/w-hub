// 온라인 진단 셋째 길의 나머지: 채점 창 · [다시 채점] 창 · 성적표 보기 창(학급 · 인쇄) · 진단 설정(학급 목록 · 학급 평균 · AI 지시문)을 연 사이 다른 분이 같은 것을 바꿈.
//   다른 분이 한 일을 말없이 덮지 않고, 까닭을 알리며, 내가 친 것은 남아야 한다. 화면 코드는 고치지 않고 보기만 한다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { heard, listen } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const S: J = { ids: {} }, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("diag_third_rest"), N = ["가상셋하나", "가상셋두리", "가상셋세찬", "가상셋네모", "가상셋다솜", "가상셋여름", "가상셋가을"];
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "tr"); S.p = await diagPaper(rq, S.T.owner, "가상 셋째나머지", 40); const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.T.owner, WS);
  await c("diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반", is_below: false }, { name: "가상B반", is_below: false }] });
  for (const n of N) S.ids[n] = await diagTake(rq, S.T.de, S.p.pid, n, { [S.p.q[0]]: "2", [S.p.q[1]]: "1", [S.p.q[2]]: "가상 답", [S.p.q[3]]: "가상 작문 답" }, "가상A반"); await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

const get = async (n: string) => await call("diagGradeGet", { attempt_id: S.ids[n] });
const scores = async (n: string) => ((await get(n)).items as J[]).sort((a, b) => a.no - b.no).map((i) => i.score);
/** 다른 분이 그 응시의 문항 점수를 고침 · 확정함 */
const other = async (n: string, v: Record<number, number | null>, confirm = false) => { const o = await get(n); const r = await call("diagGradeSave", { attempt_id: S.ids[n], ver: o.attempt.ver, confirm, scores: Object.fromEntries(Object.entries(v).map(([no, s]) => [(o.items as J[]).find((i) => Number(i.no) === Number(no))!.item_id, s])) }); expect(r.conflict).toBeFalsy(); };
const enter = async (p: Page, path: string) => { await openAs(p, OWNER, `/#/${WS}/diag/${path}`, 45_000); await listen(p); };
const box = (p: Page) => p.getByTestId("diag-grade-dlg"), sc = (p: Page, n: number) => p.getByTestId(`diag-score-${n}`), toasts = (p: Page) => p.locator("#toasts");
const grade = async (p: Page, n: string) => { await enter(p, `grading?p=${S.p.pid}`); await p.getByTestId("diag-grading").locator("tr", { hasText: n }).getByRole("button", { name: /채점/ }).first().click(LOAD); await expect(box(p)).toContainText(n, LOAD); };
const told = async (p: Page) => (await heard(p)).join(" | "), save = (p: Page) => p.getByTestId("diag-grade-save").click();

test("1 채점: 3번을 치는 사이 다른 분이 3번 · 4번을 매김 → 덮지 않고 3번은 그분 점수(내 점수는 아래 글) · 내가 친 2번은 남아 다시 저장하면 셋 다 맞음", async ({ page }) => {
  const n = N[0]; await grade(page, n); await sc(page, 2).fill("0.5"); await sc(page, 3).fill("1"); await other(n, { 3: 2, 4: 3 }); await save(page); await expect(page.locator("dialog[open]").first()).toContainText("그사이 다른 분이 이 채점을 고쳤습니다", LOAD); await shot(page, "1_부딪힘"); expect.soft((await scores(n)).slice(1)).toEqual([0, 2, 3]);
  await expect.soft(sc(page, 3)).toHaveValue("2"); await expect.soft(page.getByTestId("diag-mine-3")).toContainText("내가 친 1점"); await expect.soft(sc(page, 2)).toHaveValue("0.5"); await expect.soft(sc(page, 4)).toHaveValue("3"); await save(page); await expect(page.locator("dialog[open]").first()).toContainText("저장했습니다", LOAD); expect.soft((await scores(n)).slice(1)).toEqual([0.5, 2, 3]);
});

test("2 채점: AI 가 매긴 문항의 점수를 내가 치는 사이 다른 분이 고침 → 그분 점수가 보이고(내 점수는 아래 글) · 다시 저장해도 말없이 덮지 않음", async ({ page }) => {
  const n = N[1]; await other(n, { 3: 1, 4: 1 }); sql(`update assess.item_scores set ai_graded = true where attempt_id = ${Number(S.ids[n])} and item_id = ${Number(((await get(n)).items as J[]).find((i) => Number(i.no) === 4)!.item_id)}`); await grade(page, n); await sc(page, 4).fill("2"); await other(n, { 4: 3.5 }); await save(page); await expect(page.locator("dialog[open]").first()).toContainText("그사이 다른 분이 이 채점을 고쳤습니다", LOAD);
  await page.waitForTimeout(500); await shot(page, "2_AI문항"); const seen = await sc(page, 4).inputValue(), text = await box(page).innerText(); console.log("2 4번 칸:", seen, "· 다른 분 점수 3.5 가 창에 보임:", /3\.5/.test(text) || seen === "3.5", "· 알림:", await told(page)); expect.soft(seen === "3.5" || text.includes("3.5"), "다른 분이 매긴 3.5점이 보임").toBe(true);
  if (await page.getByTestId("diag-grade-save").isEnabled()) { await save(page); await page.waitForTimeout(1500); } expect.soft((await scores(n))[3], "보지 못한 점수를 덮지 않음").toBe(3.5);
});

test("3 채점: 점수를 치는 사이 다른 분이 [확정] · 내가 [확정]을 누르기 전에 다른 분이 점수를 낮춤 → 본 것과 다른 점수를 확정하지 않고 알림", async ({ page }) => {
  const n = N[2]; await grade(page, n); await sc(page, 3).fill("1"); await sc(page, 4).fill("2"); await other(n, { 3: 0, 4: 0 }, true); await page.getByTestId("diag-grade-confirm").click(); await expect(page.locator("dialog[open]").first()).toContainText("그사이 다른 분이 이 채점을 고쳤습니다", LOAD); await shot(page, "3_확정됨"); expect.soft((await scores(n)).slice(2)).toEqual([0, 0]); await expect.soft(box(page)).toContainText("확정");
  await page.keyboard.press("Escape"); const q = page.locator("dialog.confirm"); if (await q.count()) await q.locator(".btn.pri, .btn.bad").last().click(); const m = N[3]; await other(m, { 3: 3, 4: 4 }); await expect(box(page)).toHaveCount(0); await page.getByTestId("diag-grading").locator("tr", { hasText: m }).getByRole("button", { name: /채점/ }).first().click(LOAD); await expect(box(page)).toContainText(m, LOAD); await other(m, { 4: 1 }); await page.getByTestId("diag-grade-confirm").click(); await expect(page.locator("dialog[open]").first()).toContainText("그사이 다른 분이 이 채점을 고쳤습니다", LOAD);
  const o = await get(m); expect.soft(o.attempt.grade_status, "보지 못한 1점을 확정하지 않음").not.toBe("confirmed"); await expect.soft(sc(page, 4)).toHaveValue("1");
});

test("4 채점: 창을 연 사이 다른 분이 그 응시를 삭제함 → '저장했습니다'가 아니라 까닭 · 친 점수는 창에 · 닫으면 목록에서 빠짐", async ({ page }) => {
  const n = N[4]; await grade(page, n); await sc(page, 3).fill("2"); const r = ((await call("diagAttempts", { paper_id: S.p.pid })).rows as J[]).find((x) => x.id === S.ids[n])!; await call("diagAttemptDelete", { id: r.id, ver: r.ver }); await save(page); await expect(box(page).locator("[role=alert]")).toBeVisible(LOAD); await shot(page, "4_삭제됨"); console.log("4 까닭:", await box(page).locator("[role=alert]").innerText());
  expect.soft(await told(page)).not.toContain("저장했습니다"); await expect.soft(sc(page, 3)).toHaveValue("2"); await page.keyboard.press("Escape"); const q = page.locator("dialog.confirm"); if (await q.count()) await q.locator(".btn.pri, .btn.bad").last().click(); await expect(box(page)).toHaveCount(0, LOAD); await page.waitForTimeout(1200); console.log("4 목록:", await page.getByTestId("diag-grading").locator("tr", { hasText: n }).count() ? "그대로 보임" : "빠짐");
});

test("5 [다시 채점]: 바뀔 점수를 보는 사이 다른 분이 정답을 또 고침 → 본 것과 다르게 바꾸지 않고 새로 셈한 것을 보임", async ({ page }) => {
  const ans = async (v: string) => { const q = ((await call("bankQuestions", { paper_id: S.p.pid })).questions as J[]).find((x) => x.id === S.p.q[1])!; await call("bankQuestionSave", { id: q.id, ver: q.ver, values: { ...q, answer: v } }); }; await ans("1"); await enter(page, `grading?p=${S.p.pid}`); await page.getByTestId("diag-regrade-open").click(); const d = page.getByTestId("diag-regrade"); await expect(d).toContainText("지금 정답 1", LOAD); const before = await scores(N[5]); await ans("2");
  await page.getByTestId("diag-regrade-go").click(); await page.waitForTimeout(1500); await shot(page, "5_정답또바뀜"); expect.soft(await scores(N[5]), "본 것과 다르게 바꾸지 않음").toEqual(before); await expect.soft(d).toContainText("그사이 점수나 정답이 바뀌어 아직 바꾸지 않았습니다");
});

const view = async (p: Page, n: string) => { await enter(p, `report?p=${S.p.pid}`); await p.getByTestId("diag-report-list").locator("tr", { hasText: n }).getByRole("button", { name: "보기" }).click(LOAD); const v = p.getByRole("dialog", { name: "진단 성적표" }); await expect(v.locator(".pv-pages")).toContainText(n, LOAD); return v; };

test("6 성적표: 학급을 고르는 사이 다른 분이 이 응시의 학급을 바꿈 → 덮지 않고 알림 · 지금 등록 학급이 보임", async ({ page }) => {
  const n = N[5]; const v = await view(page, n); const s = page.getByTestId("diag-report-class"); await s.selectOption("가상B반"); const q = page.locator("dialog.confirm"); await page.waitForTimeout(500); if (await q.count()) await q.getByRole("button", { name: "고르기", exact: true }).click(); await expect(page.getByTestId("diag-report-class-save")).toBeEnabled(LOAD);
  const r = ((await call("diagAttempts", { paper_id: S.p.pid })).rows as J[]).find((x) => x.id === S.ids[n])!; await call("diagAttemptSave", { id: r.id, ver: r.ver, values: { class_name: "" } }); await page.getByTestId("diag-report-class-save").click(); await page.waitForTimeout(1500); await shot(page, "6_학급"); console.log("6 알림:", await told(page), "· 고르기 칸:", await s.inputValue());
  expect.soft(((await call("diagAttempts", { paper_id: S.p.pid })).rows as J[]).find((x) => x.id === S.ids[n])!.class_name || "", "덮지 않음").toBe(""); expect.soft(await told(page)).toContain("그사이 다른 분이 이 응시 기록을 고쳤습니다"); await expect.soft(v).toContainText("지금 등록: 없음");
});

test("7 성적표: 창을 연 사이 다른 분이 점수를 고침 → 그대로 [인쇄]하면 나가는 종이가 지금 점수이거나 옛 것임을 알림", async ({ page }) => {
  const n = N[6]; await other(n, { 3: 0, 4: 0 }); const v = await view(page, n); await page.evaluate(() => { const w = window as unknown as { __paper?: string; print: () => void }; w.print = () => { w.__paper = [...document.body.children].filter((e) => getComputedStyle(e).display !== "none" || /print/.test(e.className)).map((e) => e.textContent ?? "").join(" "); window.dispatchEvent(new Event("afterprint")); }; });
  const was = (await v.locator(".pv-pages").innerText()).replace(/\s+/g, " "); await other(n, { 3: 3, 4: 4 }); await v.getByRole("button", { name: /인쇄/ }).first().click(); await page.waitForTimeout(800); for (let i = 0; i < 2; i++) { const q = page.locator("dialog.confirm"); if (await q.count()) { console.log("7 물음:", (await q.last().innerText()).replace(/\s+/g, " ")); await q.last().getByRole("button", { name: "인쇄", exact: true }).click(); await page.waitForTimeout(800); } }
  await page.waitForTimeout(1500); const paper = await page.evaluate(() => (window as unknown as { __paper?: string }).__paper ?? ""); const now = (await get(n)).attempt.total_score, h = await told(page), tot = (t: string) => /(\d+(?:\.\d+)?) ?\/ ?10(?!\d)/.exec(t.replace(/\s+/g, " "))?.[1] ?? "?"; console.log("7 본 종이 합계:", tot(was), "· 나간 종이:", paper ? tot(paper) : "없음", "· 지금 점수:", now, "· 알림:", h); await shot(page, "7_인쇄");
  expect.soft(paper === "" || tot(paper) === String(now) || /점수가|바뀌/.test(h), "옛 점수의 종이가 말없이 나가지 않음").toBe(true);
});

const cls = (p: Page, i: number) => p.getByLabel(`${i}번째 학급 이름`), names = async (g = "중2") => (((await call("diagClasses")).grades as J[]).find((x) => x.grade === g)?.rows as J[] ?? []).map((r) => r.name as string);
const yes = async (p: Page) => { await p.waitForTimeout(600); const q = p.locator("dialog.confirm"); if (await q.count()) { await q.last().locator(".btn.pri, .btn.bad").last().click(); await p.waitForTimeout(600); } };
const reclass = async (f: (rows: J[]) => J[]) => { const g = ((await call("diagClasses")).grades as J[]).find((x) => x.grade === "중2")!; const r = await call("diagClassesSave", { grade: "중2", stamp: g.stamp, rows: f((g.rows as J[]).map((x) => ({ id: x.id, name: x.name, is_below: x.is_below }))) }); expect(r.conflict).toBeFalsy(); };

test("8 학급 목록: 이름을 고치고 차례를 바꾼 사이 다른 분이 학급을 더하고 다른 이름을 고침 → 둘의 것이 모두 보이고 · 저장하면 모두 남음", async ({ page }) => {
  await enter(page, "settings?t=classes"); await expect(cls(page, 2)).toHaveValue("가상B반", LOAD); await cls(page, 1).fill("가상A내가"); await page.getByRole("button", { name: "2번째 학급 위로" }).click(); await reclass((r) => [...r.map((x) => x.name === "가상B반" ? { ...x, name: "가상B그분" } : x), { name: "가상C그분", is_below: false }]);
  await page.getByTestId("diag-classes-save").click(); await yes(page); await expect(toasts(page)).toContainText("그사이 다른 분이 이 학년의 학급 목록을 고쳤습니다", LOAD); await shot(page, "8_합쳐보임"); expect.soft(await names(), "아직 덮지 않음").toEqual(["가상A반", "가상B그분", "가상C그분"]); const seen = await page.getByTestId("diag-classes").getByLabel(/번째 학급 이름$/).evaluateAll((e) => e.map((x) => (x as HTMLInputElement).value)); expect.soft(seen).toEqual(["가상B그분", "가상A내가", "가상C그분"]);
  await page.getByTestId("diag-classes-save").click(); await yes(page); await page.getByTestId("diag-took-move").click(LOAD); await expect.poll(() => names(), LOAD).toEqual(["가상B그분", "가상A내가", "가상C그분"]); // 이름을 고친 학급으로 적은 응시도 함께 바꿀지 묻는다
  expect.soft(((await call("diagAttempts", { paper_id: S.p.pid })).rows as J[]).filter((x) => x.class_name === "가상A반"), "고치기 전 이름으로 남은 응시 없음").toHaveLength(0);
});

test("9 학급 목록: 같은 이름을 둘 다 고침 · 내가 고치던 학급을 다른 분이 뺌 → 그분 이름이 보이고 내가 쓴 이름은 알림에 · 뺀 학급이 말없이 되살아나지 않음", async ({ page }) => {
  await reclass(() => [{ name: "가상가반", is_below: false }, { name: "가상나반", is_below: false }, { name: "가상다반", is_below: false }]); await enter(page, "settings?t=classes"); await expect(cls(page, 3)).toHaveValue("가상다반", LOAD); await cls(page, 1).fill("가상가내가"); await cls(page, 2).fill("가상나내가"); await reclass((r) => r.filter((x) => x.name !== "가상나반").map((x) => x.name === "가상가반" ? { ...x, name: "가상가그분" } : x));
  await page.getByTestId("diag-classes-save").click(); await yes(page); await expect(toasts(page)).toContainText("내가 쓴 이름: 가상가내가", LOAD); await shot(page, "9_둘다고침"); const seen = await page.getByTestId("diag-classes").getByLabel(/번째 학급 이름$/).evaluateAll((e) => e.map((x) => (x as HTMLInputElement).value)), h = await told(page); console.log("9 보이는 것:", seen, "· 알림:", h); expect.soft(await names()).toEqual(["가상가그분", "가상다반"]);
  expect.soft(!seen.includes("가상나내가") || /뺐|뺀|빠/.test(h), "다른 분이 뺀 학급이 새 줄로 남은 것을 알림").toBe(true);
});

const avg = async (k = "중2") => ((await call("diagClassAvg")).avgs as J[]).filter((a) => a.grade === k), putAvg = async (rows: J[]) => { const a = await call("diagClassAvg"); const r = await call("diagClassAvgSave", { grade: "중2", stamp: a.stamps["중2"] ?? "", rows }); expect(r.conflict).toBeFalsy(); }, row = (n: string, l: number, r: number) => ({ class_name: n, listening: l, reading: r, writing: 0, vocab: 0, grammar: 0, total: l + r });

test("10 학급 평균: 한 칸을 치는 사이 다른 분이 같은 학급의 다른 칸 · 다른 학급을 고침 → 둘 다 남고 Total 은 섞인 값의 합", async ({ page }) => {
  await reclass(() => [{ name: "가상평가", is_below: false }, { name: "가상평나", is_below: false }]); await putAvg([row("가상평가", 1, 1), row("가상평나", 1, 1)]); await enter(page, "settings?t=avg"); const c = (n: string, k: string) => page.getByLabel(`${n} ${k}`, { exact: true }); await expect(c("가상평가", "Listening")).toHaveValue("1", LOAD); await c("가상평가", "Listening").fill("2"); await putAvg([row("가상평가", 1, 3), row("가상평나", 2, 2)]);
  await page.getByTestId("diag-avg-save").click(); await yes(page); await expect(toasts(page)).toContainText("그사이 다른 분이 이 학년의 학급 평균을 고쳤습니다", LOAD); await shot(page, "10_합쳐보임"); await expect.soft(c("가상평가", "Listening")).toHaveValue("2"); await expect.soft(c("가상평가", "Reading")).toHaveValue("3"); await expect.soft(c("가상평나", "Listening")).toHaveValue("2"); expect.soft(Number(await c("가상평가", "Total").inputValue())).toBe(5);
  await page.getByTestId("diag-avg-save").click(); await yes(page); await expect.poll(async () => (await avg()).map((a) => [a.class_name, a.listening, a.reading, a.total]).sort(), LOAD).toEqual([["가상평가", 2, 3, 5], ["가상평나", 2, 2, 4]]);
});

test("11 학급 평균: 치는 사이 다른 분이 그 학급의 이름을 고침 · 뺌 → 친 값이 옛 이름으로 말없이 들어가지 않음", async ({ page }) => {
  await reclass(() => [{ name: "가상평다", is_below: false }, { name: "가상평라", is_below: false }]); await putAvg([row("가상평다", 1, 1), row("가상평라", 1, 1)]); await enter(page, "settings?t=avg"); const c = (n: string, k: string) => page.getByLabel(`${n} ${k}`, { exact: true }); await expect(c("가상평다", "Listening")).toHaveValue("1", LOAD); await c("가상평다", "Listening").fill("4"); await reclass((r) => r.map((x) => x.name === "가상평다" ? { ...x, name: "가상평새이름" } : x));
  await page.getByTestId("diag-avg-save").click(); await yes(page); await page.waitForTimeout(1500); await shot(page, "11_이름바뀜"); const a = await avg(), h = await told(page), on = await names(), stray = a.filter((x) => x.listening === 4 && !on.includes(x.class_name)).map((x) => x.class_name); console.log("11 학급:", on, "· 평균:", a.map((x) => `${x.class_name} ${x.listening}`), "· 알림:", h); expect.soft(stray.length === 0 || /다른 분|목록에 없/.test(h), `없어진 이름(${stray})에 말없이 저장됨`).toBe(true);
});

test("12 AI 지시문: 쓰는 사이 다른 분이 새 버전을 저장함 → 덮지 않고 알림 · 쓴 글이 남음", async ({ page }) => {
  const key = "grade", put = async (t: string) => { const p = await call("diagPromptGet", { key }); await call("diagPromptSave", { key, content: `${t} {"score": 0, "feedback": ""}`, note: "", base: p.current }); }; await put("가상 처음"); await enter(page, "settings?t=ai"); await page.getByRole("row", { name: /채점/ }).first().getByRole("button", { name: /고치기/ }).click(LOAD); const d = page.locator("dialog[open]").last(), t = d.locator("textarea").first(); await expect(t).toHaveValue(/가상 처음/, LOAD); await t.fill('가상 내가 쓴 지시문 {"score": 0, "feedback": ""}'); await put("가상 다른 분");
  await d.getByRole("button", { name: /^저장/ }).last().click(); await yes(page); await page.waitForTimeout(1200); await shot(page, "12_지시문"); const p = await call("diagPromptGet", { key }); console.log("12 지금 글:", p.content.slice(0, 20), "· 창:", (await d.innerText()).replace(/\s+/g, " ").slice(0, 300), "· 알림:", await told(page)); expect.soft(p.content, "덮지 않음").toContain("가상 다른 분"); await expect.soft(t, "쓴 글이 남음").toHaveValue(/가상 내가 쓴 지시문/);
});

test("13 세부영역 · 같은 이름으로 볼 낱말: 줄을 더하는 사이 다른 분이 다른 줄을 더하고 한 줄을 뺌 → 둘의 것이 모두 보이고 · 다시 저장하면 모두 남음", async ({ page }) => {
  const cfg = async () => (await call("bankConfigGet")).config as J, put = async (g: string[], nouns: string[][]) => { const c = await cfg(); await call("bankConfigSave", { ver: c.ver, sub_types: { ...c.sub_types, Grammar: g }, proper_nouns: nouns }); }; await put(["가상시제", "가상관사"], [["Gasang", "가상이"]]); await enter(page, "settings?t=words"); const g = page.getByTestId("diag-subs-Grammar"), no = page.getByTestId("diag-nouns"), go = page.getByTestId("diag-words-save"); await expect(g).toHaveValue("가상시제\n가상관사", LOAD);
  await g.fill("가상시제\n가상관사\n가상내가"); await no.fill("Gasang, 가상이\nNaega, 내가이"); await put(["가상관사", "가상그분"], [["Gasang", "가상이"], ["Geubun", "그분이"]]); await go.click(); await expect(page.locator(".diag-err[role=alert]")).toContainText("그사이 다른 분이 저장했습니다", LOAD); await shot(page, "13_낱말"); const v = (await g.inputValue()).split("\n").sort(); expect.soft(v).toEqual(["가상관사", "가상그분", "가상내가"]);
  expect.soft((await cfg()).sub_types.Grammar, "아직 덮지 않음").toEqual(["가상관사", "가상그분"]); await go.click(); await expect.poll(async () => [...(await cfg()).sub_types.Grammar].sort(), LOAD).toEqual(["가상관사", "가상그분", "가상내가"]); expect.soft(((await cfg()).proper_nouns as string[][]).map((x) => x[0]).sort()).toEqual(["Gasang", "Geubun", "Naega"]);
});
