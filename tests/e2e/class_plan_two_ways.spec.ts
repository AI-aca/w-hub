// 수업 계획서 · 학부모 안내장을 두 길로 걷는다: (가) 반 · 과목으로 거른 채 인쇄 · 발송 기록 · 글쓰기, (나) 저장 · 불러오기 답을 붙잡아 둔 채 학기 · 반 · 과목 · 작업공간을 바꾸고 놓는다.
//   걸음마다 시험 하나. 자료는 모두 지어낸 것.
import { expect as base, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 10_000 }), OWNER = "owner@test.kr", WS = "weiz", S: J = {};
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
const call = (a: string, b: J = {}): Promise<J> => apiCall(S.rq, a, b, S.T, WS);

/** 이 동작의 첫 답을 붙잡아 둔다(서버 일은 이미 끝남). go() 뒤에 화면에 닿는다 */
async function hold(page: Page, action: string, when: (b: J) => boolean = () => true): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (b?.action !== action || h.n || !when(b)) return r.fallback();
    const res = await r.fetch(); h.n++; await gate; return r.fulfill({ response: res }).catch(() => {}); // 화면이 그 요청을 이미 버렸으면 그대로 둔다
  });
  return h;
}
const held = (h: { n: number }) => expect.poll(() => h.n, "답을 붙잡음").toBe(1);
const idle = async (page: Page) => { await expect(page.getByText("저장 중…"), "저장이 끝남").toHaveCount(0); await expect(page.locator(".loading")).toHaveCount(0); };
const hash = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h);
const plan = (t: number) => `/${WS}/class/${t}/syllabus`, letter = (t: number, view: string, cls = 0) => `/${WS}/class/${t}/letter/${view}/${cls}`;
const open = (page: Page, h: string) => openAs(page, OWNER, `/#${h}`, 30_000);
const goal = (page: Page, sub: string) => page.locator(`section[aria-label="${sub} 수업 계획서"]`).getByLabel("목표", { exact: true });
const goalOf = async (t: number, sub: string): Promise<string> => ((await call("syllabusList", { term_id: t })).subjects as J[]).find((s) => s.name === sub)!.goal;
const sent = async (t: number): Promise<J> => Object.fromEntries(((await call("syllabusList", { term_id: t })).sends as J[]).filter((s) => s.sent_on).map((s) => [S.name[s.student_id], String(s.sent_on).slice(0, 10)]));
const sentCell = (page: Page, who: string) => page.getByLabel(`${who} 보낸 날`, { exact: true });

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(150_000);
  resetDb();
  S.rq = await playwright.request.newContext(); S.T = await token(S.rq, OWNER, "원장");
  await call("classSetup", { kind: "course", name: "가상 두길과정" });
  const course_id = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id, name: "1차", starts_on: day(-60), ends_on: day(-6) });
  await call("classSetup", { kind: "term", course_id, name: "2차", starts_on: day(-3), ends_on: day(60) });
  for (const name of ["가상매화", "가상난초"]) await call("classSetup", { kind: "class", course_id, name });
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) await call("classSetup", { kind: "subject", course_id, name, category });
  const m = await call("classMeta"), of = (l: J[], n: string) => l.find((x) => x.name === n)!.id;
  S.t1 = of(m.terms, "1차"); S.t2 = of(m.terms, "2차"); S.c1 = of(m.classes, "가상매화"); S.c2 = of(m.classes, "가상난초"); S.name = {};
  for (const [name, class_id] of [["가상하나", S.c1], ["가상두리", S.c1], ["가상세나", S.c2]] as const) {
    const student_id = (await call("studentSave", { name, school_name: "가상중" })).id;
    S.name[student_id] = name;
    await call("rosterAdd", { course_id, student_ids: [student_id] });
    const r = ((await call("rosterList", { course_id })).rows as J[]).find((x) => x.student_id === student_id)!;
    await call("rosterSave", { course_id, student_id, ver: r.ver, class_id });
  }
  for (const [t, n] of [[S.t1, "1차"], [S.t2, "2차"]]) for (const s of (await call("syllabusList", { term_id: t })).subjects as J[]) await call("syllabusSave", { term_id: t, subject_id: s.id, field: "goal", value: `${n} ${s.name} 목표`, from: "" });
});
test.afterAll(() => S.rq?.dispose());

// ---- (가) 거른 채로 함 ----
test("안내장: 반을 고른 채 [반 전체 인쇄]하면 그 반 학생 것만 나온다", async ({ page }) => {
  await page.addInitScript(() => { const w = window as unknown as { print: () => void; __p: string[] }; w.__p = []; w.print = () => { w.__p.push(...[...document.querySelectorAll<HTMLElement>("#paper-print .paper")].map((x) => x.textContent ?? "")); }; });
  await open(page, letter(S.t2, "letter", S.c1)); await idle(page);
  await page.getByRole("button", { name: "반 전체 인쇄 (2명)" }).click();
  await page.getByRole("button", { name: "그대로 인쇄" }).click();
  const got = () => page.evaluate(() => (window as unknown as { __p: string[] }).__p);
  await expect.poll(async () => (await got()).length).toBe(2);
  const all = (await got()).join("\n");
  expect(all).toContain("가상하나 학생 학부모님께"); expect(all).toContain("가상두리 학생 학부모님께"); expect(all).not.toContain("가상세나");
});

test("발송 기록: 반을 고른 채 보낸 날을 적으면 보이는 그 학생에게만 들어간다", async ({ page }) => {
  await open(page, letter(S.t2, "sends", S.c2)); await idle(page);
  await expect(sentCell(page, "가상하나")).toHaveCount(0);
  await sentCell(page, "가상세나").fill("2026-03-25"); await sentCell(page, "가상세나").blur(); await idle(page);
  await expect.poll(() => sent(S.t2)).toEqual({ 가상세나: "2026-03-25" });
  await expect(page.locator(".head .cond")).toContainText("보낸 학생 1 / 1명");
});

test("수업 계획서: 과학만 보는 채 쓰면 그 과목에만 들어가고 안 보이는 수학은 그대로", async ({ page }) => {
  await open(page, plan(S.t2)); await idle(page);
  await page.getByLabel("수학/과학", { exact: true }).selectOption("과학"); await expect(goal(page, "대수")).toHaveCount(0);
  await goal(page, "물리").fill("과학만 본 채 쓴 글"); await goal(page, "물리").blur(); await idle(page);
  await expect.poll(() => goalOf(S.t2, "물리")).toBe("과학만 본 채 쓴 글"); expect(await goalOf(S.t2, "대수")).toBe("2차 대수 목표");
});

// ---- (나) 답이 오기 전에 다음 일을 함 ----
for (const [name, at, seen] of [["수업 계획서", () => [plan(S.t1), plan(S.t2)], (p: Page) => expect(goal(p, "대수")).toHaveValue("1차 대수 목표")],
  ["안내장", () => [letter(S.t1, "letter"), letter(S.t2, "letter")], (p: Page) => expect(p.getByRole("article", { name: "학부모 안내장" })).toBeVisible()]] as const) {
  test(`${name}: 다른 학기를 눌렀다가 답이 오기 전에 돌아와도 보던 학기가 다시 보인다`, async ({ page }) => {
    const [a, b] = at();
    await open(page, a!); await idle(page); await seen(page);
    const h = await hold(page, "syllabusList", (x) => x.term_id === S.t2);
    await hash(page, b!); await held(h);
    await hash(page, a!); await page.waitForTimeout(500); h.go();
    await seen(page); await expect(page.locator(".loading"), "'불러오는 중…'에 머물지 않음").toHaveCount(0);
  });
}

test("수업 계획서: 1차의 저장 답이 늦은 채 2차로 옮겨도 글은 1차에, 2차는 그대로", async ({ page }) => {
  await open(page, plan(S.t1)); await idle(page);
  const h = await hold(page, "syllabusSave");
  await goal(page, "대수").fill("1차에서 고친 글"); await goal(page, "대수").blur(); await held(h);
  await hash(page, plan(S.t2)); await expect(goal(page, "대수")).toHaveValue("2차 대수 목표");
  h.go(); await idle(page); await expect(goal(page, "대수")).toHaveValue("2차 대수 목표");
  expect([await goalOf(S.t1, "대수"), await goalOf(S.t2, "대수")]).toEqual(["1차에서 고친 글", "2차 대수 목표"]);
  await hash(page, plan(S.t1)); await expect(goal(page, "대수")).toHaveValue("1차에서 고친 글");
  await call("syllabusSave", { term_id: S.t1, subject_id: ((await call("syllabusList", { term_id: S.t1 })).subjects as J[]).find((s) => s.name === "대수")!.id, field: "goal", value: "1차 대수 목표", from: "1차에서 고친 글" });
});

test("수업 계획서: 저장 답이 늦은 채 과목을 걸러 그 카드가 안 보여도 글이 들어가고, 되돌리면 그대로 보인다", async ({ page }) => {
  await open(page, plan(S.t2)); await idle(page);
  const h = await hold(page, "syllabusSave");
  await goal(page, "물리").fill("늦은 답 물리 글"); await goal(page, "물리").blur(); await held(h);
  await page.getByLabel("수학/과학", { exact: true }).selectOption("수학"); await expect(goal(page, "물리")).toHaveCount(0);
  h.go(); await idle(page); await page.getByLabel("수학/과학", { exact: true }).selectOption("");
  await expect(goal(page, "물리")).toHaveValue("늦은 답 물리 글"); expect(await goalOf(S.t2, "물리")).toBe("늦은 답 물리 글");
});

test("발송 기록: 보낸 날의 저장 답이 늦은 채 반을 바꿔 다른 학생을 적어도 둘 다 제 학생에게", async ({ page }) => {
  await open(page, letter(S.t1, "sends", S.c1)); await idle(page);
  const h = await hold(page, "sendSave");
  await sentCell(page, "가상하나").fill("2026-03-25"); await sentCell(page, "가상하나").blur(); await held(h);
  await page.getByLabel("반", { exact: true }).selectOption({ label: "가상난초" });
  await sentCell(page, "가상세나").fill("2026-03-26"); await sentCell(page, "가상세나").blur();
  h.go(); await idle(page);
  await expect.poll(() => sent(S.t1)).toEqual({ 가상하나: "2026-03-25", 가상세나: "2026-03-26" });
  await page.getByLabel("반", { exact: true }).selectOption({ label: "모든 반" });
  await expect(sentCell(page, "가상하나")).toHaveValue("2026-03-25"); await expect(sentCell(page, "가상세나")).toHaveValue("2026-03-26"); await expect(sentCell(page, "가상두리")).toHaveValue("");
});
