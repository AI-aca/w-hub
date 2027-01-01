// 종합성적 › 두 시험 합산 · 비교의 컷 대비 = 학생의 두 시험 평균 − 두 시험 커트라인의 평균(지금 실전특강 사이트의 셈, 총괄 결정 12-28). 손으로 셈한 값과 화면 값을 견준다. 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, test } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, token } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { namePinned } from "./pin_name";
import { readFileSync } from "node:fs";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 20_000 }); // 첫 불러오기가 느린 컴퓨터
const S: J = {};
// 만점 100 · 환산 비율 1 이라 환산 총점 = 수학 + 과학. 학생마다 [수학, 과학]
const EX: { cuts: [string, number, number][]; v: [number, number][] }[] = [
  { cuts: [["가상 가컷", 50, 50], ["가상 앞컷", 10, 10]], v: [[60, 40], [80, 80], [50, 50]] },
  { cuts: [["가상 가컷", 60, 60], ["가상 뒤컷", 20, 20]], v: [[70, 50], [70, 70], [40, 40]] },
];

async function exam(rq: APIRequestContext, owner: string, round: number, YEAR = 2031, sciToo = true, sciMax = 100): Promise<number> {
  const id = (await call(rq, owner, "mockCreate", { school_year: YEAR, round, title: `가상 모의고사 ${round}` }, S.wsA)).id;
  let g = await call(rq, owner, "mockGet", { id }, S.wsA);
  const { cuts, v } = EX[round - 1], one = (area: string, max = 100) => [{ id: null, no: "1", area, max }];
  g = await call(rq, owner, "mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: YEAR, round, title: g.exam.title, date: "", conv: { math: "1", sci: "1" }, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: one("대수"), sci: sciToo ? one("물리", sciMax) : [] }, cutoffs: cuts.map(([name, math, sci]) => ({ name, math, sci, grp: null })) }, S.wsA);
  g = await call(rq, owner, "mockTakerAdd", { id, student_ids: S.who }, S.wsA);
  const cells = (g.takers as J[]).flatMap((t) => (["math", "sci"] as const).slice(0, sciToo ? 2 : 1).map((s, i) => ({ attempt_id: t.id, item_id: g.items[s][0].id, value: v[S.who.indexOf(t.student_id)][i], from: null })));
  await call(rq, owner, "mockPaste", { id, cells }, S.wsA);
  return id;
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  S.who = [S.ids[0], S.ids[1], S.ids[3]]; // 앞 둘은 첫 반, 셋째는 둘째 반
  S.e1 = await exam(request, owner, 1);
  S.e2 = await exam(request, owner, 2);
});

test("두 시험 합산 · 비교: 커트라인이 시험마다 다르면 두 커트라인의 평균과 견줌 · 한 시험에만 있는 커트라인은 빼고 이름을 알림", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.wsA}/mock/${S.e2}/total?w=sum`);
  const tb = page.locator("table[aria-label=\"두 시험 합산 · 비교\"]");
  await expect(tb.locator("tbody tr")).toHaveCount(3);
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/shots/mock_pair_cut_${w}.png` });
  }
  // 손셈: 두 시험 평균 150 · 110 · 90, 커트라인 평균 (100 + 120) ÷ 2 = 110 → +40 · 0 · −20, 110 이상 2명
  await expect(tb.locator("tbody tr td:last-child")).toHaveText(["+40.0", "0.0", "−20.0"]);
  await expect(page.getByTestId("pair-cuts"), "커트라인 평균은 표 위 한 줄").toHaveText("두 시험 커트라인 평균(환산 총점): 가상 가컷 110.0");
  await expect(tb.locator("thead tr.r2 th").last(), "칸 머리에는 이름만").toHaveText("가상 가컷");
  await expect(page.locator(".kpis .kpi").filter({ hasText: "가상 가컷 커트라인 이상" })).toContainText("2명");
  await expect(tb.locator("thead")).not.toContainText(/앞컷|뒤컷/);
  await expect(page.getByTestId("pair-max").locator("th"), "만점 줄").toHaveText(["만점", "", "", "", "", "100", "100", "200", "100", "100", "200", "400", "", ""]);
  const note = page.locator(".content .note").last();
  await expect(note).toContainText("커트라인은 두 시험 커트라인의 평균입니다.");
  await expect(note).toContainText("1차에만 있는 커트라인(가상 앞컷)은 뺐습니다.");
  await expect(note).toContainText("2차에만 있는 커트라인(가상 뒤컷)은 뺐습니다.");
  // 만점이 같은 두 시험(200 · 200): 표 위 만점 글이 없고 오르내린 점수를 셈하며, 엑셀 첫 줄은 머리 줄
  await expect(page.getByTestId("pair-full-diff")).toHaveCount(0);
  await expect(tb.locator("tbody tr td:nth-child(13)"), "앞 시험보다").toHaveText(["▼20.0", "▲20.0", "▼20.0"]);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  const sheet = (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows.map((r) => [...r].map((c) => String(c ?? "")));
  expect([sheet[0][0], sheet[0][11], sheet[0][12], Number(sheet[1][12])], "엑셀 첫 줄 = 머리 줄").toEqual(["합계 석차", "합계(만점 400)", "앞 시험보다", -20]);
  await prPhoto(page, 884, "pair-same"); await prPhoto(page, 884, "pair-same-1280", 1280);
});

test("두 시험 합산 · 비교 › 반 고르기: 줄 · 응시 수 · 평균 · 오른/내린 학생 · 커트라인 이상 수가 그 반의 것 · 석차는 전체 그대로", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.wsA}/mock/${S.e2}/total?w=sum`);
  const tb = page.locator("table[aria-label=\"두 시험 합산 · 비교\"]"), avg = page.getByTestId("pair-avg"), pick = page.getByLabel("반(지금 반 기준)");
  const card = (t: string) => page.locator(".kpis .kpi").filter({ hasText: t }).locator(".v");
  // 전체: 앞 (100 + 160 + 100) ÷ 3 = 120, 뒤 (120 + 140 + 80) ÷ 3 = 113.3
  await expect(avg.locator("th")).toHaveText(["평균", "3명", "전체", "63.3", "56.7", "120.0", "60.0", "53.3", "113.3", "233.3", "▼6.7", "+6.7"]);
  await expect(pick).toBeEnabled();
  const [c1, c2] = (await pick.locator("option").allInnerTexts()).slice(1);
  await pick.selectOption(c1);
  // 첫 반 둘: 앞 (100 + 160) ÷ 2 = 130, 뒤 (120 + 140) ÷ 2 = 130, 두 시험 평균 130 − 커트라인 110 = +20
  await expect(tb.locator("tbody tr")).toHaveCount(2);
  await expect(avg.locator("th")).toHaveText(["평균", "2명", c1, "70.0", "60.0", "130.0", "70.0", "60.0", "130.0", "260.0", "0.0", "+20.0"]);
  await expect(card(`${c1} 두 시험 응시`)).toHaveText("2명");
  await expect(card("오른 학생")).toHaveText("1명");
  await expect(card("내린 학생")).toHaveText("1명");
  await expect(card("가상 가컷 커트라인 이상")).toHaveText("2명");
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/shots/mock_pair_class_${w}.png` });
  }
  await pick.selectOption(c2);
  await expect(tb.locator("tbody tr td:first-child"), "석차는 전체 기준 그대로").toHaveText(["3"]);
  await expect(card("가상 가컷 커트라인 이상")).toHaveText("0명");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  expect(dl.suggestedFilename(), "엑셀 파일 이름에 고른 반").toContain(`_${c2}.xlsx`);
  await pick.selectOption("");
  await expect(tb.locator("tbody tr")).toHaveCount(3);
  await expect(card("두 시험 응시")).toHaveText("3명");
  await namePinned(page, page.locator(".gridwrap", { has: tb }), "두 시험 합산 · 비교", [1707, 1280], "mock_pair_cut/이름칸_pair");
});

test("두 시험 합산 · 비교: 커트라인에 0.1점도 안 되게 모자라면 0.0 대신 '0.1 미만 모자람' — 커트라인 이상 수에서도 빠짐", async ({ page, request }) => {
  test.setTimeout(120_000);
  const owner = await token(request, OWNER.email, OWNER.email), g = await call(request, owner, "mockGet", { id: S.e2 }, S.wsA);
  // 2차 커트라인 수학 60 → 60.06: 커트라인 평균 110.03, 두 시험 평균이 110 인 학생은 0.03 모자람
  await call(request, owner, "mockConfigSave", { id: S.e2, ver: g.exam.ver, revs: g.exam.revs, school_year: 2031, round: 2, title: g.exam.title, date: "", conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: g.items, cutoffs: [{ name: "가상 가컷", math: 60.06, sci: 60, grp: null }] }, S.wsA);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.wsA}/mock/${S.e2}/total?w=sum`);
  await expect(page.locator("table[aria-label=\"두 시험 합산 · 비교\"] tbody tr td:last-child")).toHaveText(["+40.0", "0.1 미만 모자람", "−20.0"]);
  await expect(page.locator(".kpis .kpi").filter({ hasText: "가상 가컷 커트라인 이상" })).toContainText("1명");
  await page.screenshot({ path: "test-results/shots/mock_pair_cut_tiny.png" });
});

test("두 시험 합산 · 비교: 한 시험이 과학을 보지 않으면 그 시험의 과학 만점 · 평균은 '-'", async ({ page, request }) => {
  test.setTimeout(150_000);
  await exam(request, S.owner, 1, 2032, false);
  const id = await exam(request, S.owner, 2, 2032);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.wsA}/mock/${id}/total?w=sum`);
  const row = async (t: string) => (await page.getByTestId(t).locator("th").allInnerTexts()).map((x) => x.trim());
  await expect(page.getByTestId("pair-avg")).toBeVisible();
  await page.screenshot({ path: "test-results/shots/mock_pair_nosci_1707.png" });
  await prPhoto(page, 827, "pair-max");
  expect((await row("pair-max")).slice(5, 12)).toEqual(["100", "-", "100", "100", "100", "200", "300"]);
  expect((await row("pair-avg")).slice(3, 6)).toEqual(["63.3", "-", "63.3"]);
});

// 환산 만점이 다른 두 시험(200 · 220): 점수를 그대로 빼면 제자리인 학생도 오르내린 것으로 나온다 → 앞 시험보다 · 오른/내린 학생을 '-' 로 두고 까닭을 적는다
test("두 시험 합산 · 비교: 두 시험의 환산 만점이 다르면 오르내린 점수와 오른 · 내린 학생을 셈하지 않고 까닭을 적음", async ({ page, request }) => {
  test.setTimeout(120_000);
  await exam(request, S.owner, 1, 2033);
  const e2 = await exam(request, S.owner, 2, 2033, true, 120);
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.wsA}/mock/${e2}/total?w=sum`);
  const tb = page.locator("table[aria-label=\"두 시험 합산 · 비교\"]"), card = (t: string) => page.locator(".kpis .kpi").filter({ hasText: t }).locator(".v");
  await expect(tb.locator("tbody tr")).toHaveCount(3);
  await expect(page.getByTestId("pair-max").locator("th"), "만점 줄").toHaveText(["만점", "", "", "", "", "100", "100", "200", "100", "120", "220", "420", "", ""]);
  await expect(tb.locator("tbody tr td:nth-child(12)"), "합계는 그대로").toHaveText(["300.0", "220.0", "180.0"]);
  await expect(tb.locator("tbody tr td:nth-child(13)"), "앞 시험보다").toHaveText(["-", "-", "-"]);
  await expect(card("오른 학생")).toHaveText("-");
  await expect(card("내린 학생")).toHaveText("-");
  // 합계 · 합계 석차 · 합계 평균은 점수를 그대로 더해 값이 나오고, 표 위에 두 만점을 적는다(원장님 2026-12-30)
  await expect(tb.locator("tbody tr td:nth-child(1)"), "합계 석차").toHaveText(["1", "2", "3"]);
  await expect(card("합계 평균")).toHaveText("233.3");
  await expect(page.getByTestId("pair-full-diff"), "표 위 만점 글").toHaveText("두 시험의 만점이 다릅니다: 1차 200점 · 2차 220점. 합계는 두 점수를 그대로 더한 것입니다.");
  await expect(page.locator(".content .note").last()).toContainText("두 시험의 만점이 달라 앞 시험보다 오르내린 점수와 오른 · 내린 학생은 셈하지 않습니다.");
  // 엑셀에도 표 위 한 줄(화면과 같은 글) → 머리 줄 → 학생 줄. 합계 · 합계 석차는 값, 앞 시험보다는 '-'
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  const sheet = (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows.map((r) => [...r].map((c) => String(c ?? "")));
  expect(sheet[0][0], "엑셀 표 위 글").toBe("두 시험의 만점이 다릅니다: 1차 200점 · 2차 220점. 합계는 두 점수를 그대로 더한 것입니다.");
  expect([sheet[1][0], sheet[1][11], sheet[1][12]], "엑셀 머리").toEqual(["합계 석차", "합계(만점 420)", "앞 시험보다"]);
  expect(sheet.slice(2, 5).map((r) => [r[0], Number(r[11]), r[12]]), "엑셀 학생 줄").toEqual([["1", 300, "-"], ["2", 220, "-"], ["3", 180, "-"]]);
  await prPhoto(page, 884, "pair-full");
  await prPhoto(page, 884, "pair-full-1280", 1280);
});
