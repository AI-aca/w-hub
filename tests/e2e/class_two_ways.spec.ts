// 실전특강을 두 길로 걷기(먼저 고친 것): '미배정'만 보며 반을 정해도 줄이 그대로 남음 · 명단을 다시 받는 사이 저장한 칸이 빈칸으로 돌아가지 않음 ·
//   특이사항의 [확인] · 새 글이 늦게 온 앞 목록에 되돌아가지 않음 · 과정을 눌렀다 돌아와도 '불러오는 중'에 멈추지 않음. 두 너비(1707 · 1280)로 걷는다. 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, type Locator, type Page, test } from "@playwright/test";
import { call as callAs, type J, OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { hold } from "./late_kit";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, KIDS = ["가상두길가", "가상두길나", "가상두길다", "가상두길라"], LOOSE = ["가상반없음가", "가상반없음나", "가상반없음다"], NOTES = ["가상 첫째 일", "가상 둘째 일"];
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  const wsA = (me.workspaces as J[])[0].id as string, cA = (me.centers as J[]).find((c) => c.workspace_id === wsA)!.id;
  Object.assign(S, { owner, wsA });
  sql(`update core.workspace_areas set ready = true where workspace_id = '${wsA}'`);
  const c = (action: string, body: J = {}) => callAs(request as APIRequestContext, owner, action, body, wsA);
  await c("staffSave", { name: "가상두길쌤" });
  await c("classSetup", { kind: "course", name: "가상 두길과정" });
  const course = S.course = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id: course, name: "가상 앞학기", starts_on: plus(-40), ends_on: plus(60) });
  await c("classSetup", { kind: "term", course_id: course, name: "가상 뒤학기", starts_on: plus(61), ends_on: plus(120) });
  await c("classSetup", { kind: "course", name: "가상 둘째과정" });
  const other = ((await c("classMeta")).courses as J[]).find((x) => x.name === "가상 둘째과정")!.id;
  await c("classSetup", { kind: "term", course_id: other, name: "가상 둘째학기", starts_on: plus(-40), ends_on: plus(60) });
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) await c("classSetup", { kind: "subject", course_id: course, name, category });
  for (const name of ["두길1반", "두길2반"]) await c("classSetup", { kind: "class", course_id: course, name });
  const m = await c("classMeta"), id = (k: string, n: string) => (m[k] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { t1: id("terms", "가상 앞학기"), t2: id("terms", "가상 뒤학기"), k1: id("classes", "두길1반"), k2: id("classes", "두길2반") });
  const cells = [S.k1, S.k2].map((class_id) => ({ class_id, subject_id: id("subjects", "대수"), staff_id: id("staff", "가상두길쌤") }));
  for (const weekday of [6, 0]) await c("slotSave", { term_id: S.t1, weekday, start_t: "10:00", end_t: "12:00", cells });
  await c("sessionSave", { term_id: S.t1, on_date: plus(7), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells });
  const kid = async (name: string) => S[name] = (await c("studentSave", { name, center_id: cA, school_name: "가상중" })).id as string;
  for (const [i, name] of [...KIDS, ...LOOSE].entries()) {
    await c("rosterAdd", { course_id: course, student_ids: [await kid(name)] });
    if (i < KIDS.length) await c("rosterSave", { course_id: course, student_id: S[name], field: "class_id", value: i < 2 ? S.k1 : S.k2 });
  }
  for (const body of NOTES) await c("incidentSave", { course_id: course, on_date: today, kind: "기타", level: "normal", class_id: "", student_id: "", body });
});

let W: 1707 | 1280 = 1707;
async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize(W === 1707 ? { width: 1707, height: 897 } : { width: 1280, height: 800 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await go(page, path);
  await expect(page.locator(".loading")).toHaveCount(0);
}
/** 새로 불러오지 않고 주소만 옮김(메뉴 · 학기 단추를 누른 것과 같음) */
const go = async (page: Page, path: string) => { await page.goto(`/#/${S.wsA}/${path}`); await expect(page.locator(".main h1").first()).toBeVisible(); };
const at = (p: string, t = S.t1) => `class/${t}/${p}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const save = (d: Locator, name = "저장") => d.getByRole("button", { name, exact: true }).click();

const inc = (page: Page, body: string) => page.locator(".main tbody tr").filter({ hasText: body });
/** 특이사항을 보다가 홈에 다녀옴 — 돌아오면 뒤에서 목록을 새로 받는데 그 답을 붙듦 */
async function backToNotes(page: Page) {
  await open(page, at("incidents"));
  await expect(inc(page, NOTES[0])).toBeVisible();
  await go(page, "home");
  const h = await hold(page, "notesList");
  await go(page, at("incidents"));
  await expect(inc(page, NOTES[0])).toBeVisible();
  await h.ready;
  return h;
}

for (const [i, w] of ([1707, 1280] as const).entries()) {
  test(`학생·반편성 ${w}: '미배정'만 보며 반을 정하면 그 줄이 조건을 바꿀 때까지 남고, 다음 학생이 같은 자리로 올라오지 않음`, async ({ page }) => {
    W = w;
    await open(page, at("roster"));
    const cls = page.getByLabel("반", { exact: true }), rows = page.locator(".main tbody tr"), me = LOOSE[i], box = page.getByLabel(`${me} 반`, { exact: true });
    await cls.selectOption({ label: "미배정" });
    await expect(rows.first()).toContainText(me);
    const n = await rows.count(), put = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"action":"rosterSave"'));
    await box.selectOption({ label: "두길1반" });
    await put; await page.waitForTimeout(400);
    await prPhoto(page, 0, `반편성_미배정에서_반정함_${W}`, W);
    await expect(rows.first(), "방금 반을 정한 학생이 그 자리에 그대로").toContainText(me);
    await expect(rows).toHaveCount(n);
    await expect(box.locator("option:checked")).toHaveText("두길1반");
    await expect(page.getByTestId("ro-stay")).toContainText("1명");
    await cls.selectOption({ label: "전체" }); await cls.selectOption({ label: "미배정" }); // 조건을 바꾸면 그때 빠짐
    await expect(rows).toHaveCount(n - 1);
    await expect(rows.filter({ hasText: me })).toHaveCount(0);
    await expect(page.getByTestId("ro-stay")).toHaveCount(0);
  });

  test(`학생·반편성 ${w}: 그만둠 뒤 명단을 다시 받는 사이 고친 다른 학생의 칸이, 늦게 온 앞 명단에 되돌아가지 않음`, async ({ page }) => {
    W = w;
    await open(page, at("roster"));
    const h = await hold(page, "rosterList");
    await page.locator(".main").getByRole("button", { name: `${KIDS[2 + i]} 그만둠`, exact: true }).click();
    const d = dlg(page, "그만둠");
    await save(d, "그만둠"); await expect(d).toHaveCount(0);
    await h.ready;
    const box = page.getByLabel(`${KIDS[i]} 지난 반`), put = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"field":"prev_class"'));
    await box.fill("가상별반"); await box.press("Tab"); await put;
    await page.waitForTimeout(300);
    await expect(box).toHaveValue("가상별반");
    await h.late();
    await prPhoto(page, 0, `늦은5_명단_칸_${W}`, W);
    await expect(box).toHaveValue("가상별반", { timeout: 3_000 });
  });

  test(`특이사항 ${w}: 돌아와 새로 받는 사이 [확인]하면, 늦게 온 앞 목록이 '확인 전'으로 되돌리지 않음`, async ({ page }) => {
    W = w;
    const h = await backToNotes(page);
    await inc(page, NOTES[i]).getByRole("button", { name: /확인$/ }).click();
    await expect(inc(page, NOTES[i])).toContainText("확인함");
    await h.late();
    await prPhoto(page, 0, `늦은1_특이사항_확인_${W}`, W);
    await expect(inc(page, NOTES[i])).toContainText("확인함", { timeout: 3_000 });
  });

  test(`특이사항 ${w}: 돌아와 새로 받는 사이 쓴 새 글이, 늦게 온 앞 목록에 지워지지 않음`, async ({ page }) => {
    W = w;
    const h = await backToNotes(page);
    await page.getByRole("button", { name: "+ 특이사항 쓰기" }).click();
    const d = dlg(page, "특이사항 쓰기");
    await d.locator("textarea").fill(`가상 방금 쓴 일 ${w}`); await save(d, "특이사항 쓰기");
    await expect(inc(page, `가상 방금 쓴 일 ${w}`)).toBeVisible();
    await h.late();
    await prPhoto(page, 0, `늦은2_특이사항_새글_${W}`, W);
    await expect(inc(page, `가상 방금 쓴 일 ${w}`)).toBeVisible({ timeout: 3_000 });
  });

  test(`특이사항 ${w}: 다른 과정을 눌렀다가 답이 오기 전에 보던 과정으로 돌아오면, 목록이 다시 보임('불러오는 중'에 멈추지 않음)`, async ({ page }) => {
    W = w;
    await open(page, at("incidents"));
    await expect(inc(page, NOTES[i])).toBeVisible();
    const h = await hold(page, "notesList"), course = page.getByLabel("과정", { exact: true });
    await course.selectOption({ label: "가상 둘째과정" });
    await h.ready;
    await course.selectOption({ label: "가상 두길과정" });
    await expect(page).toHaveURL(new RegExp(`/class/(${S.t1}|${S.t2})/incidents`));
    await page.waitForTimeout(500);
    await h.late();
    await prPhoto(page, 0, `늦은9_과정_돌아옴_${W}`, W);
    await expect(inc(page, NOTES[i])).toBeVisible({ timeout: 5_000 });
  });
}
