// 시연 준비에서 찾은 틀린 곳 38 · 39 를 써 본 차례 그대로:
//   38 성적표 코멘트 — 시험지에 문항이 없는 영역에 AI 가 지어 둔 평이 인쇄되지 않음(선생님이 쓴 글은 보임) · 그 영역의 [AI 로 다시 만들기] 없음 ·
//      점수 직접 넣기 영역별에 '/ 0' 칸 없음 — 39 점수 직접 넣기에서 0점으로 고치면 앞 점수의 추천 학급이 남지 않음.
// 자료는 모두 지어낸 가상 자료(시험 DB).
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs as open, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ timeout: 180_000 });
const expect = base.configure({ timeout: 20_000 });
const db = testDb(), S: J = {}, OWNER = "owner@test.kr", shot = shooter("diag_noitems");
test.afterAll(() => db.end());
const openAs = async (page: Page, path: string) => { await page.setViewportSize({ width: 1707, height: 897 }); await open(page, OWNER, path, 90_000); };
const url = (scr: string) => `/#/${WS}/diag/${scr}?p=${S.p.pid}`;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  resetDb();
  S.T = await diagAccounts(request, "ff");
  S.p = await diagPaper(request, S.T.owner, "가상 네 영역 진단", 40); // 듣기 · 문법 · 독해 · 작문(어휘 문항 없음), 만점 10
  await apiCall(request, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반", is_below: false }, { name: "가상B반", is_below: false }] }, S.T.owner, WS);
  const avg = await apiCall(request, "diagClassAvg", {}, S.T.owner, WS);
  await apiCall(request, "diagClassAvgSave", { grade: "중2", stamp: avg.stamps["중2"] ?? "", rows: [
    { class_name: "가상A반", listening: 2, reading: 2, writing: 2, vocab: 0, grammar: 1, total: 8 }, { class_name: "가상B반", listening: 1, reading: 1, writing: 0, vocab: 0, grammar: 1, total: 3 }] }, S.T.owner, WS);
  S.a = await diagTake(request, S.T.de, S.p.pid, "가상코멘트", { [S.p.q[0]]: "2", [S.p.q[1]]: "1,3" }, "가상A반");
  // 전에 AI 가 만들어 둔 글(문항이 없는 어휘에도 하나)
  await db`insert into assess.attempt_comments (attempt_id, kind, section, body, source, model, updated_by) values
    (${S.a}, 'section', 'Listening', '가상 듣기 평입니다.', 'ai', 'x', ${OWNER}), (${S.a}, 'section', 'Vocabulary', '어휘는 0점으로 많이 부족합니다.', 'ai', 'x', ${OWNER})`;
});

test("38 성적표: 문항이 없는 영역의 AI 평은 인쇄하지 않고, 선생님이 쓰면 보임", async ({ page }) => {
  await openAs(page, url("report"));
  await page.getByTestId("diag-report-list").locator("tr", { hasText: "가상코멘트" }).getByRole("button", { name: "보기" }).click();
  const v = page.getByRole("dialog", { name: "진단 성적표" }), paper = v.locator(".pv-pages");
  await expect(paper).toContainText("가상 듣기 평입니다.");
  await v.locator(".dr-says").first().scrollIntoViewIfNeeded();
  await shot(page, "38_성적표");
  await expect(paper).not.toContainText("어휘는 0점으로 많이 부족합니다.");
  const box = v.locator(".dr-edit:has([data-testid=diag-comment-section-Vocabulary])");
  await box.scrollIntoViewIfNeeded();
  await shot(page, "38_코멘트칸");
  // 안내 글은 글 칸 아래 단추 줄에 — 이름 칸에서 잘리지 않게(1707 · 1280)
  const tell = box.locator(".dr-acts .note");
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    await box.scrollIntoViewIfNeeded();
    await expect(tell).toBeInViewport({ ratio: 1 });
    expect(await tell.evaluate((x) => { const r = x.getBoundingClientRect(); return [0.02, 0.5, 0.98].every((k) => x.contains(document.elementFromPoint(r.left + r.width * k, r.top + r.height / 2))); }), `${w}: 가리는 것 없음`).toBe(true);
    if (w !== 1707) await shot(page, `38_코멘트칸_${w}`);
  }
  await page.setViewportSize({ width: 1707, height: 897 });
  await expect(box).toContainText("이 시험지에 문항이 없는 영역(AI 글은 인쇄하지 않음)");
  await expect(v.getByTestId("diag-comment-ai-section-Vocabulary")).toHaveCount(0);
  await expect(v.getByTestId("diag-comment-ai-section-Listening")).toHaveCount(1);
  // 원래 되던 길: 선생님이 직접 쓴 글은 그대로 인쇄
  await v.getByTestId("diag-comment-section-Vocabulary").fill("어휘는 수업에서 따로 봅니다.");
  await box.getByRole("button", { name: "저장", exact: true }).click();
  await expect(paper).toContainText("어휘는 수업에서 따로 봅니다.");
});

test("39 점수 직접 넣기: 점수를 0으로 고치면 추천 학급도 비워짐 · 다시 넣으면 다시 추천 · 사람이 고른 학급은 그대로 · 문항 없는 영역 칸은 없음", async ({ page }) => {
  await openAs(page, url("manual"));
  const cls = page.getByTestId("diag-man-class"), sec = page.getByTestId("diag-man-sec"), box = (l: string) => sec.getByLabel(`${l} 점수`);
  await page.getByTestId("diag-man-name").fill("가상영점이");
  await page.getByTestId("diag-man-grade").selectOption("중2");
  await page.getByTestId("diag-man-sections").click();
  await box("독해").fill("3"); await box("작문").fill("4");
  await expect(cls).toHaveValue("가상A반");
  await box("독해").fill("0"); await box("작문").fill("0");
  await shot(page, "39_0점으로고침");
  await expect(cls, "0점이면 추천이 없으므로 앞 점수의 학급이 남지 않음").toHaveValue("");
  await expect(sec.locator("label")).toHaveText([/문법/, /작문/, /독해/, /듣기/]); // 어휘 '/ 0' 칸 없음
  await box("독해").fill("3");
  await expect(cls, "다시 넣으면 다시 추천").toHaveValue("가상B반");
  // 사람이 고른 학급은 0점이어도 그대로
  await cls.selectOption("가상A반");
  await page.getByRole("dialog", { name: "학급 바꾸기" }).getByRole("button", { name: "바꾸기", exact: true }).click();
  await box("독해").fill("0");
  await expect(cls).toHaveValue("가상A반");
  await page.getByTestId("diag-man-save").click();
  await expect(page.locator("#toasts")).toContainText("넣었습니다.");
  const [r] = await db`select class_name, total_score::float8 as n from assess.attempts where taker_name = '가상영점이'`;
  expect([r.class_name, r.n]).toEqual(["가상A반", 0]);
});
