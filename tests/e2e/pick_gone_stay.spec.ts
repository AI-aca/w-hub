// 보던 것이 새로 받은 목록에서 빠졌을 때(다른 분이 지움) 다른 것으로 넘어가지 않고 머무는지(목록 143번). 넘어가면 그대로 친 값이 다른 반 · 다른 주 · 다른 시험지에 들어간다.
//   주간 기록(반 · 과목 / 주 / 회차 / 항목) · 온라인 진단(고른 시험지 · 설정의 학년). 모두 두 사람 길: 내가 홈에 다녀온 사이 다른 분이 지운다. 자료는 모두 지어낸 가상 자료.
import { expect, type Page, test } from "@playwright/test";
import { type Base, type Call, caller, day, noDialog, OWNER, seedCourse, WS as A } from "./class_walk_kit";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, WS as B } from "./diag_kit";
import { resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";

test.describe.configure({ mode: "default", timeout: 120_000 });
const LOAD = { timeout: 30_000 }, shot = shooter("pick_gone_stay"), D: J = {};
let wk: Call, S: Base, di: Call, mk: (name: string) => Promise<number>;
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); resetDb(); wk = await caller(playwright); const rq = await playwright.request.newContext(); D.T = await diagAccounts(rq, "pg");
  di = (a, b = {}) => apiCall(rq, a, b, D.T.owner, B); mk = async (name) => (await diagPaper(rq, D.T.owner, name, 40)).pid;
  S = await seedCourse(wk, { name: "가상 빠지는과정", term: [day(-60), day(60)], classes: ["가상가반", "가상나반"], subjects: [["가상기하", "수학"]], students: [["가상가하나", "가상가반"], ["가상나하나", "가상나반"]] });
  await wk("rulesSave", { course_id: S.course, term_id: S.term, ...SHEET_RULES });
  await put(day(-7), "1주차", "10:00", "가상가반", "가상나반"); await put(day(-6), "2주차", "10:00", "가상가반"); await put(day(-5), "3주차", "10:00", "가상가반");
});
test.beforeEach(({ page }) => page.setViewportSize({ width: 1707, height: 897 }));
const sub = () => S.sub.가상기하, cells = (...k: string[]) => k.map((x) => ({ class_id: S.cls[x], subject_id: sub() }));
const term = () => wk("classTerm", { term_id: S.term }), ses = async (d: string, t = "10:00") => ((await term()).sessions as J[]).find((x) => x.on_date === d && x.start_t.startsWith(t))!;
const put = (d: string, label: string, t = "10:00", ...k: string[]) => wk("sessionSave", { term_id: S.term, on_date: d, start_t: t, end_t: t === "10:00" ? "12:00" : "15:00", week_label: label, cells: cells(...k) });
const drop = async (d: string, t = "10:00") => { const s = await ses(d, t); await wk("sessionDelete", { term_id: S.term, id: s.id, ver: s.ver }); };
const weekId = async (label: string) => ((await term()).weeks as J[]).find((x) => x.category === "수학" && x.label === label)!.id as number;
/** 두 너비 사진 */
const both = async (p: Page, name: string) => { await shot(p, name); await p.setViewportSize({ width: 1280, height: 720 }); await shot(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
/** 홈에 다녀온 사이 다른 분이 mid 를 하고, 뒤로 가기로 보던 곳에 돌아온다 */
const trip = async (p: Page, mid: () => Promise<unknown>) => { await p.locator("nav.menu").getByRole("link", { name: "홈", exact: true }).click(); await expect(p.locator("nav.menu a.on").filter({ hasText: "홈" })).toHaveCount(1, LOAD); await mid(); await p.goBack(); };
const open = (p: Page, ws: string, path: string) => openAs(p, OWNER, `/#/${ws}/${path}`, 45_000);
const gone = (p: Page) => p.locator("main").getByTestId("pick-gone"), typing = (p: Page) => p.locator("main .content").locator("table input, table select, table textarea, [data-k]");
const week = (view: string, k: string, x: number | string) => `class/${S.term}/week/${view}/${S.cls[k]}/${sub()}/${x}`;
/** 알림이 보이고, 칠 칸이 없고, 다른 것의 학생이 보이지 않음 */
const stays = async (p: Page, what: RegExp, not: string) => { await expect(gone(p)).toContainText(what, LOAD); await expect(gone(p)).toContainText("삭제되었거나 꺼졌습니다. 다시 골라 주세요."); await expect(typing(p), "칠 칸 없음").toHaveCount(0); await expect(p.locator("main .content").getByText(not)).toHaveCount(0); };

test("1 주간 기록: 보던 반이 시간표에서 빠지면 첫 반의 표로 넘어가지 않음 · 남은 반을 고르면 그 반", async ({ page }) => {
  await open(page, A, week("now", "가상나반", await weekId("1주차"))); await expect(page.getByText("가상나하나").first()).toBeVisible(LOAD); await expect(typing(page).first()).toBeVisible();
  await trip(page, async () => { const s = await ses(day(-7)); await wk("sessionSave", { term_id: S.term, id: s.id, ver: s.ver, on_date: s.on_date, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: cells("가상가반") }); });
  await stays(page, /보던 반 · 과목\(가상나반 · 가상기하\)가/, "가상가하나"); await both(page, "1_빠진_반");
  await gone(page).getByRole("link", { name: /가상가반/ }).click(); await expect(page.getByText("가상가하나").first()).toBeVisible(LOAD); await expect(gone(page)).toHaveCount(0);
});

test("2 주간 기록: 보던 주가 지워지면 다른 주의 표로 넘어가지 않음 · 남은 주를 고르면 그 주", async ({ page }) => {
  const id = await weekId("3주차"); await open(page, A, week("now", "가상가반", id)); await expect(page.getByLabel("주", { exact: true })).toHaveValue(String(id), LOAD); await expect(typing(page).first()).toBeVisible(LOAD);
  await trip(page, async () => { await drop(day(-5)); await wk("weekSave", { term_id: S.term, category: "수학", id, remove: true }); });
  await stays(page, /보던 주\(3주차\)가/, "가상가하나"); await both(page, "2_지운_주");
  await gone(page).getByRole("link", { name: /^2주차/ }).click(); await expect(page.getByLabel("주", { exact: true })).toHaveValue(String(await weekId("2주차")), LOAD); await expect(gone(page)).toHaveCount(0);
});

test("3 주간 기록: 한 주에 수업이 둘일 때 보던 회차가 지워지면 남은 회차의 표로 넘어가지 않음(뒤 회차 · 첫 회차)", async ({ page }) => {
  await put(day(-4), "2주차", "10:00", "가상가반"); await put(day(-3), "2주차", "10:00", "가상가반"); const w = await weekId("2주차"), one = async (x: string, d: string, go = (at: string): Promise<unknown> => open(page, A, at)) => { await go(week("now", "가상가반", x)); await expect(page.getByLabel("회차", { exact: true })).toHaveValue(`${w}.${(await ses(d)).id}`, LOAD); };
  await one(`${w}.${(await ses(day(-3))).id}`, day(-3)); await trip(page, () => drop(day(-3)));
  await stays(page, /보던 수업\(.+\)이/, "가상가하나"); await both(page, "3_지운_회차");
  await gone(page).getByRole("link").first().click(); await expect(page.getByText("가상가하나").first()).toBeVisible(LOAD); await expect(gone(page)).toHaveCount(0);
  await one(String(w), day(-6), (at) => page.goto(`/#/${A}/${at}`)); await trip(page, () => drop(day(-6)));
  await stays(page, /보던 수업\(.+\)이/, "가상가하나"); await gone(page).getByRole("link").first().click(); await expect(page.getByText("가상가하나").first()).toBeVisible(LOAD); await expect(typing(page).first()).toBeVisible();
});

test("4 주간 기록 항목별: 테스트 방식을 바꿔 보던 항목이 없어지면 출결 표로 넘어가지 않음", async ({ page }) => {
  await open(page, A, week("item", "가상가반", "review")); await expect(page.getByLabel("항목", { exact: true })).toHaveValue("review", LOAD);
  await trip(page, () => wk("rulesSave", { course_id: S.course, term_id: S.term, ...SHEET_RULES, test_mode: "week" }));
  await stays(page, /보던 항목\(복습 테스트\)가/, "가상가하나"); await both(page, "4_없어진_항목"); await gone(page).getByRole("link", { name: "출결" }).click(); await expect(page.getByText("가상가하나").first()).toBeVisible(LOAD);
});

test("5 온라인 진단 점수 직접 넣기: 돌아왔을 때 고른 시험지가 지워졌으면 칠 칸 없이 알림", async ({ page }) => {
  const p1 = await mk("가상 지울시험지"), p2 = await mk("가상 다른시험지"), pick = page.getByTestId("diag-paper-pick"), name = page.getByTestId("diag-man-name");
  await open(page, B, `diag/manual?p=${p1}`); await expect(name).toBeVisible(LOAD); await expect(pick).toHaveValue(String(p1));
  await trip(page, async () => { const p = ((await di("bankPapers")).rows as J[]).find((x) => x.id === p1)!; await di("bankPaperDelete", { id: p1, ver: p.ver }); });
  await expect(gone(page)).toContainText("보던 시험지(가상 지울시험지)가 삭제되었거나 꺼졌습니다. 다시 골라 주세요.", LOAD); await expect(name, "칠 칸 없음").toHaveCount(0); await expect(pick, "남은 시험지로 넘어가지 않음").not.toHaveValue(String(p2)); await page.waitForTimeout(1500); await expect(page.locator("#net").getByText("없는 시험지입니다"), "같은 일을 맨 위 붉은 줄로 또 말하지 않음").toHaveCount(0); await both(page, "5_지운_시험지");
  await gone(page).getByRole("link", { name: "가상 다른시험지" }).click(); await expect(name).toBeVisible(LOAD); await expect(pick).toHaveValue(String(p2)); await expect(gone(page)).toHaveCount(0);
});

test("9 온라인 진단 점수 직접 넣기: 지운 시험지의 주소로 열면 하나 남은 시험지로 넘어가지 않음", async ({ page }) => {
  for (const p of (await di("bankPapers")).rows as J[]) await di("bankPaperDelete", { id: p.id, ver: p.ver }); const p1 = await mk("가상 지울시험지둘"), p2 = await mk("가상 남은시험지"), pick = page.getByTestId("diag-paper-pick"), name = page.getByTestId("diag-man-name");
  const p = ((await di("bankPapers")).rows as J[]).find((x) => x.id === p1)!; await di("bankPaperDelete", { id: p1, ver: p.ver }); await open(page, B, `diag/manual?p=${p1}`); await expect(page.locator("main h1")).toHaveText("점수 직접 넣기", LOAD); await expect(pick.locator("option")).toHaveCount(2, LOAD);
  await expect(name, "칠 칸 없음").toHaveCount(0); await expect(gone(page), "지운 시험지의 주소로 엶").toContainText("보던 시험지가 삭제되었거나 꺼졌습니다. 다시 골라 주세요.", LOAD); await expect(name).toHaveCount(0); await expect(pick).toHaveValue("");
  await gone(page).getByRole("link", { name: "가상 남은시험지" }).click(); await expect(name).toBeVisible(LOAD); await expect(pick).toHaveValue(String(p2)); await expect(gone(page)).toHaveCount(0);
});

const classes = (grade: string, rows: J[], stamp = "0") => di("diagClassesSave", { grade, stamp, rows }), stampOf = async (g: string) => ((await di("diagClasses")).grades as J[]).find((x) => x.grade === g)?.stamp ?? "0";
for (const [no, title, tab, sel, save, cell] of [
  [6, "학급 목록", "", "diag-grade", "diag-classes-save", "번째 학급 이름"], [7, "학급 평균", "?t=avg", "diag-avg-grade", "diag-avg-save", "Listening"],
] as const) test(`${no} 온라인 진단 설정 ${title}: 보던 학년이 빠지면 첫 학년으로 넘어가지 않음`, async ({ page }) => {
  await classes("중1", [{ name: "가상일반" }], await stampOf("중1")); await classes("중3", [{ name: "가상삼반" }], await stampOf("중3"));
  const grade = page.getByTestId(sel), typed = page.locator("main").getByLabel(new RegExp(cell)); await open(page, B, `diag/settings${tab}`); await expect(grade).toBeVisible(LOAD); await grade.selectOption("중3"); await expect(typed.first()).toBeVisible();
  await trip(page, async () => { await classes("중3", [], await stampOf("중3")); });
  await expect(gone(page)).toContainText("보던 학년(중3)이 삭제되었거나 꺼졌습니다. 다시 골라 주세요.", LOAD); await expect(typed, "칠 칸 없음").toHaveCount(0); await expect(grade).toHaveValue("중3"); await expect(page.getByTestId(save)).toHaveCount(0); await both(page, `${no}_빠진_학년`);
  await grade.selectOption("중1"); await expect(typed.first()).toBeVisible(); await expect(gone(page)).toHaveCount(0);
});

test("8 온라인 진단 설정 학급 목록: 학년을 비워 저장하는 사이 새로 친 학급이 다른 학년의 목록에 들어가지 않음", async ({ page }) => {
  await classes("중1", [{ name: "가상일반" }], await stampOf("중1")); await classes("중3", [{ name: "가상삼반" }], await stampOf("중3"));
  await open(page, B, "diag/settings"); const grade = page.getByTestId("diag-grade"); await expect(grade).toBeVisible(LOAD); await grade.selectOption("중3"); await page.getByRole("button", { name: "1번째 학급 빼기", exact: true }).click();
  let go = () => {}; const held = new Promise<void>((d) => { go = d; }); let sent = 0;
  await page.route("**/*", async (r) => { if (r.request().method() === "POST" && r.request().postData()?.includes("diagClassesSave")) { sent++; await held; } await r.fallback(); });
  await page.getByTestId("diag-classes-save").click(); await page.getByRole("button", { name: "모두 빼고 저장" }).click(); await noDialog(page); await expect.poll(() => sent).toBe(1);
  await page.getByRole("button", { name: "+ 1개 학급" }).click(); await page.getByLabel("1번째 학급 이름", { exact: true }).fill("가상새로친반"); go();
  await expect(page.locator("#toasts")).toContainText(/저장/, LOAD); await expect(grade, "보던 학년 그대로").toHaveValue("중3"); await expect(page.getByLabel("1번째 학급 이름", { exact: true })).toHaveValue("가상새로친반");
  await grade.evaluate((e) => e.ownerDocument.defaultView!.scrollTo(0, 0)); await both(page, "8_저장하는_사이_친_학급");
});
