// 실전특강(설정 · 반 옮기기 창 · 진도): 답이 오기 전에 반 · 과목 · 학기 · 학생을 바꿔 이어 해도, 값이 고른 그 자리에만 들어감. 서버에 든 값으로 본다.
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
  for (const label of WEEKS) await c("weekSave", { term_id: S.t2, category: "수학", label });
  await c("classSetup", { kind: "course", name: "가상 둘째과정" });
  const other = ((await c("classMeta")).courses as J[]).find((x) => x.name === "가상 둘째과정")!.id;
  await c("classSetup", { kind: "term", course_id: other, name: "가상 둘째학기", starts_on: plus(-40), ends_on: plus(60) });
  for (const name of ["둘째1반", "둘째2반"]) await c("classSetup", { kind: "class", course_id: other, name });
  S.other = other;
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
const list = (page: Page) => page.getByRole("table", { name: "반 목록" }).locator("tbody tr");
const names = async (page: Page) => (await list(page).locator("td:first-child .kn").allInnerTexts()).map((x) => x.trim());
const cell = (page: Page, week: string, col: string) => page.getByLabel(`${week} ${col}`, { exact: true });
const write = async (box: Locator, v: string) => { await box.fill(v); await box.blur(); };
const sent = (page: Page, action: string, n = 1) => { let k = 0; return page.waitForResponse((r) => (r.request().postData() ?? "").includes(`"action":"${action}"`) && ++k === n); };
/** 저장의 답을 기다리는 채 옮겨 감: 답이 늦으면 뜨는 '화면을 옮길까요?'에서 [그래도 옮기기](보낸 저장은 서버에 이미 들어가 있다) */
const arrive = async (page: Page, url: RegExp) => expect.poll(async () => {
  const go = page.locator("dialog[open]").getByRole("button", { name: /^(그래도|버리고) 옮기기$/ });
  if (await go.count()) await go.first().click();
  await page.waitForTimeout(400);
  return url.test(page.url()) && await page.locator("dialog[open]").count() === 0;
}, { timeout: 40_000 }).toBe(true);
const moveDlg = (page: Page) => page.locator("dialog[open]").filter({ has: page.getByTestId("move-now") });

for (const [i, w] of ([1707, 1280] as const).entries()) {
  test.describe(`너비 ${w}`, () => {
    test.beforeEach(() => { W = w; });
    const api = (rq: APIRequestContext) => (action: string, body: J = {}) => callAs(rq, S.owner, action, body, S.wsA);
    /** 그 학기 진도에서 이 글이 든 칸(과목 · 반 · 주차 이름) */
    const where = async (rq: APIRequestContext, term: number, v: string) => {
      const t = await api(rq)("classTerm", { term_id: term }), m = await api(rq)("classMeta"), nm = (k: string, id: number) => (m[k] as J[]).find((x) => x.id === id)!.name;
      return (t.curriculum as J[]).filter((x) => x.content === v).map((x) => `${nm("subjects", x.subject_id)}/${nm("classes", x.class_id)}/${(t.weeks as J[]).find((y) => y.id === x.week_id)!.label}`);
    };
    const who = async (rq: APIRequestContext, name: string) => ((await api(rq)("rosterList", { course_id: S.course, term_id: S.t1 })).rows as J[]).find((r) => r.name === name)!;

    test("진도 › 과목별: 한 칸의 답이 오기 전에 과목을 바꿔 같은 자리 칸에 쓰면, 두 글이 저마다의 과목에 들어감", async ({ page, request }) => {
      await open(page, at("math"));
      const a = `대수에 쓴 글 ${w}`, b = `물리에 쓴 글 ${w}`, h = await hold(page, "currSave"), two = sent(page, "currSave", 2), pick = page.getByLabel("보기 과목", { exact: true });
      await write(cell(page, "1주차", "두길1반"), a); await h.ready;
      await pick.selectOption({ label: "물리" });
      await expect(page.getByRole("table", { name: "과학 진도 표" })).toBeVisible();
      await write(cell(page, "1주차", "두길1반"), b);
      await h.late(); await two;
      await expect(cell(page, "1주차", "두길1반")).toHaveValue(b);
      await pick.selectOption({ label: "대수" });
      await expect(cell(page, "1주차", "두길1반")).toHaveValue(a);
      expect(await where(request, S.t1, a)).toEqual(["대수/두길1반/1주차"]);
      expect(await where(request, S.t1, b)).toEqual(["물리/두길1반/1주차"]);
    });

    test("진도 › 반별: 한 칸의 답이 오기 전에 반을 바꿔 같은 자리 칸에 쓰면, 두 글이 저마다의 반에 들어감", async ({ page, request }) => {
      await open(page, at("math"));
      await page.getByRole("combobox", { name: "보기", exact: true }).selectOption({ label: "반별 보기" });
      const a = `1반에 쓴 글 ${w}`, b = `2반에 쓴 글 ${w}`, pick = page.getByLabel("보기 반", { exact: true });
      await pick.selectOption({ label: "두길1반" });
      const h = await hold(page, "currSave"), two = sent(page, "currSave", 2);
      await write(cell(page, "2주차", "대수"), a); await h.ready;
      await pick.selectOption({ label: "두길2반" });
      await write(cell(page, "2주차", "대수"), b);
      await h.late(); await two;
      await expect(cell(page, "2주차", "대수")).toHaveValue(b);
      await pick.selectOption({ label: "두길1반" });
      await expect(cell(page, "2주차", "대수")).toHaveValue(a);
      expect(await where(request, S.t1, a)).toEqual(["대수/두길1반/2주차"]);
      expect(await where(request, S.t1, b)).toEqual(["대수/두길2반/2주차"]);
    });

    test("진도: 한 칸의 답이 오기 전에 학기를 옮겨 같은 자리 칸에 쓰면, 두 글이 저마다의 학기에 들어가고 돌아와도 보임", async ({ page, request }) => {
      await open(page, at("math"));
      const a = `앞학기에 쓴 글 ${w}`, b = `뒤학기에 쓴 글 ${w}`, h = await hold(page, "currSave"), two = sent(page, "currSave", 2), term = page.getByLabel("학기", { exact: true });
      await write(cell(page, "1주차", "두길2반"), a); await h.ready;
      await term.selectOption({ label: "가상 뒤학기" });
      await arrive(page, new RegExp(`/class/${S.t2}/math`));
      await write(cell(page, "1주차", "두길2반"), b);
      await h.late(); await two;
      await expect(cell(page, "1주차", "두길2반")).toHaveValue(b);
      await term.selectOption({ label: "가상 앞학기" });
      await expect(cell(page, "1주차", "두길2반")).toHaveValue(a);
      expect(await where(request, S.t1, a)).toEqual(["대수/두길2반/1주차"]);
      expect(await where(request, S.t1, b)).toEqual([]);
      expect(await where(request, S.t2, b)).toEqual(["대수/두길2반/1주차"]);
      expect(await where(request, S.t2, a)).toEqual([]);
    });

    test("진도 › 주차 추가 · 이름 바꾸기: 과학을 보며 넣은 주차는 과학에만, 칸의 답이 오기 전에 이름을 바꿔도 쓴 글이 그 주차에 남음", async ({ page, request }) => {
      await open(page, at("science"));
      const label = `추가주 ${w}`, v = `이름 바꾸기 앞의 글 ${w}`;
      await page.getByRole("button", { name: "+ 주차 추가" }).click();
      let d = dlg(page, "주차 추가"); await d.locator("input").fill(label); await save(d); await expect(d).toHaveCount(0);
      const weeks = async () => ((await api(request)("classTerm", { term_id: S.t1 })).weeks as J[]).filter((x) => x.label.startsWith(label)).map((x) => `${x.category}/${x.label}`);
      expect(await weeks()).toEqual([`과학/${label}`]);
      const h = await hold(page, "currSave");
      await write(cell(page, label, "두길1반"), v); await h.ready;
      await page.locator("table.plan").getByRole("button", { name: new RegExp(label) }).click();
      d = dlg(page, "주차 이름 바꾸기"); await d.locator("input").fill(`${label} 새이름`); await save(d); await expect(d).toHaveCount(0);
      await h.late();
      await expect(cell(page, `${label} 새이름`, "두길1반")).toHaveValue(v);
      expect(await where(request, S.t1, v)).toEqual([`물리/두길1반/${label} 새이름`]);
      expect(await weeks()).toEqual([`과학/${label} 새이름`]);
    });

    test("설정: 학기를 바꾸고 답이 오기 전에 반 담임을 고치면 새로 고른 학기에만 적힘", async ({ page, request }) => {
      await open(page, at("setup"));
      const h = await hold(page, "classTerm"), t = i ? "가상뒤쌤" : "가상두길쌤", name = i ? "두길2반" : "두길1반";
      await page.goto(`/#/${S.wsA}/${at("setup", S.t2)}`);
      await page.waitForTimeout(600);
      const btn = page.getByRole("button", { name: `${name} 고치기`, exact: true });
      if (!await btn.count()) await h.late(); // 답이 올 때까지 화면을 안 보이면 그것으로 됨
      await btn.click();
      const d = dlg(page, "반 고치기");
      await expect(d.getByTestId("set-home-term")).toContainText("가상 뒤학기");
      await d.getByLabel("반 담임", { exact: true }).selectOption({ label: t }); await save(d); await expect(d).toHaveCount(0);
      await h.late();
      const m = await api(request)("classMeta"), cls = (m.classes as J[]).find((x) => x.name === name)!.id, staff = (m.staff as J[]).find((x) => x.name === t)!.id;
      expect((m.homerooms as J[]).filter((x) => x.class_id === cls).map((x) => [x.term_id, x.staff_id])).toEqual([[S.t2, staff]]);
    });

    test("설정: 반 순서의 답이 오기 전에 과정을 바꿔 그 과정의 반을 고치면, 저마다의 과정에만 들어감", async ({ page, request }) => {
      await open(page, at("setup"));
      const was = await names(page), h = await hold(page, "classOrder"), to = `둘째고침${w}`;
      await page.getByRole("button", { name: `${was[1]} 위로`, exact: true }).click(); await h.ready;
      await page.goto(`/#/${S.wsA}/${at("setup", S.t3)}`);
      await arrive(page, new RegExp(`/class/${S.t3}/setup`));
      await expect(list(page)).toHaveCount(2);
      const mine = (await names(page))[0];
      await page.getByRole("button", { name: `${mine} 고치기`, exact: true }).click();
      const d = dlg(page, "반 고치기"); await d.locator("input[type=text]").first().fill(to); await save(d); await expect(d).toHaveCount(0);
      await h.late();
      await expect.poll(() => names(page)).toContain(to);
      expect((await names(page)).length).toBe(2);
      await go(page, at("setup"));
      await expect.poll(() => names(page)).toEqual([was[1], was[0]]);
      const ks = (await api(request)("classMeta")).classes as J[];
      expect(ks.filter((k) => k.name === to).map((k) => k.course_id)).toEqual([S.other]);
      expect(ks.filter((k) => k.course_id === S.course).sort((a, b) => a.sort - b.sort).map((k) => k.name)).toEqual([was[1], was[0]]);
    });

    test("설정: 과정을 바꾼 바로 뒤(쓰임 수가 오기 전) 반을 추가하면 새 과정에만 들어감", async ({ page, request }) => {
      await open(page, at("setup"));
      const h = await hold(page, "classUsage"), name = `더한반${w}`;
      await page.goto(`/#/${S.wsA}/${at("setup", S.t3)}`); await h.ready;
      await page.getByRole("button", { name: "+ 반 추가" }).click();
      const d = dlg(page, "반 추가"); await d.locator("input[type=text]").first().fill(name); await save(d); await expect(d).toHaveCount(0);
      await h.late();
      await expect.poll(() => names(page)).toContain(name);
      const k = ((await api(request)("classMeta")).classes as J[]).filter((x) => x.name === name);
      expect(k.map((x) => x.course_id)).toEqual([S.other]);
      await api(request)("classSetup", { kind: "class", course_id: S.other, id: k[0].id, remove: true });
    });

    test("반 옮기기 창: 한 학생 창의 답이 오기 전에 닫고 다른 학생 창을 열면, 그 학생 것만 보이고 그 학생만 옮겨짐", async ({ page, request }) => {
      const [a, b] = i ? [KIDS[1], KIDS[0]] : [KIDS[0], KIDS[1]];
      await open(page, at("roster"));
      const a0 = (await who(request, a)).class_id, b0 = (await who(request, b)).class_id, h = await hold(page, "classHistory");
      await page.getByRole("button", { name: `반 옮기기·쉬기: ${a}` }).click(); await h.ready;
      await page.locator("dialog[open]").getByRole("button", { name: "닫기", exact: true }).last().click();
      await expect(page.locator("dialog[open]")).toHaveCount(0);
      await page.getByRole("button", { name: `반 옮기기·쉬기: ${b}` }).click();
      const d = moveDlg(page);
      await expect(d.getByTestId("move-dlg")).toContainText(b);
      await h.late();
      await expect(d.getByTestId("move-dlg")).toContainText(b);
      await expect(d.getByTestId("move-dlg")).not.toContainText(a);
      const to = b0 === S.k1 ? "두길2반" : "두길1반";
      await d.getByLabel("옮길 반").selectOption({ label: to }); await d.getByLabel("기타", { exact: true }).check();
      await d.getByRole("button", { name: "옮기기", exact: true }).click(); await expect(d).toHaveCount(0);
      expect((await who(request, b)).class_id).toBe(to === "두길1반" ? S.k1 : S.k2);
      expect((await who(request, a)).class_id, "창을 닫은 학생은 그대로").toBe(a0);
    });

    test("반 옮기기 창: 검색으로 거른 채 휴회를 넣고 명단을 다시 받는 사이 다른 학생에게 휴회를 넣어도, 저마다의 학생에게만 들어감", async ({ page, request }) => {
      const kids = i ? [KIDS[2]] : [KIDS[0], KIDS[1]];
      await open(page, at("roster"));
      await page.getByLabel("명단에서 검색").fill("가상두길");
      const before = await Promise.all(KIDS.map(async (n) => (await who(request, n)).status)), h = await hold(page, "rosterList");
      for (const n of kids) {
        await page.getByRole("button", { name: `반 옮기기·쉬기: ${n}` }).click();
        const d = moveDlg(page);
        await d.getByRole("tab", { name: "휴회 · 복귀" }).click();
        await d.getByRole("button", { name: "휴회 넣기", exact: true }).click();
        await expect(d.getByTestId("move-now-status")).toContainText("휴회 중");
        await d.getByRole("button", { name: "닫기", exact: true }).last().click(); await expect(d).toHaveCount(0);
        if (n === kids[0]) await h.ready;
      }
      await h.late();
      await expect(page.locator(".main tbody tr")).toHaveCount(KIDS.length);
      const after = await Promise.all(KIDS.map(async (n) => (await who(request, n)).status));
      expect(after).toEqual(KIDS.map((n, k) => (kids.includes(n) ? "paused" : before[k])));
      for (const n of kids) await expect(page.locator(".main tbody tr", { hasText: n })).toContainText("휴회");
    });

    test("반 칸에서 반을 골라 창이 뜬 뒤 그만두면, 칸은 앞 반으로 돌아가고 아무것도 저장되지 않음", async ({ page, request }) => {
      await open(page, at("roster"));
      const n = KIDS[i], was = (await who(request, n)).class_id, box = page.getByLabel(`${n} 반`, { exact: true }), label = was === S.k1 ? "두길1반" : "두길2반";
      await box.selectOption({ label: was === S.k1 ? "두길2반" : "두길1반" });
      const d = moveDlg(page); await expect(d.getByTestId("move-dlg")).toContainText(n);
      await d.getByRole("button", { name: "닫기", exact: true }).last().click();
      const ask = page.getByRole("dialog", { name: "닫을까요?" }); await page.waitForTimeout(300); if (await ask.count()) await ask.getByRole("button").last().click();
      await expect(page.locator("dialog[open]")).toHaveCount(0);
      await expect(box.locator("option:checked")).toHaveText(label);
      expect((await who(request, n)).class_id).toBe(was);
    });
  });
}
