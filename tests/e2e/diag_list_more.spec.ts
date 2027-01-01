// 온라인 진단의 긴 목록: 500건이 넘으면 전체 수를 말하고 [더 불러오기]로 모두 나온다 · 오래된 해를 골라도 그해 응시가 나온다 · 단추를 눌러도 펼친 줄이 줄지 않는다.
//   한도 · 거르기의 갈래는 서버 시험 diag_list_more_test.ts. 자료는 모두 지어낸 가상 자료(시험 DB).
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 });
const shot = shooter("diag_list_more"), S: J = {};
const both = async (p: Page, name: string) => { for (const [w, h] of [[1280, 800], [1707, 897]]) { await p.setViewportSize({ width: w, height: h }); await shot(p, `${name}_${w}`); } };
const rows = (p: Page, id: string) => p.getByTestId(id).locator("tbody tr");
test.use({ viewport: { width: 1707, height: 897 } });
test.describe.configure({ timeout: 120_000 });
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "dlm");
  S.p = await diagPaper(rq, S.T.owner, "가상 긴 시험지", 40); S.q = await diagPaper(rq, S.T.owner, "가상 다른 시험지", 40);
  await rq.dispose();
  const db = testDb();
  try {
    const add = (pid: number, n: number, name: string, day: string) => db`insert into assess.attempts
      (assessment_id, taker_name, grade_at, test_date, status, grade_status, total_score, max_score, source, created_by, updated_by)
      select (select assessment_id from bank.papers where id = ${pid}), ${name} || g, '중2', ${day}::date, 'submitted', 'confirmed', 1, 10, 'legacy', 'many', 'many' from generate_series(1, ${n}::int) g`;
    await add(S.p.pid, 560, "가상작년", "2025-05-05"); await add(S.q.pid, 30, "가상재작년", "2024-05-05");
    await db`insert into assess.diag_sessions (workspace_id, paper_id, code_hash, taker_name, grade, class_name, code_expires_at, created_by)
      select ${WS}, ${S.p.pid}, md5('a' || g) || md5('b' || g), '가상코드' || g, '중2', '', now() + interval '1 hour', 'many' from generate_series(1, 520) g`;
  } finally { await db.end(); }
});

test("채점 관리: 시험지를 안 골라도 오래된 해의 응시가 나오고, 500건이 넘으면 전체 수를 말하고 더 불러옴", async ({ page }) => {
  await openAs(page, "dlm-de@test.kr", `/#/${WS}/diag/grading`);
  const more = page.getByTestId("diag-grade-more"), year = page.getByTestId("diag-grade-year");
  await expect(page.getByTestId("diag-grade-recent")).not.toBeChecked(); // 최근 1개월 응시가 없음
  await expect(rows(page, "diag-grading")).toHaveCount(500);
  await expect(more).toContainText("590건 가운데 최근 500건만 보입니다."); await both(page, "1_채점_500");
  await year.selectOption("2024"); // 최근 500건 밖
  await expect(rows(page, "diag-grading")).toHaveCount(30); await expect(more).toHaveCount(0); await expect(page.getByTestId("diag-grading")).toContainText("가상재작년30");
  await year.selectOption("");
  await more.getByRole("button", { name: "더 불러오기" }).click();
  await expect(rows(page, "diag-grading")).toHaveCount(590); await expect(more).toHaveCount(0); await both(page, "2_채점_모두");
  await page.getByRole("button", { name: "다시 불러오기" }).click(); await page.waitForTimeout(500);
  await expect(rows(page, "diag-grading"), "다시 불러와도 펼친 만큼").toHaveCount(590);
  await page.getByTestId("diag-grade-recent").check();
  await expect(page.getByTestId("diag-grading")).toContainText("고른 조건에 맞는 응시가 없습니다.");
});

test("채점 관리: 더 불러오지 못하면 보이던 줄은 그대로 두고 알리며, 다시 누르면 됨", async ({ page }) => {
  await openAs(page, "dlm-de@test.kr", `/#/${WS}/diag/grading`);
  const go = page.getByTestId("diag-grade-more").getByRole("button");
  await expect(rows(page, "diag-grading")).toHaveCount(500);
  let cut = true;
  await page.route(API, async (r) => { const b = r.request().postDataJSON() as J | null; if (cut && b?.action === "diagGradeList" && b.want > 500) await r.fulfill({ status: 500, json: { error: "가상 오류입니다." } }); else await r.fallback(); });
  await go.click();
  await expect(page.locator("#toasts, #net").filter({ hasText: "가상 오류입니다." }).first()).toBeVisible();
  await expect(rows(page, "diag-grading")).toHaveCount(500); await expect(go).toBeEnabled();
  cut = false; await go.click();
  await expect(rows(page, "diag-grading")).toHaveCount(590);
});

test("응시 관리: 코드가 500개를 넘으면 더 불러오고, 맨 아래 줄을 못 쓰게 해도 줄이 줄지 않음", async ({ page, request }) => {
  await openAs(page, "dlm-de@test.kr", `/#/${WS}/diag/sessions?p=${S.p.pid}`);
  const more = page.getByTestId("diag-sess-more");
  await expect(rows(page, "diag-sessions")).toHaveCount(500);
  await expect(more).toContainText("520건 가운데 최근 500건만 보입니다."); await both(page, "3_코드_500");
  await more.getByRole("button", { name: "더 불러오기" }).click();
  await expect(rows(page, "diag-sessions")).toHaveCount(520);
  const last = (await apiCall(request, "diagSessions", { paper_id: S.p.pid, want: 1000 }, S.T.de, WS)).rows.at(-1).taker_name as string;
  await page.getByRole("button", { name: `${last} 코드 못 쓰게 하기`, exact: true }).click();
  await page.getByRole("dialog", { name: "코드 못 쓰게 하기" }).getByRole("button", { name: "못 쓰게 하기", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("코드를 못 쓰게 했습니다.");
  await expect(rows(page, "diag-sessions")).toHaveCount(520); await expect(rows(page, "diag-sessions").filter({ hasText: "못 쓰게 함(선생님)" })).toHaveCount(1);
});

test("성적표: 기록이 5,000건을 넘어 잘리면 그렇다고 말하고, 다 보이면 말하지 않음", async ({ page }) => {
  await openAs(page, "dlm-de@test.kr", `/#/${WS}/diag/report?p=${S.p.pid}`);
  await expect(rows(page, "diag-report-list")).toHaveCount(560); await expect(page.getByTestId("diag-report-more")).toHaveCount(0);
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== "diagAttempts") return r.fallback(); const res = await r.fetch(); await r.fulfill({ response: res, json: { ...(await res.json()), more: true } }); });
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(page.getByTestId("diag-report-more")).toContainText("최근 5,000건 안에서만 보입니다.");
});

test("입장 코드 발급: 등록 학급을 받는 중에 창을 열어도, 받으면 학년 · 학급이 고르기 칸으로 바뀜", async ({ page, request }) => {
  await apiCall(request, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반" }] }, S.T.owner, WS);
  let go = () => {}; const held = new Promise<void>((r) => { go = r; });
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action === "diagClassAvg") await held; await r.fallback(); });
  await openAs(page, "dlm-de@test.kr", `/#/${WS}/diag/sessions?p=${S.q.pid}`);
  await page.getByTestId("diag-issue").click();
  const d = page.getByRole("dialog", { name: "입장 코드 발급" });
  await d.getByTestId("diag-taker").fill("가상느린");
  await expect(d.locator("input[data-testid=diag-issue-class]")).toBeVisible(); // 아직 받기 전
  go(); // 그 뒤로 창을 건드리지 않음
  await expect(d.locator("select[data-testid=diag-issue-class]")).toBeVisible();
  await expect(d.getByTestId("diag-taker")).toHaveValue("가상느린");
});
