// 출력물 보기 창: [인쇄] 창을 닫은 바로 뒤 [뒤 학생 ▶] · [◀ 앞 학생] 누름이 버려지지 않는다(총괄 12-23 — 학생 리포트에서 3번 중 1번 먹지 않던 것).
// 인쇄 창은 window.print 를 바꿔 두고(바로 돌아옴) afterprint 를 보내 닫은 것으로 친다. 여러 번 되풀이해 가끔 나는 것을 잡는다.
// 까닭: 옮길 때 그리는 아래 칸(모의고사 성적 읽기 mockScoresOf)이 누른 [뒤 학생 ▶]에 묶여(net.ts) 그 읽기가 도는 동안 단추가 바쁨(누름 막기)이 되고,
//   그사이 같은 단추를 다시 누르면 click 이 삼켜졌다. 인쇄는 사이 시간을 만들 뿐이다. 고친 뒤: 보기 창이 스스로 기다림을 보이는 읽기는 조용한 읽기(quietly).
// 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터 '달빛(지역)').
import { execFileSync } from "node:child_process";
import { expect as baseExpect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const C1 = "달빛(지역)", COURSE = "가상 인쇄과정", TERM = "가상 인쇄학기", CLS = "가상인쇄반";
const STU = ["가상인쇄갑", "가상인쇄을", "가상인쇄병"];

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });

test.beforeAll(() => { resetDb(); });

test("준비: 과정 · 학기 · 과목 둘 · 반 · 학생 셋 · 모의고사 세 회", async ({ request }) => {
  test.setTimeout(120_000);
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === C1)!.id;
  await call(request, "classSetup", { kind: "course", name: COURSE });
  let m = await call(request, "classMeta");
  S.course = m.courses.find((c: J) => c.name === COURSE).id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: TERM, starts_on: "2026-03-01", ends_on: "2026-12-31" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: CLS });
  m = await call(request, "classMeta");
  S.term = m.terms.find((t: J) => t.name === TERM).id;
  S.cls = m.classes.find((c: J) => c.name === CLS).id;
  S.stu = [];
  for (const nm of STU) {
    const s = await call(request, "studentSave", { name: nm, center_id: S.cid, school_name: "가상인쇄중학교" });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    S.stu.push(s.id);
  }
  for (const [k, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) {
    await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round: k + 1, date: d, mathMax: 40, sciMax: 30,
      rows: S.stu.map((sid: string, i: number) => ({ student_id: sid, m: 10 + 10 * i, s: 10 + k * 5 })), title: `가상 인쇄모의 ${k + 1}회` });
  }
});

test("학생 리포트 보기 창: [인쇄] → 인쇄 창 닫힘 → 바로 [뒤 학생 ▶] · [◀ 앞 학생] 을 8번 되풀이해도 누름마다 옮겨짐", async ({ page }) => {
  test.setTimeout(240_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/class/${S.term}/report/${S.cls}`);
  await idle(page);
  await page.getByRole("table", { name: "학생 리포트 목록" }).locator(".pv-open").first().click();
  const v = page.getByRole("dialog", { name: "학생 리포트" });
  const pos = v.locator(".pv-pos");
  await expect(pos).toHaveText("1번째 / 모두 3명");
  await page.evaluate(() => { const w = window as unknown as { __pt: number }; w.__pt = 0; window.print = () => { w.__pt++; }; });
  let at = 1;
  for (let n = 1; n <= 8; n++) {
    await v.getByRole("button", { name: "인쇄", exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: number }).__pt)).toBe(n);
    await page.evaluate(() => dispatchEvent(new Event("afterprint"))); // 인쇄 창 닫힘
    await expect(page.locator("#paper-print")).toHaveCount(0);
    const d = at === 3 ? -1 : at === 1 ? 1 : n % 2 ? 1 : -1;
    await v.getByRole("button", { name: d > 0 ? /뒤 학생/ : /앞 학생/ }).click();
    at += d;
    await expect(pos, `${n}번째 인쇄 뒤 ${d > 0 ? "뒤" : "앞"} 학생`).toHaveText(`${at}번째 / 모두 3명`, { timeout: 3_000 });
  }
});
