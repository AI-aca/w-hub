// 실전특강을 두 길로 걷기(설정 · 반 옮기기 창 · 진도): 답이 오기 전에 다음 일을 해도 늦게 온 앞 답이 지금 화면을 되돌리지 않음 · 거른 채 옮겨도 그 줄이 남음.
//   두 너비(1707 · 1280). 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, type Locator, type Page, test } from "@playwright/test";
import { call as callAs, type J, OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { hold } from "./late_kit";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, KIDS = ["가상두길가", "가상두길나", "가상두길다"], WEEKS = ["1주차", "2주차"];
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
  for (const name of ["가상두길쌤", "가상뒤쌤"]) await c("staffSave", { name });
  await c("classSetup", { kind: "course", name: "가상 두길과정" });
  const course = S.course = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id: course, name: "가상 앞학기", starts_on: plus(-40), ends_on: plus(60) });
  await c("classSetup", { kind: "term", course_id: course, name: "가상 뒤학기", starts_on: plus(61), ends_on: plus(120) });
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) await c("classSetup", { kind: "subject", course_id: course, name, category });
  for (const name of ["두길1반", "두길2반"]) await c("classSetup", { kind: "class", course_id: course, name });
  const m = await c("classMeta"), id = (k: string, n: string) => (m[k] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { t1: id("terms", "가상 앞학기"), t2: id("terms", "가상 뒤학기"), k1: id("classes", "두길1반"), k2: id("classes", "두길2반") });
  await c("slotSave", { term_id: S.t2, weekday: 3, start_t: "10:00", end_t: "12:00", cells: [{ class_id: S.k1, subject_id: id("subjects", "대수"), staff_id: id("staff", "가상뒤쌤") }] });
  const cells = [S.k1, S.k2].map((class_id) => ({ class_id, subject_id: id("subjects", "대수"), staff_id: id("staff", "가상두길쌤") }));
  for (const weekday of [6, 0]) await c("slotSave", { term_id: S.t1, weekday, start_t: "10:00", end_t: "12:00", cells });
  for (const h of [13, 16]) await c("slotSave", { term_id: S.t1, weekday: 6, start_t: `${h}:00`, end_t: `${h + 2}:00`, cells }); // 토요일에 셋 — 너비마다 하나씩 옮겨도 토요일이 남아 거름이 풀리지 않음
  await c("sessionSave", { term_id: S.t1, on_date: plus(7), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells });
  const kid = async (name: string) => S[name] = (await c("studentSave", { name, center_id: cA, school_name: "가상중" })).id as string;
  for (const [i, name] of KIDS.entries()) {
    await c("rosterAdd", { course_id: course, student_ids: [await kid(name)] });
    await c("rosterSave", { course_id: course, student_id: S[name], field: "class_id", value: i < 2 ? S.k1 : S.k2 });
  }
  for (const category of ["수학", "과학"]) for (const label of WEEKS) await c("weekSave", { term_id: S.t1, category, label });
  await c("classSetup", { kind: "course", name: "가상 둘째과정" });
  const other = ((await c("classMeta")).courses as J[]).find((x) => x.name === "가상 둘째과정")!.id;
  await c("classSetup", { kind: "term", course_id: other, name: "가상 둘째학기", starts_on: plus(-40), ends_on: plus(60) });
  await c("classSetup", { kind: "class", course_id: other, name: "둘째반" });
  S.t3 = ((await c("classMeta")).terms as J[]).find((x) => x.name === "가상 둘째학기")!.id;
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
const rename = async (page: Page, from: string, to: string) => {
  await page.locator(".main").getByRole("button", { name: `${from} 고치기`, exact: true }).click();
  const d = dlg(page, "반 고치기");
  await d.locator("input[type=text]").first().fill(to); await save(d); await expect(d).toHaveCount(0);
};
const cls = (page: Page) => page.getByRole("table", { name: "반 목록" }).locator("tbody tr");
const moveDlg = (page: Page) => page.locator("dialog[open]").filter({ has: page.getByTestId("move-now") });

for (const [i, w] of ([1707, 1280] as const).entries()) {
  test.describe(`너비 ${w}`, () => {
    test.beforeEach(() => { W = w; });

    test("설정: 반 순서를 바꾼 답이 오기 전에 다른 반의 이름을 고치면, 늦게 온 답이 옛 이름으로 되돌리지 않음", async ({ page }) => {
      await open(page, at("setup"));
      const was = (await cls(page).locator("td:first-child .kn").allInnerTexts()).map((x) => x.trim()), to = `두길고침${i}`;
      const h = await hold(page, "classOrder");
      await page.getByRole("button", { name: `${was[1]} 위로`, exact: true }).click();
      await h.ready;
      await rename(page, was[0], to);
      await expect(cls(page).filter({ hasText: to })).toHaveCount(1);
      await h.late();
      await prPhoto(page, 0, `설정_순서_늦은답_${w}`, w);
      await expect(cls(page).filter({ hasText: to })).toHaveCount(1, { timeout: 3_000 });
      await rename(page, to, was[0]); // 다음 걸음이 같은 이름을 씀
    });

    test("설정: 과정을 바꾸고 나서 늦게 온 앞 과정의 쓰임 수가 새 과정 반에 적히지 않음", async ({ page }) => {
      await open(page, at("summary"));
      const h = await hold(page, "classUsage");
      await go(page, at("setup")); await h.ready;
      await go(page, at("setup", S.t3));
      await expect(cls(page)).toHaveCount(1);
      await h.late();
      await expect(cls(page).filter({ hasText: "둘째반" }).locator("[data-use=학생]")).toHaveText("0");
    });

    test("진도: 되돌린 뒤 표를 다시 받는 사이 쓴 다른 칸의 글이, 늦게 온 앞 표에 지워지지 않음", async ({ page }) => {
      await open(page, at("math"));
      const a = page.getByLabel("1주차 두길1반", { exact: true }), b = page.getByLabel("2주차 두길2반", { exact: true });
      const put = async (box: Locator, v: string) => { const p = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"action":"currSave"')); await box.fill(v); await box.blur(); await p; };
      await put(a, `가상 첫 글 ${w}`);
      const h = await hold(page, "classTerm");
      await page.getByRole("button", { name: "바뀐 내역" }).click();
      const log = page.locator("dialog.drawer"), yes = page.locator("dialog[open]:not(.drawer)");
      await log.getByRole("button", { name: "되돌리기", exact: true }).first().click();
      await yes.getByRole("button", { name: "되돌리기", exact: true }).click();
      await h.ready; // 되돌린 뒤 표를 다시 받는 답을 붙듦
      await log.getByRole("button", { name: /닫기/ }).first().click();
      await expect(log).toHaveCount(0);
      await put(b, `가상 둘째 글 ${w}`);
      await expect(b).toHaveValue(`가상 둘째 글 ${w}`);
      await h.late();
      await prPhoto(page, 0, `진도_되돌린뒤_늦은답_${w}`, w);
      await expect(b).toHaveValue(`가상 둘째 글 ${w}`, { timeout: 3_000 });
      await expect(a).not.toHaveValue(`가상 첫 글 ${w}`);
    });

    test("진도: 다른 학기를 눌렀다가 답이 오기 전에 보던 학기로 돌아오면 표가 다시 보임", async ({ page }) => {
      await open(page, at("math"));
      const a = page.getByLabel("1주차 두길1반", { exact: true });
      await expect(a).toBeVisible();
      const h = await hold(page, "classTerm");
      await page.goto(`/#/${S.wsA}/${at("math", S.t2)}`); await h.ready; // 답을 붙든 동안은 제목 없이 '불러오는 중'
      await go(page, at("math"));
      await page.waitForTimeout(500);
      await h.late();
      await prPhoto(page, 0, `진도_학기_돌아옴_${w}`, w);
      await expect(a).toBeVisible({ timeout: 5_000 });
    });

    test("진도: 칸을 저장하는 사이 과목을 바꿨다 돌아와도 쓴 글이 그대로 보이고 서버에도 들어감", async ({ page, request }) => {
      await open(page, at("science"));
      const a = page.getByLabel("1주차 두길1반", { exact: true }), h = await hold(page, "currSave"), v = `가상 물리 글 ${w}`, pick = page.getByLabel("보기 과목", { exact: true });
      await a.fill(v); await a.blur(); await h.ready;
      await pick.selectOption({ label: "대수" });
      await expect(page.getByRole("table", { name: "수학 진도 표" })).toBeVisible();
      await h.late();
      await expect(a).not.toHaveValue(v);
      await pick.selectOption({ label: "물리" });
      await expect(page.getByRole("table", { name: "과학 진도 표" })).toBeVisible();
      await expect(a).toHaveValue(v);
      const t = await callAs(request, S.owner, "classTerm", { term_id: S.t1 }, S.wsA);
      expect((t.curriculum as J[]).filter((x) => x.content === v)).toHaveLength(1);
    });

    test("반 옮기기 창: 한 반만 보는 채 옮기면 그 줄이 남고, 명단을 다시 받는 사이 고친 다른 학생의 칸이 되돌아가지 않음", async ({ page }) => {
      await open(page, at("roster"));
      const from = i ? "두길2반" : "두길1반", to = i ? "두길1반" : "두길2반", who = i ? KIDS[2] : KIDS[0], other = i ? "" : KIDS[1];
      await page.getByLabel("반", { exact: true }).selectOption({ label: from });
      const rows = page.locator(".main tbody tr"), n = await rows.count(), h = await hold(page, "rosterList");
      await page.getByRole("button", { name: `반 옮기기·쉬기: ${who}` }).click();
      const d = moveDlg(page);
      await d.getByLabel("옮길 반").selectOption({ label: to });
      await d.getByLabel("기타", { exact: true }).check();
      await d.getByRole("button", { name: "옮기기", exact: true }).click();
      await expect(d).toHaveCount(0);
      await h.ready;
      if (other) {
        const box = page.getByLabel(`${other} 지난 반`), put = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"field":"prev_class"'));
        await box.fill("가상별반"); await box.press("Tab"); await put;
      }
      await h.late();
      await expect(page.getByLabel(`${who} 반`, { exact: true }).locator("option:checked")).toHaveText(to);
      await prPhoto(page, 0, `반옮기기_한반만_${w}`, w);
      await expect(rows).toHaveCount(n);
      if (other) await expect(page.getByLabel(`${other} 지난 반`)).toHaveValue("가상별반");
    });
  });
}
