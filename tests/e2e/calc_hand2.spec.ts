// 화면에 숫자로 보이는 셈 값 = 가상 자료로 손셈한 값, 둘째(총괄 과제 12-24 — 첫째는 calc_hand.spec.ts). 기대 값은 모두 손으로 셈해 숫자 그대로 적는다.
//   다른 시험이 이미 보는 값(30항목 · 영역 · 총점 admission_stagecalc, 채점 diag_grade_test, 일일보고 daily_range, 출제 통계 개수 paper_compare)은 다시 하지 않는다.
//   보는 것: ① 온라인 진단 성적표 · 통계 — 딱 .5 로 떨어지는 정답률 · 평균 · 백분위 · 점수 분포  ② 진단 결과표 학부모용 = 선생님용(달성 % 포함)
//   ③ 지원·합격 알약 — '대기'도 합불 미입력, 영재학교 합격이면 과학고는 안 셈 · 홈 수와 같음  ④ 비율 글자(도넛 범례).
// 자료는 모두 지어낸 것(가명 학생 · 학교).
import { execFileSync } from "node:child_process";
import { expect as baseExpect, test, type APIRequestContext, type Page } from "@playwright/test";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { donutT } from "../../web/src/areas/analysis/paper_view";
import { scoreOf } from "../../web/src/areas/diag/stats_calc";
import { HAND } from "../server/wadmission/stage_hand";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, WS as WSB } from "./diag_kit";
import { resetDb } from "./fixtures";
import { ser } from "./mock_tokens";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = shooter("calc_hand2");
const S: J = {};
const SLOW = 60_000; // 화면 조각을 처음 받을 때 느린 PC
const squash = (xs: string[]) => xs.map((x) => x.replace(/\s+/g, " ").trim());

/** 독해 20점 · 문법 20점 시험지에 열 명(점수 직접 넣기). 독해 합 100.5 · 문법 합 60 · 총점 합 160.5 */
const TAKERS: [string, number, number][] = [["손셈일", 11.5, 3], ["손셈이", 20, 20], ["손셈삼", 20, 10], ["손셈사", 15, 5], ["손셈오", 10, 5], ["손셈육", 10, 0],
  ["손셈칠", 8, 10], ["손셈팔", 4, 6], ["손셈구", 2, 1], ["손셈십", 0, 0]];

test("준비: 진단 시험지와 열 명 점수", async ({ request }) => {
  const T = await diagAccounts(request, "ch");
  S.owner = T.owner;
  S.pid = (await apiCall(request, "bankPaperSave", { client_key: "calchand2paper01", values: { name: "가상 손셈 시험지", classification: "A", target_grade: "중2", time_limit_min: 40 } }, T.owner, WSB)).id;
  const q: number[] = [];
  for (const section of ["Reading", "Grammar"]) {
    const r = await apiCall(request, "bankQuestionSave", { paper_id: S.pid, client_key: `calchand2${section}`, values: { section, qtype: "주관형", difficulty: "중", score: 20, title_html: "가상 질문", answer: "apple" } }, T.owner, WSB);
    q.push(r.questions.find((x: J) => !q.includes(x.id)).id);
  }
  for (const [i, [name, r, g]] of TAKERS.entries())
    await apiCall(request, "diagManualSave", { client_key: `calchand2take${i}0`, paper_id: S.pid, values: { taker_name: name, grade: "중2", class_name: "", test_date: "2026-12-01", mode: "items", items: { [q[0]]: r, [q[1]]: g } } }, T.de, WSB);
});

test("온라인 진단 성적표: 독해 11.5 / 20 = 57.5% → 58% · 합계 14.5 / 40 = 36% · 상위 % · 전체 평균", async ({ page }) => {
  await openAs(page, "ch-de@test.kr", `/#/${WSB}/diag/report?p=${S.pid}`, SLOW);
  await page.getByTestId("diag-report-list").locator("tr", { hasText: "손셈일" }).getByRole("button", { name: "보기" }).click();
  const v = page.getByRole("dialog", { name: "진단 성적표" }).locator(".pv-pages");
  const line = async (h: string) => squash(await v.locator(".dr-ch-tab tbody tr").filter({ hasText: h }).locator("td").allInnerTexts());
  // 독해: 나보다 높은 넷은 20·20·15 셋, 0 보다 큰 아홉 → 33.3 → 33 + 1 · 평균 100.5 ÷ 10 = 10.05 → 10.1
  await expect(v.locator(".dr-ch-tab tbody tr").first()).toBeVisible();
  expect(await line("독해")).toEqual(["독해", "11.5 / 20", "58%", "상위 34%", "다소 우수", "10.1"]);
  // 문법: 나(3)보다 높은 20·10·5·5·10·6 여섯, 0 보다 큰 여덟 → 75 + 1 · 평균 6
  expect(await line("문법")).toEqual(["문법", "3 / 20", "15%", "상위 76%", "부족", "6"]);
  // 총점: 높은 40·30·20·15·18 다섯 ÷ 아홉 = 55.6 → 56 + 1 · 평균 160.5 ÷ 10 = 16.05 → 16.1
  expect(await line("합계")).toEqual(["합계", "14.5 / 40", "36%", "상위 57%", "다소 부족", "16.1"]);
  await shot(page, "성적표");
});

test("온라인 진단 통계: 총점 평균 16.1 · 독해 100.5 / 200 = 50.25% → 50.3% · 점수 분포 열 명 · 문항 통계와 학생 통계가 같은 값", async ({ page }) => {
  await openAs(page, "ch-de@test.kr", `/#/${WSB}/diag/stats?p=${S.pid}`, SLOW);
  const box = page.getByTestId("diag-stats");
  await expect(box.locator(".kpis")).toContainText("16.1점");
  await expect(box.locator(".kpis")).toContainText("40점");
  const card = (h: string) => box.locator(".card", { has: page.getByRole("heading", { name: h, exact: true }) });
  await expect(card("영역별 평균 정답률").locator("tbody tr", { hasText: "독해" })).toContainText("50.3%");
  await expect(card("영역별 평균 정답률").locator("tbody tr", { hasText: "문법" })).toContainText("30%");
  expect((await card("점수 분포").locator("tbody tr").allInnerTexts()).map((x) => Number(x.match(/(\d+)명/)![1]))).toEqual([2, 0, 2, 2, 1, 1, 0, 1, 0, 1]);
  await shot(page, "통계");
  await page.getByRole("tab", { name: "학생 통계" }).click();
  await expect(page.getByTestId("diag-sstats-all").locator("tbody tr td").nth(1)).toHaveText("10명");
  const td = squash(await page.getByTestId("diag-sstats-all").locator("tbody tr td").allInnerTexts());
  expect([td[1], td[2], td.includes("10.1"), td.includes("6")]).toEqual(["10명", "16.1", true, true]);
});

async function admSetup(rq: APIRequestContext): Promise<void> {
  const call = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
  sql("update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'weiz'");
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz").id;
  for (const n of ["손셈가", "손셈나", "손셈다", "손셈라", "손셈마"]) {
    S[n] = (await call("studentSave", { name: n, center_id: cid, school_name: "가상손셈중학교" })).id;
    await call("studentTrackSave", { student_id: S[n], school_year: 2028 });
  }
  const tr = Object.fromEntries(((await call("admList")).rows as J[]).map((r) => [r.name, r.track_id]));
  // 가 = 과학고만 · 나 = 둘 다 · 다 = 영재학교만 · 라 = 미정 · 마 = 과학고만
  sql(`insert into admission.targets (track_id, school_name) values (${tr["손셈가"]}, '가상과고'), (${tr["손셈나"]}, '가상과고'), (${tr["손셈마"]}, '가상과고')`);
  sql(`insert into admission.profiles (track_id, gifted_school) values (${tr["손셈나"]}, '가상영재'), (${tr["손셈다"]}, '가상영재')`);
  const save = async (n: string, key: string, value: string) => {
    const r = ((await call("admList")).rows as J[]).find((x) => x.name === n)!;
    await call("admPassSave", { track_id: tr[n], key, value, ver: r.ver });
  };
  await save("손셈나", "result_1st", "합"); // 과학고 최종이 '대기'가 된 뒤 영재학교에 합격
  await save("손셈나", "gifted_final", "합");
  await save("손셈다", "gifted_1st", "합");
  await save("손셈마", "result_final", "불");
}
const chip = (page: Page, name: RegExp) => page.locator(".qchips button.qc").filter({ hasText: name }).locator("b");

test("지원·합격 알약 · 홈: 1차 합을 넣어도 최종이 정해질 때까지 '결과 안 넣은 학생'에 남음 · 영재학교 합격 학생의 과학고 칸은 안 셈", async ({ page, request }) => {
  await admSetup(request);
  await openAs(page, "owner@test.kr", "/#/weiz/apply?y=all", SLOW);
  const want = async (o: Record<string, number>) => { for (const [k, n] of Object.entries(o)) await expect(chip(page, new RegExp(`^${k.replace(/[()]/g, "\\$&")}`)), k).toHaveText(String(n)); };
  // 처음 탭 = 영재학교. 영재학교 미정 = 가 · 라 · 마. 합불 미입력 = 가(과학고 빈 칸) · 다(영재학교 1차 합, 최종 대기)
  await want({ "전체": 5, "영재학교 최종 합격": 1, "과학고 최종 합격": 0, "합격한 학생 모두": 1, "과학고에 지원할 학생": 4, "지원학교 미정(영재학교)": 3, "결과 안 넣은 학생": 2 });
  await page.getByRole("tab", { name: "과학고", exact: true }).click();
  await want({ "전체": 5, "지원학교 미정(과학고)": 1, "결과 안 넣은 학생": 2 }); // 라만(다는 영재학교만 지원)
  await page.getByLabel("손셈가 과학고 1차 합불").selectOption("합");
  await expect(page.locator(".hsave")).toHaveText("저장됨");
  await expect(page.getByLabel("손셈가 과학고 최종 합불")).toHaveValue("대기");
  await want({ "결과 안 넣은 학생": 2 });
  await shot(page, "지원합격");
  await page.goto("/#/weiz/home");
  await expect(page.getByRole("region", { name: "지원·합격 · 결과 안 넣은 학생" }).locator(".ht-n b")).toHaveText("2");
  await page.goto(`/#/weiz/apply?y=all&s=${S["손셈다"]}`); // 할 일 줄이 여는 곳: 아직 넣을 것이 있는 영재학교 탭
  await expect(page.getByLabel("손셈다 영재학교 최종 합불")).toBeVisible();
  await page.goto("/#/weiz/apply?y=all");
  await page.getByRole("tab", { name: "과학고", exact: true }).click();
  await page.getByLabel("손셈가 과학고 최종 합불").selectOption("합");
  await want({ "과학고 최종 합격": 1, "합격한 학생 모두": 2, "결과 안 넣은 학생": 1 });
});

test("진단 결과표: 학부모용과 선생님용의 총점 · 영역 · 달성 %가 같음(230 / 400 = 57.5% → 58%)", async ({ page }) => {
  const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  const s = { ...scoreByStage(HAND, "C", DEFAULT_SCORING), gate: gateByStage(HAND, "C"), currentTotal: 230, areaCurrent: [120, 50, 60], gapToTarget: 80 };
  sql(`insert into admission.diagnoses (student_id, stage, total, gate_status, scores_json, model, created_by, created_by_role) values ('${S["손셈마"]}', 'C', 230, 'pass', ${q(s)}, 'test-model', 'owner@test.kr', 'admin')`);
  await openAs(page, "owner@test.kr", `/#/weiz/record/${S["손셈마"]}`, SLOW);
  await expect(page.getByLabel("전체 합계"), "학생 화면 결과 요약도 같은 %").toContainText("230 / 400점 달성 58%");
  const id = (await apiCall(page.request, "admStudent", { student_id: S["손셈마"] }, S.owner, "weiz")).diagnoses[0].id;
  for (const m of ["parent", "teacher"]) {
    await page.goto(`/#/weiz/record/${S["손셈마"]}/report/${id}/${m}`);
    await expect(page.locator(".dg-ring b")).toHaveText("230", { timeout: SLOW });
    await expect(page.locator(".dg-tabs a.on")).toHaveText(m === "parent" ? "학부모용" : "선생님용");
    expect(squash(await page.locator(".dg-arn").allInnerTexts()), m).toEqual(["120 / 210점", "50 / 75점", "60 / 115점", "230 / 400점"]);
    expect(squash(await page.locator(".dg-arf span:first-child").allInnerTexts()), m).toEqual(["달성 57%", "달성 67%", "달성 52%", "달성 58%"]);
    expect(squash(await page.locator(".dg-arf span:last-child").allInnerTexts()), m).toEqual(["만점까지 90점", "만점까지 25점", "만점까지 55점", "만점까지 170점"]);
    await expect(page.locator(".dg-hs")).toContainText("80점 부족");
    if (m === "parent") await shot(page, "결과표");
  }
});

test("온라인 진단 학생 통계의 점수 = 총점의 평균: (12+4+7+11)/4 = 8.5 — 반올림한 영역 평균을 더한 8.6 이 아님", () => {
  const t = (...xs: number[]) => xs.map((total) => ({ total }));
  expect([scoreOf(t(12, 4, 7, 11)), scoreOf(t(12, 4, 11)), scoreOf(t(7)), scoreOf([])]).toEqual([8.5, 9, 7, 0]);
});

test("출제 통계 비율(문항 리포트와 같은 원형 그래프): 23 / 80 = 28.75% → 29% · 적지 않은 문항은 빼고 나누며 그때만 기준 한 줄 · 글자 합은 반올림 때문에 100 에서 1 쯤 다를 수 있음", () => {
  const draw = (entries: [string, number][], total: number) => ser(donutT({ label: "난이도 분포", entries } as Parameters<typeof donutT>[0], [], total));
  const pcts = (h: string) => [...h.matchAll(/<small>(\d+)%<\/small>/g)].map((m) => m[1]);
  const all = draw([["상", 23], ["중", 41], ["하", 16]], 80);
  expect(pcts(all)).toEqual(["29", "51", "20"]);
  expect(all).not.toContain("문항 기준");
  const some = draw([["상", 23], ["중", 41]], 80); // 23 / 64 = 35.9 · 41 / 64 = 64.1
  expect(pcts(some)).toEqual(["36", "64"]);
  expect(some.replace(/<!--[^>]*-->/g, "")).toContain("적은 64문항 기준(전체 80문항)");
  expect(pcts(draw([["상", 1], ["중", 1], ["하", 1]], 3))).toEqual(["33", "33", "33"]); // 합 99
  expect(pcts(draw([["상", 5]], 5))).toEqual(["100"]);
});
