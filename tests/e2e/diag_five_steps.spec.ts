// 온라인 진단에서 누르는 시험이 없던 다섯 걸음. 자료는 모두 지어낸 가상 자료, AI 는 가짜 응답(tests/local/fake_ai.ts)만 쓴다.
// 차례: 준비(AI 키 없이 제출한 응시 셋 · 문항 셋짜리 시험지 하나) → 응시 화면 [주소 복사] → AI 키가 생긴 뒤 [AI 채점 다시 하기]가 빈 점수를 채움
//       → 진단 성적표 [다음 학생 ▶](끝 학생에서는 못 누름) → 문항 [아래로](맨 아래 문항은 못 누름) → 지문 다듬기 · 모범답안을 넣고 [저장]까지.
// 저장하는 걸음 셋은 저장한 뒤 새로 고쳐 화면에도 그대로인지 본다.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("diag_five_steps");
const S: J = {};
const url = (scr: string, p: number) => `/#/${WS}/diag/${scr}?p=${p}`;
const toast = (page: Page) => page.locator("#toasts .toast").last();
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });

test("준비: 계정 · AI 키 없이 제출한 응시 셋 · 문항 셋짜리 시험지(API)", async ({ request }) => {
  S.T = await diagAccounts(request, "d5");
  const db = testDb();
  try { await db`delete from core.settings where key in ('gemini_key', 'gemini_model')`; } finally { await db.end(); }
  for (const [key, content] of [["grade", "<<GRADE>> 답 모양 score"], ["q_model", "<<QM>> 답 모양 answer"], ["q_refine", "<<QR>> 답 모양 text"]])
    await apiCall(request, "diagPromptSave", { key, content, base: 0 }, S.T.owner, WS);
  S.p = await diagPaper(request, S.T.owner, "가상 다섯 걸음", 40);
  const q = S.p.q as number[];
  S.a1 = await diagTake(request, S.T.de, S.p.pid, "가상걸음가", { [q[0]]: "2", [q[1]]: "1,3" });
  S.a2 = await diagTake(request, S.T.de, S.p.pid, "가상걸음나", { [q[0]]: "1" });
  S.a3 = await diagTake(request, S.T.de, S.p.pid, "가상걸음다", { [q[0]]: "2", [q[3]]: "가상 작문 답" });
  S.p2 = (await apiCall(request, "bankPaperSave", { client_key: `e2e${Date.now()}five`, values: { name: "가상 문항 고치기", classification: "A", target_grade: "중2", time_limit_min: 30 } }, S.T.owner, WS)).id;
  for (const [i, t] of ["가상 첫째 질문", "가상 둘째 질문", "가상 셋째 질문"].entries())
    await apiCall(request, "bankQuestionSave", { paper_id: S.p2, client_key: `e2e${Date.now()}five${i}`, values: { section: "Reading", qtype: "주관형", difficulty: "중", score: 2, title_html: t, passage_html: `가상 지문 ${i + 1}`, answer: "", model_answer: `가상 옛 모범답안 ${i + 1}` } }, S.T.owner, WS);
});

test("응시 관리: [주소 복사]를 누르면 화면에 보이는 응시 화면 주소가 그대로 복사됨", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__copied.push(t); return Promise.resolve(); } } });
  });
  await openAs(page, "d5-de@test.kr", url("sessions", S.p.pid));
  const shown = (await page.getByTestId("diag-exam-url").textContent())!.trim();
  expect(shown).toContain("?diag=1");
  await page.getByRole("button", { name: "주소 복사" }).click();
  await expect(toast(page)).toContainText("주소를 복사했습니다.");
  expect(await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).toEqual([shown]);
  // 복사한 주소를 열면 입장 코드 화면
  await page.goto(shown);
  await expect(page.getByRole("region", { name: "입장 코드 입력" })).toBeVisible();
});

test("채점 관리: AI 키가 생긴 뒤 [AI 채점 다시 하기] → 빈 서술형 점수만 AI 점수로 차고 나머지 점수는 그대로", async ({ page, request }) => {
  const q = S.p.q as number[];
  const get = async () => await apiCall(request, "diagGradeGet", { attempt_id: S.a3 }, S.T.de, WS);
  const before = (await get()).items as J[];
  expect(before.map((x) => x.score)).toEqual([2, 0, 0, null]);
  const db = testDb(); // 가짜 AI 를 부르게 시험 DB 에만 가짜 키 · 모델 이름(진짜 키 아님)
  try { await db`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`; } finally { await db.end(); }
  await openAs(page, "d5-de@test.kr", url("grading", S.p.pid));
  await page.getByTestId("diag-grading").locator("tr", { hasText: "가상걸음다" }).getByRole("button", { name: "채점하기" }).click();
  const sheet = page.getByTestId("diag-grade-dlg");
  await expect(page.getByTestId("diag-score-4")).toHaveValue("");
  await expect(sheet).toContainText("빈 점수 1");
  await page.getByRole("button", { name: "AI 채점 다시 하기" }).click();
  await expect(toast(page)).toContainText("AI 채점: 1문항 매김");
  await expect(page.getByTestId("diag-score-4")).toHaveValue("3"); // 가짜 AI = 만점 4 - 1
  await expect(sheet).toContainText("가상 AI 채점 의견");
  await expect(sheet).toContainText("합계 5 / 10"); // 2 + 0 + 0 + 3
  await expect(sheet).not.toContainText("빈 점수");
  await shot(page, "ai_regrade");
  const after = await get();
  expect((after.items as J[]).map((x) => x.score)).toEqual([2, 0, 0, 3]);
  expect((after.items as J[])[3].ai_graded).toBe(true);
  expect(after.attempt.grade_status).not.toBe("confirmed"); // '끝나면 바로 확정'을 켜지 않음
  expect(q).toHaveLength(4);
  await page.reload(); // 새로 고쳐 다시 열어도 그 점수
  await page.getByTestId("diag-grading").locator("tr", { hasText: "가상걸음다" }).getByRole("button", { name: "채점하기" }).click();
  await expect(page.getByTestId("diag-score-4")).toHaveValue("3");
  await expect(sheet).toContainText("합계 5 / 10");
  await expect(sheet).not.toContainText("빈 점수");
});

test("진단 성적표: [다음 학생 ▶]은 목록 차례대로 아래 학생 · 끝 학생에서는 못 누름", async ({ page }) => {
  await openAs(page, "d5-de@test.kr", url("report", S.p.pid));
  const rows = page.getByTestId("diag-report-list").locator("tbody tr");
  await expect(rows).toHaveCount(3);
  const order = (await rows.allTextContents()).map((t) => t.match(/가상걸음[가나다]/)![0]);
  expect([...order].sort()).toEqual(["가상걸음가", "가상걸음나", "가상걸음다"]);
  await rows.first().getByRole("button", { name: "보기" }).click();
  const v = dlg(page, "진단 성적표"), next = v.getByRole("button", { name: "다음 학생 ▶" });
  await expect(v.locator(".pv-pages")).toContainText(order[0]);
  await expect(v.getByRole("button", { name: "◀ 앞 학생" })).toBeDisabled();
  for (const who of order.slice(1)) {
    await next.click();
    await expect(v.locator(".pv-pages")).toContainText(who);
    for (const other of order.filter((x) => x !== who)) await expect(v.locator(".pv-pages")).not.toContainText(other);
  }
  await expect(next).toBeDisabled();
  await shot(page, "report_next_last");
});

test("문항 관리: [아래로]를 누르면 그 문항이 한 칸 내려가고 번호가 다시 매겨짐 · 맨 아래 문항은 못 누름", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("questions", S.p2));
  const rows = page.getByTestId("diag-questions").locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole("button", { name: "3번 아래로" })).toBeDisabled();
  await page.getByRole("button", { name: "1번 아래로" }).click();
  await expect(rows.nth(0)).toContainText("가상 둘째 질문");
  await expect(rows.nth(1)).toContainText("가상 첫째 질문");
  await expect(rows.nth(2)).toContainText("가상 셋째 질문");
  await expect(page.getByRole("button", { name: "2번 아래로" })).toBeEnabled();
  const saved = (await apiCall(request, "bankQuestions", { paper_id: S.p2 }, S.T.owner, WS)).questions as J[];
  expect(saved.map((x) => [Number(x.no), x.title_html])).toEqual([[1, "가상 둘째 질문"], [2, "가상 첫째 질문"], [3, "가상 셋째 질문"]]);
  await page.reload(); // 새로 고쳐도 바꾼 차례
  await expect(rows).toHaveCount(3);
  for (const [i, t] of ["가상 둘째 질문", "가상 첫째 질문", "가상 셋째 질문"].entries()) await expect(rows.nth(i)).toContainText(t);
});

test("문항 창: 지문 다듬기 · 모범답안 제안을 넣고 [저장]하면 저장되고, 넣기만 하고 닫으면 그대로", async ({ page, request }) => {
  const one = async (t: string) => ((await apiCall(request, "bankQuestions", { paper_id: S.p2 }, S.T.owner, WS)).questions as J[]).find((x) => x.title_html === t)!;
  const was = await one("가상 셋째 질문");
  await openAs(page, "owner@test.kr", url("questions", S.p2));
  await page.getByRole("button", { name: "3번 고치기" }).click();
  const q = dlg(page, "3번 문항 고치기"), res = q.getByTestId("diag-ai-result");
  await q.getByTestId("diag-ai-q_refine").click();
  await expect(res).toContainText("지금 지문");
  await expect(res).toContainText("가상 지문 3");
  await expect(res).toContainText("가상 AI 다듬은 지문");
  await shot(page, "refine_suggest");
  await q.getByTestId("diag-ai-put").click();
  await expect(res).toHaveCount(0);
  await q.getByTestId("diag-ai-q_model").click();
  await expect(res).toContainText("가상 AI 모범답안");
  await q.getByTestId("diag-ai-put").click();
  await expect(res).toHaveCount(0);
  expect((await one("가상 셋째 질문")).passage_html).toBe(was.passage_html); // [저장] 전에는 그대로
  await q.getByTestId("diag-q-save").click();
  await expect(q).toHaveCount(0);
  const now = await one("가상 셋째 질문");
  expect(now.passage_html).toBe("가상 AI 다듬은 지문");
  expect(now.model_answer).toBe("가상 AI 모범답안");
  expect([now.title_html, now.score, now.difficulty, now.no]).toEqual([was.title_html, was.score, was.difficulty, was.no]);
  await page.reload(); // 새로 고쳐 다시 열어도 저장한 글
  await page.getByRole("button", { name: "3번 고치기" }).click();
  await expect(q.getByTestId("diag-q-passage")).toContainText("가상 AI 다듬은 지문");
  await expect(q.getByLabel("모범답안", { exact: true })).toHaveValue("가상 AI 모범답안");
  const other = await one("가상 첫째 질문"); // 다른 문항은 그대로
  expect([other.passage_html, other.model_answer]).toEqual(["가상 지문 1", "가상 옛 모범답안 1"]);
});
