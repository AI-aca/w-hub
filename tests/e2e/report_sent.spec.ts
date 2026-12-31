// 실전특강 › 학생 리포트 › 보낸 때의 값(원장님 12-31 "보낸 때의 값을 남긴다 (지금 값도 함께 보임)", 0063): 보낸 날을 적은 순간의 종이가 남고, 그 뒤 값이 달라진 학생에게만 표시와 [보낸 때 것 보기]가 붙는다.
//   과제 D → A · 시험 삭제 · 반을 옮김 · 주차 이름 · 지웠다 다시 적음 · 뒤로 가기 · 새로 고침 · 인쇄 · PDF · 보기 권한. 값마다의 견줌은 서버 시험 report_set_test.ts. 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial" });
const PR = 947, S: J = {}, OWNER = "owner@test.kr", LOAD = { timeout: 45_000 }, shot = shooter("report_sent"), MARK = "보낸 뒤 값이 달라짐";
const call = (rq: APIRequestContext, a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
const KIDS = ["가상보냄일", "가상보냄이", "가상보냄삼", "가상보냄사"]; // 앞의 둘 = 가반, 뒤의 둘 = 나반
const kids = (page: Page) => page.getByRole("table", { name: "학생 리포트 목록" }), row = (page: Page, i: number) => kids(page).locator("tbody tr").filter({ hasText: KIDS[i] });
const nowDlg = (page: Page) => page.getByRole("dialog", { name: "학생 리포트", exact: true }), wasDlg = (page: Page) => page.getByRole("dialog", { name: "보낸 때의 학생 리포트", exact: true });
const url = (cls: number, more = "", screen = "report") => `${S.t}/${screen}/${cls}/${S.no}${more}`;
async function open(page: Page, path: string, who = OWNER): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, who, `/#/weiz/class/${path}`, LOAD.timeout);
}
const send = async (rq: APIRequestContext, i: number, value: string, from = "") => { const r = await call(rq, "sendSave", { term_id: S.t, student_id: S.stu[i], kind: "report", k: S.no, field: "sent_on", value, from }); expect(r.conflict ?? false).toBe(false); };
const sessions = async (rq: APIRequestContext) => (await call(rq, "classTerm", { term_id: S.t })).sessions as J[];
/** 그 학생의 과제를 이 리포트 범위의 회차 모두에서 바꾼다 */
const homework = async (rq: APIRequestContext, i: number, value: string) => { for (const s of (await sessions(rq)).filter((x) => x.week_label !== "3주차")) await call(rq, "recordSave", { session_id: s.id, class_id: i < 2 ? S.a : S.b, student_id: S.stu[i], field: "hw", value }); };
/** 학습 습관 줄(출결 · 과제 · …)의 글 */
const habit = async (d: ReturnType<typeof nowDlg>) => (await d.locator(".rp-page table").filter({ hasText: "과제" }).last().locator("tbody tr").first().innerText()).replace(/\s+/g, " ");

test.beforeAll(() => { resetDb(); });
test("준비: 학기 하나(세 주) · 반 둘 · 학생 넷 · 모의고사 셋 · 1~2주차 리포트", async ({ request }) => {
  test.setTimeout(120_000);
  S.owner = await token(request, OWNER, "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 보냄과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "1차", starts_on: "2026-03-01", ends_on: "2026-03-31" });
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name, category });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(request, "classMeta"), id = (L: J[], n: string) => L.find((x) => x.name === n)!.id as number;
  S.t = id(m.terms, "1차"); S.a = id(m.classes, "가상가반"); S.b = id(m.classes, "가상나반"); S.stu = [];
  for (const [i, name] of KIDS.entries()) {
    const s = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: i < 2 ? S.a : S.b });
    S.stu.push(s.id);
  }
  for (const [d, wk] of [["2026-03-07", "1주차"], ["2026-03-14", "2주차"], ["2026-03-21", "3주차"]]) for (const [h, sub] of [[10, "대수"], [14, "물리"]] as const) {
    const x = await call(request, "sessionSave", { term_id: S.t, on_date: d, start_t: `${h}:00`, end_t: `${h + 2}:00`, week_label: wk, cells: [S.a, S.b].map((class_id) => ({ class_id, subject_id: id(m.subjects, sub), staff_id: null, note: "" })) });
    const sid = (x.sessions as J[]).find((y) => y.on_date === d && String(y.start_t).startsWith(String(h)))!.id;
    for (const [c, k] of [[S.a, 0], [S.b, 2]]) for (const [field, v] of [["att", ["출석", "지각"]], ["hw", ["D", "B"]]] as const) await call(request, "recordsPaste", { session_id: sid, class_id: c, field, rows: [0, 1].map((j) => ({ student_id: S.stu[k + j], value: v[j] })) });
  }
  S.mock = [];
  for (const [i, date] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) S.mock.push((await seedTermMock((a, b) => call(request, a, b), { term_id: S.t, school_year: 2097, round: i + 1, date, mathMax: 40, sciMax: 30,
    rows: (S.stu as string[]).map((student_id, j) => ({ student_id, m: 36 - 4 * j + i, s: 26 - 3 * j })), cutoffs: [{ name: "경기", math: 80, sci: 60 }] })).aid);
  const made = await call(request, "reportSetSave", { term_id: S.t, name: "가상 봄 리포트", mocks_only: false, from: { term_id: S.t, on: "2026-03-07", week: "1주차" }, to: { term_id: S.t, on: "2026-03-14", week: "2주차" }, mock_ids: S.mock.slice(0, 2), target: "all", class_ids: [], student_ids: [] });
  S.no = made.made.no;
  await token(request, "seer@test.kr", "보는샘");
  await call(request, "userSave", { email: "seer@test.kr", status: "approved", memberships: ["class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "viewer" })) });
});

/** 폭 1280 에서 '보낸 뒤' 두 칸이 생겨도 표가 상자 안에 들고, 짧은 칸은 낱말 사이에서만 갈린다(넓은 글꼴 흉내 · 네 글자 학교 이름까지 — GitHub 의 글꼴에서 '자동 글'이 글자마다 세 줄이었음) */
async function narrow(page: Page): Promise<void> {
  const thin = await page.evaluate(() => { const g = document.createElement("canvas").getContext("2d")!; g.font = `100px ${getComputedStyle(document.body).fontFamily}`; return g.measureText("가").width < 97; }); // 이미 넓은 글꼴이면 흉내 내지 않는다
  for (const wide of thin ? [false, true] : [false]) {
    await page.setViewportSize({ width: 1707, height: 897 });
    await kids(page).evaluate((t, on) => { t.querySelectorAll<HTMLElement>("*").forEach((x) => { x.style.letterSpacing = on ? ".09em" : ""; }); if (on) t.querySelectorAll<HTMLElement>("td[data-school] span").forEach((x) => { x.textContent = "가상중학"; x.style.minWidth = "4.28em"; }); }, wide);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator(".tbox").filter({ has: kids(page) })).toHaveAttribute("data-fit-w", /^9\d\d$/, LOAD);
    const got = await kids(page).evaluate((t: HTMLTableElement) => {
      const lines = (c: Element) => { // 글자가 놓인 줄 수(단추 상자는 세지 않음)
        const tops = new Set<number>(), w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) if (n.textContent!.trim()) { const r = document.createRange(); r.selectNodeContents(n); for (const q of r.getClientRects()) if (q.width > 1) tops.add(Math.round(q.top / 6)); }
        return tops.size;
      };
      const box = t.closest<HTMLElement>(".tbox")!, at = [...t.tHead!.rows[0].cells].map((c) => c.textContent!.trim().replace(/[▲▼]/g, "").trim()), i = (w: string) => at.findIndex((x) => x.startsWith(w));
      const most = (w: string) => Math.max(...[...t.tBodies[0].rows].map((r) => lines(r.cells[i(w)])));
      return { over: Math.round(t.getBoundingClientRect().width - box.clientWidth), roll: box.classList.contains("fit-roll"), 이름: most("학생"), 총평: most("총평"), 계획: most("실행 계획"), 날: most("보낸 날"), 표시: most("보낸 뒤"), 그때: most("보낸 때 것"), 쓰기: most("총평·계획 쓰기"), cls: t.className, w: [...t.tHead!.rows[0].cells].map((c) => Math.round(c.getBoundingClientRect().width)).join(" ") };
    });
    console.log("목록 1280", wide ? "넓은 글꼴" : "이 글꼴", JSON.stringify(got));
    await page.screenshot({ path: test.info().outputPath(`목록_1280_${wide ? "넓은글꼴" : "그대로"}.png`) });
    expect({ over: Math.max(0, got.over), 이름: got.이름, 총평: got.총평, 날: got.날, 계획: Math.max(2, got.계획), 단추: Math.max(2, got.표시, got.그때, got.쓰기) }, wide ? "넓은 글꼴 흉내" : "이 PC 글꼴").toEqual({ over: 0, 이름: 1, 총평: 1, 날: 1, 계획: 2, 단추: 2 });
  }
  await page.reload();
  await expect(kids(page)).toContainText(MARK, LOAD);
}

test("보낸 날을 적음 → 표시 없음 → 과제 D 를 A 로 고침 → 지금 종이는 A · 목록과 종이에 표시 · 보낸 때 것은 D 그대로 · 인쇄 · PDF · 뒤로 가기 · 새로 고침", async ({ page, request }) => {
  test.setTimeout(240_000);
  await open(page, url(S.a, "", "reportsend"));
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && (r.request().postDataJSON() as J | null)?.action === "sendSave");
  await page.getByLabel(`${KIDS[0]} 보낸 날`, { exact: true }).fill("2026-03-28");
  expect((await (await saved).json()).value).toBe("2026-03-28");
  await page.goto(`/#/weiz/class/${url(S.a)}`);
  await expect(row(page, 0)).toContainText("2026-03-28", LOAD);
  await expect(kids(page).locator("th").filter({ hasText: "보낸 때 것" }), "값이 같으면 칸도 없음").toHaveCount(0);
  await expect(kids(page)).not.toContainText(MARK);
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `report-sent-none-${w}`, w);
  await row(page, 0).locator(".pv-open").click();
  await expect(nowDlg(page).locator(".rp-page").first()).toBeVisible(LOAD);
  await expect(nowDlg(page).getByTestId("rp-changed")).toHaveCount(0);
  const before = await habit(nowDlg(page));
  expect(before).toMatch(/\bD\b/);
  await nowDlg(page).getByRole("button", { name: "닫기", exact: true }).click();

  await homework(request, 0, "A");
  await page.reload();
  await expect(row(page, 0)).toContainText(MARK, LOAD);
  await expect(row(page, 1), "보내지 않은 학생은 표시 없음").not.toContainText(MARK);
  await expect(row(page, 1).getByRole("button", { name: "보낸 때 것 보기" })).toHaveCount(0);
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `report-sent-changed-${w}`, w);
  await narrow(page);
  await shot(page, "1_표시가_뜬_목록");

  // 지금 종이: 새 값 + 띠 → [보낸 때 것 보기]
  await row(page, 0).locator(".pv-open").click();
  await expect(nowDlg(page).getByTestId("rp-changed")).toContainText(MARK, LOAD);
  expect(await habit(nowDlg(page)), "지금 값은 바뀜").toMatch(/\bA\b/);
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `report-now-band-${w}`, w);
  await nowDlg(page).getByRole("button", { name: "보낸 때 것 보기" }).click();
  await expect(wasDlg(page).getByTestId("rp-was")).toContainText("2026-03-28", LOAD);
  await expect(page).toHaveURL(/[?&]was=1/);
  await expect(nowDlg(page)).toHaveCount(0);
  expect(await habit(wasDlg(page)), "보낸 때 것은 그대로").toBe(before);
  await expect(wasDlg(page).getByRole("button", { name: "고치러 가기" }), "고치는 길 없음").toHaveCount(0);
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `report-sent-paper-${w}`, w);

  // 인쇄 · PDF 저장(같은 단추 차례): 보낸 때의 값으로, 띠는 찍히지 않음
  const names = await wasDlg(page).getByRole("group", { name: "출력" }).getByRole("button").allInnerTexts();
  expect(names).toEqual(["인쇄", "PDF로 저장"]);
  await page.evaluate(() => { window.print = () => {}; });
  await wasDlg(page).getByRole("button", { name: "인쇄", exact: true }).click();
  const paper = page.locator("#paper-print");
  await expect(paper.locator(".rp-page")).toHaveCount(3, LOAD);
  await expect(paper.getByTestId("rp-was")).toHaveCount(0);
  expect((await paper.locator(".rp-page table").filter({ hasText: "과제" }).last().locator("tbody tr").first().textContent())!.replace(/\s+/g, "")).toContain("D");
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(paper).toHaveCount(0);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), wasDlg(page).getByRole("button", { name: "PDF로 저장" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/가상보냄일.*2026-03-28 보낸 때.*\.pdf$/);

  // 새로 고침 = 같은 창, 뒤로 가기 = 지금 종이 → 목록
  await page.reload();
  await expect(wasDlg(page).getByTestId("rp-was")).toBeVisible(LOAD);
  expect(await habit(wasDlg(page))).toBe(before);
  await page.goBack();
  await expect(nowDlg(page).getByTestId("rp-changed")).toBeVisible(LOAD);
  await expect(wasDlg(page)).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // 목록의 단추로 열고 닫으면 목록의 그 줄로
  await row(page, 0).getByRole("button", { name: "보낸 때 것 보기" }).click();
  await expect(wasDlg(page).getByTestId("rp-was")).toBeVisible(LOAD);
  await wasDlg(page).getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).not.toHaveURL(/was=1/);
  await expect(row(page, 0)).toBeVisible();
});

test("보냄을 지웠다 다시 적으면 지금 값으로 새로 담고 표시가 없어짐", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, url(S.a, "", "reportsend"));
  const day = page.getByLabel(`${KIDS[0]} 보낸 날`, { exact: true });
  await expect(day).toHaveValue("2026-03-28", LOAD);
  for (const v of ["", "2026-03-30"]) {
    const saved = page.waitForResponse((r) => r.request().method() === "POST" && (r.request().postDataJSON() as J | null)?.action === "sendSave");
    await day.fill(v);
    expect((await (await saved).json()).value).toBe(v);
  }
  await page.getByRole("link", { name: "리포트", exact: true }).or(page.getByRole("tab", { name: "리포트", exact: true })).or(page.getByRole("button", { name: "리포트", exact: true })).first().click();
  await expect(row(page, 0)).toContainText("2026-03-30", LOAD);
  await expect(kids(page)).not.toContainText(MARK);
  await page.goto(`/#/weiz/class/${url(S.a, `?o=${S.stu[0]}&was=1`)}`);
  await expect(wasDlg(page).getByTestId("rp-was")).toContainText("2026-03-30", LOAD);
  expect(await habit(wasDlg(page)), "새로 담은 값").toMatch(/\bA\b/);
});

test("주차 이름을 바꿈 · 시험을 삭제함: 표시가 뜨고 보낸 때 것에는 그때의 범위 글과 시험이 남음 · 이름을 되돌리면 표시 없음", async ({ page, request }) => {
  test.setTimeout(180_000);
  await send(request, 2, "2026-03-28");
  const rename = async (from: string, to: string) => { const s = (await sessions(request)).find((x) => x.week_label === from)!; await call(request, "sessionSave", { rename_week: true, term_id: S.t, id: s.id, on_date: s.on_date, start_t: s.start_t, end_t: s.end_t, week_label: to, ver: s.ver }); };
  await rename("2주차", "봄 둘째 주");
  await open(page, url(S.b));
  await expect(row(page, 2)).toContainText(MARK, LOAD);
  await row(page, 2).locator(".pv-open").click();
  await expect(nowDlg(page).locator(".rp-page").first()).toContainText("봄 둘째 주", LOAD);
  await nowDlg(page).getByRole("button", { name: "보낸 때 것 보기" }).click();
  await expect(wasDlg(page).locator(".rp-page").first()).toContainText("2주차", LOAD);
  await expect(wasDlg(page).locator(".rp-page").first()).not.toContainText("봄 둘째 주");
  await rename("봄 둘째 주", "2주차");
  await page.goto(`/#/weiz/class/${url(S.b)}`); await page.reload();
  await expect(row(page, 2)).toContainText("2026-03-28", LOAD);
  await expect(kids(page), "되돌리면 표시 없음").not.toContainText(MARK);

  const x = (await call(request, "mockGet", { id: S.mock[1] })).exam as J;
  await call(request, "mockDelete", { id: S.mock[1], ver: x.ver });
  await page.reload();
  await expect(row(page, 2)).toContainText(MARK, LOAD);
  await row(page, 2).getByRole("button", { name: "보낸 때 것 보기" }).click();
  await expect(wasDlg(page).locator(".rp-page").first()).toContainText("2회", LOAD);
  await wasDlg(page).getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await row(page, 2).locator(".pv-open").click();
  await expect(nowDlg(page).locator(".rp-page").first()).toContainText("1회", LOAD);
});

test("반을 옮김: 앞 반 목록에는 '지금은 이 반 리포트에 없음' 줄로 남고 새 반에는 표시 · 어느 쪽에서도 그때 반의 종이 · 보기 권한도 볼 수 있음", async ({ page, browser, request }) => {
  test.setTimeout(180_000);
  await send(request, 3, "2026-03-28");
  const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === S.stu[3])!;
  await call(request, "classMove", { course_id: S.course, student_id: S.stu[3], to_class: S.a, kind: "기타", from_ver: r.ver, on_date: "2026-03-02", note: "" });
  await open(page, url(S.b));
  await expect(row(page, 3)).toContainText("지금은 이 반 리포트에 없음", LOAD);
  await expect(row(page, 3)).toContainText("2026-03-28");
  for (const w of [1707, 1280] as const) await prPhoto(page, PR, `report-sent-moved-${w}`, w);
  await row(page, 3).getByRole("button", { name: "보낸 때 것 보기" }).click();
  await expect(wasDlg(page).locator(".rp-page").first()).toContainText("가상나반", LOAD);
  await wasDlg(page).getByRole("button", { name: "닫기", exact: true }).click();
  const ctx = await browser.newContext(), p2 = await ctx.newPage();
  await open(p2, url(S.a), "seer@test.kr");
  await expect(row(p2, 3)).toContainText(MARK, LOAD);
  await row(p2, 3).getByRole("button", { name: "보낸 때 것 보기" }).click();
  await expect(wasDlg(p2).locator(".rp-page").first()).toContainText("가상나반", LOAD);
  await ctx.close();
});
