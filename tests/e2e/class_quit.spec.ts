// 실전특강 그만둠에 날짜(0061): 그만둠 창의 날짜 칸 → 반편성 표 · 학생 화면 · 반 옮기기 창의 "그만둠 (○월 ○일까지 수강)" · 그 전 날의 주간 기록 · 평가에는 그대로
//   · 그만둔 날 고치기 · 다시 수강(그날부터) · 바뀐 내역에서 되돌리기 · 틀린 날짜 · 두 분이 같이. 자료는 모두 지어낸 가상 자료.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(resetDb);
const S: J = {}, KID = "가상그만가", long = { timeout: 45_000 };
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const shot = shooter("class_quit");
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const ko = (d: string) => `${d.slice(0, 4) === day(0).slice(0, 4) ? "" : `${d.slice(0, 4)}년 `}${+d.slice(5, 7)}월 ${+d.slice(8)}일`;
const until = (d: number) => `(${ko(day(d - 1))}까지 수강)`;
const roster = async (page: Page) => { await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/roster`, 45_000); await page.getByLabel("그만둔 학생도 보기").check(long); };
const row = (page: Page) => page.locator("main tbody tr", { hasText: KID });
const btn = (page: Page, what: string) => page.locator("main").getByRole("button", { name: `${KID} ${what}`, exact: true });
const dlg = (page: Page, title: string) => page.getByRole("dialog", { name: title, exact: true });
const sheet = (page: Page, i: number) => page.goto(`/#/weiz/class/${S.term}/week/now/${S.cls}/${S.sub}/${S.weeks[i]}`);

test("준비: 과정 · 학기 · 수업 셋 · 학생 셋의 기록", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 그만둠 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "1차", starts_on: day(-40), ends_on: day(-3) });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상갑반" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id; S.sub = m.subjects[0].id; S.weeks = [];
  S.ids = [];
  for (const n of [KID, "가상그만나", "가상그만다"]) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, field: "class_id", value: S.cls });
    S.ids.push(s.id);
  }
  for (const [i, d] of [-30, -20, -10].entries()) {
    const t = await call(request, "sessionSave", { term_id: S.term, on_date: day(d), start_t: "18:00", end_t: "20:00", week_label: `${i + 1}주차`, cells: [{ class_id: S.cls, subject_id: S.sub, staff_id: null, note: "" }] });
    const ses = (t.sessions as J[]).find((x) => x.on_date === day(d))!;
    S.weeks.push((t.weeks as J[]).find((x) => x.label === `${i + 1}주차` && x.category === "수학")!.id);
    for (const [k, v] of ["A", "B", "C"].entries()) await call(request, "recordSave", { session_id: ses.id, class_id: S.cls, student_id: S.ids[k], field: "hw", value: v });
  }
});

test("그만둠: 날짜 칸 · 틀린 날짜 · 표의 글 · 그 뒤 기록 수 알림 → 그 전 주간 기록에는 그대로, 그 뒤에는 없음", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 960 });
  await roster(page);
  await btn(page, "그만둠").click(long);
  const d = dlg(page, "그만둠");
  await expect(d.getByLabel("그만둔 날")).toHaveValue(day(0));
  await expect(d.getByTestId("quit-say")).toContainText(`${ko(day(-1))}까지 수강`);
  await d.getByLabel("그만둔 날").fill(day(1));
  await d.getByRole("button", { name: "그만둠", exact: true }).click();
  await expect(d.getByRole("alert")).toContainText("오늘 뒤 날짜로는 적을 수 없습니다", long);
  await d.getByLabel("그만둔 날").fill(day(-15));
  await expect(d.getByTestId("quit-say")).toContainText(`${ko(day(-16))}까지 수강`);
  await shot(page, "1_그만둠_창");
  await d.getByRole("button", { name: "그만둠", exact: true }).click();
  await expect(d).toHaveCount(0, long);
  await expect(page.locator("#toasts")).toContainText("기록 1개는 주간 기록에 보이지 않습니다", long);
  await expect(row(page).locator("[data-left]")).toHaveText(until(-15), long);
  await expect(row(page).locator("[data-st]")).toHaveText("그만둠");
  await shot(page, "2_반편성_표");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(row(page).locator("[data-left]")).toBeVisible();
  await expect(btn(page, "다시 수강")).toBeInViewport();
  await shot(page, "3_반편성_표_1280");
  await sheet(page, 1);
  await expect(page.locator("main tr", { hasText: KID })).toHaveCount(1, long);
  await shot(page, "4_그만두기_전_주");
  await sheet(page, 2);
  await expect(page.locator("main tr", { hasText: "가상그만나" })).toHaveCount(1, long);
  await expect(page.locator("main tr", { hasText: KID })).toHaveCount(0);
  await shot(page, "5_그만둔_뒤_주");
});

test("학생 화면의 글 · 그만둔 날 고치기 → 그 주에도 나옴", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 960 });
  await openAs(page, "owner@test.kr", `/#/weiz/students/${S.ids[0]}/class`, 45_000);
  await expect(page.getByTestId("stu-left")).toHaveText(until(-15), long);
  await shot(page, "6_학생_화면");
  await page.goto(`/#/weiz/class/${S.term}/roster`);
  await page.getByLabel("그만둔 학생도 보기").check(long);
  await btn(page, "그만둔 날 고치기").click(long);
  const d = dlg(page, "그만둔 날 고치기");
  await expect(d.getByLabel("그만둔 날")).toHaveValue(day(-15));
  await d.getByLabel("그만둔 날").fill(day(-5));
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0, long);
  await expect(row(page).locator("[data-left]")).toHaveText(until(-5), long);
  await sheet(page, 2);
  await expect(page.locator("main tr", { hasText: KID })).toHaveCount(1, long);
});

test("다시 수강: 고른 날부터 · 그 앞은 막음 → 바뀐 내역에서 되돌리면 다시 그만둠", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 960 });
  await roster(page);
  await btn(page, "다시 수강").click(long);
  const d = dlg(page, "다시 수강");
  // 그만둔 날과 오늘이 같은 해면 그 앞 날짜는 칸이 먼저 되돌린다(dateguard) → 서버가 막는 것을 보게 앞 제한을 뺀다. 먼저 떠남: 창이 열리며 커서가 든 칸은 떼어 둔 제한을 떠날 때 도로 붙인다
  await d.getByLabel("다시 듣는 날").evaluate((e: HTMLInputElement) => { e.blur(); e.min = ""; });
  await d.getByLabel("다시 듣는 날").fill(day(-6));
  await d.getByRole("button", { name: "다시 수강", exact: true }).click();
  await expect(d.getByRole("alert")).toContainText("전 날짜로는 적을 수 없습니다", long);
  await d.getByLabel("다시 듣는 날").fill(day(-2));
  await shot(page, "7_다시_수강_창");
  await d.getByRole("button", { name: "다시 수강", exact: true }).click();
  await expect(d).toHaveCount(0, long);
  await expect(row(page).locator("[data-st]")).toHaveText("수강 중", long);
  await expect(row(page).locator("[data-left]")).toHaveCount(0);
  await page.getByRole("button", { name: "바뀐 내역", exact: true }).click();
  const log = page.getByRole("dialog", { name: "바뀐 내역" });
  await log.getByRole("button", { name: /되돌리기/ }).first().click(long);
  const ask = page.locator("dialog[open]").last().getByRole("button", { name: "되돌리기", exact: true });
  if (await ask.count()) await ask.click();
  await page.keyboard.press("Escape");
  await expect(row(page).locator("[data-left]")).toHaveText(until(-5), long);
});

test("학생 화면의 바뀐 내역: 그만둠 · 다시 수강 · 되돌린 것이 저마다 한 줄(날짜), 휴회 · 복귀도 한 줄", async ({ page, request }) => {
  for (const [paused, d] of [[true, -8], [false, -4]] as const) {
    const from_ver = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((r) => r.student_id === S.ids[2])!.ver;
    await call(request, "classPause", { course_id: S.course, student_id: S.ids[2], paused, on_date: day(d), from_ver });
  }
  await page.setViewportSize({ width: 1707, height: 897 });
  const rows = page.getByRole("dialog", { name: "바뀐 내역" }).locator("tbody tr");
  const say = async () => (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  await openAs(page, "owner@test.kr", `/#/weiz/students/${S.ids[0]}/history`, 45_000);
  await expect(rows.filter({ hasText: "다시 수강" })).toHaveCount(1, long);
  await shot(page, "8_학생_바뀐내역");
  let got = await say();
  expect(got.filter((t) => t.includes("수강 상태")), "상태 줄은 따로 없음").toEqual([]);
  expect(got.filter((t) => t.includes("수강 빼기")).map((t) => t.match(/그만둔 날 (\d{4}-\d\d-\d\d)/)?.[1])).toEqual([day(-5), day(-15)]); // 위가 새것: 다시 수강을 되돌린 것 · 처음 그만둔 것
  expect(got.filter((t) => t.includes("다시 수강")).map((t) => t.match(/다시 듣는 날 (\d{4}-\d\d-\d\d)/)?.[1])).toEqual([day(-2)]);
  expect(got.filter((t) => t.includes(`${day(-15)} → ${day(-5)}`)), "그만둔 날 고치기는 전처럼 앞 → 뒤").toHaveLength(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "9_학생_바뀐내역_1280");
  await page.goto(`/#/weiz/students/${S.ids[2]}/history`);
  await page.reload();
  await expect(rows.filter({ hasText: "복귀" })).toHaveCount(1, long);
  got = await say();
  for (const [w, d] of [["휴회", -8], ["복귀", -4]] as const) expect(got.filter((t) => t.includes(w)).map((t) => t.includes(`날짜 ${day(d)}`)), w).toEqual([true]);
});

test("두 분이 같이: 그사이 다른 분이 그만둠으로 바꿨으면 덮지 않고 다시 불러옴", async ({ page, request }) => {
  await page.setViewportSize({ width: 1707, height: 960 });
  await call(request, "rosterSave", { course_id: S.course, student_id: S.ids[0], field: "status", value: "active", status_on: day(-3) });
  await roster(page);
  await btn(page, "그만둠").click(long);
  await call(request, "rosterSave", { course_id: S.course, student_id: S.ids[0], field: "status", value: "left", status_on: day(-1) });
  const d = dlg(page, "그만둠");
  await d.getByRole("button", { name: "그만둠", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("그사이 다른 분이 이 학생의 수강 상태를 바꿨습니다", long);
  await expect(row(page).locator("[data-left]")).toHaveText(until(-1), long);
  expect(((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((r) => r.student_id === S.ids[0])!.left_on).toBe(day(-1));
});

test("새 학기에 넣기: 반 예정이 있어도 그만둔 학생은 넣지 않고 이름을 알림 → [다시 수강]을 먼저 누르면 다시 듣는 날부터 예정한 반", async ({ page, request }) => {
  await page.setViewportSize({ width: 1707, height: 960 });
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "2차", starts_on: day(-2), ends_on: day(60) });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상을반" });
  const m = await call(request, "classMeta"), t2 = (m.terms as J[]).find((t) => t.name === "2차")!.id, b = (m.classes as J[]).find((c) => c.name === "가상을반")!.id;
  const from = (await call(request, "classBoard", { term_id: S.term, view: "next", next_term_id: t2 })).from;
  await call(request, "nextPlace", { term_id: S.term, next_term_id: t2, from, rows: [[0, b], [1, b], [2, S.cls]].map(([i, class_id]) => ({ student_id: S.ids[i], class_id })) });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/roster/next/${t2}`, 45_000);
  const box = page.locator(`[data-next-cls="${b}"]`), D = page.locator("dialog[open]").last(), put = () => page.getByRole("button", { name: "새 학기에 넣기", exact: true }).click(long);
  await expect(box).toContainText("1명 / 정원", long); // 그만둔 학생은 세지 않음
  await expect(box).not.toContainText("이 명단에 없는 학생");
  await put();
  const q = D.getByTestId("next-quit");
  await expect(q).toContainText("그만둔 학생 1명 — 반 예정이 있지만 넣지 않습니다", long);
  await expect(q.locator(".chip")).toHaveText([`${KID} · 가상을반`]);
  await expect(q).toContainText("다시 받으려면 [지금 반]에서 [다시 수강]을 먼저 누른 뒤 여기서 적용하세요.");
  await expect(D.getByTestId("next-sum")).toContainText("그만둔 학생 1명");
  await shot(page, "8_새학기_적용창");
  await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "8_새학기_적용창_1280"); await page.setViewportSize({ width: 1707, height: 960 });
  await D.getByRole("button", { name: "적용", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("그만둔 학생 1명은 넣지 않았습니다.", long);
  const kid = async () => ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((r) => r.student_id === S.ids[0])!;
  expect((await kid()).status).toBe("left");
  // 다시 수강 → 적용
  await page.getByRole("tab", { name: "지금 반" }).click(long);
  await page.getByLabel("그만둔 학생도 보기").check(long);
  await btn(page, "다시 수강").click(long);
  await dlg(page, "다시 수강").getByRole("button", { name: "다시 수강", exact: true }).click();
  await expect(row(page).locator("[data-st]")).toHaveText("수강 중", long);
  await page.getByRole("tab", { name: "새 학기 반" }).click();
  await put();
  await expect(D.getByRole("row", { name: new RegExp(KID) })).toContainText(`다시 듣는 날(${day(0)})부터`, long);
  await expect(D.getByTestId("next-quit")).toHaveCount(0);
  await shot(page, "9_다시_수강_뒤_적용창");
  await D.getByRole("button", { name: "적용", exact: true }).click();
  await expect.poll(async () => { const k = await kid(); return [k.status, k.class_id]; }, long).toEqual(["active", b]);
});
