// 온라인 진단: 소수 끝자리 때문에 갈리던 두 곳(틀415 · 416). 자료는 모두 지어낸 가상 자료.
//   성적표 영역별 한 줄 평 = 평균과의 차가 만점의 딱 5% 이면 '비슷'이 아님 · 학급 추천 = 총점이 두 학급 평균의 딱 한가운데이면 앞 학급.
import { expect, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, WS } from "./diag_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "default", timeout: 90_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("diag_even_point");
let n = 0;
const key = () => `e2e${Date.now()}ep${n++}abc`;
test.beforeAll(async ({ playwright }) => {
  resetDb(); const rq = await playwright.request.newContext(); S.T = await diagAccounts(rq, "ep");
  const own = (a: string, b: J) => apiCall(rq, a, b, S.T.owner, WS);
  S.pid = (await own("bankPaperSave", { client_key: key(), values: { name: "가상 딱 가운데", classification: "A", target_grade: "중2", time_limit_min: 30 } })).id;
  await own("bankQuestionSave", { paper_id: S.pid, client_key: key(), values: { section: "Reading", qtype: "주관형", difficulty: "상", score: 6, title_html: "가상 독해 질문", answer: "apple", model_answer: "가상 모범답안" } });
  await own("diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상앞반", is_below: false }, { name: "가상뒷반", is_below: false }] });
  const avg = (class_name: string, total: number) => ({ class_name, listening: 0, reading: total, writing: 0, vocab: 0, grammar: 0, total });
  await own("diagClassAvgSave", { grade: "중2", stamp: (await own("diagClassAvg", {})).stamps["중2"] ?? "", rows: [avg("가상앞반", 2.2), avg("가상뒷반", 0.8)] });
  for (const [who, score] of [["가상삼점하나", 3], ["가상삼점둘", 3], ["가상이점반하나", 2.5], ["가상이점반둘", 2.5], ["가상이점반셋", 2.5]] as const) // 평균 2.7
    await own("diagManualSave", { paper_id: S.pid, client_key: key(), values: { taker_name: who, grade: "중2", class_name: "", test_date: "", mode: "sections", items: {}, sections: { Reading: score } }, dup_ok: true });
  await rq.dispose();
});
test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1707, height: 897 }); });

test("성적표 영역별 평: 만점 6 · 점수 3 · 전체 평균 2.7(차가 딱 5%) = '높습니다' · 점수 2.5(차 0.2) = '비슷합니다'", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/report?p=${S.pid}`);
  const v = page.getByRole("dialog", { name: "진단 성적표" }), say = v.locator(".pv-pages .dr-say p").first(), open = async (who: string) => { await page.getByTestId("diag-report-list").locator("tr", { hasText: who }).getByRole("button", { name: "보기" }).click(LOAD); await expect(v.locator(".pv-pages")).toContainText(who, LOAD); };
  await open("가상이점반하나"); await expect(say).toContainText("전체 평균과 비슷합니다.");
  await v.getByRole("button", { name: "닫기" }).first().click(); await expect(v).toHaveCount(0);
  await open("가상삼점하나"); await expect(v.locator(".dr-ch-tab tbody tr").first()).toContainText("2.7"); await expect(say).toContainText("전체 평균보다 높습니다.");
  await say.scrollIntoViewIfNeeded(); await shot(page, "1_한줄평"); await page.setViewportSize({ width: 1280, height: 800 }); await say.scrollIntoViewIfNeeded(); await shot(page, "1_한줄평_1280");
});

test("점수 직접 넣기: 평균 2.2 인 앞 학급과 0.8 인 뒤 학급의 딱 한가운데(1.5점) = 앞 학급을 추천", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/manual?p=${S.pid}`);
  await expect(page.locator("select[data-testid=diag-man-grade]")).toHaveValue("중2", LOAD);
  await page.getByTestId("diag-man-sections").click(); const box = page.getByLabel("독해 점수", { exact: true }), rec = page.getByTestId("diag-rec");
  await box.fill("1"); await expect(rec).toHaveText("추천: 가상뒷반"); await box.fill("2"); await expect(rec).toHaveText("추천: 가상앞반");
  await box.fill("1"); await expect(rec).toHaveText("추천: 가상뒷반"); await box.fill("1.5"); await expect(rec).toHaveText("추천: 가상앞반");
  await shot(page, "2_추천"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "2_추천_1280");
});
