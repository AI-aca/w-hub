// 작업공간 B 온라인 진단을 선생님이 쓰는 식으로 끝까지(전수조사): 한 화면에서 넣거나 고친 뒤 옆 화면에 같은 값 · 두 사람이 이어 고침 · 답이 늦을 때 시험지와 거름을 바꿈 · 쓰던 점수와 학급을 잃지 않음 · 오늘(1월) 날짜.
//   넣기 · 고치기 · 삭제 · 되살리기 · 역할 · 성적표 인쇄의 보통 길은 diag_records · diag_admin · diag_report · wsb_diag_walk · save_walk_diag 가 본다. 자료는 모두 지어낸 가상 자료. AI 는 부르지 않는다.
import { expect, test, type Page } from "@playwright/test";
import { digits, apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, diagTake, hop, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { deflateSync } from "node:zlib";
import { testDb } from "./test_db";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 150_000 });
test.use({ actionTimeout: 30_000 });
const S: J = {}, LOAD = { timeout: 30_000 };
const shot = shooter("diag_use_walk");
let call: (a: string, b?: J, tk?: string) => Promise<J>, n = 0;
const ck = () => `e2e${Date.now()}duw${n++}`;
const add = (pid: number, name: string, v: J = {}) => call("diagManualSave", { paper_id: pid, client_key: ck(), values: { taker_name: name, grade: "중2", class_name: "가상A반", test_date: S.today, mode: "sections", items: {}, sections: { Reading: 1 }, ...v } });
const list = async (pid: number): Promise<J[]> => (await call("diagAttempts", { paper_id: pid })).rows;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "duw");
  S.a = await diagPaper(rq, S.T.owner, "가상 진단 갑", 40); S.b = await diagPaper(rq, S.T.owner, "가상 진단 을", 40);
  await apiCall(rq, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반", is_below: false }, { name: "가상B반", is_below: false }] }, S.T.owner, WS);
  S.today = new Intl.DateTimeFormat("sv", { timeZone: "Asia/Seoul" }).format(new Date());
  const q = S.a.q as number[];
  S.g1 = await diagTake(rq, S.T.de, S.a.pid, "가상채점하나", { [q[0]]: "2", [q[3]]: "가상 작문 답" }, "가상A반");
  S.g2 = await diagTake(rq, S.T.de, S.a.pid, "가상채점둘", { [q[0]]: "1", [q[3]]: "가상 작문 답 둘" }, "가상A반");
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}, tk) => apiCall(request, a, b, tk ?? S.T.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

const url = (s: string, p?: number, q = "") => `/#/${WS}/diag/${s}${p ? `?p=${p}${q}` : q ? `?${q.slice(1)}` : ""}`;
const open = (p: Page, s: string, pid?: number, q = "") => openAs(p, "owner@test.kr", url(s, pid, q));
const side = (p: Page, name: string) => p.getByRole("navigation", { name: "온라인 진단 화면" }).getByRole("link", { name, exact: true }).click();
const dlg = (p: Page, name: string) => p.getByRole("dialog", { name });
const box = (p: Page, id: string) => p.getByTestId(id);
const row = (p: Page, id: string, name: string) => box(p, id).locator("tbody tr", { hasText: name });
/** 점수 직접 넣기의 학년: 학급 목록을 받기 전에는 글자 칸이다가 고르기 칸이 됨 */
const grade = async (p: Page, v: string) => { const s = p.locator("select[data-testid=diag-man-grade]"); await expect(s).toBeVisible(LOAD); await s.selectOption(v); };
const paper = (p: Page, id: number) => box(p, "diag-paper-pick").selectOption(String(id));
/** 조건에 맞는 요청의 답만 ms 늦춤(서버는 바로 처리) */
async function slow(p: Page, hit: (b: J) => boolean, ms: number) {
  const s = { n: 0, back: 0 };
  await p.route(`${API}**`, async (r) => {
    const b = r.request().postDataJSON?.() as J | null;
    if (!b || !hit(b)) return r.fallback();
    s.n++;
    const res = await r.fetch(); await new Promise((ok) => setTimeout(ok, ms)); await r.fulfill({ response: res }); s.back++;
  });
  return s;
}

test("1 점수 직접 넣기 → 새로 고치지 않고 응시 기록 · 성적표 · 통계 · 채점 관리로 가면 방금 넣은 기록이 있어야 · 고친 점수도", async ({ page }) => {
  await open(page, "attempts", S.a.pid); await expect(row(page, "diag-attempts", "가상채점하나")).toBeVisible(LOAD);
  await side(page, "성적표"); await expect(row(page, "diag-report-list", "가상채점하나")).toBeVisible(LOAD);
  await side(page, "통계"); await expect(box(page, "diag-stats")).toContainText("제출한 응시", LOAD); const cnt = async () => Number(/제출한 응시\s*(\d+)명/.exec((await box(page, "diag-stats").innerText()).replace(/\s+/g, " "))?.[1]); const c0 = await cnt();
  await side(page, "채점 관리"); await expect(row(page, "diag-grading", "가상채점하나")).toBeVisible(LOAD);
  await side(page, "점수 직접 넣기"); await box(page, "diag-man-name").fill("가상방금넣음"); await box(page, "diag-man-sections").click(); await page.getByLabel("독해 점수").fill("2"); await box(page, "diag-man-save").click();
  await expect(row(page, "diag-man-list", "가상방금넣음")).toContainText("2 / 10", LOAD);
  for (const [s, id] of [["응시 기록", "diag-attempts"], ["성적표", "diag-report-list"], ["채점 관리", "diag-grading"]]) {
    await side(page, s); await expect.soft(row(page, id, "가상방금넣음"), `${s}에 방금 넣은 기록`).toContainText("2 / 10", { timeout: 8000 }); await shot(page, `1_${s}`);
  }
  await side(page, "통계"); await page.waitForTimeout(1500); expect.soft(await cnt(), "통계의 제출한 응시 수").toBe(c0 + 1);
  await side(page, "점수 직접 넣기"); await row(page, "diag-man-list", "가상방금넣음").getByRole("button", { name: "고치기" }).click(); await expect(page.getByLabel("독해 점수")).toHaveValue("2", LOAD); await page.getByLabel("독해 점수").fill("3"); await box(page, "diag-man-save").click();
  await expect(row(page, "diag-man-list", "가상방금넣음")).toContainText("3 / 10", LOAD);
  await side(page, "응시 기록"); await expect.soft(row(page, "diag-attempts", "가상방금넣음"), "고친 점수가 응시 기록에").toContainText("3 / 10", { timeout: 8000 });
});

test("2 두 사람: 다른 분이 이름 · 학급을 고친 기록을 내 옛 목록에서 [고치기] — 점수만 고쳤는데 그분이 고친 이름을 옛 이름으로 되돌리지 않아야", async ({ page }) => {
  const id = (await add(S.a.pid, "가상옛이름")).id;
  await open(page, "manual", S.a.pid); await expect(row(page, "diag-man-list", "가상옛이름")).toBeVisible(LOAD);
  const at = (await list(S.a.pid)).find((r) => r.id === id)!;
  await call("diagAttemptSave", { id, ver: at.ver, values: { taker_name: "가상새이름", class_name: "가상B반" } }, S.T.de);
  await row(page, "diag-man-list", "가상옛이름").getByRole("button", { name: "고치기" }).click(); await expect(page.getByLabel("독해 점수")).toHaveValue("1", LOAD);
  await shot(page, "2_불러온칸"); await page.getByLabel("독해 점수").fill("3"); await box(page, "diag-man-save").click();
  await expect.poll(async () => (await list(S.a.pid)).find((r) => r.id === id)!.total, LOAD).toBe(3);
  const r = (await list(S.a.pid)).find((x) => x.id === id)!; expect([r.taker_name, r.class_name]).toEqual(["가상새이름", "가상B반"]);
});

for (const [no, scr, title, act, id] of [["3-1", "manual", "점수 직접 넣기", "diagAttempts", "diag-man-list"], ["3-2", "attempts", "응시 기록", "diagAttempts", "diag-attempts"], ["3-3", "report", "성적표", "diagAttempts", "diag-report-list"], ["3-4", "grading", "채점 관리", "diagGradeList", "diag-grading"]] as const)
  test(`${no} ${title}: 앞 시험지의 답이 늦게 와도 지금 고른 시험지의 기록만 보여야`, async ({ page }) => {
    await add(S.a.pid, `가상갑의것${no}`); await add(S.b.pid, `가상을의것${no}`);
    const s = await slow(page, (b) => b.action === act && Number(b.paper_id) === S.a.pid, 3500);
    await open(page, scr, S.a.pid); await expect.poll(() => s.n, LOAD).toBeGreaterThan(0); await paper(page, S.b.pid);
    await expect(row(page, id, `가상을의것${no}`)).toBeVisible(LOAD); await expect.poll(() => s.back, LOAD).toBe(s.n); await page.waitForTimeout(700); await shot(page, `${no}_${title}`);
    await expect.soft(row(page, id, `가상을의것${no}`), "지금 시험지의 기록").toBeVisible({ timeout: 3000 }); await expect.soft(row(page, id, `가상갑의것${no}`), "앞 시험지의 기록").toHaveCount(0, { timeout: 3000 });
  });

test("4 채점 창에서 점수를 치는 사이 다른 분(또는 뒤에서 돈 채점)이 같은 응시를 바꿈: 저장이 막혀도 친 점수가 칸에 남아야", async ({ page }) => {
  await open(page, "grading", S.a.pid); await page.getByRole("button", { name: "가상채점하나 채점하기" }).click(LOAD); const d = box(page, "diag-grade-dlg"); await expect(d).toBeVisible(LOAD);
  await box(page, "diag-score-4").fill("3.5"); await box(page, "diag-score-2").fill("1");
  const at = await call("diagGradeGet", { attempt_id: (await list(S.a.pid)).find((r) => r.taker_name === "가상채점하나")!.id }, S.T.de);
  await call("diagGradeSave", { attempt_id: at.attempt.id, ver: at.attempt.ver, scores: { [at.items.find((x: J) => String(x.no) === "3").item_id]: 1.5 } }, S.T.de);
  await box(page, "diag-grade-save").click(); await expect(page.locator("body")).toContainText("그사이 다른 분이", LOAD); await shot(page, "4_막힌뒤");
  await expect.soft(box(page, "diag-score-3"), "다른 분이 넣은 점수").toHaveValue("1.5"); await expect.soft(box(page, "diag-score-4"), "내가 친 점수").toHaveValue("3.5"); await expect.soft(box(page, "diag-score-2")).toHaveValue("1");
  await box(page, "diag-grade-save").click({ timeout: 5000 }); await expect.poll(async () => (await call("diagGradeGet", { attempt_id: at.attempt.id })).items.map((x: J) => x.score), LOAD).toEqual([2, 1, 1.5, 3.5]);
});

test("5 채점 상태 거름을 잇달아 누름: 늦게 온 앞 답이 지금 거름을 덮지 않아야", async ({ page }) => {
  await add(S.a.pid, "가상확정됨");
  await open(page, "grading", S.a.pid); await expect(row(page, "diag-grading", "가상확정됨")).toBeVisible(LOAD);
  const s = await slow(page, (b) => b.action === "diagGradeList" && b.status === "ungraded", 3000); const f = page.getByRole("group", { name: "채점 상태" });
  await f.getByRole("button", { name: "채점 중", exact: true }).click(); await f.getByRole("button", { name: "확정", exact: true }).click();
  await expect(row(page, "diag-grading", "가상확정됨")).toBeVisible(LOAD); await expect.poll(() => s.back, LOAD).toBeGreaterThan(0); await page.waitForTimeout(600); await shot(page, "5_거름");
  await expect(row(page, "diag-grading", "가상확정됨")).toBeVisible({ timeout: 3000 }); await expect(row(page, "diag-grading", "가상채점둘")).toHaveCount(0);
});

test("6 [삭제한 기록 보기]를 눌렀다 바로 접음: 삭제한 기록이 살아 있는 기록처럼 보이지 않아야", async ({ page }) => {
  const id = (await add(S.a.pid, "가상지운기록")).id; const r = (await list(S.a.pid)).find((x) => x.id === id)!; await call("diagAttemptDelete", { id, ver: r.ver });
  await open(page, "attempts", S.a.pid); await expect(row(page, "diag-attempts", "가상채점하나")).toBeVisible(LOAD);
  const s = await slow(page, (b) => b.action === "diagAttempts" && b.deleted === true, 3000);
  await page.getByRole("button", { name: "삭제한 기록 보기" }).click(); await page.getByRole("button", { name: "삭제한 기록 접기" }).click();
  await expect.poll(() => s.back, LOAD).toBeGreaterThan(0); await page.waitForTimeout(700); await shot(page, "6_접은뒤");
  await expect(row(page, "diag-attempts", "가상지운기록")).toHaveCount(0); await expect(row(page, "diag-attempts", "가상채점하나")).toBeVisible();
});

test("7 학급 목록: 고치는 사이 다른 분이 같은 학년을 저장 → 막혀도 내가 쓴 학급 이름이 남아야 · [다시 불러오기]는 묻고 버려야", async ({ page }) => {
  await open(page, "settings"); await expect(box(page, "diag-classes")).toBeVisible(LOAD);
  const type3 = async (v: string) => { await page.getByRole("button", { name: "+ 1개 학급" }).click(); await box(page, "diag-classes").locator("input:not([type=checkbox])").last().fill(v); };
  await type3("가상C반"); await type3("가상D반");
  const c = await call("diagClasses"); const g = c.grades.find((x: J) => x.grade === "중2"); await call("diagClassesSave", { grade: "중2", stamp: g.stamp, rows: [...g.rows.map((x: J) => ({ id: x.id, name: x.name, is_below: x.is_below })), { name: "가상남이넣은반", is_below: false }] });
  await box(page, "diag-classes-save").click(); const q = page.getByRole("dialog", { name: "학급 목록 바꾸기" }).locator(".df .btn.pri"); await q.click({ timeout: 6000 }).catch(() => {});
  await expect(page.locator("body")).toContainText("그사이 다른 분이", LOAD); await shot(page, "7_막힌뒤");
  const names = () => box(page, "diag-classes").locator("input:not([type=checkbox])").evaluateAll((xs) => xs.map((x) => (x as HTMLInputElement).value));
  expect.soft(await names(), "내가 쓴 학급").toEqual(expect.arrayContaining(["가상C반", "가상D반", "가상남이넣은반"]));
  await type3("가상E반"); await page.locator(".head").getByRole("button", { name: "다시 불러오기" }).click(); await page.waitForTimeout(1200); await shot(page, "7_다시불러오기");
  expect.soft((await page.getByRole("dialog").count()) > 0 || (await names()).includes("가상E반"), "묻지 않고 버림").toBe(true);
});

test("8 학급 평균: 막혀도 내가 친 평균이 남아야 · 학급 목록에서 더한 학급이 학급 평균 · 점수 직접 넣기에 바로", async ({ page }) => {
  await open(page, "settings", undefined, "&t=avg"); const c = page.getByLabel("가상A반 Listening", { exact: true }); await expect(c).toBeVisible(LOAD); await c.fill("2"); await page.getByLabel("가상B반 Reading", { exact: true }).fill("1.5");
  const a = await call("diagClassAvg"); await call("diagClassAvgSave", { grade: "중2", stamp: a.stamps["중2"] ?? "", rows: [{ class_name: "가상A반", listening: 1, reading: 1, writing: 1, vocab: 1, grammar: 1, total: 5 }] });
  await box(page, "diag-avg-save").click(); await page.getByRole("dialog", { name: "학급 평균 바꾸기" }).locator(".df .btn.pri").click({ timeout: 6000 }).catch(() => {});
  await expect(page.locator("body")).toContainText("그사이 다른 분이", LOAD); await shot(page, "8_막힌뒤"); await expect.soft(page.getByLabel("가상B반 Reading", { exact: true }), "나만 고친 칸").toHaveValue("1.5");
  // 둘 다 고친 칸은 그분 값을 보이고, 내가 친 값은 알림에 적음
  await expect.soft(c, "둘 다 고친 칸").toHaveValue("1"); await expect.soft(page.locator("body"), "내가 친 평균").toContainText(/내가 친 값: [^)]*가상A반 Listening 2/);
  const drop = page.getByRole("button", { name: "고친 것 버리기" }); if (await drop.count()) await drop.click();
  await side(page, "점수 직접 넣기"); await paper(page, S.a.pid); await grade(page, "중2"); await expect(box(page, "diag-man-class").locator("option", { hasText: "가상B반" })).toHaveCount(1, LOAD);
  await side(page, "온라인 진단 설정"); /* 시험지의 대상 학년(중2)만 든 칸은 고친 것이 아니라 묻지 않는다 */ await expect(box(page, "diag-classes")).toBeVisible(LOAD); await page.locator(".head").getByRole("button", { name: "다시 불러오기" }).click(); await page.waitForTimeout(1000);
  await page.getByRole("button", { name: "+ 1개 학급" }).click(); await box(page, "diag-classes").locator("input:not([type=checkbox])").last().fill("가상새학급"); await box(page, "diag-classes-save").click(); await page.getByRole("dialog", { name: "학급 목록 바꾸기" }).locator(".df .btn.pri").click({ timeout: 6000 }).catch(() => {});
  await expect.poll(async () => JSON.stringify(await call("diagClasses")), LOAD).toContain("가상새학급");
  await page.getByRole("tab", { name: "학급 평균", exact: true }).click(); await expect.soft(page.getByLabel("가상새학급 Listening", { exact: true }), "학급 평균 탭에 새 학급").toBeVisible({ timeout: 8000 }); await shot(page, "8_평균탭");
  await side(page, "점수 직접 넣기"); await grade(page, "중2"); await expect.soft(box(page, "diag-man-class").locator("option", { hasText: "가상새학급" }), "직접 넣기 학급 고르기에 새 학급").toHaveCount(1, { timeout: 8000 });
});

test("9 오늘(1월): 응시일은 오늘 · 글자판으로 해를 쳐도 되돌아가지 않음 · 연도 고르기에 올해와 지난해 · 최근 1개월은 해를 넘어 이어짐", async ({ page }) => {
  const y = Number(S.today.slice(0, 4)), ago = (d: number) => new Date(Date.parse(`${S.today}T00:00:00Z`) - d * 86400_000).toISOString().slice(0, 10);
  await add(S.b.pid, "가상스무날전", { test_date: ago(20) }); await add(S.b.pid, "가상두달전", { test_date: ago(62) }); await add(S.b.pid, "가상오늘본", {});
  await open(page, "manual", S.b.pid); const d = page.locator("input[type=date]").first(); await expect(d).toHaveValue(S.today, LOAD);
  await box(page, "diag-man-name").fill("가상글자판"); await box(page, "diag-man-sections").click(); await page.getByLabel("독해 점수").fill("1"); const keys = await digits(page, `${y - 1}`, "1115"); await d.focus(); await page.keyboard.type(keys); await expect(d).toHaveValue(`${y - 1}-11-15`); await box(page, "diag-man-save").click();
  await expect.poll(async () => (await list(S.b.pid)).find((r) => r.taker_name === "가상글자판")?.test_date?.slice(0, 10), LOAD).toBe(`${y - 1}-11-15`);
  await side(page, "성적표"); await expect(row(page, "diag-report-list", "가상오늘본")).toBeVisible(LOAD); await expect(row(page, "diag-report-list", "가상스무날전")).toBeVisible(); await expect(row(page, "diag-report-list", "가상두달전")).toHaveCount(0);
  const years = [...new Set([S.today, ago(20), ago(62), `${y - 1}-11-15`].map((x) => x.slice(0, 4)))].sort().reverse(); expect(await page.getByLabel("응시 연도").locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value).filter(Boolean))).toEqual(years); await shot(page, "9_성적표");
});

test("10 같은 이름 둘을 잇달아 넣음(답 1.2초 늦음): 한 번 묻고 둘 다 들어가고 새로 고쳐도 그대로 · 넣는 사이 친 다음 이름이 남음", async ({ page }) => {
  await open(page, "manual", S.b.pid); await slow(page, (b) => b.action === "diagManualSave", 1200); await box(page, "diag-man-sections").click();
  await box(page, "diag-man-name").fill("가상같은이름"); await page.getByLabel("독해 점수").fill("1"); await box(page, "diag-man-save").click(); await box(page, "diag-man-name").fill("가상다음학생"); await page.getByLabel("독해 점수").fill("2");
  await expect(row(page, "diag-man-list", "가상같은이름")).toHaveCount(1, LOAD); await expect(box(page, "diag-man-name")).toHaveValue("가상다음학생"); await expect(page.getByLabel("독해 점수")).toHaveValue("2"); await box(page, "diag-man-save").click(); await expect(row(page, "diag-man-list", "가상다음학생")).toHaveCount(1, LOAD);
  await box(page, "diag-man-sections").click(); await box(page, "diag-man-name").fill("가상같은이름"); await page.getByLabel("독해 점수").fill("1"); await box(page, "diag-man-save").click();
  await page.locator("dialog[open]").getByRole("button", { name: "하나 더 넣기" }).click(LOAD); // 같은 기록이 이미 있으면 한 번 묻는다(목록 90번)
  await expect(row(page, "diag-man-list", "가상같은이름")).toHaveCount(2, LOAD);
  await page.reload(); await expect(row(page, "diag-man-list", "가상같은이름")).toHaveCount(2, LOAD); await expect(row(page, "diag-man-list", "가상다음학생")).toContainText("2 / 10"); await shot(page, "10_새로고침");
});

test("11 세부영역 · 낱말 설정: 막혀도 내가 쓴 줄이 남고 다른 분이 더한 줄도 보여야", async ({ page }) => {
  const c0 = (await call("bankConfigGet")).config; await call("bankConfigSave", { ver: c0.ver, sub_types: { ...c0.sub_types, Reading: ["가상주제"] }, proper_nouns: c0.proper_nouns });
  await open(page, "settings", undefined, "&t=words"); const r = box(page, "diag-subs-Reading"), g = box(page, "diag-subs-Grammar"); await expect(r).toHaveValue("가상주제", LOAD); await r.fill("가상주제\n가상내가쓴줄"); await g.fill("가상시제");
  const c = (await call("bankConfigGet")).config; await call("bankConfigSave", { ver: c.ver, sub_types: { ...c.sub_types, Reading: ["가상주제", "가상남이쓴줄"] }, proper_nouns: c.proper_nouns });
  await box(page, "diag-words-save").click(); await expect(page.locator("main")).toContainText("그사이 다른 분이", LOAD); await shot(page, "11_막힌뒤");
  expect.soft((await r.inputValue()).split("\n").sort(), "독해").toEqual(["가상남이쓴줄", "가상내가쓴줄", "가상주제"]); await expect.soft(g, "문법").toHaveValue("가상시제");
});

test("12 응시 기록 고치기 창: 막히면 내가 고친 이름이 창에 남아야", async ({ page }) => {
  const id = (await add(S.b.pid, "가상창고치기")).id; await open(page, "attempts", S.b.pid); await page.getByRole("button", { name: "가상창고치기 고치기" }).click(LOAD); await box(page, "diag-att-name").fill("가상내가고친이름");
  const r = (await list(S.b.pid)).find((x) => x.id === id)!; await call("diagAttemptSave", { id, ver: r.ver, values: { class_name: "가상B반" } }, S.T.de);
  await box(page, "diag-att-save").click(); await expect(page.locator("body")).toContainText("그사이 다른 분이", LOAD); await shot(page, "12_막힌뒤"); await expect(box(page, "diag-att-name")).toHaveValue("가상내가고친이름", { timeout: 4000 });
  await box(page, "diag-att-save").click(); await expect.poll(async () => { const x = (await list(S.b.pid)).find((y) => y.id === id)!; return [x.taker_name, x.class_name]; }, LOAD).toEqual(["가상내가고친이름", "가상B반"]);
});

test("13 문항 그림: 창을 연 지 10분이 지난 뒤 다시 열면 보기 주소를 새로 받아야(주소는 10분만 열림)", async ({ page, request }) => {
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
  const u = await call("bankMediaUploadUrl", { paper_id: S.b.pid, kind: "image", mime: "image/png", size: png.length }); expect((await request.put(u.url, { data: png, headers: { "content-type": "image/png" } })).ok()).toBe(true);
  const m = await call("bankMediaAdd", { paper_id: S.b.pid, kind: "image", path: u.path, file_name: "가상 그림.png" }); const q = (await call("bankQuestions", { paper_id: S.b.pid })).questions[0];
  await call("bankQuestionSave", { id: q.id, ver: q.ver, values: { ...q, image_media_id: m.id } });
  await page.clock.install(); await open(page, "questions", S.b.pid); let got = 0; page.on("request", (x) => { if ((x.postData() ?? "").includes('"bankMediaUrl"')) got++; });
  const see = async () => { await page.getByRole("button", { name: "1번 고치기" }).click(LOAD); await expect(page.locator(".diag-media-now img")).toBeVisible(LOAD); await page.getByRole("dialog").getByRole("button", { name: "취소" }).click(); };
  await see(); await expect.poll(() => got).toBe(1); await page.clock.fastForward("11:00"); await see(); expect(got, "10분 뒤 새 주소").toBe(2);
});

/** 줄무늬 그림(PNG, 320x120) */
function stripes(): Buffer {
  const W = 320, H = 120, raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.set((x >> 5) % 2 ? [60, 110, 190] : [235, 240, 250], y * (W * 3 + 1) + 1 + x * 3);
  const crc = (b: Buffer) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const chunk = (t: string, d: Buffer) => { const h = Buffer.from(t), l = Buffer.alloc(4), e = Buffer.alloc(4); l.writeUInt32BE(d.length); e.writeUInt32BE(crc(Buffer.concat([h, d]))); return Buffer.concat([l, h, d, e]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
/** 응시 PC: 코드 · 이름을 넣고 시험을 시작 */
async function begin(p: Page, code: string, name: string) {
  await p.goto("/?diag=1"); await p.getByLabel("입장 코드", { exact: true }).fill(code, LOAD); await p.getByLabel("이름", { exact: true }).fill(name);
  await p.getByRole("button", { name: "입장" }).click(); await p.getByRole("button", { name: "시험 시작" }).click(LOAD);
  await expect(p.getByRole("timer", { name: "남은 시간" })).toBeVisible(LOAD);
}

test("14 응시: 시작하고 10분이 지나 처음 여는 문항도 그림이 나와야(그림 주소는 10분만 열림)", async ({ page, request }) => {
  const P = await diagPaper(request, S.T.owner, "가상 진단 그림", 40), png = stripes();
  const u = await call("bankMediaUploadUrl", { paper_id: P.pid, kind: "image", mime: "image/png", size: png.length }); expect((await request.put(u.url, { data: png, headers: { "content-type": "image/png" } })).ok()).toBe(true);
  const m = await call("bankMediaAdd", { paper_id: P.pid, kind: "image", path: u.path, file_name: "가상 그림.png" }), q = (await call("bankQuestions", { paper_id: P.pid })).questions.find((x: J) => x.id === P.q[2]);
  await call("bankQuestionSave", { id: q.id, ver: q.ver, values: { ...q, image_media_id: m.id } });
  const c = await diagIssue(request, S.T.de, P.pid, "가상그림학생");
  let closed = false; // 10분이 지나면 저장소가 주소를 받지 않음
  await page.route((x) => x.href.includes("/storage/v1/object/sign/"), (r) => (closed ? r.fulfill({ status: 400, contentType: "application/json", body: '{"error":"InvalidJWT"}' }) : r.fulfill({ contentType: "image/png", body: png, headers: { "access-control-allow-origin": "*" } })));
  await page.clock.install(); await begin(page, c.code, "가상그림학생"); await page.waitForTimeout(3000);
  closed = true; await page.clock.fastForward("11:00");
  await hop(page, page.getByRole("button", { name: /^3번/ }));
  const img = page.getByRole("img", { name: "3번 그림" }); await expect(img).toBeVisible(LOAD); await page.waitForTimeout(1000);
  await shot(page, "14_10분_뒤_처음_여는_문항");
  await expect.poll(() => img.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBe(320);
});

test("15 응시: 인터넷이 끊긴 채 시간이 끝나고 1분 넘어 이어짐 — 받지 않은 문항 번호와 쓴 답을 그대로 보이고, 이 기기에 남은 답을 지우지 않아야", async ({ page, request }) => {
  const P = await diagPaper(request, S.T.owner, "가상 진단 끊김", 20), c = await diagIssue(request, S.T.de, P.pid, "가상끊김학생"), db = testDb();
  let cut = false; await page.route((x) => x.href === API, (r) => (cut ? r.abort("internetdisconnected") : r.fallback()));
  await page.clock.install(); await begin(page, c.code, "가상끊김학생");
  const saved = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"diagSave"')); await page.getByRole("radio", { name: /가상 둘/ }).check(); await saved;
  cut = true; await page.getByRole("button", { name: /^3번/ }).click(); await page.getByRole("textbox").fill("가상 끊긴 동안 쓴 답");
  await db`update assess.diag_sessions set started_at = now() - interval '23 minutes' where id = ${c.id}`; await db.end();
  await page.clock.fastForward("21:00"); await expect(page.getByText(/제출하지 못했습니다/).first()).toBeVisible(LOAD);
  cut = false; const end = page.getByRole("region", { name: "제출 끝" }); await expect(end).toBeVisible(LOAD);
  await shot(page, "15_끊긴_채_시간이_끝난_뒤_이어짐");
  await expect(end).toContainText("3번 답은 제출되지 않았습니다"); await expect(end).toContainText("가상 끊긴 동안 쓴 답"); await expect(end).not.toContainText("지금까지 쓴 답으로 제출했습니다"); await expect(end).not.toContainText("1번");
  const left = () => page.evaluate(() => JSON.stringify({ ...sessionStorage })); expect(await left()).toContain("가상 끊긴 동안 쓴 답");
  await end.getByRole("button", { name: "다음 응시자" }).click(); await expect(page.getByLabel("입장 코드", { exact: true })).toHaveValue(""); expect(await left()).toContain("가상 끊긴 동안 쓴 답");
});

test("16 점수 직접 넣기: 답만 잃음(서버에는 들어감) → 점수를 고쳐 다시 넣기 — 말없이 두 번 들어가지 않아야", async ({ page }) => {
  await open(page, "manual", S.b.pid); let lost = 0;
  await page.route(`${API}**`, async (r) => { if ((r.request().postDataJSON?.() as J | null)?.action !== "diagManualSave" || lost) return r.fallback(); lost++; await r.fetch(); await r.abort("internetdisconnected"); });
  await box(page, "diag-man-sections").click(); await box(page, "diag-man-name").fill("가상답잃음"); await grade(page, ""); /* 저절로 든 대상 학년을 비움 — 학년이 있으면 점수를 고칠 때 추천 학급이 달라져 같은 학생인지 묻는다(아래 걸음이 봄) */ await page.getByLabel("독해 점수").fill("1"); await box(page, "diag-man-save").click(); await expect.poll(() => lost).toBe(1); await expect(page.getByText(/들어갔는지 답을 받지 못했습니다/)).toBeVisible(LOAD);
  await box(page, "diag-man-sections").click(); await box(page, "diag-man-name").fill("가상답잃음"); await page.getByLabel("독해 점수").fill("2"); await box(page, "diag-man-save").click(); await expect(page.getByText(/들어갔는지 답을 받지 못했습니다/)).toHaveCount(0, LOAD); await expect(row(page, "diag-man-list", "가상답잃음"), "목록에도 고친 점수").toContainText("2 / 10", LOAD); await shot(page, "16_답_잃은_뒤_다시_넣기");
  expect((await list(S.b.pid)).filter((x) => x.taker_name === "가상답잃음").map((x) => x.total), "기록 하나 · 고친 점수").toEqual([2]);
  // 이름은 같은데 학급이 다르면 묻는다 — 다른 학생을 고르면 둘 다 남는다
  await expect(page.locator("#toasts").getByText("넣었습니다.", { exact: true }), "앞 걸음의 알림이 사라진 뒤").toHaveCount(0, LOAD);
  lost = 0; await box(page, "diag-man-sections").click(); await box(page, "diag-man-name").fill("가상같은이름둘"); await grade(page, "중2"); await box(page, "diag-man-class").selectOption("가상A반"); await page.getByLabel("독해 점수").fill("1"); await box(page, "diag-man-save").click(); await expect.poll(() => lost).toBe(1); await expect(page.getByText(/들어갔는지 답을 받지 못했습니다/)).toBeVisible(LOAD);
  await box(page, "diag-man-class").selectOption("가상B반"); await page.getByRole("dialog", { name: "학급 바꾸기" }).getByRole("button", { name: "바꾸기", exact: true }).click({ timeout: 3000 }).catch(() => {}); /* 8번이 학급 평균을 저장했으면 추천 학급을 묻는다 */ await page.getByLabel("독해 점수").fill("2"); await box(page, "diag-man-save").click(); await expect(page.getByRole("dialog", { name: "같은 학생인가요?" })).toBeVisible(LOAD); await page.waitForTimeout(600); await expect(page.locator("#net .net-band"), "답이 왔으면 붉은 줄은 거둠").toHaveCount(0); await expect(page.locator("#toasts").getByText("넣었습니다.", { exact: true }), "묻는 동안 넣었다고 하지 않음").toHaveCount(0); await shot(page, "16_같은_이름_묻기"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "16_같은_이름_묻기_1280"); await page.setViewportSize({ width: 1707, height: 897 }); await box(page, "diag-man-other").click(); await expect(page.getByRole("dialog", { name: "같은 학생인가요?" })).toHaveCount(0, LOAD);
  await expect.poll(async () => (await list(S.b.pid)).filter((x) => x.taker_name === "가상같은이름둘").map((x) => x.total).sort()).toEqual([1, 2]);
  // 답을 잃은 뒤 다음 학생을 이어 넣으면 앞 학생 기록은 그대로 두고 새로 들어간다
  lost = 0; await box(page, "diag-man-sections").click(); await box(page, "diag-man-name").fill("가상앞학생"); await page.getByLabel("독해 점수").fill("1"); await box(page, "diag-man-save").click(); await expect.poll(() => lost).toBe(1); await expect(page.getByText(/들어갔는지 답을 받지 못했습니다/)).toBeVisible(LOAD);
  await box(page, "diag-man-name").fill("가상이어학생"); await page.getByLabel("독해 점수").fill("2"); await box(page, "diag-man-save").click(); await expect(page.getByText(/들어갔는지 답을 받지 못했습니다/)).toHaveCount(0, LOAD);
  await expect.poll(async () => (await list(S.b.pid)).filter((x) => /가상(앞|이어)학생/.test(x.taker_name)).map((x) => [x.taker_name, x.total]).sort()).toEqual([["가상앞학생", 1], ["가상이어학생", 2]]);
});

test("17 붙여 넣어 추가: 답만 잃음(서버에는 들어감) → 그대로 다시 누르면 한 번만 · 글을 고쳐 누르면 먼저 물음", async ({ page, request }) => {
  const pid = (await diagPaper(request, S.T.owner, "가상 진단 붙임", 30)).pid; let lost = 0, sent = 0;
  const titles = async (k: string) => (await call("bankQuestions", { paper_id: pid })).questions.map((x: J) => x.title_html as string).filter((x: string) => x.includes(k));
  await page.route(`${API}**`, async (r) => { if ((r.request().postDataJSON?.() as J | null)?.action !== "bankQuestionBulk") return r.fallback(); sent++; if (lost) return r.fallback(); lost++; await r.fetch(); await r.abort("internetdisconnected"); });
  const text = (k: string, m = "") => [`1. ${k} 첫째 물음?${m}`, "① 가 ② 나", "정답: ②", `2. ${k} 둘째 물음?`, "① 가 ② 나", "정답: ①"].join("\n");
  const start = async (k: string) => { lost = 0; sent = 0; await box(page, "diag-paste-new").click(); await box(page, "diag-paste-text").fill(text(k)); await expect(box(page, "diag-paste-q")).toHaveCount(2); await box(page, "diag-paste-save").click(); await expect.poll(() => lost).toBe(1); await expect(d.locator(".diag-err")).toBeVisible(LOAD); };
  const d = dlg(page, "붙여 넣어 한꺼번에 추가"), asked = page.getByRole("dialog", { name: "앞서 보낸 문항" });
  await open(page, "questions", pid); await expect(box(page, "diag-paste-new")).toBeVisible(LOAD);
  await start("가상그대로"); await box(page, "diag-paste-save").click(); await expect(d).toHaveCount(0, LOAD);
  expect(await titles("가상그대로"), "그대로 다시 누름 — 두 문항만").toHaveLength(2);
  await start("가상고침"); await box(page, "diag-paste-text").fill(text("가상고침", " 고친 말")); await box(page, "diag-paste-save").click();
  await expect(asked).toContainText("앞서 보낸 2문항이 들어갔는지 답을 받지 못했습니다", LOAD); await shot(page, "17_붙여넣기_답_잃고_고쳐_누름");
  await asked.getByRole("button", { name: "취소", exact: true }).click(); await expect(asked).toHaveCount(0); await expect(box(page, "diag-paste-text")).toHaveValue(/고친 말/);
  expect(sent, "취소하면 보내지 않음").toBe(1); expect(await titles("가상고침")).toHaveLength(2);
  await box(page, "diag-paste-save").click(); await asked.getByRole("button", { name: "그래도 추가" }).click(LOAD); await expect(d).toHaveCount(0, LOAD); expect(await titles("가상고침"), "알고 누르면 더 들어감").toHaveLength(4);
});
