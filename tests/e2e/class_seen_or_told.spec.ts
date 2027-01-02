// 실전특강을 두 길로 걷기(뒤에 고친 것): 거른 채로 넣거나 고친 것이 지금 표에 없으면 무엇만 보고 있어서인지 알림에 적힘(시간표 · 달력 · 모의고사 일정 · 학생 넣기) ·
//   담임 탭에서 학기나 시험을 바꾸고 답이 오기 전에는 앞 자료로 나눠 줄 수 없음 · 학생 넣기 창의 늦게 온 첫 찾기가 내가 찾은 것을 덮지 않음. 두 너비(1707 · 1280). 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, type Locator, type Page, test } from "@playwright/test";
import { call as callAs, type J, OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { hold } from "./late_kit";
import { prPhoto } from "./pr_photo";
import { seedTermMock } from "./term_mock_seed";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, KIDS = ["가상두길가", "가상두길나", "가상두길다"], NEW = ["가상새하나", "가상새둘"], FIND = "가상찾을이";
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
  for (const name of [...NEW, FIND]) await kid(name);
  for (const [round, date] of [[1, plus(-30)], [2, plus(-20)], [3, plus(-10)]] as const) {
    await seedTermMock(c, { term_id: S.t1, school_year: 2097, round, date, mathMax: 40, sciMax: 30, rows: KIDS.map((n, j) => ({ student_id: S[n], m: 20 + round * 5 - j * 4, s: 20 - j * 3 })) });
  }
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
/** 알림 글이 이 글 그대로(뒤에 붙는 말까지) */
const told = (page: Page, msg: string) => expect(page.locator("#toasts .toast > span").filter({ hasText: msg }).last()).toHaveText(msg);
const ko = (ym: string) => `${Number(ym.slice(0, 4))}년 ${Number(ym.slice(5, 7))}월`;
const chip = (page: Page, title: string) => page.locator(".main").getByRole("button", { name: new RegExp(`일정 ${title} 고치기$`) });
const event = async (page: Page, on: string, title: string) => {
  await page.getByRole("button", { name: "+ 일정 추가" }).click();
  const d = dlg(page, "일정 추가");
  await d.getByLabel("일정 날짜").fill(on); await d.getByLabel("일정 제목").fill(title);
  await save(d); await expect(d).toHaveCount(0);
};

for (const [i, w] of ([1707, 1280] as const).entries()) {
  test.describe(`너비 ${w}`, () => {
    test.beforeEach(() => { W = w; });

    test("요일별 시간표: 토요일만 보는 채 다른 요일 시간대를 넣으면, 토요일만 보고 있어 위 표에 없다고 알림", async ({ page }) => {
      await open(page, at("summary"));
      await page.getByLabel("요일", { exact: true }).selectOption({ label: "토요일" });
      await page.getByRole("button", { name: "+ 시간대 추가" }).click();
      const d = dlg(page, "시간대 추가");
      await d.locator("select").first().selectOption({ label: ["화요일", "목요일"][i] });
      await d.locator("input[type=time]").nth(0).fill("19:00"); await d.locator("input[type=time]").nth(1).fill("21:00");
      await save(d); await expect(d).toHaveCount(0);
      await told(page, "저장했습니다. 지금은 토요일만 보고 있어 위 표에 없습니다.");
      await prPhoto(page, 0, `시간표_다른요일_추가_${w}`, w);
      await page.getByLabel("요일", { exact: true }).selectOption({ label: "모든 요일" });
      await expect(page.locator(".main table.tt tbody tr").filter({ hasText: `${["화요일", "목요일"][i]} 19:00` })).toHaveCount(1);
    });

    test("요일별 시간표: 토요일만 보는 채 그 시간대를 다른 요일로 고치면 알리고, 토요일 안에서 고치면 덧붙이지 않음", async ({ page }) => {
      await open(page, at("summary"));
      await page.getByLabel("요일", { exact: true }).selectOption({ label: "토요일" });
      const edit = async (fill: (d: Locator) => Promise<unknown>) => {
        await page.locator(".main").getByRole("button", { name: /시간 고치기$/ }).first().click();
        const d = dlg(page, "시간대 고치기"), more = page.getByRole("button", { name: "그래도 바꾸기" }); // 다른 분 칸이 든 줄이면 한 번 물음
        await fill(d); await save(d);
        await expect.poll(async () => await more.count() > 0 || await d.count() === 0).toBe(true);
        if (await more.count()) await more.click();
        await expect(d).toHaveCount(0);
      };
      await edit((d) => d.locator("input[type=time]").nth(1).fill(["12:10", "15:10"][i]));
      await told(page, "저장했습니다.");
      await edit((d) => d.locator("select").first().selectOption({ label: ["수요일", "금요일"][i] }));
      await told(page, "저장했습니다. 지금은 토요일만 보고 있어 위 표에 없습니다.");
      await prPhoto(page, 0, `시간표_요일_고침_${w}`, w);
    });

    test("달력: 다른 달 날짜로 일정을 넣거나 옮기면 어느 달만 보고 있는지 알리고, 알림의 단추로 그 달에 감", async ({ page }) => {
      const here = plus(7).slice(0, 7), there = plus(45).slice(0, 7), title = `가상 다음달 일정 ${w}`;
      await open(page, at(`calendar/${here}`));
      await event(page, plus(7), `가상 이달 일정 ${w}`);
      await told(page, "저장했습니다.");
      await expect(chip(page, `가상 이달 일정 ${w}`)).toBeVisible();
      await event(page, plus(45), title);
      await told(page, `저장했습니다. 지금은 ${ko(here)}만 보고 있어 달력에 없습니다.`);
      await prPhoto(page, 0, `달력_다른달_추가_${w}`, w);
      await page.locator("#toasts").getByRole("button", { name: `${Number(there.slice(5))}월 달력으로` }).click();
      await expect(page).toHaveURL(new RegExp(`calendar/${there}`));
      await chip(page, title).click();
      const d = dlg(page, "일정 고치기");
      await d.getByLabel("일정 날짜").fill(plus(7)); await save(d); await expect(d).toHaveCount(0);
      const now = await page.getByLabel("달", { exact: true }).locator("option:checked").innerText(); // 그 달에 남은 것이 없으면 달력이 다른 달로 옮겨 감
      if (now === ko(here)) await expect(chip(page, title)).toBeVisible(); else await told(page, `저장했습니다. 지금은 ${now}만 보고 있어 달력에 없습니다.`);
    });

    test("모의고사 일정 탭: 일정을 넣으면 달력 탭에서 보인다고 알리고, 알림의 단추로 달력에 감", async ({ page }) => {
      const title = `가상 탭에서 넣은 일정 ${w}`;
      await open(page, at("calendar/mock"));
      await expect(page.getByTestId("ov-mocks")).toBeVisible();
      await event(page, plus(9), title);
      await told(page, "저장했습니다. 달력 탭에서 보입니다.");
      await prPhoto(page, 0, `모의고사일정_일정추가_${w}`, w);
      await page.locator("#toasts").getByRole("button", { name: "달력 탭으로" }).click();
      await expect(chip(page, title)).toBeVisible();
    });

    test("학생·반편성: 거른 채 학생을 넣으면 무엇만 보고 있어 표에 없는지 알림", async ({ page }) => {
      await open(page, at("roster"));
      await page.getByLabel("반", { exact: true }).selectOption({ label: "두길1반" });
      if (i) await page.getByLabel("명단에서 검색").fill("가상두길");
      await page.getByRole("button", { name: "+ 학생 넣기" }).click();
      const d = dlg(page, "학생 넣기");
      await d.getByLabel("학생 검색").fill(NEW[i]); await save(d, "검색");
      await d.locator("label.item", { hasText: NEW[i] }).getByRole("checkbox").check();
      await save(d, "넣기"); await expect(d).toHaveCount(0);
      await told(page, `1명을 넣었습니다. 지금은 ${i ? "두길1반 · '가상두길' 검색 결과" : "두길1반"}만 보고 있어 표에 없습니다.`);
      await prPhoto(page, 0, `반편성_한반만_학생넣기_${w}`, w);
      if (i) await page.getByLabel("명단에서 검색").fill("");
      await page.getByLabel("반", { exact: true }).selectOption({ label: "전체" });
      await expect(page.locator(".main tbody tr").filter({ hasText: NEW[i] })).toHaveCount(1);
    });

    test("담임: 학기를 바꾼 뒤 답이 오기 전에는 앞 학기 자료로 나눠 줄 수 없고, 온 뒤에는 그 학기 시간표의 선생님이 체크됨", async ({ page }) => {
      // 앞학기 시간표에는 가상두길쌤만 · 뒤학기 시간표에는 가상뒤쌤만 있다
      await open(page, at("roster/homeroom"));
      const btn = page.getByRole("button", { name: "담임 차례로 나눠 주기" }), d = dlg(page, "담임 차례로 나눠 주기");
      await expect(btn).toBeEnabled();
      const h = await hold(page, "homeroomList");
      await go(page, at("roster/homeroom", S.t2));
      await h.ready;
      await page.waitForTimeout(500);
      await prPhoto(page, 0, `담임_학기바꿈_기다림_${w}`, w);
      await expect(btn).toHaveCount(0);
      await h.late();
      await btn.click(); await expect(d).toBeVisible();
      await expect(d.getByLabel("가상뒤쌤 맡기")).toBeChecked();
      await expect(d.getByLabel("가상두길쌤 맡기")).not.toBeChecked();
    });

    test("담임: 시험을 바꾸고 답이 오기 전에는 나눠 주기가 잠기고, 온 뒤에는 표가 고른 시험의 점수", async ({ page }) => {
      await open(page, at("roster/homeroom"));
      // 처음 고른 두 시험은 2회 · 3회. 앞 시험을 1회로 바꾼다(두 시험은 서버가 늘 회차 차례로 놓아, 맞바꾸는 것으로는 점수가 달라지지 않는다)
      const top = page.getByRole("table", { name: "담임 학생 목록" }).locator("tbody tr", { hasText: KIDS[0] }), pair = async () => (await top.locator("td").allInnerTexts()).slice(5, 7), was = await pair();
      const h = await hold(page, "homeroomList"), btn = page.getByRole("button", { name: "담임 차례로 나눠 주기" }), sel = page.getByLabel("앞 시험", { exact: true });
      await expect(sel.locator("option:checked")).toContainText("2차");
      await sel.selectOption({ label: (await sel.locator("option", { hasText: "1차" }).innerText()).trim() });
      await h.ready;
      await expect(btn).toBeDisabled();
      await prPhoto(page, 0, `담임_시험바꿈_기다림_${w}`, w);
      await h.late();
      await expect.poll(async () => (await pair())[0], { timeout: 5_000 }).not.toBe(was[0]);
      expect((await pair())[1], "뒤 시험은 그대로").toBe(was[1]);
      await expect(btn).toBeEnabled();
    });

    test("학생 넣기: 창이 처음 찾는 답보다 내가 찾은 답이 먼저 오면, 늦게 온 처음 답이 덮지 않음", async ({ page }) => {
      await open(page, at("roster"));
      const h = await hold(page, "rosterCandidates");
      await page.getByRole("button", { name: "+ 학생 넣기" }).click();
      await h.ready;
      const d = dlg(page, "학생 넣기"), names = d.locator("label.item");
      await d.getByLabel("학생 검색").fill(FIND); await save(d, "검색");
      await expect(names).toHaveText([new RegExp(FIND)]);
      await h.late();
      await prPhoto(page, 0, `학생넣기_늦은첫찾기_${w}`, w);
      await expect(names).toHaveText([new RegExp(FIND)], { timeout: 3_000 });
    });
  });
}
