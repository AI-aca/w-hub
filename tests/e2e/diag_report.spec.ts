// 온라인 진단 › 성적표·코멘트·통계 채우기 화면 시험(8-B, 대조서 S-08·S-09·S-12·S-13·B-10~13·B-18·B-34·B-35·B-38·C-17·C-18). 자료는 모두 지어낸 가상 자료.
// 차례: 준비(지시문 · 학급 · 학급 평균 · 응시 셋 — 하나는 작년·중3) → 성적표 그래프 셋 · 평균 보이기 · 문항별 정답표 · 가로
//       → 연도·학년 고르기는 목록만(백분위·모집단 그대로) → 등록 학급 바꾸기(추천과 다르면 물음 · 저장 · 그사이 바뀜)
//       → 코멘트(선생님 글 띄어쓰기 · 칸 하나만 AI · 선생님 칸은 AI 제안 → 바꾸기 · 바뀐 내역으로 되돌리기 · 모두 만들기) → 실제 A4 PDF(세로·가로 쪽 크기) → 성적표 배너(없으면 없음 · 쪽마다 오른쪽 아래, 가장 긴 성적표에서 글과 안 겹침 — B-31) → 통계 두 탭(두 너비).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, widthsCheck } from "./daily_kit";
import { audit } from "./uiux_audit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";
import { highFirst } from "./high_first";
import { prShot } from "./pr_shot";
import { auditPrint } from "./print_audit";
import { failShown } from "./toast_kit";
import { API } from "./urls";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("diag_report");
const SHOTS = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/diag_report`;
const S: J = {};
const PRINT_OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`;
const url = (scr: string, p?: number, t?: string) => `/#/${WS}/diag/${scr}${p ? `?p=${p}${t ? `&t=${t}` : ""}` : ""}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const thisYear = String(calYear);

async function openReport(page: Page, name: string) {
  await page.getByTestId("diag-report-list").locator("tr", { hasText: name }).getByRole("button", { name: "보기" }).click();
  const v = dlg(page, "진단 성적표");
  await expect(v.locator(".pv-pages")).toContainText(name);
  return v;
}

test("준비: 지시문 · 학급 · 학급 평균 · 응시 셋(하나는 작년·중3)", async ({ request }) => {
  S.T = await diagAccounts(request, "dr");
  // 가짜 AI(tests/local/fake_ai.ts)를 부르게 시험 DB 에만 가짜 키·모델 이름(진짜 키 아님)
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "delete from core.settings where key in ('gemini_key', 'gemini_model'); insert into core.settings (key, value) values ('gemini_key', '\"test-key\"'::jsonb), ('gemini_model', '\"test-model\"'::jsonb)"], { stdio: "inherit" });
  for (const [key, content] of [["grade", "<<GRADE>> 답 모양 score"], ["overall", "<<OVERALL>> 답 모양 comment"], ["section", "<<SECTION>> 답 모양 comments"]])
    await apiCall(request, "diagPromptSave", { key, content, base: 0 }, S.T.owner, WS);
  await apiCall(request, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반" }, { name: "가상B반" }] }, S.T.owner, WS);
  const ca = await apiCall(request, "diagClassAvg", {}, S.T.de, WS);
  await apiCall(request, "diagClassAvgSave", { grade: "중2", stamp: ca.stamps["중2"], rows: [
    { class_name: "가상A반", listening: 1, reading: 0, writing: 0, vocab: 0, grammar: 1, total: 2 },
    { class_name: "가상B반", listening: 2, reading: 2, writing: 3, vocab: 0, grammar: 2, total: 9 }] }, S.T.de, WS);
  S.p = await diagPaper(request, S.T.owner, "가상 성적표 채우기", 40);
  const q = S.p.q as number[];
  S.a1 = await diagTake(request, S.T.de, S.p.pid, "가상학생일", { [q[0]]: "2", [q[1]]: "1,3", [q[2]]: "apple", [q[3]]: "가상 작문" }, "가상A반");
  S.a2 = await diagTake(request, S.T.de, S.p.pid, "가상학생이", { [q[0]]: "1" }, "가상A반");
  S.a3 = await diagTake(request, S.T.de, S.p.pid, "가상학생삼", { [q[0]]: "2", [q[2]]: "red car" }, "가상B반");
  const r3 = (await apiCall(request, "diagAttempts", { paper_id: S.p.pid }, S.T.de, WS)).rows.find((r: J) => r.id === S.a3);
  await apiCall(request, "diagAttemptSave", { id: S.a3, ver: r3.ver, values: { test_date: "2025-03-02", grade: "중3" } }, S.T.de, WS);
  // 서술형은 선생님이 점수를 넣고 확정(AI 채점이 아직이면 빈 칸을 채움) — 셋 모두 채점이 끝나 학생 통계에 듦
  const g = await apiCall(request, "diagGradeGet", { attempt_id: S.a1 }, S.T.de, WS);
  const empty = Object.fromEntries(g.items.filter((x: J) => x.score == null).map((x: J) => [x.item_id, x.max - 1]));
  await apiCall(request, "diagGradeSave", { attempt_id: S.a1, ver: g.attempt.ver, scores: empty, confirm: true }, S.T.de, WS);
  expect((await apiCall(request, "diagStats", { paper_id: S.p.pid }, S.T.de, WS)).students.length).toBe(3);
});

test("성적표: 그래프 셋 · 평균 보이기(모두·전체만·학급만) · 문항별 정답표 · 가로", async ({ page }) => {
  await openAs(page, "dr-de@test.kr", url("report", S.p.pid));
  const v = await openReport(page, "가상학생일"), pages = v.locator(".pv-pages");
  for (const name of ["총점 비교", "영역별 점수 비교", "영역별 균형도"]) await expect(pages.getByRole("img", { name, exact: true })).toHaveCount(1);
  // 시험지에 없는 영역(어휘)은 표에 없음 · 코멘트가 없는 영역은 정해진 한 줄 평 · 문항별 정답표는 처음부터 들어감 · 막대에 무늬 없음
  await expect(pages.locator(".dr-ch-tab tbody tr")).toHaveCount(5);
  await expect(pages.locator(".dr-ch-tab")).not.toContainText("어휘");
  await expect(pages.locator(".dr-say b")).toHaveText(["문법", "작문", "독해", "듣기"]);
  await expect(pages.locator(".dr-say p").first()).toContainText("평균");
  await expect(v.getByTestId("diag-report-qtable")).toBeChecked();
  await expect(pages.locator("pattern")).toHaveCount(0);
  // 배정 반: 총점 바로 아래, 총점 숫자와 같은 크기 · 같은 이름을 각주에 되풀이하지 않음(원장님 12-24)
  const size = (s: string) => pages.locator(s).evaluate((e) => getComputedStyle(e).fontSize);
  await expect(pages.getByTestId("diag-report-class-name")).toHaveText(/배정 반\s*가상A반/);
  expect(await size(".dr-cls b")).toBe(await size(".dr-ring b"));
  await expect(pages.getByTestId("diag-report-pop")).not.toContainText("가상A반");
  // 영역별 점수 표는 막대 그림 바로 아래(첫 쪽) — 학습 TIP 이 길면 둘째 쪽 맨 위(아래 배너 시험)
  await expect(pages.locator(".dr-main > .dr-ch-sec + .dr-tabs")).toHaveCount(1);
  const th = (t: string) => pages.locator("th", { hasText: t });
  await expect(th("전체 평균")).toHaveCount(1);
  await expect(th("학급 평균")).toHaveCount(1);
  await shot(page, "report_charts");
  await v.getByRole("button", { name: "전체만", exact: true }).click();
  await expect(th("학급 평균")).toHaveCount(0);
  await expect(th("전체 평균")).toHaveCount(1);
  await v.getByRole("button", { name: "학급만", exact: true }).click();
  await expect(th("전체 평균")).toHaveCount(0);
  await expect(th("학급 평균")).toHaveCount(1);
  await v.getByRole("button", { name: "모두", exact: true }).click();
  await v.getByTestId("diag-report-qtable").check();
  await expect(pages).toContainText("문항별 정답표");
  // 영역 차례(문법 · 작문 · 독해 · 듣기): 문법 O · 작문 △(선생님 점수 만점-1) · 독해 O · 듣기 O
  await expect(pages.locator(".dr-qm")).toHaveText(["O", "△", "O", "O"]);
  await shot(page, "report_qtable");
  await v.getByRole("button", { name: "가로", exact: true }).click();
  // 가로 종이가 창보다 넓으면 창 안 폭에 맞게 줄어 옆으로 굴러가지 않음(전에는 15px 넘침)
  await expect.poll(() => v.locator(".db").evaluate((e) => e.scrollWidth - e.clientWidth), { message: "창이 옆으로 굴러가지 않음" }).toBeLessThanOrEqual(0);
  await expect(pages.locator(".paper.land")).toHaveCount(1);
  await shot(page, "report_land");
  await v.getByRole("button", { name: "세로", exact: true }).click();
  await v.getByTestId("diag-report-qtable").uncheck();
});

test("채점 관리 · 성적표: 최근 1개월 응시가 없고 앞 것만 있으면 '최근 1개월만'을 끈 채로 열고, 누르면 그대로 따름", async ({ page }) => {
  await page.route(API, async (r) => {
    const a = (r.request().postDataJSON() as J | null)?.action;
    if (a !== "diagGradeList" && a !== "diagAttempts") { await r.fallback(); return; }
    // 채점 관리는 서버가 거른다: 처음 열 때(auto)는 거르지 않은 것으로, 칸을 켜면 한 달 안 응시가 없는 것으로(진짜 거르기는 서버 시험 diag_list_more_test · 화면 시험 diag_list_more)
    const { since, auto, ...b } = r.request().postDataJSON() as J, off = a === "diagGradeList" && since && !auto;
    const res = await r.fetch({ postData: JSON.stringify(b) }), d = await res.json(); // 서버에는 한 달 거르기를 빼고 물어 셋을 모두 받는다
    await r.fulfill({ response: res, json: { ...d, recent: false, rows: off ? [] : d.rows.map((x: J) => ({ ...x, test_date: "2025-03-02" })) } });
  });
  for (const [scr, box, list] of [["grading", "diag-grade-recent", "diag-grading"], ["report", "diag-report-recent", "diag-report-list"]] as const) {
    if (scr === "grading") await openAs(page, "dr-de@test.kr", url(scr, S.p.pid));
    else { await page.goto(url(scr, S.p.pid)); await page.reload(); } // 로그인은 한 번만(이미 들어온 창에는 로그인 단추가 없음)
    await expect(page.getByTestId(list).locator("tbody tr"), scr).toHaveCount(3);
    await expect(page.getByTestId(box), scr).not.toBeChecked();
    await prShot(page, 863, scr);
    await page.getByTestId(box).check();
    await expect(page.getByTestId(list)).not.toContainText("가상학생일");
  }
});

test("폭 1280: '시간 넘김' 칸이 든 응시 기록 · 채점 관리 표가 상자 안에 들어감(시험지를 고르지 않아 칸이 가장 많을 때)", async ({ page }) => {
  await page.route(API, async (r) => { // 응답만 바꿔 한 줄을 시간 넘김으로
    const a = (r.request().postDataJSON() as J | null)?.action;
    if (a !== "diagGradeList" && a !== "diagAttempts") { await r.fallback(); return; }
    const res = await r.fetch(), d = await res.json();
    await r.fulfill({ response: res, json: { ...d, rows: d.rows.map((x: J, i: number) => ({ ...x, is_overtime: i === 0 })) } });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const [scr, list] of [["attempts", "diag-attempts"], ["grading", "diag-grading"]] as const) {
    if (scr === "attempts") await openAs(page, "dr-de@test.kr", url(scr)); else await page.goto(url(scr));
    const box = page.getByTestId(list);
    if (scr === "grading") await page.getByTestId("diag-grade-recent").uncheck();
    await expect(box.locator("tbody tr"), scr).toHaveCount(3);
    await expect(box.locator("thead"), `${scr}: 시험지 칸까지 보임`).toContainText("시험지");
    await expect(box.locator("tbody .chip", { hasText: "넘김" })).toHaveCount(1);
    const oneLine = async (re: RegExp) => await box.locator("tbody td", { hasText: re }).evaluateAll((tds) => tds.map((td) => { const r = document.createRange(); r.selectNodeContents(td); return r.getBoundingClientRect().height < 2 * parseFloat(getComputedStyle(td).fontSize); }));
    expect(await oneLine(/^\s*\d+\s\/\s\d+\s*$/), `${scr}: 점수(채점 관리는 답안 수도)가 한 줄`).toEqual(Array.from({ length: scr === "grading" ? 6 : 3 }, () => true));
    if (scr === "attempts") {
      expect(await oneLine(/^\s*\d{4}-\d\d-\d\d \(.\)\s*$/), "응시일이 한 줄").toEqual([true, true, true]);
      await prShot(page, 922, "attempts-1280", 1280);
    }
    const over = await box.evaluate((e) => Math.max(...[e, ...e.querySelectorAll("*")].map((x) => (/auto|scroll|hidden/.test(getComputedStyle(x).overflowX) || x === e ? x.scrollWidth - x.clientWidth : 0))));
    expect(over, `${scr}: 표가 옆으로 넘치지 않음`).toBeLessThanOrEqual(1);
  }
});

test("성적표: 연도·학년 고르기는 목록만 거르고 백분위·모집단은 그대로(이 시험지의 채점이 끝난 학생)", async ({ page }) => {
  await openAs(page, "dr-de@test.kr", url("report", S.p.pid));
  await expect(page.locator(".main .content")).toContainText("백분위·전체 평균은 이 시험지의 채점이 끝난 학생 모두가 기준입니다(백분위는 0점을 빼고 셈)"); // 안내는 표 아래(항목 117 짜임 글 15)
  // '최근 1개월만'(원본 chk-report-recent-1m, 처음 켜짐): 지난해 응시(가상학생삼)는 목록에서만 빠짐
  const list = page.getByTestId("diag-report-list");
  await expect(page.getByTestId("diag-report-recent")).toBeChecked();
  await expect(list.locator("tbody tr")).toHaveCount(2);
  await expect(list).not.toContainText("가상학생삼");
  let v = await openReport(page, "가상학생이");
  await expect(v.getByTestId("diag-report-pop")).toContainText("이 시험지의 채점이 끝난 학생 3명 기준(백분위는 0점을 빼고 셈)");
  await page.keyboard.press("Escape");
  await page.getByTestId("diag-report-recent").uncheck();
  await expect(list.locator("tbody tr")).toHaveCount(3);
  v = await openReport(page, "가상학생이");
  const pct = await v.locator(".dr-kpi .dr-pct b").innerText();
  await expect(v.getByTestId("diag-report-pop")).toContainText("이 시험지의 채점이 끝난 학생 3명 기준(백분위는 0점을 빼고 셈)");
  await page.keyboard.press("Escape");
  await expect(v).toHaveCount(0);
  await page.getByRole("combobox", { name: "응시 연도" }).selectOption(thisYear);
  await page.getByRole("combobox", { name: "학년" }).selectOption("중2");
  await expect(page.getByTestId("diag-report-list").locator("tbody tr")).toHaveCount(2);
  await expect(page.getByTestId("diag-report-list")).not.toContainText("가상학생삼");
  v = await openReport(page, "가상학생이");
  await expect(v.locator(".dr-kpi .dr-pct b")).toHaveText(pct);
  await expect(v.getByTestId("diag-report-pop")).toContainText("이 시험지의 채점이 끝난 학생 3명 기준(백분위는 0점을 빼고 셈)");
  await page.keyboard.press("Escape");
  await page.getByRole("combobox", { name: "응시 연도" }).selectOption("2025");
  await expect(page.getByTestId("diag-report-list").locator("tbody tr")).toHaveCount(1);
  await expect(page.getByTestId("diag-report-list")).toContainText("가상학생삼");
});

test("성적표: 등록 학급 — 추천과 다르면 묻고, 저장하면 응시 기록이 바뀜 · 그사이 바뀌면 막음", async ({ page, request }) => {
  await openAs(page, "dr-de@test.kr", url("report", S.p.pid));
  const v = await openReport(page, "가상학생이"), sel = v.getByTestId("diag-report-class");
  await expect(v.getByTestId("diag-report-below")).toContainText("추천: 가상A반"); // 총점이 설정 Total 최저(2)의 70% 아래 → 최저 학급
  await sel.selectOption("가상B반");
  const ask = dlg(page, "학급 고르기");
  await expect(ask).toContainText("추천 학급은 ‘가상A반’");
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(sel).toHaveValue("가상A반");
  await sel.selectOption("가상B반");
  await ask.getByRole("button", { name: "고르기" }).click();
  await expect(v.locator(".pv-pages tbody tr").filter({ hasText: "합계" }).locator("td").last()).toHaveText("9"); // 고른 학급의 학급 평균(설정 Total)
  await v.getByTestId("diag-report-class-save").click();
  await expect(page.locator("#toasts .toast").last()).toContainText("학급을 ‘가상B반’으로 저장했습니다.");
  const row = async () => (await apiCall(request, "diagAttempts", { paper_id: S.p.pid }, S.T.de, WS)).rows.find((r: J) => r.id === S.a2);
  expect((await row()).class_name).toBe("가상B반");
  await expect(page.getByTestId("diag-report-list").locator("tr", { hasText: "가상학생이" })).toContainText("가상B반");
  // 그사이 다른 분이 고치면(판이 바뀜) 저장하지 않는다
  await sel.selectOption("가상A반"); // 추천 학급이라 묻지 않음 — 고른 학급으로 성적표를 다시 받은 뒤
  await expect(v.locator(".pv-pages tbody tr").filter({ hasText: "합계" }).locator("td").last()).toHaveText("2");
  const r = await row(); // 이 뒤에 다른 분이 고침
  await apiCall(request, "diagAttemptSave", { id: S.a2, ver: r.ver, values: { test_date: r.test_date.slice(0, 10) } }, S.T.de, WS);
  await v.getByTestId("diag-report-class-save").click();
  await expect(failShown(page).filter({ hasText: "그사이 다른 분이 이 응시 기록을 고쳤습니다" })).toHaveCount(1);
  expect((await row()).class_name).toBe("가상B반");
});

test("성적표: 코멘트 — 선생님 글 띄어쓰기 · 칸 하나만 AI 로 다시 · 선생님 칸은 제안 · 바뀐 내역으로 되돌리기 · 모두 만들기", async ({ page, request }) => {
  await openAs(page, "dr-de@test.kr", url("report", S.p.pid));
  const v = await openReport(page, "가상학생일");
  const ov = v.getByTestId("diag-comment-overall"), li = v.getByTestId("diag-comment-section-Listening"), rd = v.getByTestId("diag-comment-section-Reading");
  await ov.fill("가상 손.종합");
  await v.locator(".dr-edit", { has: page.getByTestId("diag-comment-overall") }).getByRole("button", { name: "저장" }).click();
  await expect(ov).toHaveValue("가상 손. 종합"); // 원본 cleanCommentSpacing
  await v.getByTestId("diag-comment-ai-section-Listening").click();
  const mk = dlg(page, "AI 코멘트 만들기");
  await expect(mk).toContainText("‘가상A반’ 학급을 기준으로");
  await mk.getByRole("button", { name: "만들기" }).click();
  await expect(li).toHaveValue("가상 AI Listening 코멘트");
  await expect([await ov.inputValue(), await rd.inputValue()]).toEqual(["가상 손. 종합", ""]); // 그 칸만
  // 선생님이 쓴 종합 칸: AI 글은 바로 들어가지 않고 제안 → [이 글로 바꾸기]
  const saved = async () => (await apiCall(request, "diagReport", { attempt_id: S.a1 }, S.T.de, WS)).comments.find((c: J) => c.kind === "overall").body;
  await v.getByTestId("diag-comment-ai-overall").click();
  await mk.getByRole("button", { name: "만들기" }).click();
  const sug = v.getByTestId("diag-comment-sug-overall");
  await expect(sug).toContainText("가상 AI 종합 코멘트");
  await expect(sug).toContainText("선생님이 쓴 글이 있어 바로 바꾸지 않았습니다.");
  await expect(sug, "제안 글에 그림 글자 없음").not.toContainText("🎯");
  await expect(ov).toHaveValue("가상 손. 종합");
  expect(await saved()).toBe("가상 손. 종합");
  await shot(page, "report_comment_suggest");
  await v.getByTestId("diag-comment-take-overall").click();
  await expect(ov, "고치는 칸은 저장된 글 그대로(뗀 글을 넣으면 저장할 때 원문이 바뀜)").toHaveValue("🎯 가상 AI 종합 코멘트");
  await expect(v.locator(".pv-pages .dr-ov p"), "성적표에는 그림 글자 없음").toHaveText("가상 AI 종합 코멘트");
  await expect(sug).toHaveCount(0);
  expect(await saved()).toBe("🎯 가상 AI 종합 코멘트");
  // [바뀐 내역]: 바뀌기 전 선생님 글 → 칸에 넣기(아직 안 바뀜) → [저장]으로 되돌림
  await v.getByTestId("diag-comment-hist-overall").click();
  const hist = v.getByTestId("diag-comment-hists-overall");
  await expect(hist).toContainText("가상 손. 종합");
  await expect(hist).toContainText("선생님 글");
  await shot(page, "report_comment_history");
  await hist.getByRole("button", { name: "이 글을 칸에 넣기" }).first().click();
  await expect(ov).toHaveValue("가상 손. 종합");
  expect(await saved()).toBe("🎯 가상 AI 종합 코멘트");
  await v.locator(".dr-edit", { has: page.getByTestId("diag-comment-overall") }).getByRole("button", { name: "저장" }).click();
  await expect(page.locator("#toasts .toast").last()).toContainText("저장했습니다.");
  expect(await saved()).toBe("가상 손. 종합");
  // 모두 만들기: 빈 칸·AI 칸은 바로, 선생님 칸(종합)은 제안
  await v.getByTestId("diag-comment-ai").click();
  await mk.getByRole("button", { name: "만들기" }).click();
  await expect(rd).toHaveValue("가상 AI Reading 코멘트");
  await expect(ov).toHaveValue("가상 손. 종합");
  await expect(sug).toContainText("가상 AI 종합 코멘트");
  await shot(page, "report_comments");
  // [고치러 가기]는 그 학생 채점 창까지 연다(목록에서 다시 찾지 않게)
  await v.getByRole("button", { name: "고치러 가기" }).click();
  await expect(page.getByTestId("diag-grade-dlg")).toContainText("가상학생일");
  await expect(page.getByTestId("diag-grading")).toBeVisible();
});

/** 실제 A4 PDF: 인쇄 창 대신 그 순간의 인쇄 종이를 PDF 로(인쇄를 끝내는 신호는 막음). 쪽 크기를 돌려준다 */
async function a4(page: Page, land: boolean): Promise<{ w: number; h: number; pages: number; css: string }> {
  const p = await page.context().newPage(); // 같은 로그인(인쇄를 끝내지 않은 종이는 쪽마다 새로)
  await prepare(p);
  await p.goto(url("report", S.p.pid));
  await p.evaluate(() => { // 로그인 뒤에(로그인 화면의 누름·글쇠는 그대로)
    window.print = () => {};
    const add = window.addEventListener.bind(window);
    window.addEventListener = ((t: string, l: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
      if (o === true && ["afterprint", "focus", "pointerdown", "keydown"].includes(t)) return; // printPapers 의 '인쇄 끝' 신호만
      add(t, l, o);
    }) as typeof window.addEventListener;
  });
  const v = await openReport(p, "가상학생일");
  await v.getByRole("button", { name: land ? "가로" : "세로", exact: true }).click();
  await v.getByTestId("diag-report-qtable").check();
  await expect(v.locator(".pv-pages .dr-qm")).toHaveCount(4);
  await v.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(p.locator("#paper-print .paper")).toHaveCount(1);
  await expect(p.locator("body")).toHaveClass(/pr-paper/); // 인쇄 모양(쪽 꾸밈)까지 끝난 뒤
  // 종이가 고른 쪽(@page) 규칙: 이름 붙은 쪽의 size(머리 없는 브라우저의 PDF 는 이름 붙은 쪽 크기를 읽지 않아 format 으로 A4 를 준다)
  const css = await p.evaluate(() => {
    const name = getComputedStyle(document.querySelector("#paper-print .paper")!).getPropertyValue("page");
    for (const sh of document.styleSheets) {
      let rules: CSSRuleList;
      try { rules = sh.cssRules; } catch { continue; } // 다른 곳에서 받은 글꼴 규칙 등은 읽을 수 없음
      for (const r of rules) {
        const t = r.cssText; if (t.includes(`@page ${name}`)) return t.match(new RegExp(`@page ${name} \\{[^}]*?size: ([^;]+);`))?.[1] ?? t.slice(0, 120);
      }
    }
    return name;
  });
  await p.emulateMedia({ media: "print" });
  const file = `${SHOTS}/report_a4_${land ? "land" : "portrait"}.pdf`;
  await p.pdf({ path: file, format: "A4", landscape: land, printBackground: true });
  await p.close();
  const raw = readFileSync(file).toString("latin1");
  const box = raw.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
  return { w: Number(box?.[1]), h: Number(box?.[2]), pages: (raw.match(/\/Type\s*\/Page[^s]/g) ?? []).length, css };
}

test("인쇄: 실제 A4 PDF — 세로는 세로 쪽, 가로는 가로 쪽", async ({ page }) => {
  await openAs(page, "dr-de@test.kr", url("report", S.p.pid));
  const por = await a4(page, false), lan = await a4(page, true);
  expect(Math.round(por.w) < Math.round(por.h) && Math.abs(por.w - 595) < 3).toBe(true);
  expect(Math.round(lan.w) > Math.round(lan.h) && Math.abs(lan.w - 842) < 3).toBe(true);
  expect(por.pages >= 1 && lan.pages >= 1).toBe(true);
  // 화면에서 고른 방향이 인쇄 쪽 규칙으로(Chrome 은 기본값 portrait 를 빼고 "a4" 로 적는다)
  expect([por.css, lan.css].map((x) => x.toLowerCase())).toEqual(["a4", "a4 landscape"]);
});

/** 그 학생 성적표를 인쇄 모양으로 만들어 실제 A4 PDF 로(a4 와 같은 길). 돌려줌 = 파일 경로 · 인쇄 종이의 배너 그림 수 */
async function printPdf(page: Page, name: string, file: string, land = false): Promise<{ file: string; banners: number; hasBn: boolean }> {
  const p = await page.context().newPage();
  await prepare(p);
  await p.goto(url("report", S.p.pid));
  await p.evaluate(() => {
    window.print = () => {};
    const add = window.addEventListener.bind(window);
    window.addEventListener = ((t: string, l: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
      if (o === true && ["afterprint", "focus", "pointerdown", "keydown"].includes(t)) return;
      add(t, l, o);
    }) as typeof window.addEventListener;
  });
  const v = await openReport(p, name);
  await v.getByRole("button", { name: land ? "가로" : "세로", exact: true }).click();
  await v.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(p.locator("#paper-print .paper")).toHaveCount(1);
  await expect(p.locator("body")).toHaveClass(/pr-paper/);
  const banners = await p.locator("#paper-print [data-testid=diag-report-banner]").count();
  const hasBn = await p.locator("#paper-print .paper.has-bn").count() > 0;
  await p.emulateMedia({ media: "print" });
  const path = `${SHOTS}/${file}`;
  await p.pdf({ path, format: "A4", landscape: land, printBackground: true });
  await p.close();
  return { file: path, banners, hasBn };
}
/** PDF 쪽마다: 그림이 그려진 칸(왼쪽 아래 기준 pt)과 글자 조각 칸. Chrome 이 쪽마다 되풀이해 그린 고정 그림(배너)을 찾는 데 쓴다 */
async function pdfBoxes(file: string): Promise<{ w: number; h: number; imgs: number[][]; texts: { s: string; box: number[] }[] }[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const d = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), isEvalSupported: false, verbosity: 0 }).promise;
  const mul = (m: number[], n: number[]) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const out = [];
  for (let i = 1; i <= d.numPages; i++) {
    const pg = await d.getPage(i), ol = await pg.getOperatorList();
    let ctm = [1, 0, 0, 1, 0, 0];
    const st: number[][] = [], imgs: number[][] = [];
    ol.fnArray.forEach((fn, k) => {
      const a = ol.argsArray[k] as number[];
      if (fn === pdfjs.OPS.save) st.push(ctm);
      else if (fn === pdfjs.OPS.restore) ctm = st.pop() ?? ctm;
      else if (fn === pdfjs.OPS.transform) ctm = mul(ctm, a);
      else if (fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintInlineImageXObject) {
        const xs = [ctm[4], ctm[4] + ctm[0]], ys = [ctm[5], ctm[5] + ctm[3]];
        imgs.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
      }
    });
    const texts = (await pg.getTextContent()).items.filter((t) => "str" in t && t.str.trim())
      .map((t) => { const x = t as { str: string; transform: number[]; width: number; height: number }; return { s: x.str, box: [x.transform[4], x.transform[5], x.transform[4] + x.width, x.transform[5] + x.height] }; });
    out.push({ w: pg.view[2], h: pg.view[3], imgs, texts });
  }
  return out;
}

/** 선생님 한마디 제목과 그 바로 위 글 사이(pt). 앞 글이 단 · 쪽을 넘어 이어질 때 상자가 글을 덮으면 5pt 쯤으로 줄어든다(제대로면 13pt 넘음) */
function noteGap(texts: { s: string; box: number[] }[]): number {
  const at = texts.find((t) => t.s.startsWith("선생님"))?.box;
  return at ? Math.min(...texts.filter((t) => t.box[1] > at[1] + 2 && t.box[0] < at[0] + 150 && t.box[2] > at[0]).map((t) => t.box[1] - at[3])) : Infinity;
}

test("인쇄: 성적표 배너 — 없으면 아무것도 안 붙음 · 올리면 쪽마다 오른쪽 아래, 글이 가장 긴 성적표에서도 내용과 겹치지 않음", async ({ page, request }) => {
  await openAs(page, "dr-de@test.kr", url("report", S.p.pid));
  // 코멘트를 칸마다 많이(이 시험의 가장 긴 성적표 — 여러 쪽으로 흐름). tail = 줄마다 붙는 글, ver = 앞서 저장한 번호
  const SECS = ["Grammar", "Writing", "Reading", "Listening", "Vocabulary"];
  const fill = async (tail: string, ver: number) => {
    const rows = (t: string, n: number) => Array.from({ length: n }, (_, i) => `${t} 가상 코멘트 ${i + 1}번째 줄입니다.${tail}`).join("\n");
    for (const [kind, section, body] of [["overall", "", rows("종합", 30)], ...SECS.map((x) => ["section", x, rows(x, 14)]), ["note", "", rows("기타", 14)]])
      await apiCall(request, "diagCommentSave", { attempt_id: S.a2, kind, section, body, ver }, S.T.de, WS);
  };
  // 가로 판: 글이 많아도 최대 3쪽(글 두 단 · 정답표 여러 단). 줄이 반 폭에 드는지는 글꼴마다 달라(CI 의 글꼴은 더 넓다) 쪽수는 짧은 줄로 본다
  await fill("", 0);
  const many = await pdfBoxes((await printPdf(page, "가상학생이", "report_many_land.pdf", true)).file);
  expect(many.length, "가로 판 쪽수").toBeLessThanOrEqual(3);
  await fill(" 쪽이 넘어가도 배너와 겹치지 않아야 합니다.", 1);
  const none = await printPdf(page, "가상학생이", "report_banner_none.pdf");
  expect([none.banners, none.hasBn]).toEqual([0, false]);
  expect((await pdfBoxes(none.file)).every((pg) => pg.imgs.length === 0)).toBe(true); // 빈자리·깨진 그림 없음
  const wide = await pdfBoxes((await printPdf(page, "가상학생이", "report_long_land.pdf", true)).file);
  expect(wide[0].texts.map((t) => t.s).join("").replace(/\s+/g, ""), "가로 판 1쪽에 난이도별 · 각주까지").toMatch(/난이도별.*채점이끝난학생3명기준|채점이끝난학생3명기준.*난이도별/);
  for (const pages of [many, wide]) {
    const said = pages.map((pg) => pg.texts.map((t) => t.s).join("")).join("").replace(/\s+/g, "");
    for (const [t, n] of [["종합", 30], ["Grammar", 14], ["Vocabulary", 14], ["기타", 14]] as const) for (let i = 1; i <= n; i++) expect(said, `가로 판 ${t} ${i}번째 줄`).toContain(`${t}가상코멘트${i}번째줄입니다.`);
    expect(pages.some((pg) => pg.texts.some((t) => t.s.startsWith("선생님"))), "한마디 제목이 종이에 있음").toBe(true);
    // 한마디 상자 · 한 영역의 평은 단이나 쪽 사이에서 갈리지 않음(줄 머리가 모두 같은 쪽 · 같은 단) · 상자가 앞 글을 덮지 않음
    for (const t of [...SECS, "기타"]) expect(new Set(pages.flatMap((pg, i) => pg.texts.filter((x) => x.s.startsWith(t)).map((x) => `${i + 1}쪽 ${x.box[0] < pg.w / 2 ? "왼쪽" : "오른쪽"} 단`))).size, `${t} 글이 한 자리에`).toBe(1);
    for (const [i, pg] of pages.entries()) expect(noteGap(pg.texts), `가로 판 ${i + 1}쪽 한마디 상자와 앞 글 사이`).toBeGreaterThan(10);
  }
  // 배너 올리기(원장, 관리 › 로고의 성적표 배너 자리와 같은 동작) — 가로로 긴 가상 그림
  const png = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 900; c.height = 150; const g = c.getContext("2d")!; g.fillStyle = "#c0307a"; g.fillRect(0, 0, 900, 150); return c.toDataURL("image/png"); });
  await apiCall(request, "brandSave", { ws: WS, slot: "banner", data: png }, S.T.owner, WS);
  try {
    const got = await printPdf(page, "가상학생이", "report_banner.pdf");
    expect([got.banners, got.hasBn]).toEqual([1, true]);
    const pages = await pdfBoxes(got.file);
    expect(pages.length).toBeGreaterThanOrEqual(2); // 여러 쪽
    const one = pages[0].texts.map((t) => t.s).join("").replace(/\s+/g, ""), two = pages[1].texts.map((t) => t.s).join("").replace(/\s+/g, "");
    expect(one, "긴 학습 TIP 은 1쪽에서 시작").toContain("학습TIP다음쪽에이어집니다");
    expect(one, "1쪽 아래 그래프가 밀려나지 않음").toContain("난이도별");
    expect(two, "나머지는 2쪽 맨 앞에").toContain("학습TIP앞쪽에서이어짐");
    expect(two.indexOf("앞쪽에서이어짐")).toBeLessThan(two.includes("영역별점수") ? two.indexOf("영역별점수") : Infinity);
    const flat = pages.map((pg) => pg.texts.map((t) => t.s).join("")).join("").replace(/\s+/g, "");
    for (const [t, n] of [["종합", 30], ["Grammar", 14], ["Vocabulary", 14], ["기타", 14]] as const) for (let i = 1; i <= n; i++) expect(flat, `${t} ${i}번째 줄이 종이에 있음`).toContain(`${t}가상코멘트${i}번째줄입니다.쪽이넘어가도배너와겹치지않아야합니다.`);
    for (const [i, pg] of pages.entries()) { const all = pg.texts.map((t) => t.s).join("").replace(/\s+/g, ""); expect(all, `${i + 1}쪽 머리에 시험지 · 학생 이름`).toContain("가상성적표채우기성적표"); expect(all).toContain("가상학생이"); expect(all, "쪽 번호").toContain(`${i + 1}/${pages.length}`); }
    const cut = (a: number[], b: number[]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    for (const [i, pg] of pages.entries()) {
      const bn = pg.imgs.filter((r) => r[0] > pg.w / 2 && r[3] < pg.h * 0.3);
      expect(bn.length, `${i + 1}쪽 배너`).toBe(1);
      const [x0, , x1] = bn[0];
      expect(pg.w - x1 < 60 && x1 - x0 > pg.w * 0.2, `${i + 1}쪽 오른쪽에 붙음 ${JSON.stringify(bn[0])}`).toBe(true);
      const hit = pg.texts.filter((t) => cut(t.box, bn[0]));
      expect(hit.map((t) => t.s), `${i + 1}쪽 배너와 겹친 글`).toEqual([]);
    }
  } finally {
    await apiCall(request, "brandClear", { ws: WS, slot: "banner" }, S.T.owner, WS); // 뒤 시험·사진은 배너 없이
  }
});

test("통계: 문항 통계(시험지 짜임) · 학생 통계(연도 · 학급별 · 학년마다 그래프) — 두 너비", async ({ page }) => {
  await openAs(page, "dr-de@test.kr", url("stats", S.p.pid));
  const comp = page.getByTestId("diag-stats-composition");
  await expect(page.locator(".ds-sum")).toContainText("총 문항 4개");
  await expect(page.locator(".ds-sum")).toContainText("총 배점 10점");
  for (const n of ["영역별 문항 수", "유형별 문항 수", "난이도별 문항 수", "배점별 문항 수"]) await expect(comp.locator(`svg[aria-label="${n}"]`)).toHaveCount(1);
  await widthsCheck(page, "통계", "stats_questions", shot);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("heading", { name: "점수 분포" }).scrollIntoViewIfNeeded(); // 응시 결과 표들도 사진으로
  await shot(page, "stats_questions_results_1440");
  await page.getByRole("tab", { name: "학생 통계" }).click();
  const all = page.getByTestId("diag-sstats-all"), cls = page.getByTestId("diag-sstats-class");
  await expect(all.locator("tbody tr")).toContainText("3명");
  await expect(cls.locator("tbody tr")).toHaveCount(2);
  await expect(cls.locator("tr", { hasText: "가상A반" })).toContainText("1명"); // 가상학생이는 앞 시험에서 가상B반으로 옮김
  await expect(page.locator("svg[aria-label='중2 학급별 평균 점수']")).toHaveCount(1);
  await expect(page.locator("svg[aria-label='중3 학생 수 비율']")).toHaveCount(1);
  // 학년마다 그 학년 응시만: 가상B반에는 중2(가상학생이)와 중3(가상학생삼)이 섞여 있어도 학년별로 1명씩
  await expect(page.locator(".dx-donut", { has: page.locator("svg[aria-label='중3 학생 수 비율']") }).locator("li")).toHaveText([/가상B반\s*1명/]);
  await expect(page.locator(".dx-donut", { has: page.locator("svg[aria-label='중2 학생 수 비율']") }).locator("li")).toHaveText([/가상A반\s*1명/, /가상B반\s*1명/]);
  await highFirst(cls, "점수"); // 학급별 표: 점수는 높은 학급부터
  await widthsCheck(page, "통계", "stats_students", shot);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId("diag-sstats-year").selectOption("2025");
  await expect(all.locator("tbody tr")).toContainText("1명");
  await expect(cls.locator("tbody tr")).toHaveCount(1);
  await expect(cls).toContainText("가상B반");
  await page.reload();
  await expect(page.getByTestId("diag-student-stats")).toBeVisible(); // 주소(t=students)로 같은 탭
});

/** 세 너비(1440·1366·390)에서 화면 기준 검사 0건 + 사진(맨 위 · 굴린 자리). 보기 창은 창 안이 굴러감 */
async function threeWidths(page: Page, name: string, scrollTo: string[] = [], box = ".content"): Promise<void> {
  for (const [w, h] of [[1440, 900], [1366, 768], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate((b) => { for (const el of document.querySelectorAll(b)) el.scrollTop = 0; }, box);
    await expect.poll(async () => (await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`), { message: `${name} ${w}: 화면 기준 위반`, timeout: 5_000 }).toEqual([]);
    await shot(page, `${name}_${w}`);
    for (const [i, sel] of scrollTo.entries()) {
      await page.locator(sel).first().scrollIntoViewIfNeeded();
      await shot(page, `${name}_${w}_${i + 1}`);
    }
  }
  await page.setViewportSize({ width: 1360, height: 860 });
}

test("세 너비 사진: 성적표 보기 창(그래프·영역표·코멘트) · 학생 통계 · 문항 통계", async ({ page }) => {
  await openAs(page, "dr-de@test.kr", url("report", S.p.pid));
  const v = await openReport(page, "가상학생일");
  await expect(v.locator("svg[aria-label='영역별 균형도']")).toHaveCount(1);
  await threeWidths(page, "w_report", [".pv-pages .dr-ch-bal", ".pv-pages .dr-ch-tab", "[data-testid='diag-comment-overall']"], ".pv-db");
  await page.keyboard.press("Escape");
  await page.goto(url("stats", S.p.pid, "students"));
  await expect(page.getByTestId("diag-student-stats")).toBeVisible();
  await threeWidths(page, "w_sstats", ["svg[aria-label='영역별 평균 점수']", ".dx-donut"]);
  await page.goto(url("stats", S.p.pid));
  await expect(page.getByTestId("diag-stats-composition")).toBeVisible();
  await threeWidths(page, "w_qstats", ["svg[aria-label='배점별 문항 수']", "[data-testid='diag-stats'] .card:last-child"]);
});

// 인쇄물 점검(print_audit.ts): 세로 · 가로 성적표(영역표 7칸 = 영역 · 점수 · 정답률 · 백분위 · 단계 · 전체 평균 · 학급 평균 + 문항별 정답표)
test("인쇄물 점검: 진단 성적표 세로 · 가로 — 잘림 · 넘침 · 빈 쪽 · 단추 · 표 쪽 나눔(A4 미리보기)", async ({ page }) => {
  test.setTimeout(300_000);
  await openAs(page, "dr-de@test.kr", url("report", S.p.pid));
  for (const land of [false, true]) {
    const v = await openReport(page, "가상학생일");
    await v.getByRole("button", { name: land ? "가로" : "세로", exact: true }).click();
    await expect(v.getByTestId("diag-report-qtable")).toBeChecked();
    await page.evaluate(() => { window.print = () => {}; });
    await v.getByRole("button", { name: "인쇄", exact: true }).click();
    const ask = dlg(page, "인쇄");
    await expect.poll(async () => (await page.locator("#paper-print .paper").count()) + (await ask.count()), { timeout: 20_000 }).toBeGreaterThan(0);
    if (await ask.count()) await ask.getByRole("button", { name: "인쇄", exact: true }).click();
    await auditPrint(page, PRINT_OUT, land ? "B_진단성적표_가로" : "B_진단성적표_세로", { land, allowPages: land ? 3 : 2 }); // 세로 기본 2쪽(원장님 12-24) · 가로는 쪽 높이가 낮아 글꼴(리눅스 CI)에 따라 코멘트가 셋째 쪽으로 이어짐 — 잘림 없이 이어지면 됨
    await page.evaluate(() => dispatchEvent(new Event("afterprint")));
    await expect(page.locator("#paper-print")).toHaveCount(0);
    await v.getByRole("button", { name: "닫기", exact: true }).click();
  }
});

test("학급별 통계: 점수 칸 머리를 처음 누르면 높은 학급부터 · 같은 점수 · 모두 0점인 학급은 '-' 가 아니라 0(아래 막대의 '0점'과 같은 값)", async ({ page, request }) => {
  const p = await diagPaper(request, S.T.owner, "가상 학급 점수 차례", 40), q = p.q as number[];
  for (const [name, cls, ans] of [["가상차례일", "가상가반", { [q[0]]: "2" }], ["가상차례이", "가상나반", { [q[0]]: "1" }], ["가상차례삼", "가상다반", { [q[0]]: "2", [q[1]]: "1,3", [q[2]]: "apple" }], ["가상차례사", "가상라반", { [q[0]]: "2" }]] as const) await diagTake(request, S.T.de, p.pid, name, ans, cls);
  await openAs(page, "dr-de@test.kr", url("stats", p.pid, "students"));
  const cls = page.getByTestId("diag-sstats-class");
  await expect(cls.locator("tbody tr")).toHaveCount(4);
  await page.setViewportSize({ width: 1707, height: 897 });
  expect(await highFirst(cls, "점수", async () => {
    await expect(cls.locator("tbody tr").first()).toContainText("가상다반");
    await expect(cls.locator("tbody tr").last()).toContainText("가상나반");
    await cls.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await prShot(page, 936, "zero-class-stats");
  })).toEqual([6, 2, 2, 0]);
  const bars = page.locator("svg[aria-label$='학급별 평균 점수']");
  await expect(bars.locator("text", { hasText: /^0(\.0)?점$/ }), "막대도 0점").toHaveCount(1);
});
