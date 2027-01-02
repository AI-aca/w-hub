// 학생 리포트를 모으는 사이 다른 학기로 옮겨도 종이에 옮긴 학기의 실행 계획이 찍히지 않음(틀308): 모든 반 · 반 전체 · [PDF로 저장].
//   두 학기에 같은 번호의 리포트가 있고 같은 학생의 실행 계획이 저마다 적혀 있다. 기다리지 않고 누르면 그 학기의 계획이 찍히는지도 함께 본다. 자료는 모두 가상.
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 }), OWNER = "owner@test.kr", S: J = {}, shot = shooter("print_right_term"), KIDS = ["가상계획갑", "가상계획을"];
const call = (rq: APIRequestContext, a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz"), PLAN = { t1: "앞 학기에 적은 가상 계획", t2: "이 학기에 적은 가상 계획" } as const;
test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
test.beforeAll(() => { resetDb(); });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

test("준비: 학기 둘 · 반 둘 · 학생 둘 · 학기마다 1번째 리포트와 실행 계획", async ({ request: rq }) => {
  S.owner = await token(rq, OWNER, "원장");
  await call(rq, "classSetup", { kind: "course", name: "가상 계획과정" }); S.course = (await call(rq, "classMeta")).courses[0].id;
  for (const [name, a, b] of [["1차", "2026-03-01", "2026-03-31"], ["2차", "2026-04-01", "2026-04-30"]]) await call(rq, "classSetup", { kind: "term", course_id: S.course, name, starts_on: a, ends_on: b });
  await call(rq, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const name of ["가상가반", "가상나반"]) await call(rq, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(rq, "classMeta"), id = (L: J[], n: string) => L.find((x) => x.name === n)!.id as number;
  S.t1 = id(m.terms, "1차"); S.t2 = id(m.terms, "2차"); S.cls = [id(m.classes, "가상가반"), id(m.classes, "가상나반")]; S.stu = [];
  for (const [i, name] of KIDS.entries()) {
    const s = await call(rq, "studentSave", { name }); S.stu.push(s.id); await call(rq, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(rq, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!; await call(rq, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls[i] });
  }
  for (const [t, d] of [["t1", "2026-03-07"], ["t2", "2026-04-04"]] as const) {
    const x = await call(rq, "sessionSave", { term_id: S[t], on_date: d, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: (S.cls as number[]).map((class_id) => ({ class_id, subject_id: id(m.subjects, "대수"), staff_id: null, note: "" })) }), sid = (x.sessions as J[]).find((y) => y.on_date === d)!.id;
    for (const i of [0, 1]) for (const [field, v] of [["att", "출석"], ["hw", "A"]]) await call(rq, "recordsPaste", { session_id: sid, class_id: S.cls[i], field, rows: [{ student_id: S.stu[i], value: v }] });
    const no = (await call(rq, "reportSetSave", { term_id: S[t], name: `${t} 가상 리포트`, mocks_only: false, from: { term_id: S[t], on: d }, to: { term_id: S[t], on: d }, mock_ids: [], target: "all", class_ids: [], student_ids: [] })); void no;
    const set = ((await call(rq, "reportSets", { term_id: S[t] })).sets as J[]).find((s) => s.term_id === S[t])!; S[`${t} no`] = set.no;
    for (const student_id of S.stu) await call(rq, "reportPlanSave", { term_id: S[t], student_id, k: set.no, line: 1, field: "title", value: PLAN[t], from: "" });
  }
  expect([S["t1 no"], S["t2 no"]], "두 학기의 리포트 번호가 같음").toEqual([1, 1]);
});

const at = (t: "t1" | "t2") => `#/weiz/class/${S[t]}/report/${S.cls[0]}/1`, paper = (p: Page) => p.locator("#paper-print"), go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);
const kid = (p: Page) => p.getByRole("table", { name: "학생 리포트 목록" }).locator("tbody tr").first(), toasts = (p: Page) => p.locator("#toasts"), ALL = /^리포트 전체 인쇄/, ONE = /^반 전체 인쇄/;
/** pred 에 맞는 action 의 답을 붙잡음 */
async function hold(p: Page, action: string, pred: (b: J) => boolean) {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => { const b = r.request().postDataJSON() as J | null; if (b?.action !== action || !pred(b)) return r.fallback(); n++; const res = await r.fetch(); await gate; return r.fulfill({ response: res }); });
  return { free: () => free(), sent: () => n };
}
async function open(p: Page): Promise<void> { await openAs(p, OWNER, `/${at("t2")}`, 60_000); await p.evaluate(() => { window.print = () => {}; }); await expect(kid(p)).toBeVisible(); }
/** 종이가 뜨면 거기 찍힌 계획을, 뜨지 않으면 [] 를 돌려줌 */
async function printed(p: Page): Promise<string[]> {
  await p.waitForTimeout(2500); if (!(await paper(p).count())) return [];
  const t = await paper(p).innerText(); return Object.values(PLAN).filter((x) => t.includes(x));
}

test("옮기지 않으면 누른 학기의 실행 계획이 찍힘(모든 반 · 반 전체)", async ({ page: p }) => {
  await open(p);
  for (const b of [ALL, ONE]) {
    await p.getByRole("button", { name: b }).click(); await expect(paper(p).locator(".rp-page").first()).toBeAttached(); await expect(p.locator("body")).toHaveClass(/pr-paper/);
    expect(await printed(p)).toEqual([PLAN.t2]); await p.evaluate(() => dispatchEvent(new Event("afterprint"))); await expect(paper(p)).toHaveCount(0);
  }
});
test("모든 반을 모으는 사이 다른 학기로 옮김: 옮긴 학기의 계획이 찍히지 않고 까닭을 알림 · 다시 누를 수 있음", async ({ page: p }) => {
  await open(p); const h = await hold(p, "reportData", (b) => b.class_id === S.cls[1] && b.term_id === S.t2);
  await p.getByRole("button", { name: ALL }).click(); await expect.poll(h.sent).toBe(1); await go(p, at("t1")); await expect(kid(p)).toBeVisible(); await p.waitForTimeout(800); h.free();
  const got = await printed(p); await shot(p, "1_모든반_옮김"); expect(got, "종이에 찍힌 계획").toEqual([]); await expect(toasts(p)).toContainText("다른 학기로 옮겨 인쇄하지 않았습니다");
  await expect(p.getByRole("button", { name: ALL })).toBeEnabled(); await p.getByRole("button", { name: ALL }).click(); await expect(paper(p).locator(".rp-page").first()).toBeAttached(); expect(await printed(p), "옮긴 학기에서 다시 누르면 그 학기 것").toEqual([PLAN.t1]);
});
for (const what of ["반 전체 인쇄", "보기 창의 PDF로 저장"]) test(`실행 계획을 기다리는 사이 다른 학기로 옮김(${what}): 옮긴 학기의 계획으로 내보내지 않음`, async ({ page: p }) => {
  const files: string[] = []; p.on("download", (d) => files.push(d.suggestedFilename()));
  await openAs(p, OWNER, "/#/weiz/home", 60_000); await p.evaluate(() => { window.print = () => {}; }); const h = await hold(p, "reportExtra", (b) => b.term_id === S.t2);
  await go(p, at("t2")); await expect(kid(p)).toBeVisible(); await expect.poll(h.sent).toBeGreaterThan(0);
  const pdf = p.getByRole("dialog", { name: "학생 리포트" }).getByRole("button", { name: "PDF로 저장", exact: true }); if (what !== "반 전체 인쇄") { await kid(p).locator(".pv-open").click(); await expect(pdf).toBeEnabled(); }
  const fresh = p.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "reportData"); await (what === "반 전체 인쇄" ? p.getByRole("button", { name: ONE }) : pdf).click(); await fresh; await p.waitForTimeout(500); // 누르면 점수를 새로 받는다. 그것이 온 뒤 = 실행 계획을 기다리는 사이
  await go(p, at("t1")); await expect(kid(p)).toBeVisible(); await p.waitForTimeout(1200); h.free(); const got = await printed(p); await shot(p, `2_${what.replace(/\s/g, "")}_옮김`);
  expect([got, files], "종이에 찍힌 계획 · 받은 파일").toEqual([[], []]); await expect(toasts(p)).toContainText(what === "반 전체 인쇄" ? "다른 학기로 옮겨 인쇄하지 않았습니다" : "다른 학기로 옮겨 저장하지 않았습니다");
});
