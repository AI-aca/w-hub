// 온라인 진단 › 점수 직접 넣기: 시험지의 대상 학년이 저절로 들어감 · 다른 학년이면 묻기 · 넣은 뒤 학년이 남음(원본 handleScoreCategoryChange · handleGradeChange06 · clearScoreInputs).
//   채점 관리: 줄마다 답안 수(원본 loadAIGradeList). 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { holdAnswers } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 90_000 });
test.use({ actionTimeout: 20_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("diag_rec_grade");
let call: (a: string, b?: J) => Promise<J>, n = 0;
const key = () => `e2e${Date.now()}rg${n++}abc`;
test.beforeAll(async ({ playwright }) => {
  resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "rg");
  const own = (a: string, b: J) => apiCall(rq, a, b, S.T.owner, WS);
  S.p = await diagPaper(rq, S.T.owner, "가상 대상 중2", 40);
  const bare = async (name: string, target_grade: string) => (await own("bankPaperSave", { client_key: key(), values: { name, classification: "A", target_grade, time_limit_min: 30 } })).id as number;
  S.none = await bare("가상 대상 없음", ""); S.out = await bare("가상 대상 등록 밖", "고3");
  for (const g of ["중2", "중3"]) await own("diagClassesSave", { grade: g, stamp: "0", rows: [{ name: `가상${g}반`, is_below: false }, ...(g === "중2" ? [{ name: "가상윗반", is_below: false }] : [])] });
  const avg = (class_name: string, total: number) => ({ class_name, listening: 0, reading: total, writing: 0, vocab: 0, grammar: 0, total });
  await own("diagClassAvgSave", { grade: "중2", stamp: (await own("diagClassAvg", {})).stamps["중2"] ?? "", rows: [avg("가상중2반", 2), avg("가상윗반", 9)] }); // 독해 2점이면 추천은 가상중2반
  S.free = await bare("가상 대상 없고 문항 있음", "");
  await own("bankQuestionSave", { paper_id: S.free, client_key: key(), values: { section: "Reading", qtype: "주관형", difficulty: "상", score: 3, title_html: "가상 독해 질문", answer: "apple", model_answer: "가상 모범답안" } });
  const q = S.p.q as number[];
  await diagTake(rq, S.T.de, S.p.pid, "가상답안넷", { [q[0]]: "2", [q[1]]: "1", [q[2]]: "apple", [q[3]]: "가상 작문" }, "");
  await diagTake(rq, S.T.de, S.p.pid, "가상답안하나", { [q[0]]: "2", [q[2]]: "  " }, "");
  await own("diagManualSave", { paper_id: S.p.pid, client_key: key(), values: { taker_name: "가상옛중3", grade: "중3", class_name: "", test_date: "2026-03-02", mode: "sections", items: {}, sections: { Reading: 1 } } });
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

const url = (v: string, pid: number) => `/#/${WS}/diag/${v}?p=${pid}`;
const grade = (p: Page) => p.locator("select[data-testid=diag-man-grade]"), name = (p: Page) => p.getByTestId("diag-man-name");
const asked = (p: Page) => p.getByRole("dialog", { name: "학년 바꾸기" }), any = (p: Page) => p.locator("dialog[open]");
const enter = async (p: Page, pid = S.p.pid as number) => { await openAs(p, "owner@test.kr", url("manual", pid)); await expect(grade(p), "등록 학급을 받은 뒤 고르기 칸").toBeVisible(LOAD); await expect(p.getByTestId("diag-man-list")).not.toContainText("불러오는 중", LOAD); };
const put = async (p: Page, who: string) => { await name(p).fill(who); await p.getByTestId("diag-man-sections").click(); await p.getByLabel("독해 점수", { exact: true }).fill("2"); await p.getByTestId("diag-man-save").click(); await expect(name(p)).toHaveValue("", LOAD); };
const gradeOf = async (who: string) => ((await call("diagAttempts", { paper_id: S.p.pid })).rows as J[]).filter((r) => r.taker_name === who).map((r) => r.grade_at);
const cls = (p: Page) => p.locator("select[data-testid=diag-man-class]"), askCls = (p: Page) => p.getByRole("dialog", { name: "학급 바꾸기" });
const putOf = async (who: string, pid = S.p.pid as number) => ((await call("diagAttempts", { paper_id: pid })).rows as J[]).filter((r) => r.taker_name === who).map((r) => [r.grade_at, r.class_name]);
/** 점수까지 적어 [넣기]를 누르고 답은 붙들어 둠(서버에는 들어감) */
const sendHeld = async (p: Page, who: string) => {
  const h = await holdAnswers(p, ["diagManualSave"]);
  await name(p).fill(who); await p.getByTestId("diag-man-sections").click(); await p.getByLabel("독해 점수", { exact: true }).fill("2"); await expect(cls(p), "추천 학급이 들어감").toHaveValue("가상중2반");
  await p.getByTestId("diag-man-save").click(); await h.wait(1); return h;
};

test("시험지의 대상 학년이 저절로 들어가고 그 학년 학급이 나옴 · 들어간 학년만으로는 떠날 때 묻지 않음", async ({ page }) => {
  await enter(page); await expect(grade(page)).toHaveValue("중2", LOAD);
  await expect(page.getByTestId("diag-man-class").locator("option", { hasText: "가상중2반" })).toHaveCount(1);
  await shot(page, "1_저절로"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "1_저절로_1280");
  await page.locator(".side").getByRole("link", { name: "응시 기록" }).click(); await expect(page).toHaveURL(/\/diag\/attempts/); await expect(any(page)).toHaveCount(0);
});

test("다른 학년을 고르면 한 번 물음: 그대로 두기 = 대상 학년 · 바꾸기 = 고른 학년 · 대상 학년으로 돌아갈 때는 묻지 않음", async ({ page }) => {
  await enter(page); await expect(grade(page)).toHaveValue("중2", LOAD);
  await grade(page).selectOption("중3"); await expect(asked(page)).toContainText("이 시험지의 대상 학년은 ‘중2’입니다"); await expect(asked(page)).toContainText("‘중3’으로 바꿀까요?");
  await shot(page, "2_물음"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "2_물음_1280");
  await asked(page).getByRole("button", { name: "그대로 두기" }).click(); await expect(grade(page)).toHaveValue("중2");
  await grade(page).selectOption("중3"); await asked(page).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect(grade(page)).toHaveValue("중3");
  await expect(page.getByTestId("diag-man-class").locator("option", { hasText: "가상중3반" })).toHaveCount(1);
  await grade(page).selectOption("중2"); await expect(any(page)).toHaveCount(0); await expect(grade(page)).toHaveValue("중2");
  await grade(page).selectOption(""); await expect(any(page), "빈칸은 묻지 않음").toHaveCount(0); await expect(grade(page), "비운 것은 다시 채우지 않음").toHaveValue("");
});

test("넣은 뒤: 저절로 들어간 학년은 그대로 대상 학년 · 바꿔 넣었으면 다음 학생도 그 학년(다시 묻지 않음) · [비우기]면 대상 학년", async ({ page }) => {
  await enter(page); await expect(grade(page)).toHaveValue("중2", LOAD);
  await put(page, "가상이은하나"); await expect(grade(page)).toHaveValue("중2"); expect(await gradeOf("가상이은하나")).toEqual(["중2"]);
  await grade(page).selectOption("중3"); await asked(page).getByRole("button", { name: "바꾸기", exact: true }).click();
  await put(page, "가상이은둘"); await expect(grade(page), "다음 학생도 방금 넣은 학년").toHaveValue("중3");
  await put(page, "가상이은셋"); expect([await gradeOf("가상이은둘"), await gradeOf("가상이은셋")]).toEqual([["중3"], ["중3"]]); await expect(any(page)).toHaveCount(0);
  await name(page).fill("가상비울이름"); await page.getByTestId("diag-man-reset").click();
  const d = page.getByRole("dialog", { name: "비우기" }); await expect(d).toContainText("학년은 이 시험지의 대상 학년(중2)으로 돌아갑니다"); await d.getByRole("button", { name: "비우기" }).click();
  await expect(name(page)).toHaveValue(""); await expect(grade(page)).toHaveValue("중2");
});

test("넣은 기록을 고칠 때는 그 기록의 학년 · 그만두면 대상 학년", async ({ page }) => {
  await enter(page); await page.getByTestId("diag-man-list").locator("tr", { hasText: "가상옛중3" }).getByRole("button", { name: "고치기" }).click();
  await expect(name(page)).toHaveValue("가상옛중3", LOAD); await expect(grade(page)).toHaveValue("중3");
  await page.getByRole("button", { name: "고치기 그만두기" }).click(); await expect(any(page)).toHaveCount(0); await expect(grade(page)).toHaveValue("중2");
});

test("[넣기]의 답을 기다리는 사이 다음 학생의 학년을 고름: 묻는 동안 답이 와 칸이 비워져도 고른 학년이 남고 그 학년으로 들어감", async ({ page }) => {
  await enter(page); await expect(grade(page)).toHaveValue("중2", LOAD); const h = await holdAnswers(page, ["diagManualSave"]);
  await name(page).fill("가상앞아이"); await page.getByTestId("diag-man-sections").click(); await page.getByLabel("독해 점수", { exact: true }).fill("2"); await page.getByTestId("diag-man-save").click(); await h.wait(1);
  await grade(page).selectOption("중3"); await expect(asked(page)).toBeVisible(); await h.free(); await expect(name(page), "답이 와 칸을 비움").toHaveValue("", LOAD);
  await asked(page).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect(grade(page)).toHaveValue("중3");
  await put(page, "가상다음아이"); expect([await gradeOf("가상앞아이"), await gradeOf("가상다음아이")]).toEqual([["중2"], ["중3"]]);
});

test("학년을 묻는 사이 [고치기]로 부른 기록이 열림: [바꾸기]를 눌러도 그 기록의 학년은 그대로", async ({ page }) => {
  await call("diagManualSave", { paper_id: S.p.pid, client_key: key(), values: { taker_name: "가상고칠중2", grade: "중2", class_name: "", test_date: "2026-03-03", mode: "sections", items: {}, sections: { Reading: 1 } } });
  await enter(page); await expect(grade(page)).toHaveValue("중2", LOAD); const h = await holdAnswers(page, ["diagGradeGet"]);
  await page.getByTestId("diag-man-list").locator("tr", { hasText: "가상고칠중2" }).getByRole("button", { name: "고치기" }).click(); await h.wait(1);
  await grade(page).selectOption("중3"); await expect(asked(page)).toBeVisible(); await h.free(); await expect(name(page)).toHaveValue("가상고칠중2", LOAD);
  await asked(page).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect(any(page)).toHaveCount(0); await expect(grade(page)).toHaveValue("중2");
});

test("[넣기]의 답을 기다리는 사이 다음 학생의 학급을 고름: 묻는 동안 답이 와 칸이 비워져도 고른 학급이 남고 그 학급으로 들어감", async ({ page }) => {
  await enter(page); await expect(grade(page)).toHaveValue("중2", LOAD); const h = await sendHeld(page, "가상학급앞");
  await cls(page).selectOption("가상윗반"); await expect(askCls(page)).toBeVisible(); await h.free(); await expect(name(page), "답이 와 칸을 비움").toHaveValue("", LOAD);
  await askCls(page).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect(cls(page)).toHaveValue("가상윗반"); await expect(grade(page)).toHaveValue("중2");
  await shot(page, "4_학급남음"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "4_학급남음_1280");
  await put(page, "가상학급뒤"); expect([await putOf("가상학급앞"), await putOf("가상학급뒤")]).toEqual([[["중2", "가상중2반"]], [["중2", "가상윗반"]]]);
});

test("같은 때 [추천 학급 그대로]: 앞 학생의 추천 학급을 다음 학생 칸에 적지 않고, 다음 학생의 점수로 다시 추천함", async ({ page }) => {
  await enter(page); await expect(grade(page)).toHaveValue("중2", LOAD); const h = await sendHeld(page, "가상그대로앞");
  await cls(page).selectOption("가상윗반"); await expect(askCls(page)).toBeVisible(); await h.free(); await expect(name(page)).toHaveValue("", LOAD);
  await askCls(page).getByRole("button", { name: "추천 학급 그대로" }).click(); await expect(any(page)).toHaveCount(0); await expect(cls(page)).toHaveValue("");
  await page.getByTestId("diag-man-sections").click(); await page.getByLabel("독해 점수", { exact: true }).fill("3"); await expect(cls(page)).toHaveValue("가상중2반");
});

test("대상 학년이 없는 시험지: 답이 와 학년 칸까지 비워질 때 물음에 답해 고른 학급은 그 학년과 함께 남음", async ({ page }) => {
  await enter(page, S.free); await grade(page).selectOption("중2"); const h = await sendHeld(page, "가상빈학년앞");
  await cls(page).selectOption("가상윗반"); await expect(askCls(page)).toBeVisible(); await h.free(); await expect(name(page)).toHaveValue("", LOAD);
  await askCls(page).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect(cls(page)).toHaveValue("가상윗반"); await expect(grade(page)).toHaveValue("중2");
  await put(page, "가상빈학년뒤"); expect(await putOf("가상빈학년뒤", S.free)).toEqual([["중2", "가상윗반"]]);
});

test("대상 학년이 없는 시험지: 답을 기다리는 사이 앞 점수를 지우고(추천이 없어 묻지 않음) 고른 학급도 그 학년과 함께 남음", async ({ page }) => {
  await enter(page, S.free); await grade(page).selectOption("중2"); const h = await sendHeld(page, "가상빈학년셋");
  await page.getByLabel("독해 점수", { exact: true }).fill(""); await cls(page).selectOption("가상윗반"); await expect(any(page)).toHaveCount(0); await h.free(); await expect(name(page)).toHaveValue("", LOAD);
  await expect(cls(page)).toHaveValue("가상윗반"); await expect(grade(page)).toHaveValue("중2");
});

test("학급을 묻는 사이 [고치기]로 부른 기록이 열림: [바꾸기]를 눌러도 그 기록의 학급은 그대로", async ({ page }) => {
  await call("diagManualSave", { paper_id: S.p.pid, client_key: key(), values: { taker_name: "가상고칠학급", grade: "중2", class_name: "가상중2반", test_date: "2026-03-04", mode: "sections", items: {}, sections: { Reading: 1 } } });
  await enter(page); await expect(grade(page)).toHaveValue("중2", LOAD); const h = await holdAnswers(page, ["diagGradeGet"]);
  await page.getByTestId("diag-man-sections").click(); await page.getByLabel("독해 점수", { exact: true }).fill("2"); await expect(cls(page)).toHaveValue("가상중2반");
  await page.getByTestId("diag-man-list").locator("tr", { hasText: "가상고칠학급" }).getByRole("button", { name: "고치기" }).click();
  await page.getByRole("dialog", { name: "고칠 기록 불러오기" }).getByRole("button", { name: "버리고 불러오기" }).click(); await h.wait(1);
  await cls(page).selectOption("가상윗반"); await expect(askCls(page)).toBeVisible(); await h.free(); await expect(name(page)).toHaveValue("가상고칠학급", LOAD);
  await askCls(page).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect(any(page)).toHaveCount(0); await expect(cls(page)).toHaveValue("가상중2반");
});

const askMode = (p: Page) => p.getByRole("dialog", { name: "입력 꼴 바꾸기" }), byItem = (p: Page) => p.getByTestId("diag-man-items-mode"), bySec = (p: Page) => p.getByTestId("diag-man-sections");
/** 문항별 점수로 [넣기]를 누르고 답은 붙들어 둠 */
const sendItems = async (p: Page, who: string) => { const h = await holdAnswers(p, ["diagManualSave"]); await name(p).fill(who); await p.getByLabel("3번 점수", { exact: true }).fill("2"); await p.getByTestId("diag-man-save").click(); await h.wait(1); return h; };

test("[넣기]의 답을 기다리는 사이 [영역별]을 고름: 묻는 동안 답이 와 칸이 비워져도 영역별로 바뀌고 다음 학생이 영역별로 들어감", async ({ page }) => {
  await enter(page); const h = await sendItems(page, "가상꼴앞");
  await bySec(page).click(); await expect(askMode(page)).toBeVisible(); await h.free(); await expect(name(page), "답이 와 칸을 비움").toHaveValue("", LOAD);
  await askMode(page).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect(bySec(page)).toHaveAttribute("aria-pressed", "true"); await expect(byItem(page)).toHaveAttribute("aria-pressed", "false");
  await shot(page, "5_영역별남음"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "5_영역별남음_1280");
  await name(page).fill("가상꼴뒤"); await page.getByLabel("독해 점수", { exact: true }).fill("3"); await page.getByTestId("diag-man-save").click(); await expect(name(page)).toHaveValue("", LOAD);
  const got = ((await call("diagAttempts", { paper_id: S.p.pid })).rows as J[]).filter((r) => ["가상꼴앞", "가상꼴뒤"].includes(r.taker_name)).map((r) => [r.taker_name, r.total]).sort();
  expect(got).toEqual([["가상꼴뒤", 3], ["가상꼴앞", 2]]);
});

test("물음에 먼저 답해 [영역별]로 바꾼 뒤 [넣기]의 답이 와도 영역별 그대로", async ({ page }) => {
  await enter(page); const h = await sendItems(page, "가상꼴먼저");
  await bySec(page).click(); await askMode(page).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect(bySec(page)).toHaveAttribute("aria-pressed", "true");
  await h.free(); await expect(name(page)).toHaveValue("", LOAD); await expect(bySec(page)).toHaveAttribute("aria-pressed", "true");
});

test("입력 꼴을 묻는 사이 답이 온 뒤 [그대로 두기]: 문항별 그대로", async ({ page }) => {
  await enter(page); const h = await sendItems(page, "가상꼴그대로");
  await bySec(page).click(); await expect(askMode(page)).toBeVisible(); await h.free(); await expect(name(page)).toHaveValue("", LOAD);
  await askMode(page).getByRole("button", { name: "그대로 두기" }).click(); await expect(any(page)).toHaveCount(0); await expect(byItem(page)).toHaveAttribute("aria-pressed", "true");
});

test("입력 꼴을 묻는 사이 [고치기]로 부른 기록이 열림: [바꾸기]를 눌러도 그 기록은 문항별 그대로", async ({ page }) => {
  await call("diagManualSave", { paper_id: S.p.pid, client_key: key(), values: { taker_name: "가상고칠꼴", grade: "중2", class_name: "", test_date: "2026-03-05", mode: "items", items: { [S.p.q[2]]: 1 }, sections: {} } });
  await enter(page); const h = await holdAnswers(page, ["diagGradeGet"]); await page.getByLabel("3번 점수", { exact: true }).fill("2");
  await page.getByTestId("diag-man-list").locator("tr", { hasText: "가상고칠꼴" }).getByRole("button", { name: "고치기" }).click();
  await page.getByRole("dialog", { name: "고칠 기록 불러오기" }).getByRole("button", { name: "버리고 불러오기" }).click(); await h.wait(1);
  await bySec(page).click(); await expect(askMode(page)).toBeVisible(); await h.free(); await expect(name(page)).toHaveValue("가상고칠꼴", LOAD);
  await askMode(page).getByRole("button", { name: "바꾸기", exact: true }).click(); await expect(any(page)).toHaveCount(0);
  await expect(byItem(page)).toHaveAttribute("aria-pressed", "true"); await expect(page.getByLabel("3번 점수", { exact: true })).toHaveValue("1");
});

test("대상 학년이 없거나 등록 학년에 없는 시험지: 빈칸으로 시작하고 묻지 않음 · 시험지를 바꾸면 그 시험지의 대상 학년", async ({ page }) => {
  await enter(page, S.none); await expect(grade(page)).toHaveValue(""); await grade(page).selectOption("중3"); await expect(any(page)).toHaveCount(0); await grade(page).selectOption("");
  const pick = page.getByTestId("diag-paper-pick");
  await pick.selectOption(String(S.out)); await expect(pick).toHaveValue(String(S.out)); await expect(grade(page)).toHaveValue(""); await grade(page).selectOption("중3"); await expect(any(page)).toHaveCount(0); await grade(page).selectOption("");
  await pick.selectOption(String(S.p.pid)); await expect(grade(page)).toHaveValue("중2", LOAD);
});

test("채점 관리 목록의 답안 수: 쓴 문항 / 모든 문항(띄어쓰기만 있는 답은 뺌) · 점수만 직접 넣은 기록은 -", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("grading", S.p.pid)); await page.getByTestId("diag-grade-recent").uncheck(LOAD);
  const t = page.getByTestId("diag-grading"), cell = async (who: string) => { const i = (await t.locator("thead th").allInnerTexts()).findIndex((x) => x.trim().startsWith("답안")); return (await t.locator("tbody tr", { hasText: who }).locator("td").nth(i).innerText()).trim(); };
  await expect(t).toContainText("가상옛중3", LOAD); await expect(t.locator("thead")).toContainText("답안");
  expect([await cell("가상답안넷"), await cell("가상답안하나"), await cell("가상옛중3")]).toEqual(["4 / 4", "1 / 4", "-"]);
  await shot(page, "3_답안수"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "3_답안수_1280");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "1280 에서 옆으로 넘치지 않음").toBe(true);
});
