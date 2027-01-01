// 실전특강 › 학생 리포트 › [리포트 만들기](원장님 12-29 "어디부터 어디까지의 기록으로 나갈지와 모의고사 반영될 내용을 선택" · "학생별, 반별, 전체를 만들수 있게"): 학기를 넘는 범위 · 한 학기 · 반 · 학생 ·
//   같은 이름과 범위면 묻기 · 범위 고치기 · 삭제(고친 총평이 있으면 학생 수를 물음) · 보기 권한에는 단추 없음. 값은 서버 시험 report_set_test.ts 가 손셈과 견준다. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial" });
const PR = 943, S: J = {}, OWNER = "owner@test.kr", LOAD = { timeout: 45_000 }, shot = shooter("report_make");
const call = (rq: APIRequestContext, a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
const KIDS = ["가상범위일", "가상범위이", "가상범위삼", "가상범위사"]; // 앞의 둘 = 가반, 뒤의 둘 = 나반
const list = (page: Page) => page.getByRole("table", { name: "만든 리포트 목록" }), row = (page: Page, name: string) => list(page).locator("tbody tr").filter({ has: page.getByRole("link", { name, exact: true }) });
const dlg = (page: Page) => page.getByRole("dialog", { name: "리포트 만들기" }), kids = (page: Page) => page.getByRole("table", { name: "학생 리포트 목록" }).locator("tbody tr");
const sets = async (rq: APIRequestContext) => (await call(rq, "reportSets", { term_id: S.t2 })).sets as J[];
async function open(page: Page, path: string, who = OWNER): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, who, `/#/weiz/class/${path}`, LOAD.timeout);
}

test.beforeAll(() => { resetDb(); });
test("준비: 학기 둘(1차 세 주 · 2차 두 주) · 반 둘 · 학생 넷 · 모의고사 넷(1차에 셋, 2차에 하나)", async ({ request }) => {
  test.setTimeout(120_000);
  S.owner = await token(request, OWNER, "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 범위과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  for (const [name, a, b] of [["1차", "2026-03-01", "2026-03-31"], ["2차", "2026-04-01", "2026-04-30"]]) await call(request, "classSetup", { kind: "term", course_id: S.course, name, starts_on: a, ends_on: b });
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name, category });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(request, "classMeta"), id = (L: J[], n: string) => L.find((x) => x.name === n)!.id as number;
  S.t1 = id(m.terms, "1차"); S.t2 = id(m.terms, "2차"); S.a = id(m.classes, "가상가반"); S.b = id(m.classes, "가상나반");
  S.stu = [];
  for (const [i, name] of KIDS.entries()) {
    const s = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: i < 2 ? S.a : S.b });
    S.stu.push(s.id);
  }
  for (const [t, d, wk] of [["t1", "2026-03-07", "1주차"], ["t1", "2026-03-14", "2주차"], ["t1", "2026-03-21", "3주차"], ["t2", "2026-04-04", "1주차"], ["t2", "2026-04-11", "2주차"]]) for (const [h, sub] of [[10, "대수"], [14, "물리"]] as const) {
    const x = await call(request, "sessionSave", { term_id: S[t], on_date: d, start_t: `${h}:00`, end_t: `${h + 2}:00`, week_label: wk, cells: [S.a, S.b].map((class_id) => ({ class_id, subject_id: id(m.subjects, sub), staff_id: null, note: "" })) });
    const sid = (x.sessions as J[]).find((y) => y.on_date === d && String(y.start_t).startsWith(String(h)))!.id;
    for (const [c, k] of [[S.a, 0], [S.b, 2]]) for (const [field, v] of [["att", ["출석", "지각"]], ["hw", ["A", "B"]]] as const) await call(request, "recordsPaste", { session_id: sid, class_id: c, field, rows: [0, 1].map((j) => ({ student_id: S.stu[k + j], value: v[j] })) });
  }
  for (const [i, [t, date]] of [["t1", "2026-03-07"], ["t1", "2026-03-14"], ["t1", "2026-03-21"], ["t2", "2026-04-11"]].entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S[t], school_year: 2098, round: i + 1, date, mathMax: 40, sciMax: 30,
    rows: (S.stu as string[]).map((student_id, j) => ({ student_id, m: 36 - 4 * j + i, s: 26 - 3 * j })), cutoffs: [{ name: "경기", math: 80, sci: 60 }] });
  await call(request, "hopeSave", { term_id: S.t2, student_id: S.stu[0], field: "hope1", value: "경기과학고", from: "" });
  await token(request, "writer@test.kr", "가상입력샘");
  await call(request, "userSave", { email: "writer@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "viewer" }, { workspace_id: "weiz", area: "scores_weekly", role: "editor" }] });
  await token(request, "seer@test.kr", "보는샘");
  await call(request, "userSave", { email: "seer@test.kr", status: "approved", memberships: ["class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "viewer" })) });
});

test("학기를 넘는 범위(1차 3주차 ~ 2차 2주차) · 전체: 범위 안의 모의고사만 처음부터 골라짐 → 목록 · 종이에 범위 · 인쇄 셋", async ({ page, request }) => {
  test.setTimeout(240_000);
  await open(page, `${S.t2}/report`);
  await expect(page.getByTestId("rp-none")).toContainText("아직 만든 리포트가 없습니다");
  await page.getByRole("button", { name: "리포트 만들기" }).click();
  const d = dlg(page), a = d.getByLabel("시작 주"), b = d.getByLabel("끝 주"), on = async () => (await Promise.all([1, 2, 3, 4].map((n) => d.getByLabel(`${n}회 넣기`).isChecked()))).map(Number).join("");
  await expect(d.getByLabel("리포트 이름")).toHaveValue("1번째 리포트");
  await expect(a.locator("option:checked")).toHaveText(/^2차 1주차/); // 앞 리포트가 없으면 이 학기 첫 주부터
  await expect(b.locator("option:checked")).toHaveText(/^2차 2주차/);
  await expect.poll(on).toBe("0001");
  await a.selectOption({ index: 2 });
  await expect(a.locator("option:checked")).toHaveText(/^1차 3주차/);
  await expect.poll(on, "범위를 옮기면 모의고사도 따라감").toBe("0011");
  await expect(d.getByText("4명", { exact: true })).toBeVisible();
  await d.getByLabel("리포트 이름").fill("봄 리포트");
  await shot(page, "1_리포트_만들기_창");
  await d.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(kids(page)).toHaveCount(2, LOAD);
  await expect(page).toHaveURL(new RegExp(`class/${S.t2}/report/${S.a}/1$`));
  await kids(page).filter({ hasText: KIDS[0] }).locator(".pv-open").click();
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  await expect(v.getByTestId("rp-upto").first()).toHaveText("1차 3주차 ~ 2차 2주차 기록으로 계산", LOAD);
  await expect(v.locator(".rp-page")).toHaveCount(3);
  expect(await v.locator(".rp-page.over").count(), "종이를 넘치지 않음").toBe(0);
  await shot(page, "3_학기를_넘는_리포트");
  await v.getByRole("button", { name: "닫기", exact: true }).click();
  // 인쇄: 반 전체 2명 = 6쪽 · 이 리포트 모두 4명 = 12쪽
  await page.evaluate(() => { window.print = () => {}; });
  for (const [name, n] of [["반 전체 인쇄", 6], ["리포트 전체 인쇄 (4명)", 12]] as const) {
    await page.getByRole("button", { name }).click();
    await expect(page.locator("#paper-print .rp-page"), name).toHaveCount(n, LOAD);
    await expect(page.locator("body")).toHaveClass(/pr-paper/); // 종이는 한 프레임 먼저 붙는다 — 인쇄 모양을 입은 뒤(끝을 기다리는 중)에 끝을 알림
    await page.evaluate(() => dispatchEvent(new Event("afterprint")));
    await expect(page.locator("#paper-print")).toHaveCount(0);
  }
  expect((await sets(request)).map((s) => [s.name, s.label, s.n, s.target])).toEqual([["봄 리포트", "1차 3주차 ~ 2차 2주차", 4, "all"]]);
});

test("한 학기 · 반 → 학생(이름 검색) → 같은 이름과 범위의 리포트가 둘이면 둘 다 보이고 물은 뒤 합침", async ({ page, request }) => {
  test.setTimeout(240_000);
  await open(page, `${S.t1}/report`);
  const make = async (fill: (d: ReturnType<typeof dlg>) => Promise<void>) => { await page.getByRole("button", { name: "리포트 만들기" }).click(); const d = dlg(page); await d.getByLabel("리포트 이름").fill("1차 리포트"); await d.getByLabel("끝 주").selectOption({ index: 2 }); await d.getByLabel("시작 주").selectOption({ index: 0 }); await fill(d); await d.getByRole("button", { name: "만들기", exact: true }).click(); };
  await make(async (d) => {
    await d.getByLabel("학생", { exact: true }).check();
    await expect(d.getByRole("button", { name: "만들기", exact: true }), "아무도 고르지 않으면 못 만듦").toBeDisabled();
    await d.getByLabel("학생 이름 검색").fill("범위이");
    await d.getByRole("checkbox", { name: /가상범위이/ }).check();
    await shot(page, "1b_학생을_고르는_창");
  });
  await expect(kids(page)).toHaveCount(1, LOAD);
  await kids(page).locator(".pv-open").click();
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  await expect(v.getByTestId("rp-upto").first()).toHaveText("1주차 ~ 3주차 기록으로 계산", LOAD);
  await shot(page, "4_한_학기_리포트");
  await v.getByRole("button", { name: "닫기", exact: true }).click();
  await page.goto(`/#/weiz/class/${S.t1}/report`);
  await expect(row(page, "1차 리포트")).toContainText(KIDS[1], LOAD);
  // 다른 분이 나반 것도 같은 이름 · 같은 범위로 만들어 둠 → 전체로 만들면 둘 다 보여 줌
  const one = (await sets(request)).find((s) => s.name === "1차 리포트")!;
  await call(request, "reportSetSave", { term_id: S.t1, name: one.name, mocks_only: false, from: { term_id: one.from_term_id, on: one.from_on }, to: { term_id: one.term_id, on: one.to_on }, mock_ids: one.mock_ids.slice(0, 1), target: "class", class_ids: [S.b], student_ids: [] });
  await make(async (d) => { await d.getByLabel("전체", { exact: true }).check(); });
  const q = page.getByRole("dialog", { name: "이미 만든 리포트가 있습니다" });
  await expect(q).toContainText("고른 학생 4명 가운데 3명이 이미 있습니다", LOAD);
  await expect(q.getByRole("table", { name: "겹치는 리포트" }).locator("tbody tr")).toHaveText([/가상가반\s*1명\s*1명\s*같음/, /가상나반\s*2명\s*2명\s*이번에 고른 것과 다름/]);
  await expect(q).toContainText("리포트 2개를 하나로 합쳐 학생 4명이 됩니다. 이미 있던 학생 2명의 모의고사가 이번에 고른 것으로 바뀝니다.");
  await expect(q.getByRole("button", { name: "1명만 따로 만들기" })).toBeVisible();
  await shot(page, "5_겹칠_때_묻는_창");
  await q.getByRole("button", { name: "합치기", exact: true }).click();
  await expect(kids(page)).toHaveCount(2, LOAD);
  expect((await sets(request)).filter((s) => s.name === "1차 리포트").map((s) => [s.n, s.target]), "둘로 늘지 않고 합쳐짐").toEqual([[4, "all"]]);
});

test("범위 고치기 → 목록의 범위가 바뀜 · 고친 총평이 있으면 학생 수를 묻고 삭제 · 보기 권한에는 만들기 · 고치기 · 삭제가 없음", async ({ page, request, browser }) => {
  test.setTimeout(240_000);
  await call(request, "reportTextSave", { term_id: S.t2, student_id: S.stu[0], k: 1, body: "가상 총평", from: "" });
  await open(page, `${S.t2}/report`);
  await expect(list(page).locator("tbody tr"), "어느 학기에서 봐도 과정의 리포트 모두").toHaveCount(2);
  await expect(row(page, "1차 리포트"), "한 학기 안의 범위에도 학기 이름").toContainText("1차 1주차 ~ 3주차");
  await shot(page, "2_만든_리포트_목록");
  // 단추마다 칸 하나(원장님: "단추가 2개씩 같은 열에 들어가지 않게") · 좁은 화면에서도 [삭제]까지 옆으로 밀지 않고 보임
  expect((await list(page).locator("thead th").allInnerTexts()).slice(-2).map((x) => x.trim())).toEqual(["범위 고치기", "삭제"]);
  expect(await list(page).locator("td").evaluateAll((tds) => tds.map((td) => td.querySelectorAll("button").length).filter((n) => n > 1)), "단추가 둘 든 칸 없음").toEqual([]);
  for (const width of [1707, 1280]) {
    await page.setViewportSize({ width, height: 897 });
    for (const b of await list(page).getByRole("button", { name: / 삭제$/ }).all()) await expect(b).toBeInViewport({ ratio: 1 });
    expect(await list(page).evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth), `${width}: 표가 옆으로 밀리지 않음`).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? "test-results/shots"}/report_two_cols_${width}.png` });
  }
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.getByRole("button", { name: "봄 리포트 범위 고치기" }).click();
  const d = page.getByRole("dialog", { name: "리포트 범위 고치기" });
  await expect(d).toContainText("학생 1명의 글은 그대로 남습니다");
  await d.getByLabel("시작 주").selectOption({ index: 1 });
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(row(page, "봄 리포트")).toContainText("1차 2주차 ~ 2차 2주차", LOAD);
  const c2 = await (await browser.newContext()).newPage();
  await open(c2, `${S.t2}/report`, "seer@test.kr");
  await expect(list(c2).locator("tbody tr")).toHaveCount(2, LOAD);
  for (const name of [/리포트 만들기/, /범위 고치기/, /삭제/]) await expect(c2.locator("main, .head").getByRole("button", { name })).toHaveCount(0);
  await c2.context().close();
  // 입력 권한이면 만들기 · 고치기 · 삭제가 모두 보임(원장님 12-30)
  const c3 = await (await browser.newContext()).newPage();
  await open(c3, `${S.t2}/report`, "writer@test.kr");
  await expect(list(c3).locator("tbody tr")).toHaveCount(2, LOAD);
  await expect(c3.getByRole("button", { name: "리포트 만들기" })).toBeEnabled();
  await expect(c3.getByRole("button", { name: "삭제한 리포트" }), "되살리기는 관리 권한만").toHaveCount(0);
  for (const name of [/범위 고치기/, /삭제/]) await expect(c3.locator("main").getByRole("button", { name })).toHaveCount(2);
  await c3.context().close();
  await page.getByRole("button", { name: "봄 리포트 삭제" }).click();
  const q = page.getByRole("dialog", { name: "리포트를 삭제할까요?" });
  await expect(q).toContainText(/학생 1명의 글\((총평 \d+건)?( · )?(실행 계획 \d+건)?\)도 함께 보이지 않게 됩니다\. .*실전특강 성적 관리 권한이 있는 선생님이 \[삭제한 리포트\]에서 되살릴 수 있습니다/);
  await shot(page, "8_삭제를_묻는_창");
  await q.getByRole("button", { name: "취소" }).click();
  await expect(list(page).locator("tbody tr")).toHaveCount(2);
  await page.getByRole("button", { name: "봄 리포트 삭제" }).click();
  await q.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(list(page).locator("tbody tr")).toHaveCount(1, LOAD);
  expect((await sets(request)).map((s) => s.name)).toEqual(["1차 리포트"]);
  // [삭제한 리포트](관리 권한)에서 되살리면 목록에 돌아오고, 다시 삭제한 뒤 정말 삭제하면 글은 바뀐 내역에만 남음
  const bin = page.getByRole("dialog", { name: "삭제한 리포트" }), openBin = () => page.getByRole("button", { name: "삭제한 리포트", exact: true }).click();
  await openBin();
  const binned = bin.getByRole("table", { name: "삭제한 리포트 목록" });
  await expect(binned.locator("tbody tr")).toHaveCount(1, LOAD);
  expect(await binned.locator("td").evaluateAll((tds) => tds.map((td) => td.querySelectorAll("button").length).filter((n) => n > 1)), "단추마다 칸 하나").toEqual([]);
  expect(await binned.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth), "창 안에서 옆으로 밀리지 않음").toBeLessThanOrEqual(1);
  await shot(page, "10_삭제한_리포트");
  await bin.getByRole("button", { name: "봄 리포트 되살리기" }).click();
  await expect(bin.getByTestId("rp-trash-none")).toBeVisible(LOAD);
  await bin.getByRole("button", { name: "닫기", exact: true }).last().click();
  await expect(list(page).locator("tbody tr")).toHaveCount(2, LOAD);
  expect((await sets(request)).find((s) => s.name === "봄 리포트")!.edited, "글도 그대로").toBe(1);
  await page.getByRole("button", { name: "봄 리포트 삭제" }).click();
  await q.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(list(page).locator("tbody tr")).toHaveCount(1, LOAD);
  await openBin();
  await bin.getByRole("button", { name: "봄 리포트 정말 삭제" }).click(LOAD);
  const sure = page.getByRole("dialog", { name: "정말 삭제할까요?" });
  await expect(sure).toContainText("되살릴 수 없습니다", LOAD);
  await shot(page, "11_정말_삭제를_묻는_창");
  await sure.getByRole("button", { name: "정말 삭제", exact: true }).click();
  await expect(bin.getByTestId("rp-trash-none")).toBeVisible(LOAD);
  await bin.getByRole("button", { name: "닫기", exact: true }).last().click();
  await page.getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const gone = page.getByRole("table", { name: "바뀐 내역" }).locator("tbody tr", { hasText: "쓴 사람" }).first();
  await expect(gone).toContainText("봄 리포트", LOAD);
  await expect(gone).toContainText("쓴 사람");
  await shot(page, "9_삭제된_글_바뀐내역");
  await page.keyboard.press("Escape");
  await page.goto(`/#/weiz/class/${S.t2}/report/${S.a}/1`);
  await expect(page.getByTestId("rp-gone"), "삭제한 리포트의 주소").toBeVisible(LOAD);
});

test("환산 만점이 200 이 아닌 시험: 리포트 만들기 · 리포트 목록에는 알림, 종이에는 그 회의 만점만", async ({ page, request }) => {
  test.setTimeout(240_000);
  const [s] = await sets(request), aid = ((await call(request, "reportSets", { term_id: S.t2 })).mocks as J[]).find((m) => m.id === s.mock_ids[0])!.id as number;
  const ratio = async (sci: string) => {
    const g = await call(request, "mockGet", { id: aid });
    await call(request, "mockConfigSave", { id: aid, ver: g.exam.ver, revs: g.exam.revs, school_year: g.exam.school_year, round: g.exam.round, title: g.exam.title, date: g.exam.date, conv: { math: g.exam.conv.math, sci }, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: g.items, cutoffs: g.cutoffs });
    return g.exam.conv.sci as string;
  };
  const was = await ratio("1"), m = ((await call(request, "reportSets", { term_id: S.t2 })).mocks as J[]).find((x) => x.id === aid)!;
  expect(m.full, "수학 120 + 과학 만점 × 1").not.toBe(200);
  await open(page, `${s.term_id}/report/${S.a}/${s.no}`);
  await expect(page.getByTestId("full-odd").first()).toContainText(`${m.full}점`, LOAD);
  await page.goto(`/#/weiz/class/${s.term_id}/report/${S.a}/${s.no}?o=${S.stu[0]}`);
  const paper = page.locator(".rp-sheet").first();
  await expect(paper).toContainText(`/${m.full}`, LOAD);
  await expect(paper.getByTestId("full-odd"), "종이에는 알림 글이 없음").toHaveCount(0);
  await expect(paper).not.toContainText("환산 비율을 고치");
  await shot(page, "8_종이_환산_만점");
  await page.goto(`/#/weiz/class/${S.t2}/report`);
  await page.getByRole("button", { name: /리포트 만들기/ }).first().click(LOAD);
  const d = dlg(page), box = d.getByLabel(`${m.round}회 넣기`);
  await expect(d).toContainText(`환산 만점 ${m.full}점`);
  await box.uncheck(); await expect(d.getByTestId("full-odd"), "고르지 않으면 알림 없음").toHaveCount(0);
  await box.check(); await expect(d.getByTestId("full-odd")).toContainText(`${m.round}회 ${m.full}점`);
  await shot(page, "7_만들기_환산_만점_알림");
  await ratio(was);
});

test("환산 비율이 잘못된 시험이 든 리포트: 인쇄 · PDF 저장 전에 한 번 알림 → 취소하면 인쇄 · 저장하지 않고, 그대로 하면 인쇄 · 저장됨 · 비율이 맞으면 묻지 않음", async ({ page, request }) => {
  test.setTimeout(300_000);
  const [s] = await sets(request), id = Number(s.mock_ids[0]);
  const conv = (v: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update assess.assessments set config = jsonb_set(config, '{conv,math}', '"${v}"') where id = ${id}`], { stdio: "inherit" });
  const was = (await call(request, "mockGet", { id })).exam.conv.math as string, paper = page.locator("#paper-print"), q = page.getByRole("dialog", { name: "그대로 인쇄할까요?" });
  const at = `${s.term_id}/report/${S.a}/${s.no}`, noPrint = () => page.evaluate(() => { window.print = () => {}; }), done = async () => { await expect(page.locator("body")).toHaveClass(/pr-paper/); await page.evaluate(() => dispatchEvent(new Event("afterprint"))); await expect(paper).toHaveCount(0); };
  conv("1/0"); // 예전에 잘못 저장된 값(지금은 서버가 받지 않음)
  try {
    await open(page, at); await noPrint();
    const all = page.getByRole("button", { name: /^리포트 전체 인쇄/ });
    for (const b of [page.getByRole("button", { name: "반 전체 인쇄" }), all]) {
      await b.click(LOAD);
      await expect(q).toContainText(/학생 \d+명의 리포트에 환산 총점 대신 '비율 오류' 글이 그대로 찍힙니다/, LOAD);
      await q.getByRole("button", { name: "취소" }).click();
      await expect(q).toHaveCount(0); await expect(paper, "취소하면 인쇄하지 않음").toHaveCount(0);
    }
    await expect(all).toBeEnabled(LOAD);
    await page.getByRole("table", { name: "학생 리포트 목록" }).getByRole("button", { name: `${KIDS[0]} 리포트 보기`, exact: true }).click();
    const v = page.getByRole("dialog", { name: "학생 리포트" });
    await v.getByRole("button", { name: "인쇄", exact: true }).click(LOAD);
    await expect(q).toContainText("학생 1명의 리포트", LOAD);
    await shot(page, "9_비율오류_인쇄전_알림");
    await q.getByRole("button", { name: "그대로 인쇄" }).click();
    await expect(paper.locator(".rp-page").first(), "인쇄: 막지 않음").toBeAttached(LOAD);
    await expect(paper).toContainText("비율 오류");
    await done();
    // [PDF로 저장]은 인쇄 창 없이 파일로: 같은 알림을 '저장'으로 묻고, 취소하면 파일이 없고 그대로 저장하면 한 개
    const pdf = v.getByRole("button", { name: "PDF로 저장", exact: true }), qs = page.getByRole("dialog", { name: "그대로 저장할까요?" }), files: string[] = [];
    page.on("download", (d) => files.push(d.suggestedFilename()));
    await pdf.click(LOAD);
    await expect(qs).toContainText("비율을 고친 뒤 저장하면 점수가 나옵니다", LOAD);
    await qs.getByRole("button", { name: "취소" }).click();
    await expect(qs).toHaveCount(0);
    await pdf.click(LOAD);
    await qs.getByRole("button", { name: "그대로 저장" }).click(LOAD);
    await expect.poll(() => files.length, { message: "그대로 저장하면 파일 한 개(취소한 것은 없음)", timeout: 60_000 }).toBe(1);
    expect(files[0]).toContain(KIDS[0]);
    expect(files[0]).toMatch(/\.pdf$/);
    await expect(paper, "저장은 인쇄 창을 열지 않음").toHaveCount(0);
  } finally { conv(was); }
  await page.reload(); await noPrint();
  await page.getByRole("dialog", { name: "학생 리포트" }).getByRole("button", { name: "인쇄", exact: true }).click(LOAD);
  await expect(paper.locator(".rp-page").first(), "비율이 맞으면 바로 인쇄").toBeAttached(LOAD);
  await expect(q).toHaveCount(0);
  await done();
});

test("총평을 쓰는 사이 그 리포트가 삭제되면: 저장하지 않고 까닭을 알리며 쓴 글은 칸에 그대로", async ({ page, request }) => {
  test.setTimeout(240_000);
  const [s] = await sets(request);
  await open(page, `${s.term_id}/report/${S.a}/${s.no}`);
  await page.getByRole("button", { name: `${KIDS[0]} 총평·계획 쓰기`, exact: true }).click(LOAD);
  const sheet = page.getByRole("dialog", { name: `${KIDS[0]} ${s.name} 총평·계획 쓰기` }), body = sheet.getByLabel("총평", { exact: true }), goal = sheet.getByLabel("실행 계획 1 목표", { exact: true });
  await expect(body).toBeVisible(LOAD);
  await call(request, "reportSetDelete", { term_id: s.term_id, no: s.no, ver: s.ver, sure: true });
  for (const [box, text] of [[body, "가상으로 길게 쓴 총평"], [goal, "가상 목표"]] as const) {
    await box.fill(text); await box.press("Tab");
    await expect(page.getByText("이 리포트는 지워졌거나 바뀌었습니다.").first()).toBeVisible(LOAD);
    await expect(box, "그 칸에 저장 안 됨 표시").toHaveAttribute("aria-invalid", "true", LOAD);
    await expect(box).toHaveValue(text);
  }
  await expect(page.getByText("이 리포트는 지워졌거나 바뀌었습니다."), "칸마다 한 번씩만").toHaveCount(2);
  await shot(page, "6_지워진_리포트에_쓴_글");
  expect(((await call(request, "reportExtra", { term_id: s.term_id, k: s.no })).plans as J[]).length).toBe(0);
});

test("합칠 때 한 학생의 글이 두 리포트에 따로 있으면 몇 명인지 묻는 창에 적고, 합치면 지금 명단에 있던 리포트의 글이 보임", async ({ page, request }) => {
  test.setTimeout(240_000);
  const wk = ((await call(request, "reportSets", { term_id: S.t1 })).terms as J[]).find((x) => x.id === S.t1)!.weeks as J[];
  const base = { term_id: S.t1, name: "글 둘 리포트", mocks_only: false, from: { term_id: S.t1, on: wk[0].from }, to: { term_id: S.t1, on: wk[2].to }, mock_ids: [], target: "student", class_ids: [] };
  const mk = async (who: number[], b: J = {}) => (await call(request, "reportSetSave", { ...base, student_ids: who.map((i) => S.stu[i]), ...b })).made.no as number;
  const write = (k: number, body: string) => call(request, "reportTextSave", { term_id: S.t1, student_id: S.stu[2], k, body, from: "" });
  const one = await mk([0, 2]); await write(one, "가상 먼저 쓴 글"); await mk([0], { no: one, ver: 1 });
  const two = await mk([2]); await write(two, "가상 나중 쓴 글");
  await open(page, `${S.t1}/report`);
  await page.getByRole("button", { name: "리포트 만들기" }).click();
  const d = dlg(page);
  await d.getByLabel("리포트 이름").fill(base.name);
  await d.getByLabel("끝 주").selectOption({ index: 2 }); await d.getByLabel("시작 주").selectOption({ index: 0 });
  await d.getByRole("button", { name: "만들기", exact: true }).click();
  const q = page.getByRole("dialog", { name: "이미 만든 리포트가 있습니다" });
  await expect(q).toContainText("학생 1명은 고친 글이 두 리포트에 따로 있어 하나만 보입니다.", LOAD);
  await expect(q, "반이 바뀐 학생이 없으면 반 이야기는 없음").not.toContainText("반 평균 · 석차가 달라질 수 있습니다");
  await shot(page, "7_글이_둘일_때_묻는_창");
  await q.getByRole("button", { name: "합치기", exact: true }).click();
  await expect(kids(page)).toHaveCount(2, LOAD);
  expect((await sets(request)).filter((s) => s.name === base.name).map((s) => [s.no, s.n])).toEqual([[one, 4]]);
  await page.goto(`/#/weiz/class/${S.t1}/report/${S.b}/${one}`);
  await page.getByRole("button", { name: `${KIDS[2]} 총평·계획 쓰기`, exact: true }).click(LOAD);
  await expect(page.getByLabel("총평", { exact: true })).toHaveValue("가상 나중 쓴 글", LOAD);
});

test("만든 뒤 시작 주가 시간표에서 없어지고 넣은 시험이 지워진 리포트: [범위 고치기]가 주를 비워 두고 고르게 함(맨 첫 주로 바뀌지 않음) · 삭제한 시험은 한 줄로 보이고 뺄 수 있음", async ({ page, request }) => {
  test.setTimeout(240_000);
  const L = await call(request, "reportSets", { term_id: S.t1 }), [m1, m2] = (L.mocks as J[]).map((m) => m.id as number), name = "가상 없어진 주";
  await call(request, "reportSetSave", { term_id: S.t1, name, mocks_only: false, from: { term_id: S.t1, on: "2026-03-14", week: "2주차" }, to: { term_id: S.t1, on: "2026-03-21", week: "3주차" }, mock_ids: [m1, m2], target: "all", class_ids: [], student_ids: [] });
  // 2주차 수업 둘을 3주차로 옮김(2주차가 없어짐) · 1회 시험 삭제
  for (const s of ((await call(request, "classTerm", { term_id: S.t1 })).sessions as J[]).filter((x) => x.week_label === "2주차"))
    await call(request, "sessionSave", { term_id: S.t1, id: s.id, on_date: s.on_date, start_t: s.start_t, end_t: s.end_t, week_label: "3주차", ver: s.ver });
  const x = (await call(request, "mockGet", { id: m1 })).exam as J;
  await call(request, "mockDelete", { id: m1, ver: x.ver });
  await open(page, `${S.t1}/report`);
  await expect(row(page, name)).toContainText("1차 03-14 (토) ~ 3주차", LOAD);
  await expect(row(page, name)).toContainText("2회 · 삭제한 시험 1개");
  await page.getByRole("button", { name: `${name} 범위 고치기` }).click();
  const d = page.getByRole("dialog", { name: "리포트 범위 고치기" }), save = d.getByRole("button", { name: "저장", exact: true }), from = d.getByLabel("시작 주"), gone = d.getByLabel("삭제한 시험 그대로 두기");
  await d.getByLabel("리포트 이름").fill(`${name} 고침`);
  await expect(from.locator("option:checked"), "맨 첫 주로 채우지 않음").toHaveText("주를 고르세요");
  await expect(d).toContainText("시작 주 '2주차'를 시간표에서 찾을 수 없습니다. 주를 골라 주세요.");
  await expect(d.getByLabel("끝 주").locator("option:checked")).toContainText("1차 3주차");
  await expect(save, "주를 고르기 전에는 저장하지 못함").toBeDisabled();
  await expect(d).toContainText("2개 고름"); await expect(gone).toBeChecked();
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `report-week-gone-${w}`, w);
  await from.selectOption({ label: (await from.locator("option", { hasText: "1차 3주차" }).innerText()).trim() });
  await gone.uncheck(); await expect(d).toContainText("1개 고름");
  await save.click();
  await expect(row(page, `${name} 고침`)).toContainText("1차 3주차", LOAD);
  await expect(row(page, `${name} 고침`)).not.toContainText("삭제한 시험");
  const s = (await sets(request)).find((z) => z.name === `${name} 고침`)!;
  expect([s.from_week, s.to_week, s.from_on, s.to_on, s.mock_ids]).toEqual(["3주차", "3주차", "2026-03-14", "2026-03-21", [m2]]);
});

test("끝 주의 처음 값은 시작 주와 같은 학기 안(2차에 기록이 있어도 1차에서 열면 1차의 마지막 기록 주) · 학기를 넘는 범위를 고르면 끝 주에 반이 없는 학생 수를 알림", async ({ page, request }) => {
  test.setTimeout(240_000);
  // 앞 리포트 = 1차 첫 주만 · 넷째 학생은 2차부터 반이 없음
  await call(request, "reportSetSave", { term_id: S.t1, name: "가상 첫 주만", mocks_only: false, from: { term_id: S.t1, on: "2026-03-07", week: "1주차" }, to: { term_id: S.t1, on: "2026-03-07", week: "1주차" }, mock_ids: [], target: "all", class_ids: [], student_ids: [] });
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${S.course}, '${S.stu[3]}', '2026-04-01', ${S.b}, null, '기타')`], { stdio: "inherit" });
  await open(page, `${S.t1}/report`);
  await page.getByRole("button", { name: "리포트 만들기" }).click(LOAD);
  const d = dlg(page), a = d.getByLabel("시작 주"), b = d.getByLabel("끝 주"), out = d.getByText(/^끝 주에 반이 없는 학생/);
  await expect(a.locator("option:checked")).toHaveText(/^1차 3주차/); // 2주차는 앞 시험에서 없어짐
  await expect(b.locator("option:checked"), "2차 기록이 있어도 1차 안").toHaveText(/^1차 3주차/);
  await expect(out).toHaveCount(0);
  await b.selectOption({ label: (await b.locator("option", { hasText: "2차 2주차" }).innerText()).trim() });
  await expect(out).toHaveText("끝 주에 반이 없는 학생 1명은 이 리포트에 들어가지 않습니다.");
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `report-end-no-class-${w}`, w);
  await d.getByRole("radio", { name: "반", exact: true }).check();
  await expect(out, "고른 반이 없으면 세지 않음").toHaveCount(0);
  await d.getByRole("checkbox", { name: /가상나반/ }).check(); await expect(out).toContainText("1명");
  await d.getByRole("checkbox", { name: /가상나반/ }).uncheck(); await d.getByRole("checkbox", { name: /가상가반/ }).check(); await expect(out).toHaveCount(0);
  // 학생 골라: 목록도 끝 주의 반. 1차로 끝내면 넷째 학생이 있고, 고른 뒤 2차까지 늘리면 목록에서 빠지며 이름으로 알림 → 되돌리면 고른 것이 그대로
  const to = async (t: string) => { await b.selectOption({ label: (await b.locator("option", { hasText: t }).innerText()).trim() }); }, box = (n: string) => d.locator(".picks.kids").getByRole("checkbox", { name: n }), gone = d.getByTestId("rp-left"), who = d.locator("fieldset").filter({ hasText: "누구 것" }).locator("legend");
  await d.getByRole("radio", { name: "학생", exact: true }).check();
  await expect(box(KIDS[0])).toBeVisible(); await expect(box(KIDS[3]), "2차 2주차에는 반이 없음").toHaveCount(0);
  await to("1차 3주차"); await box(KIDS[0]).check(); await box(KIDS[3]).check(); await expect(gone).toHaveCount(0); await expect(who).toContainText("2명");
  await to("2차 2주차");
  await expect(gone).toHaveText(`고른 학생 가운데 이 범위의 끝 주에 반이 없는 학생 1명(${KIDS[3]})은 이 리포트에 들어가지 않습니다.`);
  await expect(box(KIDS[3])).toHaveCount(0); await expect(out).toHaveCount(0); await expect(who).toContainText("1명");
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `report-pick-left-${w}`, w);
  await to("1차 3주차"); await expect(box(KIDS[3]), "고른 것이 그대로").toBeChecked(); await expect(gone).toHaveCount(0);
  await d.getByLabel("리포트 이름").fill("가상 골라 1차"); await d.getByRole("button", { name: "만들기", exact: true }).click();
  await expect.poll(async () => (await sets(request)).find((s) => s.name === "가상 골라 1차")?.who.slice().sort(), "목록에 보인 두 명 그대로").toEqual([KIDS[3], KIDS[0]].sort());
  // 범위 고치기: 그대로 두면 알림이 없고, 끝 주를 2차로 옮기면 알림
  await page.goto(`/#/weiz/class/${S.t1}/report`); await row(page, "가상 골라 1차").getByRole("button", { name: /범위 고치기/ }).click(LOAD);
  const e = page.getByRole("dialog", { name: "리포트 범위 고치기" }), eb = e.getByLabel("끝 주");
  await expect(e.getByLabel("리포트 이름")).toHaveValue("가상 골라 1차"); await expect(e.getByTestId("rp-left")).toHaveCount(0);
  await eb.selectOption({ label: (await eb.locator("option", { hasText: "2차 1주차" }).innerText()).trim() });
  await expect(e.getByTestId("rp-left")).toContainText(`1명(${KIDS[3]})`);
  await e.getByRole("button", { name: "취소" }).click(); await page.getByRole("button", { name: "버리고 닫기" }).click(); await expect(e).toHaveCount(0);
  await page.getByRole("button", { name: "리포트 만들기" }).click(LOAD); await to("2차 2주차");
  await d.getByRole("radio", { name: "전체", exact: true }).check();
  await d.getByLabel("리포트 이름").fill("가상 두 학기");
  await d.getByRole("button", { name: "만들기", exact: true }).click();
  await expect.poll(async () => (await sets(request)).find((s) => s.name === "가상 두 학기")?.n, "알린 대로 한 명이 빠진 3명").toBe(3);
});
