// 실전특강 남은 걷기: 수업 현황 달력 · 요일별 시간표 · 날짜별 수업 · 선생님별 · 설정 · 담임 · 요청.
//   ① 저장하는 중에 창을 닫고 바로 다음 일을 했을 때 늦게 온 앞 답이 뒤에 한 일을 지우지 않음
//   ② 화면을 연 사이 다른 분이 고친 것을 말없이 덮거나 삭제하지 않음  ③ 거른 채 한 일이 어디 갔는지 알 수 있음
//   '다른 분'은 서버에 바로 보낸 저장으로 만든다. 두 너비(1707 · 1280). 자료는 모두 가상. 서버에 든 값까지 본다.
import { type APIRequestContext, expect as baseExpect, type Locator, type Page, test } from "@playwright/test";
import { call as callAs, type J, OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { hold } from "./late_kit";
import { prPhoto } from "./pr_photo";
import { seedTermMock } from "./term_mock_seed";

const expect = baseExpect.configure({ timeout: 10_000 });
test.describe.configure({ mode: "default", timeout: 90_000 });
const S: J = {}, KIDS = ["가상걷기가", "가상걷기나", "가상걷기다"], STAFF = ["가상걷기쌤갑", "가상걷기쌤을"], CLS = ["걷1반", "걷2반"];
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
type Api = (action: string, body?: J) => Promise<J>;

test.beforeEach(async ({ request }) => {
  test.setTimeout(150_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  const wsA = (me.workspaces as J[])[0].id as string, cA = (me.centers as J[]).find((c) => c.workspace_id === wsA)!.id;
  const c: Api = (action, body = {}) => callAs(request as APIRequestContext, owner, action, body, wsA);
  Object.assign(S, { wsA, cA, c });
  sql(`update core.workspace_areas set ready = true where workspace_id = '${wsA}'`);
  for (const name of STAFF) await c("staffSave", { name });
  await c("classSetup", { kind: "course", name: "가상 걷기과정" });
  S.course = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id: S.course, name: "가상 걷기학기", starts_on: plus(-40), ends_on: plus(60) });
  await c("classSetup", { kind: "term", course_id: S.course, name: "가상 다음학기", starts_on: plus(61), ends_on: plus(120) });
  await c("classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const name of CLS) await c("classSetup", { kind: "class", course_id: S.course, name });
  const m = await c("classMeta"), id = (k: string, n: string) => (m[k] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { term: id("terms", "가상 걷기학기"), t2: id("terms", "가상 다음학기"), sub: m.subjects[0].id, k: CLS.map((n) => id("classes", n)), t: STAFF.map((n) => id("staff", n)) });
  S.cells = (S.k as number[]).map((class_id, i) => ({ class_id, subject_id: S.sub, staff_id: S.t[i] }));
  for (const h of [10, 14]) await c("slotSave", { term_id: S.term, weekday: 6, start_t: `${h}:00`, end_t: `${h + 2}:00`, cells: S.cells });
  for (const n of [1, 2, 3]) await c("weekSave", { term_id: S.term, category: "수학", label: `${n}주차` });
  for (const n of [1, 2, 3]) await c("sessionSave", { term_id: S.term, on_date: plus(n * 7), start_t: "10:00", end_t: "12:00", week_label: `${n}주차`, cells: S.cells });
  for (const [i, name] of KIDS.entries()) {
    S[name] = (await c("studentSave", { name, center_id: cA, school_name: "가상중" })).id;
    await c("rosterAdd", { course_id: S.course, student_ids: [S[name]] });
    await c("rosterSave", { course_id: S.course, student_id: S[name], field: "class_id", value: S.k[i % 2] });
  }
});

let W: 1707 | 1280 = 1707;
async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize(W === 1707 ? { width: 1707, height: 897 } : { width: 1280, height: 800 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
  await expect(page.locator(".main h1").first()).toBeVisible();
  await expect(page.locator(".loading")).toHaveCount(0);
}
const go = (page: Page, term: number, path: string) => page.evaluate((h) => { location.hash = h; }, `#/${S.wsA}/class/${term}/${path}`);
const term = async (): Promise<J> => await S.c("classTerm", { term_id: S.term });
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const save = (d: Locator, name = "저장") => d.getByRole("button", { name, exact: true }).click();
const said = (page: Page) => page.locator("body");
const clash = (page: Page) => dlg(page, "다른 분이 먼저 바꿨습니다");
/** 저장하는 중에 창을 닫는다: Esc → '닫아도 저장은 끝까지 됩니다' → [닫기] */
const shut = async (page: Page) => {
  await page.keyboard.press("Escape");
  const a = dlg(page, "닫을까요?");
  await expect(a).toContainText("닫아도 저장은 끝까지 됩니다");
  await a.locator(".df").getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
};
/** 고친 것이 있는 창을 [취소]로 닫는다: 물으면 버린다 */
const drop = async (page: Page, d: Locator) => {
  await d.getByRole("button", { name: "취소", exact: true }).click();
  const b = page.getByRole("button", { name: "버리고 닫기", exact: true });
  await expect.poll(async () => await b.count() > 0 || await d.count() === 0).toBe(true);
  if (await b.count()) await b.click();
  await expect(d).toHaveCount(0);
};
/** 삭제를 누르고 물음에 그렇다고 답한다 */
const yes = async (page: Page, d: Locator, title: string) => { await d.getByRole("button", { name: "삭제", exact: true }).click(); await dlg(page, title).locator(".df .btn").last().click(); };
const rows = (page: Page) => page.locator(".main table.tt tbody tr");

for (const w of [1707, 1280] as const) test.describe(`너비 ${w}`, () => {
  test.beforeEach(() => { W = w; });

  // ── ① 저장하는 중에 창을 닫고 다음 일을 함 ──
  const month = plus(7).slice(0, 7);
  const chip = (page: Page, title: string) => page.locator(".main").getByRole("button", { name: new RegExp(`일정 ${title} 고치기$`) });
  const addEvent = async (page: Page, title: string) => {
    await page.getByRole("button", { name: "+ 일정 추가" }).click();
    const d = dlg(page, "일정 추가");
    await d.getByLabel("일정 날짜").fill(plus(7)); await d.getByLabel("일정 제목").fill(title); await save(d);
  };
  const seedEvent = (title: string, more: J = {}) => S.c("eventSave", { term_id: S.term, on_date: plus(7), title, note: "", important: false, ...more });
  const events = async () => ((await term()).events as J[]);

  test("달력 1: 일정을 저장하는 중에 창을 닫고 다른 일정을 넣으면, 늦게 온 앞 답이 뒤에 넣은 일정을 화면에서 지우지 않음", async ({ page }) => {
    await open(page, `calendar/${month}`);
    const h = await hold(page, "eventSave");
    await addEvent(page, "첫 일정"); await h.ready; await shut(page);
    await addEvent(page, "둘째 일정"); await expect(chip(page, "둘째 일정")).toBeVisible();
    await h.late();
    await expect(chip(page, "첫 일정")).toBeVisible();
    await expect(chip(page, "둘째 일정"), "뒤에 넣은 것이 남아 있음").toBeVisible({ timeout: 3_000 });
    expect((await events()).map((e) => e.title).sort()).toEqual(["둘째 일정", "첫 일정"]);
  });
  test("달력 2: 일정을 삭제하는 중에 창을 닫고 다른 일정을 넣어도 둘 다 맞게 보임", async ({ page }) => {
    await seedEvent("지울 일정");
    await open(page, `calendar/${month}`);
    const h = await hold(page, "eventSave");
    await chip(page, "지울 일정").click(); await yes(page, dlg(page, "일정 고치기"), "일정 삭제");
    await h.ready; await shut(page);
    await addEvent(page, "새 일정"); await expect(chip(page, "새 일정")).toBeVisible();
    await h.late();
    await expect(chip(page, "지울 일정")).toHaveCount(0);
    await expect(chip(page, "새 일정")).toBeVisible({ timeout: 3_000 });
    expect((await events()).map((e) => e.title)).toEqual(["새 일정"]);
  });
  test("달력 3: 학기를 바꿨다가 돌아와 다른 달을 고른 뒤 앞 답이 늦게 와도, 보던 학기의 고른 달이 그대로", async ({ page }) => {
    const later = plus(45);
    await seedEvent("가까운 일정"); await seedEvent("먼 일정", { on_date: later });
    await S.c("eventSave", { term_id: S.t2, on_date: plus(70), title: "다음학기 일정", note: "", important: false });
    await open(page, `calendar/${month}`);
    const h = await hold(page, "classTerm");
    await go(page, S.t2, "calendar"); await h.ready;
    await go(page, S.term, `calendar/${month}`);
    await expect(chip(page, "가까운 일정")).toBeVisible();
    await page.getByLabel("달", { exact: true }).selectOption(later.slice(0, 7));
    await expect(chip(page, "먼 일정")).toBeVisible();
    await h.late();
    await expect(page).toHaveURL(new RegExp(`/${S.term}/calendar/${later.slice(0, 7)}`));
    await expect(chip(page, "먼 일정")).toBeVisible();
    await expect(chip(page, "다음학기 일정")).toHaveCount(0);
  });

  const addSlot = async (page: Page, wd: string, a: string, b: string) => {
    await page.getByRole("button", { name: "+ 시간대 추가" }).click();
    const d = dlg(page, "시간대 추가");
    await d.locator("select").first().selectOption({ label: wd });
    await d.locator("input[type=time]").nth(0).fill(a); await d.locator("input[type=time]").nth(1).fill(b); await save(d);
  };
  const editCell = async (page: Page, name: string | RegExp, memo: string) => {
    await page.locator(".main").getByRole("button", { name }).click();
    const d = page.locator("dialog[open]");
    await d.getByLabel("메모").fill(memo); await save(d);
  };
  test("요일별 1: 시간대를 저장하는 중에 창을 닫고 다른 시간대를 넣으면 둘 다 보임", async ({ page }) => {
    await open(page, "summary");
    const h = await hold(page, "slotSave");
    await addSlot(page, "화요일", "18:00", "20:00"); await h.ready; await shut(page);
    await addSlot(page, "목요일", "19:00", "21:00"); await expect(rows(page).filter({ hasText: "목요일 19:00" })).toHaveCount(1);
    await h.late();
    await expect(rows(page).filter({ hasText: "화요일 18:00" })).toHaveCount(1);
    await expect(rows(page).filter({ hasText: "목요일 19:00" }), "뒤에 넣은 것이 남아 있음").toHaveCount(1, { timeout: 3_000 });
    expect((await term()).slots).toHaveLength(4);
  });
  test("요일별 2: 시간대를 삭제하는 중에 창을 닫고 다른 칸의 메모를 고치면, 늦게 온 답이 그 메모를 되돌리지 않음", async ({ page }) => {
    await open(page, "summary");
    const h = await hold(page, "slotDelete");
    await rows(page).filter({ hasText: "14:00" }).getByRole("button", { name: /시간 고치기$/ }).click();
    await yes(page, dlg(page, "시간대 고치기"), "시간대 삭제");
    await h.ready; await shut(page);
    await editCell(page, `토 10:00 ${CLS[0]} 칸 고치기`, "뒤 메모"); await expect(rows(page).filter({ hasText: "뒤 메모" })).toHaveCount(1);
    await h.late();
    await expect(rows(page).filter({ hasText: "14:00" })).toHaveCount(0);
    await expect(rows(page).filter({ hasText: "뒤 메모" }), "고친 메모가 남아 있음").toHaveCount(1, { timeout: 3_000 });
  });

  const ses = (page: Page, n: number) => page.locator("tr[data-ses]").filter({ hasText: plus(n) });
  const addSes = async (page: Page, on: string, holiday = false) => {
    await page.getByRole("button", { name: holiday ? "+ 휴강 추가" : "+ 회차 추가" }).click();
    const d = dlg(page, holiday ? "휴강 추가" : "회차 추가");
    await d.locator("input[type=date]").fill(on);
    if (!holiday) { await d.locator("input[type=time]").nth(0).fill("10:00"); await d.locator("input[type=time]").nth(1).fill("12:00"); await d.getByPlaceholder("예: 3주차").fill("4주차"); }
    await save(d);
  };
  test("날짜별 1: 회차를 저장하는 중에 창을 닫고 휴강을 넣으면 둘 다 보임", async ({ page }) => {
    await open(page, "detail");
    const h = await hold(page, "sessionSave");
    await addSes(page, plus(28)); await h.ready; await shut(page);
    await addSes(page, plus(35), true); await expect(ses(page, 35)).toHaveCount(1);
    await h.late();
    await expect(ses(page, 28)).toHaveCount(1);
    await expect(ses(page, 35), "뒤에 넣은 휴강이 남아 있음").toHaveCount(1, { timeout: 3_000 });
    expect((await term()).sessions).toHaveLength(5);
  });
  test("날짜별 2: 날짜·시간을 저장하는 중에 창을 닫고 다른 회차의 칸을 고치면, 늦게 온 답이 그 칸을 되돌리지 않음", async ({ page }) => {
    await open(page, "detail");
    const h = await hold(page, "sessionSave");
    await ses(page, 14).getByRole("button", { name: /날짜·시간 고치기$/ }).click();
    const d = dlg(page, "회차 고치기");
    await d.getByLabel("메모", { exact: true }).fill("줄 메모"); await save(d); await h.ready; await shut(page);
    await ses(page, 21).getByRole("button", { name: new RegExp(`${CLS[0]} 칸 고치기$`) }).click();
    const e = page.locator("dialog[open]");
    await e.getByLabel("메모").fill("칸 메모"); await save(e); await expect(ses(page, 21)).toContainText("칸 메모");
    await h.late();
    await expect(ses(page, 21)).toContainText("칸 메모", { timeout: 3_000 });
    expect(((await term()).sessions as J[]).find((x) => x.on_date === plus(14))!.note).toBe("줄 메모");
  });
  test("날짜별 3: 칸을 저장하는 중에 창을 닫고 다른 회차를 삭제하면, 삭제한 줄이 되살아나지 않고 칸도 고친 값으로 보임", async ({ page }) => {
    await open(page, "detail");
    const h = await hold(page, "sessionCellSave");
    await ses(page, 14).getByRole("button", { name: new RegExp(`${CLS[0]} 칸 고치기$`) }).click();
    const d = page.locator("dialog[open]");
    await d.getByLabel("메모").fill("칸 메모"); await save(d); await h.ready; await shut(page);
    await ses(page, 21).getByRole("button", { name: /날짜·시간 고치기$/ }).click();
    await yes(page, dlg(page, "회차 고치기"), "회차 삭제"); await expect(ses(page, 21)).toHaveCount(0);
    await h.late();
    await expect(ses(page, 14)).toContainText("칸 메모");
    await expect(ses(page, 21)).toHaveCount(0);
  });
  test("날짜별 4: 회차를 삭제하는 중에 창을 닫고 회차를 넣으면 둘 다 맞게 보임", async ({ page }) => {
    await open(page, "detail");
    const h = await hold(page, "sessionDelete");
    await ses(page, 21).getByRole("button", { name: /날짜·시간 고치기$/ }).click();
    await yes(page, dlg(page, "회차 고치기"), "회차 삭제"); await h.ready; await shut(page);
    await addSes(page, plus(28)); await expect(ses(page, 28)).toHaveCount(1);
    await h.late();
    await expect(ses(page, 21)).toHaveCount(0);
    await expect(ses(page, 28), "뒤에 넣은 회차가 남아 있음").toHaveCount(1, { timeout: 3_000 });
  });
  const review = (page: Page) => page.getByRole("button", { name: "모의고사 1회 해설 날 바꾸기" });
  test("해설 날 1: 저장하는 중에 창을 닫고 다음 일을 해도, 답이 오면 바꾼 해설 날로 보임", async ({ page }) => {
    await mocks();
    await open(page, "detail");
    await expect(ses(page, 7).getByRole("button", { name: "모의고사 1회 해설 날 바꾸기" })).toBeVisible();
    const h = await hold(page, "termMockSave");
    await review(page).first().click();
    const d = dlg(page, "모의고사 1회 해설 날");
    await d.getByLabel("해설 날").fill(plus(21)); await save(d); await h.ready; await shut(page);
    await addSes(page, plus(28)); await expect(ses(page, 28)).toHaveCount(1);
    await h.late();
    await expect(ses(page, 21).getByRole("button", { name: "모의고사 1회 해설 날 바꾸기" })).toBeVisible();
    await expect(ses(page, 7).getByRole("button", { name: "모의고사 1회 해설 날 바꾸기" })).toHaveCount(0);
  });
  test("선생님별: 선생님을 고른 뒤 학기를 바꿨다 돌아와 앞 답이 늦게 와도, 고른 선생님의 수업만 보임", async ({ page }) => {
    await open(page, `byteacher/${S.t[0]}`);
    const h = await hold(page, "classTerm"), title = page.locator(".main .ch h3").first();
    await go(page, S.t2, "byteacher"); await h.ready;
    await go(page, S.term, `byteacher/${S.t[0]}`);
    await page.getByLabel("선생님", { exact: true }).selectOption({ label: STAFF[1] });
    await expect(title).toHaveText(`${STAFF[1]} 수업`);
    await h.late();
    await expect(title).toHaveText(`${STAFF[1]} 수업`);
    await expect(page.locator(".main table.t tbody tr")).toHaveCount(3);
    await expect(page.locator(".main table.t tbody")).not.toContainText(CLS[0]);
  });

  // ── ② 화면을 연 사이 다른 분이 고침 ──
  test("달력 4: 다른 분이 제목을 고친 일정의 메모만 고치면, 말없이 덮지 않고 알림", async ({ page }) => {
    await seedEvent("처음 제목");
    await open(page, `calendar/${month}`);
    const e = (await events())[0], d = dlg(page, "일정 고치기");
    await chip(page, "처음 제목").click();
    await seedEvent("다른 분 제목", { id: e.id, ver: e.ver });
    await d.getByLabel("일정 메모").fill("내 메모"); await save(d);
    await expect(d.getByTestId("tt-clash")).toContainText("다른 분 제목");
    await save(d); await expect(d).toHaveCount(0);
    expect((await events())[0]).toMatchObject({ title: "다른 분 제목", note: "내 메모" });
  });
  test("달력 5: 다른 분이 고친 일정을 내가 옛 제목으로 보며 삭제하면, 삭제하지 않고 알림", async ({ page }) => {
    await seedEvent("처음 제목");
    await open(page, `calendar/${month}`);
    const e = (await events())[0];
    await seedEvent("다른 분이 바꾼 일정", { id: e.id, ver: e.ver });
    await chip(page, "처음 제목").click();
    await yes(page, dlg(page, "일정 고치기"), "일정 삭제");
    await expect(chip(page, "다른 분이 바꾼 일정"), "바뀐 일정이 화면에 보임").toBeVisible();
    expect((await events()).map((x) => x.title), "말없이 삭제하지 않음").toEqual(["다른 분이 바꾼 일정"]);
    await prPhoto(page, 0, `일정삭제_다른분고침_${w}`, w);
    await chip(page, "다른 분이 바꾼 일정").click(); await yes(page, dlg(page, "일정 고치기"), "일정 삭제");
    await expect(chip(page, "다른 분이 바꾼 일정")).toHaveCount(0);
    expect(await events()).toEqual([]);
  });
  const slotOf = async (h: string) => ((await term()).slots as J[]).find((x) => String(x.start_t).startsWith(h))!;
  test("요일별 3: 다른 분이 시각을 바꾼 시간대를 내가 고치거나 삭제하면, 말없이 덮거나 삭제하지 않고 알림", async ({ page }) => {
    await open(page, "summary");
    const d = dlg(page, "시간대 고치기"), s = await slotOf("14"), at = { term_id: S.term, id: s.id, weekday: 6 };
    await rows(page).filter({ hasText: "14:00" }).getByRole("button", { name: /시간 고치기$/ }).click();
    await S.c("slotSave", { ...at, ver: s.ver, start_t: "15:00", end_t: "16:00" });
    await d.locator("input[type=time]").nth(1).fill("17:00"); await save(d);
    const more = page.getByRole("button", { name: "그래도 바꾸기" });
    await expect.poll(async () => await more.count() > 0 || await d.getByTestId("tt-clash").count() > 0).toBe(true);
    if (await more.count()) await more.click();
    await expect(d.getByTestId("tt-clash")).toContainText("15:00");
    expect(await slotOf("15")).toMatchObject({ end_t: "16:00" });
    await drop(page, d);
    await rows(page).filter({ hasText: "15:00" }).getByRole("button", { name: /시간 고치기$/ }).click();
    const s2 = await slotOf("15");
    await S.c("slotSave", { ...at, ver: s2.ver, start_t: "15:30", end_t: "16:30" });
    await yes(page, d, "시간대 삭제");
    await expect(rows(page).filter({ hasText: "15:30" })).toHaveCount(1);
    expect(await slotOf("15")).toMatchObject({ start_t: "15:30" });
  });
  test("해설 날 2: 다른 분이 먼저 바꾼 해설 날을 내가 바꾸면 알리고, 다시 열면 지금 값으로 고칠 수 있음", async ({ page }) => {
    const aid = await mocks();
    await open(page, "detail");
    await expect(review(page).first()).toBeVisible();
    const day = ((await S.c("termMockDays", { term_id: S.term })).days as J[])[0];
    await S.c("termMockSave", { term_id: S.term, id: day.id, ver: day.ver, assessment_id: aid, review_on: plus(14) });
    await review(page).first().click();
    const d = dlg(page, "모의고사 1회 해설 날"), now = async () => ((await S.c("termMockDays", { term_id: S.term })).days as J[])[0].review_on;
    await d.getByLabel("해설 날").fill(plus(21)); await save(d);
    await expect(d.getByRole("alert")).toBeVisible();
    expect(await now(), "말없이 덮지 않음").toBe(plus(14));
    await drop(page, d);
    await review(page).first().click();
    await expect(d.getByLabel("해설 날"), "지금 값으로 열림").toHaveValue(plus(14));
    await d.getByLabel("해설 날").fill(plus(21)); await save(d); await expect(d).toHaveCount(0);
    expect(await now()).toBe(plus(21));
  });
  const course = async () => ((await S.c("classMeta")).courses as J[]).find((x) => x.id === S.course)!;
  const klass = async (i: number) => ((await S.c("classMeta")).classes as J[]).find((x) => x.id === S.k[i])!;
  const edit = (page: Page, name: string) => page.locator(".main").getByRole("button", { name: `${name} 고치기`, exact: true }).click();
  test("설정 1: 다른 분이 먼저 바꾼 과정 이름 · 반 이름을 내가 바꾸면 말없이 덮지 않고 물음", async ({ page }) => {
    await open(page, "setup");
    const cell = (kind: string, id: number, value: string, from: string) => S.c("setupCell", { kind, id, field: "name", value, from });
    await cell("course", S.course, "다른 분 과정", "가상 걷기과정"); await cell("class", S.k[0], "다른반", CLS[0]);
    await edit(page, "가상 걷기과정");
    await dlg(page, "과정 고치기").getByLabel("이름").first().fill("내 과정"); await save(dlg(page, "과정 고치기"));
    await expect(clash(page)).toContainText("다른 분 과정"); await clash(page).locator(".df .btn.pri").click();
    expect((await course()).name).toBe("다른 분 과정");
    await edit(page, CLS[0]);
    await dlg(page, "반 고치기").getByLabel("이름").first().fill("내반"); await save(dlg(page, "반 고치기"));
    await expect(clash(page)).toContainText("다른반"); await clash(page).locator(".df .btn.pri").click();
    expect((await klass(0)).name).toBe("다른반");
    await expect(page.getByRole("table", { name: "반 목록" })).toContainText("다른반");
  });
  test("설정 2: 비어 있는 것을 보고 반을 삭제하려는 사이 다른 분이 학생을 넣었으면, 삭제하지 않고 알림", async ({ page }) => {
    await S.c("classSetup", { kind: "class", course_id: S.course, name: "빈반" });
    const id = ((await S.c("classMeta")).classes as J[]).find((x) => x.name === "빈반")!.id;
    await open(page, "setup");
    await edit(page, "빈반");
    await S.c("rosterSave", { course_id: S.course, term_id: S.term, student_id: S[KIDS[0]], field: "class_id", value: id });
    await dlg(page, "반 고치기").getByRole("button", { name: "삭제", exact: true }).click();
    await expect(said(page)).toContainText("수강 중인 학생 1명이 있습니다");
    expect(((await S.c("classMeta")).classes as J[]).find((x) => x.id === id)).toMatchObject({ active: true });
  });
  test("설정 3: 저장하는 중에 창을 닫고 다른 반의 이름을 고치면, 늦게 온 답이 옛 이름으로 되돌리지 않음", async ({ page }) => {
    await open(page, "setup");
    const h = await hold(page, "classSetup"), list = page.getByRole("table", { name: "반 목록" });
    await page.getByRole("button", { name: "+ 반 추가" }).click();
    await dlg(page, "반 추가").getByLabel("이름").first().fill("새반"); await save(dlg(page, "반 추가")); await h.ready; await shut(page);
    await edit(page, CLS[1]);
    await dlg(page, "반 고치기").getByLabel("이름").first().fill("고친반"); await save(dlg(page, "반 고치기")); await expect(dlg(page, "반 고치기")).toHaveCount(0);
    await expect(list).toContainText("고친반");
    await h.late();
    await expect(list).toContainText("새반");
    await expect(list, "고친 이름이 남아 있음").toContainText("고친반", { timeout: 3_000 });
  });
  test("기준: 다른 분이 먼저 바꾼 평가 기준을 내가 바꾸면 물음. 바뀐 기준을 불러오면 그 값으로 보임", async ({ page }) => {
    await open(page, "rules");
    const card = page.locator(".main .card").filter({ has: page.getByText("경보 기준", { exact: true }) }), box = card.locator("input").first(), was = await box.inputValue();
    const r = (await S.c("rulesGet", { course_id: S.course })).rules as J, key = Object.keys(r.alert).find((k) => String(r.alert[k]) === was)!;
    await S.c("rulesSave", { course_id: S.course, ...r, alert: { ...r.alert, [key]: Number(was) + 1 }, from: r });
    await box.fill(String(Number(was) + 2)); await page.locator(".main .btn.pri").filter({ hasText: /^\s*저장\s*$/ }).click();
    const ask = dlg(page, "평가·경보 기준 바꾸기"); await expect.poll(async () => await ask.count() > 0 || await clash(page).count() > 0).toBe(true);
    if (await ask.count()) await ask.locator(".df .btn.pri").click();
    await expect(clash(page)).toBeVisible();
    await clash(page).getByRole("button", { name: "바뀐 기준 불러오기" }).click();
    await expect(box).toHaveValue(String(Number(was) + 1));
    expect(((await S.c("rulesGet", { course_id: S.course })).rules as J).alert[key]).toBe(Number(was) + 1);
  });

  test("기준 되돌리기: 답이 오기 전에 다음 학기로 옮기면, 앞 학기가 아니라 다음 학기가 쓰는 기준이 열림", async ({ page }) => {
    const r = (await S.c("rulesGet", { course_id: S.course })).rules as J;
    await S.c("rulesSave", { course_id: S.course, term_id: S.term, ...r, alert: { ...r.alert, days: 9 }, from: r });
    await open(page, "rules");
    const at = page.getByLabel("기준을 쓸 곳", { exact: true });
    await expect(at).toHaveValue(String(S.term));
    const h = await hold(page, "rulesTermClear");
    await page.getByRole("button", { name: "과정 공통으로 되돌리기" }).click();
    await dlg(page, "과정 공통 기준으로 되돌리기").locator(".df .btn").last().click(); await h.ready;
    await go(page, S.t2, "rules"); await expect(page).toHaveURL(new RegExp(`/${S.t2}/rules`));
    await h.late();
    await expect(at).toBeEnabled();
    await expect(at, "앞 학기의 기준이 열려 있지 않음").toHaveValue("0");
  });

  // ── ③ 거른 채로 함 ──
  test("담임 거름: 한 선생님만 보는 채 차례로 나누면 전체를 나눈다고 적혀 있고, 끝난 뒤 그 선생님의 학생이 맞게 보임", async ({ page }) => {
    await mocks(2);
    await S.c("rosterSave", { course_id: S.course, term_id: S.term, student_id: S[KIDS[0]], field: "homeroom_staff_id", value: S.t[0] });
    await open(page, "roster/homeroom");
    await page.getByLabel("담임 고르기", { exact: true }).selectOption(S.t[0]);
    await page.getByRole("button", { name: "담임 차례로 나눠 주기" }).click();
    const d = dlg(page, "담임 차례로 나눠 주기");
    await expect(d.getByTestId("hr-all")).toContainText("수강 중인 학생 전체를 나눕니다");
    await d.getByRole("button", { name: "미리 보기" }).click();
    await expect(d.getByRole("table", { name: "나눠 주기 미리 보기" }).locator("tbody tr")).toHaveCount(3);
    await d.getByRole("button", { name: "적용", exact: true }).click();
    const over = dlg(page, "담임 덮어쓰기"); await expect.poll(async () => await over.count() > 0 || await d.count() === 0).toBe(true);
    if (await over.count()) await over.locator(".df .btn").last().click();
    await expect(d).toHaveCount(0);
    const ros = (await S.c("rosterList", { course_id: S.course, term_id: S.term })).rows as J[], mine = ros.filter((x) => x.homeroom_staff_id === S.t[0]).map((x) => x.name as string);
    expect(ros.filter((x) => x.homeroom_staff_id)).toHaveLength(3);
    const list = page.getByRole("table", { name: "담임 학생 목록" }).locator("tbody tr");
    await expect(list).toHaveCount(mine.length);
    for (const n of mine) await expect(list.filter({ hasText: n })).toHaveCount(1);
    await expect(page.getByLabel("담임 고르기", { exact: true }).locator("option:checked")).toContainText(`${STAFF[0]} · 학생 ${mine.length}명`);
  });
  test("특이사항 거름: '긴급'과 한 반만 보는 채 쓴 글이 표에 없으면 무엇만 보고 있는지 알리고, 보이면 덧붙이지 않음", async ({ page }) => {
    await S.c("incidentSave", { course_id: S.course, on_date: today, kind: "기타", level: "urgent", class_id: S.k[0], student_id: "", body: "급한 일" });
    await open(page, "incidents");
    await page.getByLabel("중요도", { exact: true }).selectOption({ label: "긴급만" });
    await page.getByLabel("반", { exact: true }).selectOption({ label: CLS[0] });
    const d = dlg(page, "특이사항 쓰기"), toast = (t: string) => page.locator("#toasts .toast > span").filter({ hasText: t }).last();
    const write = async (body: string, level: string, cls: string) => {
      await page.getByRole("button", { name: "+ 특이사항 쓰기" }).click();
      await d.locator("select").nth(1).selectOption({ label: level }); await d.locator("select").nth(2).selectOption({ label: cls });
      await d.getByLabel("내용").fill(body); await save(d, "특이사항 쓰기"); await expect(d).toHaveCount(0);
    };
    await write("둘째 급한 일", "긴급", CLS[0]);
    await expect(page.locator(".main tbody")).toContainText("둘째 급한 일");
    await expect(toast("특이사항을 올렸습니다.")).toHaveText("특이사항을 올렸습니다.");
    await write("보통 일", "일반", CLS[1]);
    await expect(toast("표에 없습니다")).toHaveText(`특이사항을 올렸습니다. 지금은 긴급 · ${CLS[0]}만 보고 있어 표에 없습니다.`);
    await prPhoto(page, 0, `특이사항_긴급만_새글_${w}`, w);
    await expect(page.locator(".main tbody")).not.toContainText("보통 일");
  });
  test("요청 거름: '끝남'만 보는 채 새 요청을 쓰면, 무엇만 보고 있는지 알리고 몇 건 중 몇 건만 보이는지 표 위에 적힘", async ({ page }) => {
    await S.c("requestSave", { course_id: S.course, on_date: today, kind: "기타", title: "끝난 요청", body: "" });
    const q = ((await S.c("notesList", { course_id: S.course })).requests as J[])[0];
    await S.c("requestAnswer", { id: q.id, ver: q.ver, status: "done", reply: "", client_key: crypto.randomUUID() });
    await open(page, "requests");
    await page.getByLabel("상태", { exact: true }).selectOption({ label: "끝남" });
    await page.getByRole("button", { name: "+ 요청 쓰기" }).click();
    const d = dlg(page, "요청·건의 쓰기");
    await d.getByLabel("제목").fill("새 요청"); await save(d, "요청 쓰기"); await expect(d).toHaveCount(0);
    await expect(page.getByTestId("notes-shown")).toContainText("모두 2건 중 고른 조건에 맞는 1건만 보입니다");
    await expect(said(page)).toContainText("등록했습니다. 지금은 끝남만 보고 있어 표에 없습니다.");
    await prPhoto(page, 0, `요청_끝남만_새요청_${w}`, w);
    await page.getByLabel("상태", { exact: true }).selectOption({ label: "모든 상태" });
    await expect(page.getByRole("link", { name: "새 요청" })).toBeVisible();
  });
});
/** 가상 모의고사: 1회는 지난 수업 전(해설 = 첫 수업). 돌려줌 = 1회의 시험 번호 */
async function mocks(n = 1): Promise<number> {
  let first = 0;
  for (let i = 0; i < n; i++) {
    const x = await seedTermMock(S.c, { term_id: S.term, school_year: 2097, round: i + 1, date: plus(-20 + i * 10), mathMax: 40, sciMax: 30, rows: KIDS.map((k, j) => ({ student_id: S[k], m: 30 - j * 4, s: 20 - j * 3 })) });
    first ||= x.aid;
  }
  return first;
}
