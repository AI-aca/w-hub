// 실전특강 셋째 길 걷기: 화면을 열어 둔 사이 다른 창(다른 분)이 줄을 넣거나 빼거나 고친 뒤, 이어 치거나 누르면
//   값이 옆 줄에 들어가지 않고 · 다른 분의 값을 말없이 덮지 않고 · 알림이 뜨는지. 진도 표 · 날짜별 회차 · 학생·반편성 · [담임] 탭 · 특이사항·요청.
//   '다른 창'은 서버에 바로 보낸 저장으로 만든다. 두 너비(1707 · 1280). 자료는 모두 가상. 서버에 든 값까지 본다.
import { type APIRequestContext, expect as baseExpect, type Locator, type Page, test } from "@playwright/test";
import { call as callAs, type J, OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { hold } from "./late_kit";
import { prPhoto } from "./pr_photo";
import { seedTermMock } from "./term_mock_seed";

const expect = baseExpect.configure({ timeout: 10_000 });
test.describe.configure({ mode: "default", timeout: 90_000 });
const S: J = {}, KIDS = ["가상창가", "가상창나", "가상창다", "가상창라"], STAFF = ["가상창쌤갑", "가상창쌤을"], CLS = ["창1반", "창2반"];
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
  await c("classSetup", { kind: "course", name: "가상 창과정" });
  S.course = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id: S.course, name: "가상 창학기", starts_on: plus(-40), ends_on: plus(60) });
  await c("classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const name of CLS) await c("classSetup", { kind: "class", course_id: S.course, name });
  const m = await c("classMeta"), id = (k: string, n: string) => (m[k] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { term: m.terms[0].id, sub: m.subjects[0].id, k: CLS.map((n) => id("classes", n)), t: STAFF.map((n) => id("staff", n)) });
  S.cells = (S.k as number[]).map((class_id) => ({ class_id, subject_id: S.sub, staff_id: S.t[0] }));
  await c("slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: S.cells });
  for (const n of [1, 2, 3]) await c("weekSave", { term_id: S.term, category: "수학", label: `${n}주차` });
  for (const n of [1, 2, 3]) await c("sessionSave", { term_id: S.term, on_date: plus(n * 7), start_t: "10:00", end_t: "12:00", week_label: `${n}주차`, cells: S.cells });
  for (const [i, name] of KIDS.entries()) await kid(name, S.k[i % 2]);
});
async function kid(name: string, cls: number | null): Promise<void> {
  S[name] = (await S.c("studentSave", { name, center_id: S.cA, school_name: "가상중" })).id;
  await S.c("rosterAdd", { course_id: S.course, student_ids: [S[name]] });
  if (cls) await S.c("rosterSave", { course_id: S.course, student_id: S[name], field: "class_id", value: cls });
}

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
const term = async (): Promise<J> => await S.c("classTerm", { term_id: S.term });
const ros = async (name: string): Promise<J> => ((await S.c("rosterList", { course_id: S.course, term_id: S.term })).rows as J[]).find((r) => r.name === name)!;
/** 그 학기 진도: '주차/반' → 글 */
const plan = async (): Promise<Record<string, string>> => {
  const t = await term(), w = new Map((t.weeks as J[]).map((x) => [x.id, x.label]));
  return Object.fromEntries((t.curriculum as J[]).filter((x) => x.content).map((x) => [`${w.get(x.week_id)}/${CLS[(S.k as number[]).indexOf(x.class_id)]}`, x.content]));
};
const weekId = async (label: string) => ((await term()).weeks as J[]).find((x) => x.label === label)!.id;
const ses = async (n: number) => ((await term()).sessions as J[]).find((x) => x.week_label === `${n}주차`);
const dlg = (page: Page, name: string | RegExp) => page.getByRole("dialog", typeof name === "string" ? { name, exact: true } : { name });
const save = (d: Locator, name = "저장") => d.getByRole("button", { name, exact: true }).click();
const clash = (page: Page) => dlg(page, "다른 분이 먼저 바꿨습니다");
const keep = (page: Page) => clash(page).locator(".df .btn.pri").click();
const said = (page: Page) => page.locator("body");
const write = async (box: Locator, v: string) => { await box.fill(v); await box.blur(); };

for (const w of [1707, 1280] as const) test.describe(`너비 ${w}`, () => {
  test.beforeEach(() => { W = w; });

  // ── 진도 표 ──
  test("진도 1: 다른 창이 앞 주차를 삭제한 뒤 그 칸에 쓰고 다음 주차를 이어 치면, 이어 친 글은 다음 주차에만 들어가고 앞 글이 저장 안 된 것을 알림", async ({ page }) => {
    await open(page, "math");
    await S.c("weekSave", { term_id: S.term, category: "수학", id: await weekId("1주차"), remove: true });
    const h = await hold(page, "currSave"), two = page.getByLabel(`2주차 ${CLS[0]}`, { exact: true });
    await write(page.getByLabel(`1주차 ${CLS[0]}`, { exact: true }), "첫 주 글");
    await h.ready;
    await two.click(); await two.pressSequentially("둘째 ");
    await h.late();
    await page.keyboard.type("주 글");
    await page.keyboard.press("Tab");
    await expect.poll(plan).toEqual({ [`2주차/${CLS[0]}`]: "둘째 주 글" });
    await expect(said(page)).toContainText("없는 주차입니다");
  });
  test("진도 2: 다른 창이 같은 칸에 먼저 쓴 글을 말없이 덮지 않고 묻는다", async ({ page }) => {
    await open(page, "math");
    await S.c("currSave", { week_id: await weekId("2주차"), subject_id: S.sub, class_id: S.k[0], field: "content", value: "다른 창의 글", from: "" });
    await write(page.getByLabel(`2주차 ${CLS[0]}`, { exact: true }), "내 글");
    await expect(clash(page)).toContainText("다른 창의 글");
    expect((await plan())[`2주차/${CLS[0]}`]).toBe("다른 창의 글");
    await keep(page);
    await expect(page.getByLabel(`2주차 ${CLS[0]}`, { exact: true })).toHaveValue("다른 창의 글");
  });
  test("진도 3: 다른 창이 글을 쓴 주차를 내가 삭제하려 하면, 못 본 글이 있다고 알리고 말없이 지우지 않는다", async ({ page }) => {
    await open(page, "math");
    await S.c("currSave", { week_id: await weekId("3주차"), subject_id: S.sub, class_id: S.k[1], field: "content", value: "지우면 안 되는 글", from: "" });
    await page.getByRole("button", { name: "3주차 이름 바꾸기 · 삭제" }).click();
    await dlg(page, "주차 이름 바꾸기").getByRole("button", { name: "삭제", exact: true }).click();
    const a = dlg(page, "주차 삭제");
    await expect(a).toContainText("3주차 줄과 그 주 진도를 모두 삭제할까요?");
    await a.locator(".df .btn").last().click();
    await expect(said(page)).toContainText("그사이 다른 분이 이 주차의 이름이나 진도를 고쳐 삭제하지 않았습니다");
    expect((await plan())[`3주차/${CLS[1]}`], "못 본 글이 그대로").toBe("지우면 안 되는 글");
    await expect(page.getByLabel(`3주차 ${CLS[1]}`, { exact: true }), "그 글이 표에 보임").toHaveValue("지우면 안 되는 글");
    await prPhoto(page, 0, `주차삭제_다른분글_${w}`, w);
    // 보고 나서 다시 누르면 칸 수를 대며 묻고, 그때는 삭제된다
    await dlg(page, "주차 이름 바꾸기").getByRole("button", { name: "삭제", exact: true }).click();
    await expect(a).toContainText("3주차 줄과 그 주 진도 1칸을 모두 삭제할까요?");
    await a.locator(".df .btn").last().click();
    await expect.poll(async () => ((await term()).weeks as J[]).map((x) => x.label)).toEqual(["1주차", "2주차"]);
  });
  test("진도 4: 다른 창이 이름을 바꾼 주차의 이름을 내가 바꾸면, 말없이 덮지 않고 알린다", async ({ page }) => {
    await open(page, "math");
    await S.c("weekSave", { term_id: S.term, category: "수학", id: await weekId("2주차"), label: "다른이름", from: "2주차" });
    await page.getByRole("button", { name: "2주차 이름 바꾸기 · 삭제" }).click();
    const d = dlg(page, "주차 이름 바꾸기");
    await d.getByLabel("주차 이름").fill("내이름"); await save(d);
    await expect(said(page)).toContainText("그사이 주차 이름이 바뀌어");
    expect(((await term()).weeks as J[]).map((x) => x.label)).toEqual(["1주차", "다른이름", "3주차"]);
  });

  test("진도 5: 글을 치는 사이 학기를 새로 받아 그 칸에 다른 창의 글이 실려 와도, 처음 본 글을 견주어 덮지 않고 묻는다", async ({ page }) => {
    const put = async (value: string, from: string) => S.c("currSave", { week_id: await weekId("2주차"), subject_id: S.sub, class_id: S.k[0], field: "content", value, from });
    await put("처음 글", "");
    await open(page, "math");
    const box = page.getByLabel(`2주차 ${CLS[0]}`, { exact: true }), one = page.getByLabel(`1주차 ${CLS[0]}`, { exact: true });
    await write(one, "되돌릴 글"); // 되돌리면 학기를 새로 받는다
    await expect.poll(async () => (await plan())[`1주차/${CLS[0]}`]).toBe("되돌릴 글");
    await put("다른 창의 글", "처음 글");
    const h = await hold(page, "classTerm"), log = page.locator("dialog.drawer");
    await page.getByRole("button", { name: "바뀐 내역" }).click();
    await log.locator("tbody tr").filter({ hasText: "되돌릴 글" }).getByRole("button", { name: "되돌리기", exact: true }).click();
    await page.locator("dialog[open]:not(.drawer)").getByRole("button", { name: "되돌리기", exact: true }).click();
    await h.ready;
    await log.getByRole("button", { name: /닫기/ }).first().click(); await expect(log).toHaveCount(0);
    await expect(box).toHaveValue("처음 글");
    await box.click(); await page.keyboard.press("Control+End"); await box.pressSequentially(" 내");
    await h.late();
    await expect(one, "새로 받음").toHaveValue("");
    await page.keyboard.type(" 글"); await box.blur();
    await expect(clash(page)).toContainText("다른 창의 글");
    expect((await plan())[`2주차/${CLS[0]}`], "덮지 않음").toBe("다른 창의 글");
    await keep(page);
    await expect(box).toHaveValue("다른 창의 글");
  });

  // ── 시간표 날짜별 회차 ──
  test("회차 1: 다른 창이 앞에 회차를 넣은 뒤 둘째 회차의 칸을 고치면, 둘째 회차에만 들어간다", async ({ page }) => {
    await open(page, "detail");
    await S.c("sessionSave", { term_id: S.term, on_date: plus(3), start_t: "10:00", end_t: "12:00", week_label: "앞주차", cells: S.cells });
    await page.locator("tr[data-ses]").filter({ hasText: plus(14) }).getByRole("button", { name: new RegExp(`${CLS[0]} 칸 고치기$`) }).click();
    const d = page.locator("dialog[open]");
    await d.getByLabel("메모").fill("내 메모"); await save(d); await expect(d).toHaveCount(0);
    const got = ((await term()).sessions as J[]).flatMap((s) => (s.cells as J[]).filter((x) => x.note).map((x) => `${s.on_date} ${x.class_id === S.k[0]} ${x.note}`));
    expect(got).toEqual([`${plus(14)} true 내 메모`]);
  });
  test("회차 2: 창을 연 사이 다른 창이 같은 칸의 선생님을 바꿨으면, 내가 고친 메모만 들어가고 선생님은 되돌아가지 않는다. 같은 것을 고쳤으면 묻는다", async ({ page }) => {
    await open(page, "detail");
    const row = page.locator("tr[data-ses]").filter({ hasText: plus(14) }), btn = row.getByRole("button", { name: new RegExp(`${CLS[0]} 칸 고치기$`) }), d = page.locator("dialog[open]");
    const s2 = (await ses(2))!, other = (field: string, value: unknown, from: unknown) => S.c("sessionCellSave", { term_id: S.term, session_id: s2.id, class_id: S.k[0], field, value, from });
    const cell = async () => ((await ses(2))!.cells as J[]).find((x) => x.class_id === S.k[0])!;
    await btn.click();
    await other("staff_id", S.t[1], S.t[0]);
    await d.getByLabel("메모").fill("내 메모"); await save(d); await expect(d).toHaveCount(0);
    expect(await cell()).toMatchObject({ staff_id: S.t[1], note: "내 메모" });
    await expect(row, "다른 분의 고침이 화면에도 보임").toContainText(STAFF[1]);
    await btn.click();
    await other("note", "다른 창 메모", "내 메모");
    await d.getByLabel("메모").fill("내 둘째 메모"); await save(d);
    await expect(clash(page)).toContainText("다른 창 메모");
    await keep(page);
    expect((await cell()).note).toBe("다른 창 메모");
  });
  test("회차 3: 창을 연 사이 다른 창이 날짜를 옮긴 회차의 메모만 고치면, 날짜를 되돌리지 않고 알린다", async ({ page }) => {
    await open(page, "detail");
    await page.locator("tr[data-ses]").filter({ hasText: plus(14) }).getByRole("button", { name: /날짜·시간 고치기$/ }).click();
    const s2 = (await ses(2))!, d = dlg(page, "회차 고치기");
    await S.c("sessionSave", { term_id: S.term, id: s2.id, ver: s2.ver, on_date: plus(15), start_t: "10:00", end_t: "12:00", week_label: "2주차", note: "", important: false, kind: "class", mock: false });
    await d.getByLabel("메모", { exact: true }).fill("내 메모"); await save(d);
    await expect(d.getByTestId("tt-clash")).toContainText(plus(15));
    await save(d); await expect(d).toHaveCount(0);
    expect(await ses(2)).toMatchObject({ on_date: plus(15), note: "내 메모" });
  });
  test("회차 4: 창을 연 사이 다른 창이 삭제한 회차를 저장하면, 다시 만들지 않고 알린다", async ({ page }) => {
    await open(page, "detail");
    const row = page.locator("tr[data-ses]").filter({ hasText: plus(14) });
    await row.getByRole("button", { name: /날짜·시간 고치기$/ }).click();
    const s2 = (await ses(2))!, d = dlg(page, "회차 고치기");
    await S.c("sessionDelete", { term_id: S.term, id: s2.id, ver: s2.ver });
    await d.getByLabel("메모", { exact: true }).fill("내 메모"); await save(d);
    await expect(said(page)).toContainText("없는 회차입니다");
    expect(await ses(2)).toBeUndefined();
    await expect(row, "삭제된 줄이 표에서 빠짐").toHaveCount(0);
  });

  // ── 학생·반편성 ──
  test("반편성 1: 다른 창이 학생을 앞에 넣은 뒤 이어 쳐도, 친 점수가 그 학생에게만 들어간다(명단을 다시 받는 사이까지)", async ({ page }) => {
    await open(page, "roster");
    await kid("가상가새", S.k[0]); // 이름 차례로 맨 앞
    await page.getByRole("button", { name: `${KIDS[3]} 그만둠` }).click(); // 내 저장이 명단을 다시 받게 한다
    const h = await hold(page, "rosterList"), q = page.locator("dialog[open]");
    await q.locator(".df .btn.pri").click();
    await h.ready;
    const box = page.getByLabel(`${KIDS[1]} 대수`, { exact: true });
    await box.click(); await box.pressSequentially("5");
    await h.late();
    await expect(page.locator("table.roster tbody tr").first()).toContainText("가상가새");
    await page.keyboard.type("5"); await box.blur();
    await expect.poll(async () => (await ros(KIDS[1])).scores.alg).toBe(55);
    for (const n of ["가상가새", KIDS[0], KIDS[2]]) expect((await ros(n)).scores.alg ?? null, n).toBeNull();
  });
  test("반편성 2: 다른 창이 같은 학생의 점수 · 메모 · 담임 · 반을 먼저 고쳤으면 말없이 덮지 않고 묻는다", async ({ page }) => {
    await open(page, "roster");
    const put = (field: string, value: unknown) => S.c("rosterSave", { course_id: S.course, term_id: S.term, student_id: S[KIDS[0]], field, value });
    const box = (f: string) => page.getByLabel(`${KIDS[0]} ${f}`, { exact: true });
    await put("alg", "71"); await write(box("대수"), "82");
    await expect(clash(page)).toContainText("71"); await keep(page); await expect(box("대수")).toHaveValue("71");
    await put("note", "다른 창 메모"); await write(box("메모"), "내 메모");
    await expect(clash(page)).toContainText("다른 창 메모"); await keep(page); await expect(box("메모")).toHaveValue("다른 창 메모");
    await put("homeroom_staff_id", S.t[1]); await box("담임").selectOption({ label: STAFF[0] });
    await expect(clash(page)).toContainText(STAFF[1]); await keep(page);
    expect(await ros(KIDS[0])).toMatchObject({ note: "다른 창 메모", homeroom_staff_id: S.t[1] });
    expect((await ros(KIDS[0])).scores.alg).toBe(71);
  });
  test("반편성 3: 미배정으로 보이던 학생을 다른 창이 먼저 반에 넣었으면, 내가 고른 반으로 말없이 바꾸지 않는다", async ({ page }) => {
    await kid("가상미배정", null);
    await open(page, "roster");
    await S.c("rosterSave", { course_id: S.course, term_id: S.term, student_id: S["가상미배정"], field: "class_id", value: S.k[1] });
    await page.getByLabel("가상미배정 반", { exact: true }).selectOption({ label: CLS[0] });
    await expect(clash(page)).toContainText(CLS[1]);
    expect((await ros("가상미배정")).class_id).toBe(S.k[1]);
    await keep(page);
    await expect(page.getByLabel("가상미배정 반", { exact: true }).locator("option:checked")).toHaveText(CLS[1]);
  });
  test("반편성 4: 다른 창이 그만둠으로 바꾼 학생의 메모를 써도 수강 중으로 되살아나지 않는다", async ({ page }) => {
    await open(page, "roster");
    await S.c("rosterSave", { course_id: S.course, term_id: S.term, student_id: S[KIDS[2]], field: "status", value: "left" });
    await write(page.getByLabel(`${KIDS[2]} 메모`, { exact: true }), "내 메모");
    await expect.poll(async () => (await ros(KIDS[2])).note).toBe("내 메모");
    expect((await ros(KIDS[2])).status).toBe("left");
  });

  test("반편성 5: 메모 · 점수를 치는 사이 명단을 새로 받아 그 칸에 다른 창의 값이 실려 와도, 처음 본 값을 견주어 덮지 않고 묻는다", async ({ page }) => {
    const put = (field: string, value: string) => S.c("rosterSave", { course_id: S.course, term_id: S.term, student_id: S[KIDS[0]], field, value });
    await put("note", "처음 메모"); await put("alg", "60");
    await open(page, "roster");
    for (const [i, [col, f, other, a, b]] of ([["메모", "note", "다른 창 메모", " 내", " 글"], ["대수", "alg", "71", "8", "2"]] as const).entries()) {
      const box = page.getByLabel(`${KIDS[0]} ${col}`, { exact: true });
      await put(f, other);
      const h = await hold(page, "rosterList");
      await page.getByRole("button", { name: `${KIDS[3 - i]} 그만둠` }).click(); // 내 저장이 명단을 다시 받게 한다
      await page.locator("dialog[open] .df .btn.pri").click();
      await h.ready;
      await box.click(); if (f === "alg") await box.fill(""); else await page.keyboard.press("End");
      await box.pressSequentially(a);
      await h.late();
      await expect(page.getByLabel(`${KIDS[3 - i]} 메모`, { exact: true }), "새로 받음(그만둔 학생이 표에서 빠짐)").toHaveCount(0);
      await page.keyboard.type(b); await box.blur();
      await expect(clash(page)).toContainText(other);
      const now = await ros(KIDS[0]);
      expect(String(f === "alg" ? now.scores.alg : now.note), "덮지 않음").toBe(other);
      await keep(page);
      await expect(box).toHaveValue(other);
    }
  });

  // ── [담임] 탭 ──
  test("담임 1: 미리 본 뒤 다른 창이 한 학생의 담임을 정했으면, 적용하지 않고 알린 뒤 지금 값으로 다시 보인다", async ({ page }) => {
    await mocks();
    await open(page, "roster/homeroom");
    await page.getByRole("button", { name: "담임 차례로 나눠 주기" }).click();
    const d = dlg(page, "담임 차례로 나눠 주기");
    await d.getByRole("button", { name: "미리 보기" }).click();
    await expect(d.getByRole("table", { name: "나눠 주기 미리 보기" })).toBeVisible();
    await S.c("rosterSave", { course_id: S.course, term_id: S.term, student_id: S[KIDS[0]], field: "homeroom_staff_id", value: S.t[1] });
    await d.getByRole("button", { name: "적용", exact: true }).click();
    await expect(d.getByTestId("hr-stale")).toBeVisible();
    expect((await ros(KIDS[0])).homeroom_staff_id).toBe(S.t[1]);
    expect((await ros(KIDS[1])).homeroom_staff_id ?? null).toBeNull();
    await expect(d.getByRole("row", { name: new RegExp(KIDS[0]) })).toContainText(STAFF[1]);
  });
  test("담임 2: 다른 창이 넣은 학생도 미리 보기에 이름이 나온다(이름 없이 '-' 로 나뉘지 않음)", async ({ page }) => {
    await mocks();
    await open(page, "roster/homeroom");
    await kid("가상늦게온", S.k[0]);
    await page.getByRole("button", { name: "담임 차례로 나눠 주기" }).click();
    const d = dlg(page, "담임 차례로 나눠 주기"), rows = d.getByRole("table", { name: "나눠 주기 미리 보기" }).locator("tbody tr");
    await d.getByRole("button", { name: "미리 보기" }).click();
    await expect(rows.first()).toBeVisible();
    const names = (await rows.locator("td:nth-child(2)").allInnerTexts()).map((x) => x.trim());
    expect(names.filter((x) => x === "-"), "이름이 안 보이는 줄").toEqual([]);
    expect(names.join(" ")).toContain("가상늦게온");
    await prPhoto(page, 0, `담임나누기_늦게온학생_${w}`, w);
  });

  // ── 특이사항 · 요청 ──
  const inc = (body: string, more: J = {}) => S.c("incidentSave", { course_id: S.course, on_date: today, kind: "기타", level: "normal", class_id: "", student_id: "", body, ...more });
  const list = async (k: "incidents" | "requests", body: string) => ((await S.c("notesList", { course_id: S.course }))[k] as J[]).find((x) => (x.body ?? "").includes(body) || (x.title ?? "").includes(body))!;
  const line = (page: Page, body: string) => page.locator(".main tbody tr").filter({ hasText: body });
  test("특이사항 1: 다른 창이 글을 고치거나 새 글을 넣은 뒤 [확인]하면, 안 읽은 글이 확인되지 않고 옆 글도 확인되지 않는다", async ({ page }) => {
    for (const b of ["첫째 일", "둘째 일"]) await inc(b);
    await open(page, "incidents");
    const a = await list("incidents", "첫째 일");
    await inc("첫째 일을 고침", { id: a.id, ver: a.ver }); await inc("셋째 일");
    await line(page, "첫째 일").getByRole("button", { name: /확인$/ }).click();
    await expect(said(page)).toContainText("그사이 글이 바뀌어 확인하지 않았습니다");
    await expect(line(page, "첫째 일을 고침")).toContainText("확인 전");
    await expect(line(page, "셋째 일")).toBeVisible();
    await line(page, "둘째 일").getByRole("button", { name: /확인$/ }).click();
    await expect(line(page, "둘째 일")).toContainText("확인함");
    expect((await S.c("notesList", { course_id: S.course })).incidents.filter((x: J) => x.checked_at).map((x: J) => x.body)).toEqual(["둘째 일"]);
  });
  test("특이사항 2: 창을 연 사이 다른 창이 중요도를 바꾼 글의 내용만 고치면, 중요도를 되돌리지 않고 알린다", async ({ page }) => {
    await inc("넷째 일");
    await open(page, "incidents");
    await line(page, "넷째 일").getByRole("button", { name: /고치기$/ }).click();
    const a = await list("incidents", "넷째 일"), d = dlg(page, "특이사항 고치기");
    await inc("넷째 일", { id: a.id, ver: a.ver, level: "urgent" });
    await d.getByLabel("내용").fill("넷째 일 내 글"); await save(d);
    await expect(d.getByTestId("tt-clash")).toContainText("긴급");
    await save(d); await expect(d).toHaveCount(0);
    expect(await list("incidents", "넷째 일 내 글")).toMatchObject({ level: "urgent" });
  });
  test("요청: 창을 연 사이 다른 창이 상태를 바꾸고 답글을 달았으면, 답글만 쓴 것은 상태를 되돌리지 않고 상태까지 고른 것은 알린다", async ({ page }) => {
    await S.c("requestSave", { course_id: S.course, on_date: today, kind: "기타", title: "가상 요청", body: "가상 부탁" });
    const ans = async (b: J) => { const q = await list("requests", "가상 요청"); await S.c("requestAnswer", { id: q.id, ver: q.ver, client_key: crypto.randomUUID(), ...b }); };
    await open(page, "requests");
    await page.getByRole("link", { name: "가상 요청" }).click();
    const d = page.locator("dialog[open]");
    await expect(d.getByLabel("답글", { exact: true })).toBeVisible();
    await ans({ status: "review", reply: "다른 창 답" });
    await d.getByLabel("답글", { exact: true }).fill("내 답"); await save(d);
    await expect(d).toContainText("답글 2개");
    expect((await list("requests", "가상 요청")).status).toBe("review");
    await ans({ status: "done", reply: "" });
    await d.getByLabel("상태").selectOption({ label: "답 기다림" }); await save(d);
    await expect(d.getByTestId("req-clash")).toBeVisible();
    expect((await list("requests", "가상 요청")).status).toBe("done");
  });
});
async function mocks(): Promise<void> {
  for (const [round, date] of [[1, plus(-20)], [2, plus(-10)]] as const) await seedTermMock(S.c, { term_id: S.term, school_year: 2097, round, date, mathMax: 40, sciMax: 30, rows: KIDS.map((n, j) => ({ student_id: S[n], m: 30 - j * 4, s: 20 - j * 3 })) });
}
